import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, Clock, Download, HandCoins, Plus, Search, SlidersHorizontal } from 'lucide-react'
import { CATEGORIES, type Expense } from '../lib/types'
import { useTrip } from '../lib/store'
import { dayLabel, localDate, money } from '../lib/format'
import { downloadCsv, tripCsv } from '../lib/csv'
import { Button, Card, Chip, Empty, Select, useFeedback } from '../components/ui'
import { categories, CategoryIcon, SeaCard } from '../features/money/bits'
import { ExpenseDetails, PendingActions } from '../features/money/ExpenseDetails'
import { ExpenseForm } from '../features/money/ExpenseForm'

const total = (list: Expense[]) => list.reduce((n, e) => n + e.amount_paise, 0)

export default function Expenses() {
  const store = useTrip(), { data, me, expenses, queue } = store, { toast } = useFeedback()
  const [params, setParams] = useSearchParams()
  const [form, setForm] = useState<{ original?: Expense } | null>(null), [openId, setOpenId] = useState<string | null>(null)
  const [text, setText] = useState(''), [person, setPerson] = useState(''), [category, setCategory] = useState(''), [day, setDay] = useState('')
  const [showFilters, setShowFilters] = useState(false)

  const wantsAdd = params.get('add') === '1'
  useEffect(() => {
    if (!wantsAdd) return
    setForm((f) => f ?? {})
    setParams((p) => { p.delete('add'); return p }, { replace: true })
  }, [wantsAdd, setParams])

  const days = useMemo(() => [...new Set(expenses.map((e) => e.spent_on))], [expenses])
  const chosen = [person, category, day].filter(Boolean).length, filtering = chosen > 0 || text.trim() !== ''
  const clear = () => { setText(''); setPerson(''); setCategory(''); setDay('') }
  const shown = expenses.filter((e) => (!text.trim() || e.description.toLowerCase().includes(text.trim().toLowerCase())) && (!category || e.category === category)
    && (!day || e.spent_on === day) && (!person || (e.payers[person] ?? 0) > 0 || (e.shares[person] ?? 0) > 0))
  const mine = shown.reduce((n, e) => n + (e.shares[me.id] ?? 0), 0)
  const groups = days.map((d) => ({ day: d, items: shown.filter((e) => e.spent_on === d) })).filter((g) => g.items.length)
  const open = expenses.find((e) => e.id === openId)
  const paidBy = (e: Expense) => {
    if (e.from_pool) return 'Advance pool'
    const ids = data.members.filter((m) => e.payers[m.id]).map((m) => (m.id === me.id ? 'You' : m.name))
    return ids.length > 2 ? `${ids.length} people paid` : `${ids.join(' and ') || 'Someone'} paid`
  }
  const exportCsv = () => {
    downloadCsv(`kokan-trip-${localDate()}.csv`, tripCsv({ members: data.members, expenses, advances: data.advances, settlements: data.settlements, poolHolder: data.trip.pool_holder, isPending: store.isPending }))
    toast('Download started')
  }

  return <>
    <h1>Expenses</h1>
    <SeaCard>
      <p className="text-sm font-semibold">{filtering ? `Filtered total, ${shown.length} of ${expenses.length} expenses` : 'Total spent'}</p>
      <p className="text-4xl font-bold break-words tabular-nums">{money(total(shown))}</p>
      <p className="mt-1">Your share {money(mine)}</p>
    </SeaCard>
    <div className="grid grid-cols-2 gap-3">
      <Button onClick={() => setForm({})}><Plus className="size-5" aria-hidden />Add expense</Button>
      <Link to="/settle" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-sun px-4 font-semibold text-[#2b2000]"><HandCoins className="size-5" aria-hidden />Settle up</Link>
    </div>

    {expenses.length > 0 && <>
      <div className="flex gap-2">
        <label className="relative flex-1"><span className="sr-only">Search expenses</span><Search className="pointer-events-none absolute top-3.5 left-3 size-5 text-soft" aria-hidden />
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search" className="min-h-12 w-full rounded-2xl bg-card pr-3 pl-10 text-base ring-1 ring-line" /></label>
        <Chip on={showFilters || chosen > 0} aria-expanded={showFilters} className="flex min-h-12 items-center gap-2" onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal className="size-4" aria-hidden />Filter{chosen > 0 && ` (${chosen})`}</Chip>
      </div>
      {showFilters && <Card className="grid gap-3 sm:grid-cols-3">
        <Select label="Person" hint="Paid or shared" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Everyone</option>{data.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
        <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c} value={c}>{categories[c].label}</option>)}</Select>
        <Select label="Day" value={day} onChange={(e) => setDay(e.target.value)}><option value="">All days</option>{[...new Set([...days, day].filter(Boolean))].sort().map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}</Select>
      </Card>}
      {filtering && <Button kind="plain" className="justify-self-start" onClick={clear}>Clear search and filters</Button>}
    </>}

    {!expenses.length && <Empty title="No expenses yet">
      <svg viewBox="0 0 240 110" className="mx-auto w-full max-w-60" aria-hidden><circle cx="172" cy="36" r="20" className="fill-sun" />
        <path d="M66 66h84l-14 20H80z" className="fill-sea" /><path d="M104 62V14l36 48zM98 62V24L74 62z" className="fill-card" />
        <path d="M0 88q30-14 60 0t60 0 60 0 60 0v22H0z" className="fill-sea" opacity=".35" /></svg>
      <p className="text-soft">Add the first one, like petrol or snacks for the road. The app works out who owes what.</p><Button onClick={() => setForm({})}><Plus className="size-5" aria-hidden />Add expense</Button></Empty>}
    {expenses.length > 0 && !shown.length && <Empty title="Nothing matches"><p className="text-soft">Try another word or clear the filters.</p></Empty>}

    {groups.map((g) => <section key={g.day} aria-label={dayLabel(g.day)}>
      <div className="mb-2 flex items-baseline justify-between gap-3 px-1"><h2>{dayLabel(g.day)}</h2><span className="shrink-0 font-semibold text-soft tabular-nums">{money(total(g.items))}</span></div>
      <Card className="divide-y divide-line py-1">{g.items.map((e) => {
        const share = e.shares[me.id] ?? 0, failed = queue.some((q) => q.expense.id === e.id && q.error)
        return <div key={e.id} className="py-1"><button type="button" onClick={() => setOpenId(e.id)} className="flex min-h-16 w-full items-center gap-3 text-left">
          <CategoryIcon category={e.category} />
          <span className="flex-1"><span className="line-clamp-2 font-semibold break-words">{e.description}</span>
            <span className="block text-sm text-soft">{paidBy(e)}</span>
            {store.isPending(e.id) && <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-sun px-2 py-0.5 text-xs font-semibold text-[#2b2000]"><Clock className="size-3" aria-hidden />Waiting to sync</span>}</span>
          <span className="shrink-0 text-right tabular-nums"><span className="block font-bold">{money(e.amount_paise)}</span><span className="block text-sm text-soft">{share ? `You ${money(share)}` : 'Not shared'}</span></span>
          <ChevronRight className="size-4 shrink-0 text-soft" aria-hidden />
        </button>{failed && <div className="pb-2"><PendingActions expense={e} /></div>}</div>
      })}</Card>
    </section>)}

    {(expenses.length > 0 || data.advances.length > 0 || data.settlements.length > 0) && <Button kind="soft" onClick={exportCsv}><Download className="size-5" aria-hidden />Export CSV for Excel</Button>}
    {open && !form && <ExpenseDetails expense={open} onEdit={() => { setForm({ original: open }); setOpenId(null) }} onClose={() => setOpenId(null)} />}
    {form && <ExpenseForm original={form.original} onClose={() => setForm(null)} />}
  </>
}
