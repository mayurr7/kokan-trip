import { approval } from './logic'
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from 'react'
import { cx } from '../../components/ui'
import { dayLabel, localDate } from '../../lib/format'
import { errorText, newRow, useTrip } from '../../lib/store'
import type { TableName, Tables } from '../../lib/types'

export const OFFLINE = 'No network. You can change this when you are online again.'
export const OfflineNote = () => useTrip().online ? null : <p className="rounded-2xl bg-wash p-3 text-sm font-medium">{OFFLINE}</p>

/** Runs one action at a time. Resolves true only when it really finished without an error. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const running = useRef(false)
  const run = async (fn: () => Promise<unknown>, message: (e: unknown) => string = errorText) => {
    if (running.current) return false
    running.current = true; setBusy(true); setError('')
    try { await fn(); return true } catch (e) { setError(message(e)); return false } finally { running.current = false; setBusy(false) }
  }
  return { busy, error, setError, run }
}

/** Adds or edits one row. The id stays the same however many times Save is pressed. */
export function useSaveRow<T extends TableName>(table: T, existing: Tables[T] | undefined) {
  const store = useTrip()
  const action = useAction()
  const [base] = useState(() => newRow(store.me.id))
  const tried = useRef(false)
  const save = (fields: Partial<Tables[T]>, extra: Partial<Tables[T]> = base as unknown as Partial<Tables[T]>) => action.run(async () => {
    if (existing) {
      // Only what changed: a linked place that lost its approval must not be sent again.
      const patch = Object.fromEntries(Object.entries(fields).filter(([k, v]) => v !== existing[k as keyof Tables[T]])) as Partial<Tables[T]>
      if (Object.keys(patch).length) await store.update(table, existing.id, patch)
      return
    }
    const again = tried.current
    tried.current = true
    await store.insert(table, { ...extra, id: base.id, ...fields } as Tables[T])
    // The first try may have reached the server before the network dropped, and repeating an insert changes nothing.
    if (again) await store.update(table, base.id, fields)
  })
  return { ...action, save }
}

export function useToday() {
  const [today, setToday] = useState(() => localDate())
  useEffect(() => {
    const check = () => setToday(localDate())
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [])
  return today
}

export const External = ({ href, className, children }: { href: string; className?: string; children: ReactNode }) =>
  <a href={href} target="_blank" rel="noopener noreferrer" className={cx('inline-flex min-h-11 items-center gap-2 font-semibold text-sea', className)}>{children}</a>
export const IconButton = ({ label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) =>
  <button type="button" aria-label={label} {...p} className={cx('grid size-11 shrink-0 place-items-center rounded-full bg-wash text-sea disabled:opacity-50', className)} />

/** Trip days, keeping a saved day that is now outside the trip dates. */
export const DayOptions = ({ days, current }: { days: string[]; current: string }) =>
  <>{(current && !days.includes(current) ? [...days, current].sort() : days).map((d) => <option key={d} value={d}>{dayLabel(d)}{days.includes(d) ? '' : ' (outside trip dates)'}</option>)}</>

/** How many suggested places still need my OK. */
export function useWaitingForMe() {
  const { data, me } = useTrip()
  return data.places.filter((p) => { const ok = approval(p.id, data.place_votes, me.id); return !ok.approved && !ok.mine }).length
}
