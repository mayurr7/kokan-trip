import { type FormEvent, useState } from 'react'
import { Check, Plus, Trash2, TriangleAlert } from 'lucide-react'
import type { Advance } from '../../lib/types'
import { errorText, useTrip } from '../../lib/store'
import { dayLabel, localDate, money, moneyInput, parseMoney } from '../../lib/format'
import { poolTotals } from '../../lib/money'
import { Button, Card, cx, ErrorNote, Input, Select, Sheet, useFeedback } from '../../components/ui'
import { Avatar, MoneyInput } from './bits'
import { useRowFor } from './useRowFor'

function AdvanceForm({ paid, onClose }: { paid: (id: string) => number; onClose: () => void }) {
  const store = useTrip(), { data, me, isAdmin, online } = store, { toast } = useFeedback(), rows = useRowFor()
  const suggested = (id: string) => { const left = (data.trip.advance_paise ?? 0) - paid(id); return left > 0 ? moneyInput(left) : '' }
  const [who, setWho] = useState(me.id), [amount, setAmount] = useState(() => suggested(me.id)), [date, setDate] = useState(localDate())
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const paise = parseMoney(amount)
    if (!paise) return setError('Enter a valid amount, like 1500 or 150.50.')
    if (!date) return setError('Choose a date.')
    setBusy(true); setError('')
    try {
      await store.insert('advances', { ...rows.get(`${who}|${paise}|${date}`), member_id: who, amount_paise: paise, paid_on: date })
      toast('Advance saved'); onClose()
    } catch (err) { setError(errorText(err)); setBusy(false) }
  }
  return <Sheet title="Record an advance" onClose={() => { if (!busy) onClose() }}><form className="grid gap-4" noValidate onSubmit={(e) => void save(e)}>
    {isAdmin ? <Select label="Who paid into the pool?" value={who} onChange={(e) => { setWho(e.target.value); setAmount(suggested(e.target.value)) }}>{data.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
      : <p>Record money you gave to the pool.</p>}
    <MoneyInput label="Amount in rupees" value={amount} onChange={setAmount} /><Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
    <ErrorNote>{error}</ErrorNote><Button type="submit" busy={busy} disabled={!online}>{online ? 'Save advance' : 'Needs network'}</Button></form></Sheet>
}

export function PoolCard() {
  const store = useTrip(), { data, isAdmin, online } = store, { confirm, toast } = useFeedback()
  const [adding, setAdding] = useState(false), [busy, setBusy] = useState(''), [error, setError] = useState('')
  const pool = poolTotals(store.expenses, data.advances), target = data.trip.advance_paise
  const holderId = data.trip.pool_holder, holder = store.name(holderId ?? data.members[0]?.id)
  const paid = (id: string) => data.advances.reduce((n, a) => n + (a.member_id === id ? a.amount_paise : 0), 0)
  const run = async (key: string, done: string, fn: () => Promise<void>) => { setBusy(key); setError(''); try { await fn(); toast(done) } catch (e) { setError(errorText(e)) } finally { setBusy('') } }

  const remove = async (a: Advance) => {
    if (await confirm({ title: 'Delete this advance?', text: `${store.name(a.member_id)} paid ${money(a.amount_paise)} on ${dayLabel(a.paid_on)}.`, yes: 'Delete' })) await run(a.id, 'Advance deleted', () => store.remove('advances', a.id))
  }
  const setHolder = async (id: string) => {
    const title = id ? `${store.name(id)} holds the pool money?` : 'Remove the pool holder?'
    if (await confirm({ title, text: 'Everyone will see new balances.', yes: 'Change' })) await run('holder', 'Pool holder changed', () => store.updateTrip({ pool_holder: id || null }))
  }

  const bin = (who: string, a: Advance) => store.canEdit(a) && <button type="button" aria-label={`Delete ${who}'s advance of ${money(a.amount_paise)}`} disabled={!online || !!busy} onClick={() => void remove(a)} className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-soft disabled:opacity-50"><Trash2 className="size-5" aria-hidden /></button>

  const totals = [['Collected', pool.collected], ['Spent', pool.spent], ['Left', pool.left]] as const
  const wide = totals.some(([, n]) => money(n).length > 9) // Too long for three boxes side by side.

  return <Card className="grid gap-4">
    <h2>Advance pool</h2>
    <dl className={cx('grid gap-2', !wide && 'grid-cols-3 text-center')}>{totals.map(([label, n]) =>
      <div key={label} className={cx('rounded-2xl bg-wash', wide ? 'flex items-baseline justify-between gap-3 px-4 py-2' : 'px-1 py-3')}><dt className="text-sm text-soft">{label}</dt><dd className={cx('font-bold break-words tabular-nums', n < 0 && 'text-bad')}>{money(n)}</dd></div>)}</dl>
    {pool.left < 0 && <p role="alert" className="flex gap-2 rounded-2xl bg-bad/10 p-3 font-semibold text-bad"><TriangleAlert className="size-5 shrink-0" aria-hidden />
      <span>The pool is overspent by {money(-pool.left)}. {holder} is counted as having paid the extra.</span></p>}
    {isAdmin ? <Select label="Who holds the money?" value={holderId ?? ''} disabled={!online || !!busy} onChange={(e) => void setHolder(e.target.value)}>
      <option value="">Not chosen</option>{data.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select> : holderId && <p><span className="font-semibold">{holder}</span> holds the money.</p>}
    {!holderId && <p className="text-sm font-semibold text-bad">No holder is chosen, so {holder} is counted for now.{!isAdmin && ' Ask the admin to choose.'}</p>}
    <p className="text-sm text-soft">Unspent pool cash counts as money {holder} owes the group, so it is already in the balances above.</p>

    <ul className="divide-y divide-line">{data.members.map((m) => {
      const sum = paid(m.id), list = data.advances.filter((a) => a.member_id === m.id)
      return <li key={m.id} className="py-2"><div className="flex min-h-11 items-center gap-3"><Avatar name={m.name} /><div className="flex-1"><p className="truncate font-semibold">{m.name}</p>{list.length === 1 && <p className="text-sm text-soft">{money(list[0].amount_paise)} on {dayLabel(list[0].paid_on)}</p>}</div>
        <span className="shrink-0 text-right text-sm">{target && sum >= target ? <span className="inline-flex items-center gap-1 font-semibold text-good"><Check className="size-4" aria-hidden />Paid</span>
          : sum ? target ? <span className="font-semibold text-bad">{money(target - sum)} left to pay</span> : <span className="font-semibold text-good">Paid {money(sum)}</span> : <span className={target ? 'font-semibold text-bad' : 'text-soft'}>Not paid</span>}</span>{list.length === 1 && bin(m.name, list[0])}</div>
        {list.length > 1 && list.map((a) => <div key={a.id} className="ml-13 flex min-h-11 items-center justify-between gap-2 text-sm text-soft"><span>{money(a.amount_paise)} on {dayLabel(a.paid_on)}</span>{bin(m.name, a)}</div>)}</li>
    })}</ul>
    {target ? <p className="text-sm text-soft">Each person pays {money(target)}.</p> : <p className="text-sm text-soft">The advance per person is not decided yet.</p>}
    <ErrorNote>{error}</ErrorNote>
    <Button kind="soft" disabled={!online || !!busy} onClick={() => setAdding(true)}><Plus className="size-5" aria-hidden />{isAdmin ? 'Record an advance' : 'Record my advance'}</Button>
    {adding && <AdvanceForm paid={paid} onClose={() => setAdding(false)} />}
  </Card>
}
