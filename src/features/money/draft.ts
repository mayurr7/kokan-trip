import type { Category, Expense, Id, Split, Trip } from '../../lib/types'
import { localDate, moneyInput, parseMoney } from '../../lib/format'
import { splitEqually, sumSplit } from '../../lib/money'

export type PayMode = 'one' | 'many' | 'pool'
export interface Draft {
  amount: string; description: string; category: Category; date: string
  payMode: PayMode; payer: Id; paid: Record<Id, string>
  splitMode: Expense['split_mode']; sharers: Id[]; exact: Record<Id, string>
}
export type ExpenseFields = Pick<Expense, 'description' | 'category' | 'amount_paise' | 'spent_on' | 'from_pool' | 'payers' | 'shares' | 'split_mode'>

export function newDraft(me: Id, memberIds: Id[], trip: Pick<Trip, 'start_date' | 'end_date'>, today = localDate()): Draft {
  const date = today >= trip.start_date && today <= trip.end_date ? today : trip.start_date
  return { amount: '', description: '', category: 'food', date, payMode: 'one', payer: me, paid: {}, splitMode: 'equal', sharers: memberIds, exact: {} }
}

const guesses: [Category, RegExp][] = [
  ['petrol', /petrol|diesel|fuel|cng/], ['toll', /toll|fastag|parking/], ['stay', /stay|hotel|homestay|room|resort|lodge/], ['ferry', /ferry|jetty/],
  ['activities', /scuba|snorkel|boat|ride|fort|ticket|entry|parasail|kayak|dolphin/], ['shopping', /shopping|gift|kokum|cashew|kaju|mango|souvenir/],
  ['food', /food|lunch|dinner|breakfast|snack|thali|chai|tea|coffee|fish|vada|misal|water|ice ?cream|juice/],
]
/** "Petrol at Mahad" -> petrol. Null when nothing fits. */
export const guessCategory = (text: string): Category | null => guesses.find(([, re]) => new RegExp(`\\b(${re.source})`, 'i').test(text))?.[0] ?? null

const asText = (s: Split) => Object.fromEntries(Object.entries(s).map(([id, n]) => [id, moneyInput(n)]))
export function draftFrom(e: Expense, me: Id): Draft {
  const payers = Object.keys(e.payers)
  return {
    amount: moneyInput(e.amount_paise), description: e.description, category: e.category, date: e.spent_on,
    payMode: e.from_pool ? 'pool' : payers.length > 1 ? 'many' : 'one', payer: payers[0] ?? me, paid: asText(e.payers),
    splitMode: e.split_mode, sharers: Object.keys(e.shares), exact: e.split_mode === 'exact' ? asText(e.shares) : {},
  }
}

/** Adds up what is typed so far. Blank counts as zero; null if any amount is not valid. */
export function readAmounts(ids: Id[], typed: Record<Id, string>): Split | null {
  const out: Split = {}
  for (const id of ids) {
    const text = (typed[id] ?? '').trim()
    if (!text) continue
    const n = parseMoney(text)
    if (n === null) return null
    if (n > 0) out[id] = n
  }
  return out
}

const sameIds = (a: Id[], b: Id[]) => a.length === b.length && a.every((id) => b.includes(id))

/** Checks the form. `memberIds` sets who gets the leftover paise, so it must always be in the same order. */
export function readDraft(d: Draft, memberIds: Id[], original?: Expense): { fields: ExpenseFields } | { error: string } {
  const amount = parseMoney(d.amount)
  if (!amount) return { error: 'Enter an amount more than zero, like 850 or 850.50.' }
  const description = d.description.trim()
  if (!description) return { error: 'Write what this was for.' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return { error: 'Choose a date.' }

  let payers: Split = {}
  if (d.payMode === 'one') payers = { [d.payer]: amount }
  if (d.payMode === 'many') {
    const read = readAmounts(memberIds, d.paid)
    if (!read) return { error: 'Check the amounts under Paid by.' }
    if (sumSplit(read) !== amount) return { error: 'The amounts under Paid by must add up to the total.' }
    payers = read
  }

  const sharers = memberIds.filter((id) => d.sharers.includes(id))
  if (!sharers.length) return { error: 'Choose at least one person under Split between.' }
  let shares: Split
  if (d.splitMode === 'exact') {
    const read = readAmounts(sharers, d.exact)
    if (!read) return { error: 'Check the amounts under Split between.' }
    if (sumSplit(read) !== amount) return { error: 'The amounts under Split between must add up to the total.' }
    shares = read
  } else if (original?.split_mode === 'equal' && original.amount_paise === amount && sameIds(Object.keys(original.shares), sharers)) {
    shares = original.shares // Nothing about the split changed, so nobody's share may move, even by a paisa.
  } else shares = splitEqually(amount, sharers)

  return { fields: { description, category: d.category, amount_paise: amount, spent_on: d.date, from_pool: d.payMode === 'pool', payers, shares, split_mode: d.splitMode } }
}
