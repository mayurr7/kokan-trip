import type { ReactNode } from 'react'
import { BedDouble, Fuel, Package, Sailboat, Ship, ShoppingBag, Ticket, Utensils, type LucideIcon } from 'lucide-react'
import type { Category, Id } from '../../lib/types'
import { money, parseMoney } from '../../lib/format'
import { sumSplit } from '../../lib/money'
import { cx, Input } from '../../components/ui'
import { readAmounts } from './draft'

export const categories: Record<Category, { label: string; icon: LucideIcon }> = {
  petrol: { label: 'Petrol', icon: Fuel }, toll: { label: 'Toll', icon: Ticket }, stay: { label: 'Stay', icon: BedDouble }, food: { label: 'Food', icon: Utensils },
  ferry: { label: 'Ferry', icon: Ship }, activities: { label: 'Activities', icon: Sailboat }, shopping: { label: 'Shopping', icon: ShoppingBag }, other: { label: 'Other', icon: Package },
}
export function CategoryIcon({ category }: { category: Category }) {
  const { icon: Icon } = categories[category] ?? categories.other
  return <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-wash text-sea"><Icon className="size-5" aria-hidden /></span>
}
export { Avatar } from '../../components/people'

/** The sea-coloured summary at the top of each money screen. */
export const SeaCard = ({ children }: { children: ReactNode }) => <section className="relative isolate overflow-hidden rounded-3xl bg-sea p-5 pb-9 text-onsea">
  <span aria-hidden className="absolute -top-12 -right-10 -z-10 size-28 rounded-full bg-sun/90" />
  <svg viewBox="0 0 400 40" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 -z-10 h-8 w-full" fill="currentColor" aria-hidden>
    <path opacity=".14" d="M0 16q50-20 100 0t100 0 100 0 100 0v24H0z" /><path opacity=".16" d="M-50 27q50-18 100 0t100 0 100 0 100 0 100 0v13H-50z" />
  </svg>{children}</section>

/** The main amount on a SeaCard. Long amounts get smaller, so they stay on one line and off the sun. */
export const BigAmount = ({ children }: { children: string }) => <p className={cx('font-bold break-words tabular-nums', children.length > 12 ? 'text-2xl' : 'text-4xl')}>{children}</p>

export const MoneyInput = ({ label, value, onChange, hint, required }: { label: string; value: string; onChange: (v: string) => void; hint?: string; required?: boolean }) =>
  <Input label={label} hint={hint} required={required} inputMode="decimal" autoComplete="off" placeholder="0" maxLength={14} value={value} onChange={(e) => onChange(e.target.value)} />

/** "₹50 left to assign" while typing amounts for several people. */
export function LeftToAssign({ total, ids, typed }: { total: string; ids: Id[]; typed: Record<Id, string> }) {
  const amount = parseMoney(total), read = readAmounts(ids, typed)
  const left = amount !== null && read ? amount - sumSplit(read) : null
  return <p role="status" className={cx('text-sm font-semibold', left === 0 ? 'text-good' : left === null ? 'text-soft' : 'text-bad')}>
    {amount === null ? (total.trim() ? 'The total amount is not valid.' : 'Enter the total amount first.') : left === null ? 'One of these amounts is not valid.' : left === 0 ? 'All assigned' : left > 0 ? `${money(left)} left to assign` : `${money(-left)} too much`}</p>
}
