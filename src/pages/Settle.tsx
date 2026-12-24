import { type FormEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CircleCheckBig, Clock, Plus, Undo2 } from 'lucide-react'
import type { Settlement } from '../lib/types'
import { errorText, useTrip } from '../lib/store'
import { dayLabel, localDate, money, parseMoney } from '../lib/format'
import { balances, pairDebts, type Payment, poolTotals } from '../lib/money'
import { Button, Card, cx, ErrorNote, Select, Sheet, useFeedback } from '../components/ui'
import { Avatar, BigAmount, MoneyInput, SeaCard } from '../features/money/bits'
import { PoolCard } from '../features/money/PoolCard'
import { useRowFor } from '../features/money/useRowFor'

/** Only the person who receives the money records it. The database refuses anyone else. */
function PaymentForm({ owed, onClose }: { owed: Payment[]; onClose: () => void }) {
  const store = useTrip(), { data, me, online } = store, { confirm, toast } = useFeedback(), rows = useRowFor()
  const people = data.members.filter((m) => owed.some((p) => p.from === m.id))
  const [other, setOther] = useState(''), [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const paise = parseMoney(amount)
    if (!people.some((m) => m.id === other)) return setError('Choose who paid you.')
    if (!paise) return setError('Enter a valid amount, like 1500 or 150.50.')
    const due = owed.find((p) => p.from === other)!.amount
    if (paise > due && !await confirm({ title: 'More than they owe', text: `${store.name(other)} owes you ${money(due)}, but you entered ${money(paise)}. You will then owe ${store.name(other)} ${money(paise - due)}.`, yes: 'Save anyway' })) return
    setBusy(true); setError('')
    try {
      await store.insert('settlements', { ...rows.get(`${other}|${paise}`), from_member: other, to_member: me.id, amount_paise: paise })
      toast('Payment saved'); onClose()
    } catch (err) { setError(errorText(err)); setBusy(false) }
  }
  return <Sheet title="Record money received" onClose={() => { if (!busy) onClose() }}><form className="grid gap-4" noValidate onSubmit={(e) => void save(e)}>
    <p className="text-soft">Use this when someone pays you part of what they owe, or a different amount.</p>
    <Select label="Who paid you?" value={other} onChange={(e) => setOther(e.target.value)}><option value="">Choose</option>{people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
    <MoneyInput label="Amount in rupees" value={amount} onChange={setAmount} />
    <ErrorNote>{error}</ErrorNote><Button type="submit" busy={busy} disabled={!online}>{online ? 'Save payment' : 'Needs network'}</Button></form></Sheet>
}

const says = (n: number) => (n > 0 ? `gets back ${money(n)}` : n < 0 ? `owes ${money(-n)}` : money(0))

export default function Settle() {
  const store = useTrip(), { data, me, online, queue } = store, { confirm, toast } = useFeedback(), rows = useRowFor()
  const [custom, setCustom] = useState(false), [busy, setBusy] = useState(''), [error, setError] = useState('')
  const input = { memberIds: data.members.map((m) => m.id), expenses: store.expenses, advances: data.advances, settlements: data.settlements, poolHolder: data.trip.pool_holder }
  const net = balances(input)
  // Only my own payments, the ones I have to make first. Other people see theirs.
  const payments = pairDebts(input).filter((p) => p.from === me.id || p.to === me.id).sort((a, b) => Number(b.from === me.id) - Number(a.from === me.id) || b.amount - a.amount)
  const toPay = payments.filter((p) => p.from === me.id), toGet = payments.filter((p) => p.to === me.id)
  const poolLeft = poolTotals(store.expenses, data.advances).left, holder = data.trip.pool_holder ?? data.members[0]?.id
  const most = Math.max(1, ...Object.values(net).map(Math.abs)), mine = net[me.id] ?? 0
  const history = data.settlements.filter((s) => s.from_member === me.id || s.to_member === me.id).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const paid = (s: Settlement) => `${s.from_member === me.id ? 'You' : store.name(s.from_member)} paid ${s.to_member === me.id ? 'you' : store.name(s.to_member)}`

  const run = async (key: string, done: string, fn: () => Promise<void>) => { setBusy(key); setError(''); try { await fn(); toast(done) } catch (e) { setError(errorText(e)) } finally { setBusy('') } }
  const markReceived = async (p: Payment, key: string) => {
    if (!await confirm({ title: 'Payment received?', text: `${store.name(p.from)} pays you ${money(p.amount)}. Do this only after the money has reached you.`, yes: 'Payment received', kind: 'primary' })) return
    await run(key, 'Payment saved', async () => {
      await store.insert('settlements', { ...rows.get(key), from_member: p.from, to_member: p.to, amount_paise: p.amount }); rows.done(key)
    })
  }
  const undo = async (s: Settlement) => {
    if (await confirm({ title: 'Undo this payment?', text: `${paid(s)} ${money(s.amount_paise)}. The balances will go back.`, yes: 'Undo payment' })) await run(s.id, 'Payment removed', () => store.remove('settlements', s.id))
  }

  return <>
    <div className="flex items-center gap-2"><Link to="/expenses" aria-label="Back to expenses" className="grid size-11 place-items-center rounded-full bg-wash"><ArrowLeft className="size-5" aria-hidden /></Link><h1>Settle up</h1></div>
    <SeaCard><p className="text-sm font-semibold">{mine > 0 ? 'You get back' : mine < 0 ? 'You owe' : 'Your balance'}</p><BigAmount>{!mine && !payments.length ? 'All settled' : money(Math.abs(mine))}</BigAmount>
      {holder === me.id && poolLeft > 0 && <p className="mt-1">This counts the {money(poolLeft)} pool cash you are holding.</p>}</SeaCard>
    {queue.length > 0 && <p role="status" className="flex gap-2 rounded-2xl bg-sun p-3 text-sm font-semibold text-[#2b2000]"><Clock className="size-5 shrink-0" aria-hidden />
      <span>These balances include {queue.length === 1 ? '1 expense' : `${queue.length} expenses`} still waiting to sync from this phone. Others cannot see {queue.length === 1 ? 'it' : 'them'} yet.</span></p>}
    <ErrorNote>{error}</ErrorNote>

    <Card className="grid gap-3"><h2>Your payments</h2>
      {poolLeft > 0 && payments.length > 0 && <p className="text-sm text-soft">The pool still has {money(poolLeft)}, so it is best to settle at the end of the trip.</p>}
      {!payments.length && <p className="flex items-center gap-2 font-semibold text-good"><CircleCheckBig className="size-5 shrink-0" aria-hidden />You have nothing to pay or receive.</p>}
      {toPay.length > 0 && <div><h3 className="text-sm font-semibold text-soft">Money to pay</h3>
        <ul className="divide-y divide-line">{toPay.map((p) => <li key={p.to} className="flex items-center gap-3 py-3"><Avatar name={store.name(p.to)} />
          <p className="flex-1 break-words">You pay {store.name(p.to)}</p><p className="shrink-0 text-lg font-bold text-bad tabular-nums">{money(p.amount)}</p></li>)}</ul>
        <p className="rounded-2xl bg-wash p-3 text-sm">{toPay.length === 1 ? store.name(toPay[0].to) : 'The person you pay'} confirms here when the money arrives.</p></div>}
      {toGet.length > 0 && <div><h3 className="text-sm font-semibold text-soft">Money to receive</h3>
        <ul className="divide-y divide-line">{toGet.map((p) => {
          const key = `${p.from}|${p.to}|${p.amount}`
          return <li key={key} className="grid gap-2 py-3"><div className="flex items-center gap-3"><Avatar name={store.name(p.from)} />
            <p className="flex-1 break-words">{store.name(p.from)} pays you</p><p className="shrink-0 text-lg font-bold text-good tabular-nums">{money(p.amount)}</p></div>
            <Button kind="soft" aria-label={`Payment received from ${store.name(p.from)}`} busy={busy === key} disabled={!online || !!busy} onClick={() => void markReceived(p, key)}>Payment received</Button></li>
        })}</ul>
        {!online && <p className="text-sm text-soft">You need network to record payments.</p>}
        <Button kind="plain" className="mt-1 w-full px-0!" disabled={!online || !!busy} onClick={() => setCustom(true)}><Plus className="size-5 shrink-0" aria-hidden />Record another amount received</Button></div>}</Card>

    <Card className="grid gap-3"><h2>Balances</h2><ul className="grid gap-4">{data.members.map((m) => {
      const n = net[m.id] ?? 0
      return <li key={m.id} className="flex items-center gap-3"><Avatar name={m.name} /><div className="grid flex-1 gap-1.5"><div className="flex flex-wrap justify-between gap-x-3"><span className="font-semibold">{m.name}{m.id === me.id && ' (me)'}</span>
        <span className={cx('font-semibold tabular-nums', n > 0 ? 'text-good' : n < 0 ? 'text-bad' : 'text-soft')}>{says(n)}</span></div>
        <div aria-hidden className="h-2 overflow-hidden rounded-full bg-wash"><div className={cx('h-full rounded-full', n > 0 ? 'bg-good' : 'bg-bad')} style={{ width: n ? `${Math.max(3, (Math.abs(n) / most) * 100)}%` : 0 }} /></div>
        {m.id === holder && poolLeft > 0 && <p className="text-sm text-soft">Holding {money(poolLeft)} of pool cash</p>}</div></li>
    })}</ul></Card>

    <PoolCard />

    <Card className="grid gap-2"><h2>Your payments done</h2>{history.length ? <ul className="divide-y divide-line">{history.map((s) => <li key={s.id} className="flex min-h-14 items-center justify-between gap-3 py-2">
      <div><p className="break-words">{paid(s)} <span className="font-bold tabular-nums">{money(s.amount_paise)}</span></p><p className="text-sm text-soft">{dayLabel(localDate(new Date(s.created_at)))}</p></div>
      {store.canEdit(s) && <Button kind="soft" className="shrink-0" busy={busy === s.id} disabled={!online || !!busy} onClick={() => void undo(s)}><Undo2 className="size-5" aria-hidden />Undo</Button>}</li>)}</ul>
      : <p className="text-soft">No payments recorded yet.</p>}</Card>
    {custom && <PaymentForm owed={toGet} onClose={() => setCustom(false)} />}
  </>
}
