import { useState } from 'react'
import { Pencil, ReceiptText, RefreshCw, Trash2 } from 'lucide-react'
import type { Expense, Split } from '../../lib/types'
import { errorText, useTrip } from '../../lib/store'
import { dayLabel, money } from '../../lib/format'
import { Button, cx, ErrorNote, Sheet, useFeedback } from '../../components/ui'
import { categories, CategoryIcon } from './bits'

function BillPhoto({ path }: { path: string }) {
  const { backend, online } = useTrip()
  const [url, setUrl] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const open = async () => {
    setBusy(true); setError('')
    try { const found = (await backend.fileUrls([path]))[path]; if (found) setUrl(found); else setError('The bill photo could not be found.') }
    catch { setError('The bill photo could not be opened. Check your network and try again.') } finally { setBusy(false) }
  }
  return <div className="grid gap-3">
    {url ? <img src={url} alt="Bill" className="w-full rounded-2xl ring-1 ring-line" onError={() => { setUrl(null); setError('The bill photo could not be opened. Check your network and try again.') }} />
      : <Button kind="soft" busy={busy} disabled={!online} onClick={() => void open()}><ReceiptText className="size-5" aria-hidden />{online ? 'View bill' : 'Bill photo needs network'}</Button>}
    <ErrorNote>{error}</ErrorNote></div>
}

/** Why a queued expense is not on the server yet, and what to do about it. */
export function PendingActions({ expense }: { expense: Expense }) {
  const { queue, retryQueue, discardQueued, backend } = useTrip(), { confirm, toast } = useFeedback()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const reason = queue.find((q) => q.expense.id === expense.id)?.error
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn() } catch { setError('Something went wrong. Please try again.') } finally { setBusy(false) } }
  const discard = async () => {
    if (!await confirm({ title: 'Discard this expense?', text: `"${expense.description}" is only on this phone. It will be lost.`, yes: 'Discard' })) return
    await run(async () => {
      await discardQueued(expense.id)
      if (reason && expense.bill_path) backend.removeFiles([expense.bill_path]).catch(() => {})
      toast('Discarded')
    })
  }
  return <div className="grid gap-2">
    {reason && <ErrorNote>Could not sync: {reason}</ErrorNote>}<ErrorNote>{error}</ErrorNote>
    <div className="grid grid-cols-2 gap-2"><Button kind="soft" busy={busy} onClick={() => void run(retryQueue)}><RefreshCw className="size-5" aria-hidden />Retry</Button>
      <Button kind="danger" disabled={busy} onClick={() => void discard()}>Discard</Button></div></div>
}

export function ExpenseDetails({ expense: e, onEdit, onClose }: { expense: Expense; onEdit: () => void; onClose: () => void }) {
  const store = useTrip(), { data, me, online } = store, { confirm, toast } = useFeedback()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const pending = store.isPending(e.id)
  const remove = async () => {
    if (!await confirm({ title: 'Delete this expense?', text: `"${e.description}", ${money(e.amount_paise)}. Everyone's balance will change.`, yes: 'Delete' })) return
    setBusy(true); setError('')
    try {
      await store.remove('expenses', e.id)
      if (e.bill_path) store.backend.removeFiles([e.bill_path]).catch(() => {}) // Best effort: the expense itself is gone.
      toast('Deleted'); onClose()
    } catch (err) { setError(errorText(err)); setBusy(false) }
  }
  const people = (title: string, split: Split) => <div><h3 className="mb-1 text-sm font-semibold text-soft">{title}</h3><ul className="divide-y divide-line">
    {data.members.filter((m) => split[m.id] !== undefined).map((m) => <li key={m.id} className={cx('flex justify-between gap-3 py-2', m.id === me.id && 'font-semibold')}>
      <span className="truncate">{m.name}{m.id === me.id && ' (me)'}</span><span className="shrink-0 tabular-nums">{money(split[m.id])}</span></li>)}</ul></div>
  return <Sheet title="Expense" onClose={() => { if (!busy) onClose() }}>
    <div className="flex items-start gap-3"><CategoryIcon category={e.category} /><div className="flex-1"><p className="text-lg font-bold break-words">{e.description}</p>
      <p className="text-sm text-soft">{categories[e.category].label}, {dayLabel(e.spent_on)}. Added by {store.name(e.created_by)}</p></div></div>
    <p className="text-3xl font-bold tabular-nums">{money(e.amount_paise)}</p>
    {e.from_pool ? <p className="rounded-2xl bg-wash p-3 font-semibold">Paid from the advance pool</p> : people('Paid by', e.payers)}
    {people(e.split_mode === 'equal' ? 'Shared equally' : 'Shared by exact amounts', e.shares)}
    {e.bill_path && <BillPhoto path={e.bill_path} />}
    <ErrorNote>{error}</ErrorNote>
    {pending ? <><p className="text-sm text-soft">Waiting to sync. You can edit it after it syncs.</p><PendingActions expense={e} /></>
      : store.canEdit(e) ? <>{!online && <p className="text-sm text-soft">You need network to edit or delete.</p>}<div className="grid grid-cols-2 gap-3">
        <Button disabled={!online || busy} onClick={onEdit}><Pencil className="size-5" aria-hidden />Edit</Button><Button kind="danger" busy={busy} disabled={!online} onClick={() => void remove()}><Trash2 className="size-5" aria-hidden />Delete</Button></div></>
        : <p className="text-sm text-soft">Only {store.name(e.created_by)} or the admin can change this.</p>}
  </Sheet>
}
