import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createStore, del, get, set } from 'idb-keyval'
import { type Backend, BackendError } from './backend'
import type { Expense, Id, Member, Snapshot, TableName, Tables, Trip } from './types'

const idb = createStore('kokan-trip', 'kv')
interface Queued { expense: Expense; error: string | null }
interface Cache { me: Id; data: Snapshot; savedAt: number }

export interface TripStore {
  backend: Backend
  data: Snapshot
  me: Member
  isAdmin: boolean
  online: boolean
  /** True while showing the copy saved on this phone because the server could not be reached. */
  stale: boolean
  /** Expenses on this phone only. They are also included in `expenses`. */
  queue: Queued[]
  /** Server expenses plus queued ones, newest first. Use this instead of data.expenses. */
  expenses: Expense[]
  isPending(id: Id): boolean
  name(id: Id | null | undefined): string
  /** Own entry or admin. */
  canEdit(row: { created_by: Id }): boolean
  /** Saves now, or on this phone when there is no network. Says which. Throws if rejected. */
  addExpense(e: Expense): Promise<'saved' | 'queued'>
  discardQueued(id: Id): Promise<void>
  retryQueue(): Promise<void>
  /** These need network and throw BackendError on failure. They refresh `data` before resolving. */
  insert<T extends TableName>(table: T, row: Tables[T]): Promise<void>
  update<T extends TableName>(table: T, id: Id, patch: Partial<Tables[T]>): Promise<void>
  remove(table: TableName, id: Id): Promise<void>
  updateTrip(patch: Partial<Trip>): Promise<void>
  setVote(placeId: Id, on: boolean): Promise<void>
  refresh(): Promise<void>
  leave(): Promise<void>
}
const Ctx = createContext<TripStore | null>(null)
export const useTrip = () => { const s = useContext(Ctx); if (!s) throw new Error('useTrip outside TripProvider'); return s }
export const newRow = (me: Id) => ({ id: crypto.randomUUID() as Id, created_by: me, created_at: new Date().toISOString() })
export const errorText = (e: unknown) =>
  e instanceof BackendError ? (e.kind === 'network' ? 'No network. This was not saved. Please try again.' : e.message) : 'Something went wrong. This was not saved.'

const withRow = <T extends TableName>(table: T, row: Tables[T]) => (d: Snapshot): Snapshot =>
  d[table].some((r) => r.id === row.id) ? d : { ...d, [table]: [...d[table], row] }

