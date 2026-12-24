import { localDate } from '../../lib/format'

export const FULL = { edge: 1920, bytes: 400 * 1024 }
export const THUMB = { edge: 480, bytes: 50 * 1024 }

/** Scales down to fit inside max x max. Never enlarges. */
export function fitSize(w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']
/** Magic bytes decide when they say something clear; otherwise the type or file name does. */
export function isHeic(head: Uint8Array, type = '', name = '') {
  if (head.length >= 12 && text(head, 4, 4) === 'ftyp') return HEIC_BRANDS.includes(text(head, 8, 4))
  if ((head[0] === 0xff && head[1] === 0xd8) || (head[0] === 0x89 && text(head, 1, 3) === 'PNG')) return false
  return /^image\/hei[cf]/i.test(type) || /\.hei[cf]$/i.test(name)
}
export const isVideoFile = (f: { type: string; name: string }) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|3gp|mkv|webm|avi)$/i.test(f.name)
export const isPhotoFile = (f: { type: string; name: string }) => !isVideoFile(f) && (f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|hei[cf]|avif)$/i.test(f.name))

/** EXIF text such as "2027:01:03 10:20:30" -> YYYY-MM-DD, or null when it is not a real date. */
function exifDay(s: string): string | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(s)
  if (!m) return null
  const [y, mo, d] = m.slice(1).map(Number)
  const date = new Date(y, mo - 1, d)
  return y >= 1990 && date.getMonth() === mo - 1 && date.getDate() === d ? localDate(date) : null
}

/** Day a JPEG was taken, from EXIF DateTimeOriginal. Null for anything missing or malformed. */
export function readExifDay(buf: ArrayBuffer): string | null {
  const v = new DataView(buf), len = v.byteLength
  if (len < 4 || v.getUint16(0) !== 0xffd8) return null
  for (let at = 2; at + 4 <= len;) {
    if (v.getUint8(at) !== 0xff) return null
    const marker = v.getUint8(at + 1)
    if (marker === 0xff) { at++; continue }
    if (marker === 0xda || marker === 0xd9) return null
    const size = v.getUint16(at + 2)
    if (size < 2) return null
    if (marker === 0xe1 && at + 10 <= len && v.getUint32(at + 4) === 0x45786966 && v.getUint16(at + 8) === 0)
      return tiffDay(new DataView(buf, at + 10, Math.max(0, Math.min(len, at + 2 + size) - at - 10)))
    at += 2 + size
  }
  return null
}
function tiffDay(v: DataView): string | null {
  const len = v.byteLength
  if (len < 8) return null
  const order = v.getUint16(0), le = order === 0x4949
  if ((!le && order !== 0x4d4d) || v.getUint16(2, le) !== 42) return null
  const find = (ifd: number, tag: number): number | null => {
    if (ifd < 8 || ifd + 2 > len) return null
    const n = v.getUint16(ifd, le)
    for (let i = 0, e = ifd + 2; i < n && e + 12 <= len; i++, e += 12) if (v.getUint16(e, le) === tag) return e
    return null
  }
  const pointer = find(v.getUint32(4, le), 0x8769)
  if (pointer === null) return null
  const exif = v.getUint32(pointer + 8, le)
  for (const tag of [0x9003, 0x9004]) { // DateTimeOriginal, then DateTimeDigitized
    const e = find(exif, tag)
    if (e === null || v.getUint16(e + 2, le) !== 2 || v.getUint32(e + 4, le) < 10) continue
    const at = v.getUint32(e + 8, le)
    if (at + 10 > len) continue
    const day = exifDay(text(new Uint8Array(v.buffer, v.byteOffset + at, 10), 0, 10))
    if (day) return day
  }
  return null
}

export async function dayTaken(file: File): Promise<string> {
  const exif = await file.slice(0, 256 * 1024).arrayBuffer().then(readExifDay).catch(() => null)
  return exif ?? localDate(file.lastModified > 0 ? new Date(file.lastModified) : new Date())
}

