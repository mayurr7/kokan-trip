import { useSyncExternalStore } from 'react'
import type { Backend } from '../../lib/backend'

// Signed links are kept for the whole visit: a new link means downloading the same photo again.
export interface Link { url?: string; state: 'loading' | 'ready' | 'missing' | 'error' }
const links = new Map<string, Link>()
const refreshed = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())
const BATCH = 60

export const useLink = (path: string) => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => links.get(path))

export async function requestLinks(backend: Backend, paths: string[]) {
  const want = paths.filter((p) => { const s = links.get(p)?.state; return s !== 'ready' && s !== 'loading' })
  if (!want.length) return
  want.forEach((p) => links.set(p, { state: 'loading' })); emit()
  for (let i = 0; i < want.length; i += BATCH) {
    const some = want.slice(i, i + BATCH)
    try {
      const got = await backend.fileUrls(some)
      some.forEach((p) => links.set(p, got[p] ? { url: got[p], state: 'ready' } : { state: 'missing' }))
    } catch { some.forEach((p) => links.set(p, { state: 'error' })) }
    emit()
  }
}
/** The image failed: the link has probably expired, so get one new link. A second failure stays an error. */
export function linkBroken(backend: Backend, path: string) {
  links.set(path, { state: 'error' })
  if (refreshed.has(path)) emit()
  else { refreshed.add(path); void requestLinks(backend, [path]) }
}
export const linkWorked = (path: string) => { refreshed.delete(path) }
/** Shown after the user taps Try again. */
export function retryLink(backend: Backend, path: string) { refreshed.delete(path); void requestLinks(backend, [path]) }