export function TripProvider({ backend, memberId, onSignedOut, fallback, children }: {
  backend: Backend; memberId: Id; onSignedOut: () => void; fallback: (error: string | null, retry: () => void) => ReactNode; children: ReactNode
}) {
  const [data, setData] = useState<Snapshot | null>(null)
  const [queue, setQueue] = useState<Queued[]>([])
  const [stale, setStale] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const queueRef = useRef<Queued[]>([])
  const queueWrite = useRef<Promise<void>>(Promise.resolve())
  const dataRef = useRef<Snapshot | null>(null)
  const flushing = useRef<Promise<void> | null>(null)
  const loadNo = useRef(0)
  const signedOut = useRef(onSignedOut); signedOut.current = onSignedOut
  const queueKey = `queue:${memberId}`

  // Changes run one after another, each on the latest queue, so two at once cannot overwrite each other.
  const saveQueue = useCallback((change: (q: Queued[]) => Queued[]) => {
    const run = queueWrite.current.then(async () => {
      const next = change(queueRef.current)
      await set(queueKey, next, idb) // Persist first, so the screen never claims more than the phone holds.
      queueRef.current = next; setQueue(next)
    })
    queueWrite.current = run.catch(() => {})
    return run
  }, [queueKey])

  const show = useCallback((next: Snapshot) => {
    dataRef.current = next; setData(next)
    set('cache', { me: memberId, data: next, savedAt: Date.now() } satisfies Cache, idb).catch(() => {})
  }, [memberId])
  /** Shows a change the server has accepted, even if the reload after it fails. */
  const applySaved = useCallback((change: (d: Snapshot) => Snapshot) => {
    loadNo.current++ // A load already under way may not include this change, so ignore it.
    if (dataRef.current) show(change(dataRef.current))
  }, [show])

  const refresh = useCallback(async () => {
    const n = ++loadNo.current
    try {
      const next = await backend.loadAll()
      if (n !== loadNo.current) return
      show(next); setStale(false); setError(null)
    } catch (e) {
      if (n !== loadNo.current) return
      if (e instanceof BackendError && e.kind === 'auth') { signedOut.current(); return }
      setStale(true); setError(e instanceof BackendError && e.kind === 'rejected' ? e.message : 'Could not reach the server.')
    }
  }, [backend, show])

  const flush = useCallback(() => {
    flushing.current ??= (async () => {
      let sent = false
      for (const item of [...queueRef.current]) {
        try { await backend.insert('expenses', item.expense); sent = true } catch (e) {
          if (e instanceof BackendError && e.kind === 'rejected') {
            await saveQueue((all) => all.map((q) => (q.expense.id === item.expense.id ? { ...q, error: e.message } : q))); continue
          }
          break
        }
        applySaved(withRow('expenses', item.expense)) // Before leaving the queue, so it never disappears from the list.
        await saveQueue((all) => all.filter((q) => q.expense.id !== item.expense.id))
      }
      if (sent) await refresh()
    })().finally(() => { flushing.current = null })
    return flushing.current
  }, [backend, refresh, saveQueue, applySaved])

  useEffect(() => {
    let live = true, timer: ReturnType<typeof setTimeout> | undefined
    ;(async () => {
      const [cache, saved] = await Promise.all([get<Cache>('cache', idb), get<Queued[]>(queueKey, idb)]).catch(() => [undefined, undefined] as const)
      if (!live) return
      if (saved) { queueRef.current = saved; setQueue(saved) }
      if (cache?.me === memberId) { dataRef.current = cache.data; setData(cache.data); setStale(true) }
      setReady(true)
      await refresh(); if (live) await flush()
    })()
    const changed = () => { clearTimeout(timer); timer = setTimeout(() => { void refresh() }, 250) }
    const off = backend.subscribe(changed)
    const wake = () => { setOnline(navigator.onLine); if (navigator.onLine && document.visibilityState === 'visible') void refresh().then(flush) }
    const offline = () => setOnline(false)
    addEventListener('online', wake); addEventListener('offline', offline); document.addEventListener('visibilitychange', wake)
    const poll = setInterval(() => { if (queueRef.current.length && navigator.onLine) void flush() }, 30_000)
    return () => { live = false; off(); clearTimeout(timer); clearInterval(poll); removeEventListener('online', wake); removeEventListener('offline', offline); document.removeEventListener('visibilitychange', wake) }
  }, [backend, memberId, queueKey, refresh, flush])

  const store = useMemo<TripStore | null>(() => {
    if (!data) return null
    const me = data.members.find((m) => m.id === memberId)
    if (!me) return null
    const onServer = new Set(data.expenses.map((e) => e.id))
    const waiting = queue.filter((q) => !onServer.has(q.expense.id))
    const then = async (p: Promise<void>) => { await p; await refresh() }
    const names = new Map(data.members.map((m) => [m.id, m.name]))
    return {
      backend, data, me, isAdmin: me.is_admin, online, stale, queue: waiting,
      expenses: [...waiting.map((q) => q.expense), ...data.expenses].sort((a, b) => b.spent_on.localeCompare(a.spent_on) || b.created_at.localeCompare(a.created_at)),
      isPending: (id) => waiting.some((q) => q.expense.id === id),
      name: (id) => (id && names.get(id)) || 'Someone',
      canEdit: (row) => me.is_admin || row.created_by === me.id,
      addExpense: async (expense) => {
        try { await backend.insert('expenses', expense) } catch (e) {
          if (!(e instanceof BackendError) || e.kind !== 'network') throw e
          await saveQueue((all) => [...all.filter((q) => q.expense.id !== expense.id), { expense, error: null }]); return 'queued'
        }
        applySaved(withRow('expenses', expense)); await refresh(); return 'saved'
      },
      discardQueued: (id) => saveQueue((all) => all.filter((q) => q.expense.id !== id)),
      retryQueue: flush,
      insert: (t, row) => then(backend.insert(t, row).then(() => applySaved(withRow(t, row)))),
      update: (t, id, patch) => then(backend.update(t, id, patch).then(() => applySaved((d) => ({ ...d, [t]: d[t].map((r) => (r.id === id ? { ...r, ...patch } : r)) })))),
      remove: (t, id) => then(backend.remove(t, id).then(() => applySaved((d) => ({ ...d, [t]: d[t].filter((r) => r.id !== id) })))),
      updateTrip: (patch) => then(backend.updateTrip(patch).then(() => applySaved((d) => ({ ...d, trip: { ...d.trip, ...patch } })))),
      setVote: (id, on) => then(backend.setVote(id, on)),
      refresh,
      leave: async () => { await backend.leave(); await del('cache', idb); signedOut.current() },
    }
  }, [backend, data, queue, online, stale, memberId, refresh, flush, saveQueue, applySaved])

  if (!store) return <>{fallback(ready ? error : null, () => { void refresh() })}</>
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}