export interface DayGroup<P, V> { day: string; photos: P[]; videos: V[] }
type Dated = { taken_on: string; created_at: string }
/** Newest day first; inside a day, in the order things were added. */
export function groupByDay<P extends Dated, V extends Dated>(photos: P[], videos: V[]): DayGroup<P, V>[] {
  const days = new Map<string, DayGroup<P, V>>()
  const at = (day: string) => { let g = days.get(day); if (!g) days.set(day, g = { day, photos: [], videos: [] }); return g }
  const old = (a: Dated, b: Dated) => a.created_at.localeCompare(b.created_at)
  for (const p of [...photos].sort(old)) at(p.taken_on).photos.push(p)
  for (const v of [...videos].sort(old)) at(v.taken_on).videos.push(v)
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day))
}

const withTimeout = <T,>(p: Promise<T>, ms: number) => {
  let t: ReturnType<typeof setTimeout>
  return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new Error('timeout')), ms) })]).finally(() => clearTimeout(t))
}
type Source = { image: CanvasImageSource; w: number; h: number; free: () => void }
const fromBitmap = (b: ImageBitmap): Source => ({ image: b, w: b.width, h: b.height, free: () => b.close() })

/** Browsers turn the picture upright from its EXIF orientation while decoding. */
async function decode(file: File): Promise<Source> {
  try { return fromBitmap(await createImageBitmap(file, { imageOrientation: 'from-image' })) } catch { /* try the next way */ }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  if (isHeic(head, file.type, file.name)) {
    const { heicTo } = await import('heic-to/csp')
    return fromBitmap(await withTimeout(heicTo({ blob: file, type: 'bitmap' }), 90_000))
  }
  const url = URL.createObjectURL(file), img = new Image()
  try { img.src = url; await img.decode() } catch (e) { URL.revokeObjectURL(url); throw e }
  return { image: img, w: img.naturalWidth, h: img.naturalHeight, free: () => { URL.revokeObjectURL(url); img.src = '' } }
}

function draw(image: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const g = c.getContext('2d')
  if (!g) throw new Error('no canvas')
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
  g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, w, h)
  return c
}
const release = (c: HTMLCanvasElement) => { c.width = c.height = 0 }
const toJpeg = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no blob'))), 'image/jpeg', q))

/** Lowers quality first, then size, until the JPEG fits. */
async function shrink(src: CanvasImageSource, w: number, h: number, max: { edge: number; bytes: number }): Promise<Blob> {
  for (let edge = max.edge; ; edge = Math.round(edge * 0.8)) {
    const s = fitSize(w, h, edge), c = draw(src, s.w, s.h)
    try {
      let blob!: Blob
      for (const q of [0.84, 0.74, 0.64, 0.54]) { blob = await toJpeg(c, q); if (blob.size <= max.bytes) return blob }
      if (edge < max.edge * 0.45) return blob
    } finally { release(c) }
  }
}

/** Makes the two JPEGs we store. Re-encoding also drops GPS and other hidden data. */
export async function preparePhoto(file: File): Promise<{ full: Blob; thumb: Blob }> {
  const src = await decode(file)
  try {
    const full = await shrink(src.image, src.w, src.h, FULL)
    return { full, thumb: await shrink(src.image, src.w, src.h, THUMB) }
  } finally { src.free() }
}

/** Tiny preview for the upload form, or null when the browser cannot read the file directly. */
export async function tinyPreview(file: File): Promise<string | null> {
  try {
    const b = await createImageBitmap(file)
    const side = Math.min(b.width, b.height), c = document.createElement('canvas'); c.width = c.height = 144
    c.getContext('2d')!.drawImage(b, (b.width - side) / 2, (b.height - side) / 2, side, side, 0, 0, 144, 144)
    b.close(); const url = c.toDataURL('image/jpeg', 0.7); release(c); return url
  } catch { return null }
}
