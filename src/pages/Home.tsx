import type { ReactNode } from 'react'
import { Camera, ChevronRight, MapPin, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card, cx } from '../components/ui'
import { Hero } from '../features/home/Hero'
import { checkInLabel, PhoneLink } from '../features/plan/Bookings'
import { PlanEntry } from '../features/plan/Days'
import { approval, budgetLevel, mapsSearch, nextBooking, sortItems, tripPhase } from '../features/plan/logic'
import { OkButton } from '../features/plan/Places'
import { External, OfflineNote, useToday } from '../features/plan/shared'
import { money } from '../lib/format'
import { balances, poolTotals } from '../lib/money'
import { useTrip } from '../lib/store'
import { APPROVALS_NEEDED } from '../lib/types'

const Heading = ({ to, children }: { to: string; children: ReactNode }) =>
  <Link to={to} className="flex min-h-11 items-center justify-between gap-2"><h2>{children}</h2><ChevronRight className="size-5 text-sea" aria-hidden /></Link>

function Budget({ share, budget }: { share: number; budget: number }) {
  const level = budgetLevel(share, budget)
  return <div className="grid gap-2 border-t border-line pt-3">
    <p className="flex flex-wrap justify-between gap-x-3 text-sm"><span className="font-semibold">Your share {money(share)}</span><span className="text-soft">Your budget {money(budget)}</span></p>
    <div className="h-2.5 overflow-hidden rounded-full bg-wash" aria-hidden><div className={cx('h-full rounded-full', level === 'over' ? 'bg-bad' : level === 'near' ? 'bg-sun' : 'bg-sea')} style={{ width: `${Math.min(100, (share / budget) * 100)}%` }} /></div>
    {level !== 'ok' && <p className={cx('text-sm font-semibold', level === 'over' && 'text-bad')}>{level === 'over' ? `You are ${money(share - budget)} over your budget` : `Close to your budget: ${money(budget - share)} left`}</p>}
  </div>
}

export default function Home() {
  const { data, me, expenses } = useTrip()
  const today = useToday()
  const { trip } = data
  const phase = tripPhase(trip.start_date, trip.end_date, today)
  const spent = expenses.reduce((n, e) => n + e.amount_paise, 0)
  const share = expenses.reduce((n, e) => n + (e.shares[me.id] ?? 0), 0)
  const mine = balances({ memberIds: data.members.map((m) => m.id), expenses, advances: data.advances, settlements: data.settlements, poolHolder: trip.pool_holder })[me.id] ?? 0
  const pool = poolTotals(expenses, data.advances)
  const holding = (trip.pool_holder ?? data.members[0]?.id) === me.id ? pool.left : 0
  const plan = sortItems(data.plan_items.filter((i) => (phase === 'before' ? i.day >= today : i.day === today))).slice(0, phase === 'before' ? 3 : undefined)
  const waiting = data.places.map((place) => ({ place, ok: approval(place.id, data.place_votes, me.id) })).filter(({ ok }) => !ok.approved && !ok.mine)
  const stay = nextBooking(data.bookings, today)
  return <>
    <Hero today={today} />
    <Card className="relative -mt-10 grid gap-3">
      <div><p className="text-sm font-semibold text-soft">Total spent</p><p className="text-3xl font-extrabold tabular-nums">{money(spent)}</p></div>
      <Link to="/settle" className={cx('flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-wash px-4 py-2 text-lg font-bold', mine < 0 ? 'text-bad' : 'text-good')}>
        {mine > 0 ? `You get back ${money(mine)}` : mine < 0 ? `You owe ${money(-mine)}` : `Your balance is ${money(0)}`}<span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-sea">Settle up<ChevronRight className="size-5" aria-hidden /></span></Link>
      {holding > 0 && <p className="-mt-1 text-sm text-soft">This counts the {money(holding)} pool cash you are holding. You owe less as the pool is spent.</p>}
      <p className="flex justify-between gap-3"><span className="text-soft">Advance pool</span>
        <span className={cx('text-right font-semibold', pool.left < 0 && 'text-bad')}>{!pool.collected && !pool.spent ? 'Nothing collected yet' : pool.left < 0 ? `${money(-pool.left)} overspent` : `${money(pool.left)} left`}</span></p>
      {!!trip.budget_paise && <Budget share={share} budget={trip.budget_paise} />}
    </Card>
    <div className="grid grid-cols-2 gap-3 font-bold">
      <Link to="/expenses?add=1" className="grid min-h-24 content-center justify-items-center gap-2 rounded-3xl bg-sea p-3 text-center text-onsea"><Plus className="size-7" aria-hidden />Add expense</Link>
      <Link to="/gallery?add=1" className="grid min-h-24 content-center justify-items-center gap-2 rounded-3xl bg-sun p-3 text-center text-[#2b2000]"><Camera className="size-7" aria-hidden />Add photos</Link>
    </div>
    {waiting.length > 0 && <Card className="grid gap-2"><Heading to="/plan?tab=places">Waiting for your OK</Heading><OfflineNote />
      <ul className="divide-y divide-line">{waiting.map(({ place, ok }) => <li key={place.id} className="flex items-center gap-3 py-3"><div className="flex-1"><p className="font-semibold break-words">{place.name}</p><p className="text-sm text-soft">{ok.count} of {APPROVALS_NEEDED} OK</p></div><OkButton place={place} compact /></li>)}</ul></Card>}
    {phase !== 'after' && <Card><Heading to="/plan?tab=days">{phase === 'before' ? 'First on the plan' : "Today's plan"}</Heading>
      {plan.length ? <ul className="divide-y divide-line">{plan.map((i) => <PlanEntry key={i.id} item={i} showDay={phase === 'before'} />)}</ul> : <p className="text-soft">{phase === 'before' ? 'Nothing planned yet' : 'Nothing planned for today'}</p>}</Card>}
    {stay && <Card><Heading to="/plan?tab=bookings">Next check-in</Heading>
      <p className="font-semibold break-words">{stay.name}</p><p className="text-sm font-semibold text-sea">{checkInLabel(stay.check_in!)}</p>
      <div className="flex flex-wrap gap-x-6">{stay.phone && <PhoneLink phone={stay.phone} />}<External href={mapsSearch(stay.name, stay.address)}><MapPin className="size-5" aria-hidden />Open in Maps</External></div></Card>}
  </>
}
