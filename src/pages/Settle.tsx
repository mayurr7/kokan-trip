import { type FormEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CircleCheckBig, Clock, Plus, Undo2 } from 'lucide-react'
import type { Settlement } from '../lib/types'
import { errorText, useTrip } from '../lib/store'
import { dayLabel, localDate, money, parseMoney } from '../lib/format'
import { balances, type Payment, poolTotals, settleUp } from '../lib/money'
import { Button, Card, cx, ErrorNote, Select, Sheet, useFeedback } from '../components/ui'
import { Avatar, MoneyInput, SeaCard } from '../features/money/bits'
import { PoolCard } from '../features/money/PoolCard'
import { useRowFor } from '../features/money/useRowFor'

function PaymentForm({ onClose }: { onClose: () => void }) {
  const store = useTrip(), { data, me, isAdmin, online } = store, { toast } = useFeedback(), rows = useRowFor()
  const [from, setFrom] = useState(me.id), [to, setTo] = useState(''), [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const paise = parseMoney(amount)
    if (!from || !to) return setError('Choose who paid and who received the money.')
    if (from === to) return setError('Choose two different people.')
    if (!isAdmin && from !== me.id && to !== me.id) return setError('You can only record payments you made or received.')
    if (!paise) return setError('Enter an amount more than zero.')
    setBusy(true); setError('')
    try {
      await store.insert('settlements', { ...rows.get(`${from}|${to}|${paise}`), from_member: from, to_member: to, amount_paise: paise })
      toast('Payment saved'); onClose()
    } catch (err) { setError(errorText(err)); setBusy(false) }
  }
  const options = <><option value="">Choose</option>{data.members.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? `${m.name} (me)` : m.name}</option>)}</>
  return <Sheet title="Record a payment" onClose={() => { if (!busy) onClose() }}><form className="grid gap-4" noValidate onSubmit={(e) => void save(e)}>
    <p className="text-soft">Use this when someone pays part of what they owe, or a different amount.</p>
    <div className="grid grid-cols-2 gap-3"><Select label="Who paid?" value={from} onChange={(e) => setFrom(e.target.value)}>{options}</Select><Select label="Who received it?" value={to} onChange={(e) => setTo(e.target.value)}>{options}</Select></div>
    <MoneyInput label="Amount in rupees" value={amount} onChange={setAmount} />
    <ErrorNote>{error}</ErrorNote><Button type="submit" busy={busy} disabled={!online}>{online ? 'Save payment' : 'Needs network'}</Button></form></Sheet>
}

const says = (n: number) => (n > 0 ? `gets back ${money(n)}` : n < 0 ? `owes ${money(-n)}` : 'settled')

