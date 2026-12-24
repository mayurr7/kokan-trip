import { describe, expect, it } from 'vitest'
import { fitSize, groupByDay, isHeic, isPhotoFile, isVideoFile, readExifDay } from '../src/features/gallery/photo'

/** Smallest JPEG header with IFD0 -> Exif IFD -> DateTimeOriginal. */
function jpeg(date: string, le: boolean, tag = 0x9003) {
  const b = new ArrayBuffer(12 + 64), v = new DataView(b), t = 12
  v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1); v.setUint16(4, 72); v.setUint32(6, 0x45786966); v.setUint16(10, 0)
  const u16 = (o: number, n: number) => v.setUint16(t + o, n, le), u32 = (o: number, n: number) => v.setUint32(t + o, n, le)
  v.setUint16(t, le ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8)
  u16(8, 1); u16(10, 0x8769); u16(12, 4); u32(14, 1); u32(18, 26)
  u16(26, 1); u16(28, tag); u16(30, 2); u32(32, 20); u32(36, 44)
  ;[...date].slice(0, 20).forEach((c, i) => v.setUint8(t + 44 + i, c.charCodeAt(0)))
  return b
}
const DATE = '2027:01:03 23:59:58'

describe('EXIF day', () => {
  it('reads both byte orders and the digitized fallback', () => {
    expect(readExifDay(jpeg(DATE, true))).toBe('2027-01-03')
    expect(readExifDay(jpeg(DATE, false))).toBe('2027-01-03')
    expect(readExifDay(jpeg(DATE, true, 0x9004))).toBe('2027-01-03')
  })
  it('skips segments before EXIF', () => {
    const src = new Uint8Array(jpeg(DATE, true)), out = new Uint8Array(src.length + 6)
    out.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2]); out.set(src.subarray(2), 8)
    expect(readExifDay(out.buffer)).toBe('2027-01-03')
  })
  it('ignores impossible dates', () => {
    for (const d of ['0000:00:00 00:00:00', '2027:02:31 10:00:00', '1970:01:01 00:00:00', '    :  :     :  :  ']) expect(readExifDay(jpeg(d, true))).toBeNull()
  })
  it('never throws on cut or damaged input', () => {
    const ok = new Uint8Array(jpeg(DATE, true))
    for (let n = 0; n < ok.length; n++) expect(() => readExifDay(ok.slice(0, n).buffer)).not.toThrow()
    for (let i = 0; i < ok.length; i++) for (const x of [0, 0x7f, 0xff]) { const bad = ok.slice(); bad[i] = x; expect(() => readExifDay(bad.buffer)).not.toThrow() }
    expect(readExifDay(new ArrayBuffer(0))).toBeNull()
  })
})

describe('file kinds', () => {
  const box = (brand: string) => new TextEncoder().encode(`\0\0\0\x18ftyp${brand}\0\0\0\0`)
  it('finds HEIC by its bytes, whatever the name says', () => {
    expect(isHeic(box('heic'), 'image/jpeg', 'a.jpg')).toBe(true)
    expect(isHeic(box('mif1'))).toBe(true)
    expect(isHeic(box('avif'), '', 'a.heic')).toBe(false)
    expect(isHeic(new Uint8Array([0xff, 0xd8, 0xff]), 'image/heic', 'a.heic')).toBe(false)
  })
  it('falls back to type or extension', () => {
    expect(isHeic(new Uint8Array(4), '', 'IMG_1.HEIC')).toBe(true)
    expect(isHeic(new Uint8Array(4), 'image/heif')).toBe(true)
    expect(isHeic(new Uint8Array(4), 'image/webp', 'a.webp')).toBe(false)
  })
  it('separates videos from photos', () => {
    expect(isVideoFile({ type: '', name: 'a.MOV' })).toBe(true)
    expect(isPhotoFile({ type: '', name: 'a.HEIC' })).toBe(true)
    expect(isPhotoFile({ type: 'video/mp4', name: 'a.jpg' })).toBe(false)
    expect(isPhotoFile({ type: 'application/pdf', name: 'a.pdf' })).toBe(false)
  })
})

it('fits inside the box without enlarging', () => {
  expect(fitSize(4000, 3000, 1920)).toEqual({ w: 1920, h: 1440 })
  expect(fitSize(3000, 4000, 480)).toEqual({ w: 360, h: 480 })
  expect(fitSize(300, 200, 480)).toEqual({ w: 300, h: 200 })
  expect(fitSize(10000, 1, 480)).toEqual({ w: 480, h: 1 })
})

it('groups newest day first and keeps the order added', () => {
  const r = (id: string, taken_on: string, created_at: string) => ({ id, taken_on, created_at })
  const g = groupByDay([r('b', '2027-01-02', '2'), r('a', '2027-01-02', '1'), r('c', '2027-01-04', '3')], [r('v', '2027-01-03', '1')])
  expect(g.map((x) => [x.day, x.photos.map((p) => p.id), x.videos.map((p) => p.id)])).toEqual([['2027-01-04', ['c'], []], ['2027-01-03', [], ['v']], ['2027-01-02', ['a', 'b'], []]])
  expect(groupByDay([], [])).toEqual([])
})
