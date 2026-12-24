import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Camera, Trash2 } from 'lucide-react'
import { CATEGORIES, STORAGE_LIMIT_BYTES, type Expense } from '../../lib/types'
import { errorText, newRow, useTrip } from '../../lib/store'
import { BackendError } from '../../lib/backend'
import { money, parseMoney } from '../../lib/format'
import { poolTotals, splitEqually } from '../../lib/money'
import { Avatar, PersonGrid, PersonTile } from '../../components/people'
import { Button, cx, ErrorNote, Input, Segmented, Sheet, useFeedback } from '../../components/ui'
import { compressImage } from './billPhoto'
import { categories, LeftToAssign } from './bits'
import { type Draft, draftFrom, guessCategory, newDraft, readDraft } from './draft'

export function ExpenseForm({ original, onClose }: { original?: Expense; onClose: () => void }) {
  const store = useTrip(), { backend, data, me, online } = store, { toast } = useFeedback()
  const memberIds = data.members.map((m) => m.id)
  const [d, setD] = useState<Draft>(() => (original ? draftFrom(original, me.id) : newDraft(me.id, memberIds, data.trip)))
  const [row] = useState(() => newRow(me.id)) // One id for the life of the form: saving again can never add a second copy.
  const [keepBill, setKeepBill] = useState(true)
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const uploaded = useRef<{ blob: Blob; path: string } | null>(null)
  const [busy, setBusy] = useState<'' | 'photo' | 'save'>(''), [error, setError] = useState(''), [offerSkip, setOfferSkip] = useState(false)
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

  const [pickedCategory, setPickedCategory] = useState(false), amountInput = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!original) amountInput.current?.focus() }, [original])
  const put = (patch: Partial<Draft>) => setD((old) => ({ ...old, ...patch }))
  const total = parseMoney(d.amount)
  const sharers = memberIds.filter((id) => d.sharers.includes(id))
  const equal = d.splitMode === 'equal' && total ? splitEqually(total, sharers) : {}
  const poolLeft = poolTotals(store.expenses.filter((e) => e.id !== original?.id), data.advances).left
  const oldBill = original?.bill_path ?? null
  const drop = (path: string) => { backend.removeFiles([path]).catch(() => {}) } // A leftover file does no harm, so never block on it.

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy('photo'); setError(''); setOfferSkip(false)
    try { const blob = await compressImage(file); setPhoto({ blob, url: URL.createObjectURL(blob) }) }
    catch { setError('This photo could not be opened. Try a JPG or PNG photo.') } finally { setBusy('') }
  }

  /** Path of the new photo, or null when it could not be uploaded (the reason is on screen). */
  const upload = async (blob: Blob): Promise<string | null> => {
    if (uploaded.current?.blob === blob) return uploaded.current.path
    const fail = (why: string) => { setError(`${why} The expense is not saved yet.`); setOfferSkip(true); return null }
    if (!online) return fail('There is no network, so the photo cannot be uploaded.')
    const path = `${me.id}/bills/${crypto.randomUUID()}.jpg`
    try {
      if (await backend.storageUsed() + blob.size > STORAGE_LIMIT_BYTES) return fail('The shared photo space is full.')
      await backend.uploadFile(path, blob)
    } catch (e) {
      drop(path)
      return fail(e instanceof BackendError && e.kind === 'rejected' ? `The photo could not be uploaded: ${e.message}` : 'The photo could not be uploaded.')
    }
    if (uploaded.current) drop(uploaded.current.path)
    uploaded.current = { blob, path }
    return path
  }

  const save = async (withPhoto: boolean) => {
    if (busy) return
    const read = readDraft(d, memberIds, original)
    if ('error' in read) { setError(read.error); return }
    setBusy('save'); setError(''); setOfferSkip(false)
    try {
      let bill = keepBill ? oldBill : null
      if (photo && withPhoto) { bill = await upload(photo.blob); if (!bill) return }
      let done = 'Saved'
      if (original) await store.update('expenses', original.id, { ...read.fields, bill_path: bill })
      else if (await store.addExpense({ ...row, ...read.fields, bill_path: bill }) === 'queued') done = 'Saved on this phone. It will sync later.'
      if (oldBill && oldBill !== bill) drop(oldBill)
      if (uploaded.current && uploaded.current.path !== bill) drop(uploaded.current.path)
      toast(done); onClose()
    } catch (e) {
      // Only a clear "no" from the server means the photo is unused. After a network error the row may exist.
      if (e instanceof BackendError && e.kind === 'rejected' && uploaded.current) { drop(uploaded.current.path); uploaded.current = null }
      setError(errorText(e))
    } finally { setBusy('') }
  }

  const amountRow = (id: string, label: string, value: string, onChange: (v: string) => void) =>
    <input aria-label={label} inputMode="decimal" autoComplete="off" placeholder="0" maxLength={14} value={value} onChange={(e) => onChange(e.target.value)} key={id}
      className="min-h-11 w-28 rounded-xl bg-bg px-3 text-right text-base ring-1 ring-line" />

  return <Sheet title={original ? 'Edit expense' : 'Add expense'} onClose={() => { if (!busy) onClose() }}>
    <form className="grid gap-5" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); void save(true) }}>
      <label className="grid gap-1 rounded-3xl bg-wash p-4 text-center text-sm font-semibold focus-within:outline-3 focus-within:outline-sun">Amount
        <span className="flex items-center justify-center gap-1 text-4xl font-bold text-sea"><span aria-hidden>₹</span>
          <input ref={amountInput} inputMode="decimal" autoComplete="off" placeholder="0" maxLength={14} value={d.amount} onChange={(e) => put({ amount: e.target.value })}
            className="field-sizing-content min-h-14 min-w-8 max-w-[80%] rounded-xl bg-transparent outline-none text-4xl font-bold text-ink placeholder:text-soft/60" /></span></label>
      <Input label="What was it for?" value={d.description} maxLength={100} placeholder="Fish thali lunch" onChange={(e) => {
        const description = e.target.value, guess = original || pickedCategory ? null : guessCategory(description)
        put({ description, ...(guess && { category: guess }) })
      }} />
      <div role="group" aria-label="Category" className="grid grid-cols-4 gap-2">{CATEGORIES.map((c) => {
        const { label, icon: Icon } = categories[c], on = d.category === c
        return <button key={c} type="button" aria-pressed={on} onClick={() => { setPickedCategory(true); put({ category: c }) }}
          className={cx('grid min-h-16 content-center justify-items-center gap-1 rounded-2xl text-[13px] font-semibold ring-inset', on ? 'bg-sea text-onsea' : 'bg-bg ring-1 ring-line')}><Icon className="size-5" aria-hidden />{label}</button>
      })}</div>

      <fieldset className="grid gap-3"><legend className="mb-2 font-bold">Paid by</legend>
        <Segmented label="How it was paid" value={d.payMode} onChange={(payMode) => put({ payMode })} options={[['one', 'One person'], ['many', 'Several people'], ['pool', 'Advance pool']]} />
        {d.payMode === 'one' && <PersonGrid>{data.members.map((m) => <PersonTile key={m.id} type="radio" group="payer" name={m.name} on={d.payer === m.id} onChange={() => put({ payer: m.id })} />)}</PersonGrid>}
        {d.payMode === 'many' && <>{data.members.map((m) => <div key={m.id} className="flex min-h-11 items-center gap-3"><Avatar name={m.name} /><span className="flex-1 truncate">{m.name}</span>
          {amountRow(m.id, `${m.name} paid`, d.paid[m.id] ?? '', (v) => put({ paid: { ...d.paid, [m.id]: v } }))}</div>)}<LeftToAssign total={d.amount} ids={memberIds} typed={d.paid} /></>}
        {d.payMode === 'pool' && <p className={cx('text-sm', (total ?? 0) > poolLeft ? 'font-semibold text-bad' : 'text-soft')}>
          {poolLeft > 0 ? `The pool has ${money(poolLeft)} left.` : 'The pool has no money left.'}{(total ?? 0) > poolLeft && ' This expense will overspend it.'}</p>}
      </fieldset>

      <fieldset className="grid gap-3"><legend className="mb-2 font-bold">Split between</legend>
        <Segmented label="How to split" value={d.splitMode} onChange={(splitMode) => put({ splitMode })} options={[['equal', 'Equally'], ['exact', 'Exact amounts']]} />
        <div className="flex items-center justify-between gap-3"><p className="text-sm text-soft">Tap anyone who should not pay for this.</p>
          <Button kind="plain" className="min-h-11 shrink-0 text-sm" onClick={() => put({ sharers: sharers.length === memberIds.length ? [] : memberIds })}>{sharers.length === memberIds.length ? 'Clear all' : 'Everyone'}</Button></div>
        <PersonGrid>{data.members.map((m) => { const on = sharers.includes(m.id)
          return <PersonTile key={m.id} type="checkbox" group="sharers" name={m.name} on={on} note={d.splitMode === 'exact' ? undefined : !on ? 'Not included' : equal[m.id] === undefined ? 'Included' : money(equal[m.id])}
            onChange={() => put({ sharers: on ? sharers.filter((x) => x !== m.id) : [...sharers, m.id] })} /> })}</PersonGrid>
        {d.splitMode === 'exact' && <>{data.members.filter((m) => sharers.includes(m.id)).map((m) => <div key={m.id} className="flex min-h-11 items-center justify-between gap-3"><span className="truncate">{m.name}</span>
          {amountRow(m.id, `${m.name}'s share`, d.exact[m.id] ?? '', (v) => put({ exact: { ...d.exact, [m.id]: v } }))}</div>)}<LeftToAssign total={d.amount} ids={sharers} typed={d.exact} /></>}
      </fieldset>

      <Input label="Date" type="date" value={d.date} onChange={(e) => put({ date: e.target.value })} />

      <fieldset className="grid gap-3"><legend className="mb-2 font-bold">Bill photo (optional)</legend>
        {photo ? <div className="flex items-center gap-3"><img src={photo.url} alt="Bill to upload" className="size-20 rounded-2xl object-cover ring-1 ring-line" />
          <Button kind="soft" disabled={!!busy} onClick={() => { setPhoto(null); setOfferSkip(false); setError('') }}><Trash2 className="size-5" aria-hidden />Remove</Button></div>
          : oldBill && keepBill && <div className="flex items-center justify-between gap-3"><span>A bill photo is attached.</span><Button kind="soft" disabled={!!busy} onClick={() => setKeepBill(false)}>Remove</Button></div>}
        {online ? <label className={cx('flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-sea px-4 font-semibold text-sea focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-sun', busy && 'opacity-50')}>
          <Camera className="size-5" aria-hidden />{busy === 'photo' ? 'Preparing photo…' : photo || (oldBill && keepBill) ? 'Choose another photo' : 'Add a photo'}
          <input type="file" accept="image/*,.heic,.heif" className="sr-only" disabled={!!busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} /></label>
          : !photo && <p className="text-sm text-soft">Bill photos need network. You can add one later by editing the expense.</p>}
      </fieldset>

      {original && !online && <p className="text-sm text-soft">You need network to save changes.</p>}
      <div className="sticky bottom-0 -mx-4 -mb-6 grid gap-2 border-t border-line bg-card px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <ErrorNote>{error}</ErrorNote>
        {offerSkip && <Button kind="soft" disabled={!!busy} onClick={() => void save(false)}>{oldBill && keepBill ? 'Save and keep the old photo' : 'Save without the photo'}</Button>}
        <Button type="submit" busy={busy === 'save'} disabled={!!busy || (!!original && !online)}>{original ? 'Save changes' : 'Save expense'}</Button></div>
    </form>
  </Sheet>
}