export default function Settle() {
  const store = useTrip(), { data, me, isAdmin, online, queue } = store, { confirm, toast } = useFeedback(), rows = useRowFor()
  const [custom, setCustom] = useState(false), [busy, setBusy] = useState(''), [error, setError] = useState('')
  const net = balances({ memberIds: data.members.map((m) => m.id), expenses: store.expenses, advances: data.advances, settlements: data.settlements, poolHolder: data.trip.pool_holder })
  // The payments that involve me come first.
  const involvesMe = (p: Payment) => p.from === me.id || p.to === me.id
  const payments = settleUp(net).sort((a, b) => Number(involvesMe(b)) - Number(involvesMe(a)))
  const poolLeft = poolTotals(store.expenses, data.advances).left, holder = data.trip.pool_holder ?? data.members[0]?.id
  const sentence = (p: Payment) => (p.from === me.id ? `You pay ${store.name(p.to)}` : p.to === me.id ? `${store.name(p.from)} pays you` : `${store.name(p.from)} pays ${store.name(p.to)}`)
  const most = Math.max(1, ...Object.values(net).map(Math.abs)), mine = net[me.id] ?? 0
  const history = [...data.settlements].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const line = (from: string, to: string, n: number) => `${store.name(from)} pays ${store.name(to)} ${money(n)}`

  const run = async (key: string, done: string, fn: () => Promise<void>) => { setBusy(key); setError(''); try { await fn(); toast(done) } catch (e) { setError(errorText(e)) } finally { setBusy('') } }
  const markPaid = async (p: Payment, key: string) => {
    if (!await confirm({ title: 'Mark as paid?', text: `${line(p.from, p.to, p.amount)}. Do this only after the money is sent.`, yes: 'Mark as paid' })) return
    await run(key, 'Payment saved', async () => {
      await store.insert('settlements', { ...rows.get(key), from_member: p.from, to_member: p.to, amount_paise: p.amount }); rows.done(key)
    })
  }
  const undo = async (s: Settlement) => {
    if (await confirm({ title: 'Undo this payment?', text: `${store.name(s.from_member)} paid ${store.name(s.to_member)} ${money(s.amount_paise)}. The balances will go back.`, yes: 'Undo payment' })) await run(s.id, 'Payment removed', () => store.remove('settlements', s.id))
  }

  return <>
    <div className="flex items-center gap-2"><Link to="/expenses" aria-label="Back to expenses" className="grid size-11 place-items-center rounded-full bg-wash"><ArrowLeft className="size-5" aria-hidden /></Link><h1>Settle up</h1></div>
    <SeaCard><p className="text-sm font-semibold">{mine > 0 ? 'You get back' : mine < 0 ? 'You owe' : 'Your balance'}</p><p className="text-4xl font-bold break-words tabular-nums">{mine ? money(Math.abs(mine)) : 'All settled'}</p>
      {holder === me.id && poolLeft > 0 && <p className="mt-1">This counts the {money(poolLeft)} pool cash you are holding.</p>}</SeaCard>
    {queue.length > 0 && <p role="status" className="flex gap-2 rounded-2xl bg-sun p-3 text-sm font-semibold text-[#2b2000]"><Clock className="size-5 shrink-0" aria-hidden />
      <span>These balances include {queue.length === 1 ? '1 expense' : `${queue.length} expenses`} still waiting to sync from this phone. Others cannot see {queue.length === 1 ? 'it' : 'them'} yet.</span></p>}
    <ErrorNote>{error}</ErrorNote>

    <Card className="grid gap-3"><h2>Who should pay</h2>
      {poolLeft > 0 && payments.length > 0 && <p className="text-sm text-soft">The pool still has {money(poolLeft)}, so it is best to settle at the end of the trip.</p>}
      {payments.length ? <ul className="divide-y divide-line">{payments.map((p) => {
        const key = `${p.from}|${p.to}|${p.amount}`, allowed = isAdmin || p.from === me.id || p.to === me.id
        return <li key={key} className="flex items-center gap-3 py-3"><span className="flex shrink-0"><Avatar name={store.name(p.from)} className="size-9 ring-2 ring-card" /><Avatar name={store.name(p.to)} className="-ml-2 size-9 ring-2 ring-card" /></span>
          <p className="flex-1 leading-snug break-words">{sentence(p)} <span className="block text-lg font-bold tabular-nums">{money(p.amount)}</span></p>
          {allowed && <Button kind="soft" className="shrink-0 px-3 text-sm" busy={busy === key} disabled={!online || !!busy} onClick={() => void markPaid(p, key)}>Mark as paid</Button>}</li>
      })}</ul> : <p className="flex items-center gap-2 font-semibold text-good"><CircleCheckBig className="size-5" aria-hidden />Nobody owes anything.</p>}
      {!online && <p className="text-sm text-soft">You need network to record payments.</p>}
      <Button kind="plain" disabled={!online || !!busy} onClick={() => setCustom(true)}><Plus className="size-5" aria-hidden />Record another payment</Button></Card>

    <Card className="grid gap-3"><h2>Balances</h2><ul className="grid gap-4">{data.members.map((m) => {
      const n = net[m.id] ?? 0
      return <li key={m.id} className="flex items-center gap-3"><Avatar name={m.name} /><div className="grid flex-1 gap-1.5"><div className="flex flex-wrap justify-between gap-x-3"><span className="font-semibold">{m.name}{m.id === me.id && ' (me)'}</span>
        <span className={cx('font-semibold tabular-nums', n > 0 ? 'text-good' : n < 0 ? 'text-bad' : 'text-soft')}>{says(n)}</span></div>
        <div aria-hidden className="h-2 overflow-hidden rounded-full bg-wash"><div className={cx('h-full rounded-full', n > 0 ? 'bg-good' : 'bg-bad')} style={{ width: n ? `${Math.max(3, (Math.abs(n) / most) * 100)}%` : 0 }} /></div>
        {m.id === holder && poolLeft > 0 && <p className="text-sm text-soft">Holding {money(poolLeft)} of pool cash</p>}</div></li>
    })}</ul></Card>

    <PoolCard />

    <Card className="grid gap-2"><h2>Payments done</h2>{history.length ? <ul className="divide-y divide-line">{history.map((s) => <li key={s.id} className="flex min-h-14 items-center justify-between gap-3 py-2">
      <div><p className="break-words">{store.name(s.from_member)} paid {store.name(s.to_member)} <span className="font-bold tabular-nums">{money(s.amount_paise)}</span></p><p className="text-sm text-soft">{dayLabel(localDate(new Date(s.created_at)))}</p></div>
      {store.canEdit(s) && <Button kind="soft" className="shrink-0" busy={busy === s.id} disabled={!online || !!busy} onClick={() => void undo(s)}><Undo2 className="size-5" aria-hidden />Undo</Button>}</li>)}</ul>
      : <p className="text-soft">No payments recorded yet.</p>}</Card>
    {custom && <PaymentForm onClose={() => setCustom(false)} />}
  </>
}
