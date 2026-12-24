import { useSyncExternalStore } from 'react'
import { type Backend, BackendError } from '../../lib/backend'
import { newRow } from '../../lib/store'
import { type Id, type Photo, STORAGE_LIMIT_BYTES } from '../../lib/types'
import { preparePhoto } from './photo'

// Lives outside React, so uploads carry on when the user opens another tab of the app.
export type Status = 'waiting' | 'preparing' | 'uploading' | 'saving' | 'removing' | 'done' | 'failed'
export interface UploadItem {
  row: Photo; file: File; status: Status; error: string | null
  /** Finished steps out of STEPS. */
  step: number
  cancelled: boolean
}
export const STEPS = 4
interface Work { blobs?: { full: Blob; thumb: Blob }; tried: Set<string>; up: Set<string>; rowTried: boolean }
export interface UploadContext { backend: Backend; insert: (row: Photo) => Promise<void>; refresh: () => Promise<void> }

export const FULL_MESSAGE = 'The free photo space is full (900 MB). Delete some photos, or put new ones in the Drive folder.'
const WEAK = 'No network. Not uploaded yet.'

let items: UploadItem[] = []
let ctx: UploadContext | null = null, owner: Id | null = null, running = false
const work = new Map<Id, Work>()
const listeners = new Set<() => void>()
const emit = (next: UploadItem[]) => { items = next; listeners.forEach((f) => f()) }
const patch = (id: Id, p: Partial<UploadItem>) => emit(items.map((i) => (i.row.id === id ? { ...i, ...p } : i)))
const find = (id: Id) => items.find((i) => i.row.id === id)
const drop = (id: Id) => { work.delete(id); emit(items.filter((i) => i.row.id !== id)) }
const reason = (e: unknown) => (e instanceof BackendError ? (e.kind === 'network' ? WEAK : e.message) : 'Could not upload this photo.')
const isNetwork = (e: unknown) => e instanceof BackendError && e.kind === 'network'
const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }

export const useUploads = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => items)
export const isActive = (i: UploadItem) => i.status !== 'done' && i.status !== 'failed'

/** The gallery page calls this so the queue always uses the current connection. */
export function connectUploads(me: Id, next: UploadContext) {
  if (owner !== me) { work.clear(); emit([]); owner = me }
  ctx = next
}
export function addUploads(me: Id, files: { file: File; day: string; placeId: Id | null }[]) {
  const start = Date.now()
  const added = files.map(({ file, day, placeId }, n): UploadItem => {
    const base = newRow(me)
    work.set(base.id, { tried: new Set(), up: new Set(), rowTried: false })
    return {
      file, status: 'waiting', error: null, step: 0, cancelled: false,
      row: { ...base, created_at: new Date(start + n).toISOString(), path: `${me}/photos/${base.id}.jpg`, thumb_path: `${me}/thumbs/${base.id}.jpg`, taken_on: day, place_id: placeId, size_bytes: 0 },
    }
  })
  emit([...items.filter((i) => i.status !== 'done'), ...added]); void run()
}
export function retryUploads(id?: Id) {
  emit(items.map((i) => (i.status === 'failed' && (!id || i.row.id === id) ? { ...i, status: 'waiting', error: null, cancelled: false } : i))); void run()
}
export const clearDone = () => { items.filter((i) => i.status === 'done').forEach((i) => work.delete(i.row.id)); emit(items.filter((i) => i.status !== 'done')) }
export function cancelUpload(id: Id) {
  const i = find(id)
  if (!i || i.status === 'done' || i.status === 'saving' || i.status === 'removing') return
  if (i.status === 'waiting' || i.status === 'failed') void cleanUp(id)
  else patch(id, { cancelled: true }) // The running step finishes first, then its files are removed.
}

/** Leaves nothing behind on the server. If that fails, the item stays listed so it can be tried again. */
async function cleanUp(id: Id) {
  const w = work.get(id), i = find(id)
  if (!w || !i || !ctx) return
  if (!w.tried.size && !w.rowTried) return drop(id)
  const { backend, refresh } = ctx
  w.up.clear(); patch(id, { status: 'removing', error: null })
  try {
    // A save that lost its reply may have reached the server.
    if (w.rowTried && (await backend.loadAll()).photos.some((p) => p.id === id)) { await backend.remove('photos', id); void refresh() }
    await backend.removeFiles([...w.tried]); drop(id)
  } catch (e) { patch(id, { status: 'failed', cancelled: false, error: `Could not remove the uploaded file. ${isNetwork(e) ? 'No network.' : reason(e)}` }) }
}

async function put(backend: Backend, w: Work, path: string, blob: Blob) {
  if (w.up.has(path)) return
  const again = w.tried.has(path)
  w.tried.add(path)
  try { await backend.uploadFile(path, blob) } catch (e) {
    // On a second try the file may already be there. Believe that only if the server can show it.
    if (!again || isNetwork(e) || !(await backend.fileUrls([path]))[path]) throw e
  }
  w.up.add(path)
}

class Full extends Error {}
class Cancelled extends Error {}

async function one(id: Id) {
  const w = work.get(id)!, { backend, insert } = ctx!, { file, row } = find(id)!
  const step = (status: Status, n: number) => { if (find(id)?.cancelled) throw new Cancelled(); patch(id, { status, step: n }) }
  step('preparing', 0)
  if (!w.blobs) {
    try { w.blobs = await preparePhoto(file) } catch (e) { console.warn('Photo could not be read', e); throw new BackendError('rejected', 'This photo could not be opened on this phone. Try saving it as JPEG first.') }
  }
  const { full, thumb } = w.blobs
  const need = (w.up.has(row.path) ? 0 : full.size) + (w.up.has(row.thumb_path) ? 0 : thumb.size)
  if (need && (await backend.storageUsed()) + need > STORAGE_LIMIT_BYTES) throw new Full()
  step('uploading', 1); await put(backend, w, row.path, full)
  step('uploading', 2); await put(backend, w, row.thumb_path, thumb)
  step('saving', 3); w.rowTried = true
  await insert({ ...row, size_bytes: full.size + thumb.size })
  work.delete(id); patch(id, { status: 'done', step: STEPS })
}

async function run() {
  if (running) return
  running = true; addEventListener('beforeunload', warn)
  const failWaiting = (error: string) => emit(items.map((i) => (i.status === 'waiting' ? { ...i, status: 'failed', error } : i)))
  let misses = 0
  try {
    // One at a time: decoding several large photos together can crash a phone browser.
    for (let next; (next = items.find((i) => i.status === 'waiting'));) {
      const id = next.row.id
      try { await one(id); misses = 0 } catch (e) {
        if (!find(id)) continue // Another member signed in and the list was cleared.
        if (e instanceof Cancelled || find(id)!.cancelled) { await cleanUp(id); continue }
        if (e instanceof Full) { patch(id, { status: 'failed', error: FULL_MESSAGE }); failWaiting(FULL_MESSAGE); break }
        patch(id, { status: 'failed', error: reason(e) })
        if (isNetwork(e) && (++misses >= 2 || !navigator.onLine)) { failWaiting(WEAK); break }
      }
    }
  } finally { running = false; removeEventListener('beforeunload', warn) }
}
