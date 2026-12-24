import type { Advance, Expense, Id, Settlement, Split } from './types'

/** Splits paise equally. Leftover paise go one each to the first ids, so it always adds up. */
export function splitEqually(total: number, ids: Id[]): Split {
  if (!ids.length) return {}
  const each = Math.floor(total / ids.length), extra = total - each * ids.length
  return Object.fromEntries(ids.map((id, i) => [id, each + (i < extra ? 1 : 0)]))
}
export const sumSplit = (s: Split) => Object.values(s).reduce((a, b) => a + b, 0)

export interface Pool { collected: number; spent: number; left: number }
export function poolTotals(expenses: Expense[], advances: Advance[]): Pool {
  const collected = advances.reduce((n, a) => n + a.amount_paise, 0)
  const spent = expenses.reduce((n, e) => n + (e.from_pool ? e.amount_paise : 0), 0)
  return { collected, spent, left: collected - spent }
}

export interface MoneyInput { memberIds: Id[]; expenses: Expense[]; advances: Advance[]; settlements: Settlement[]; poolHolder: Id | null }
/**
 * Positive: this person should receive money. Negative: they owe. Always adds up to zero.
 * The pool holder has the unspent advance cash in hand, so it counts against them
 * (or for them, if they covered an overspent pool).
 */
export function balances({ memberIds, expenses, advances, settlements, poolHolder }: MoneyInput): Split {
  const b: Split = Object.fromEntries(memberIds.map((id) => [id, 0]))
  const add = (id: Id, n: number) => { b[id] = (b[id] ?? 0) + n }
  for (const e of expenses) {
    for (const [id, n] of Object.entries(e.payers)) add(id, n)
    for (const [id, n] of Object.entries(e.shares)) add(id, -n)
  }
  for (const a of advances) add(a.member_id, a.amount_paise)
  for (const s of settlements) { add(s.from_member, s.amount_paise); add(s.to_member, -s.amount_paise) }
  const holder = poolHolder ?? memberIds[0]
  if (holder) add(holder, -poolTotals(expenses, advances).left)
  return b
}

export interface Payment { from: Id; to: Id; amount: number }
/** Fewest payments that clear every balance (exact up to 12 people, near-best beyond that). */
export function settleUp(b: Split): Payment[] {
  const people = Object.entries(b).filter(([, n]) => n !== 0)
  const greedy = (group: [Id, number][]): Payment[] => {
    const owe = group.filter(([, n]) => n < 0).map(([id, n]) => ({ id, n: -n })).sort((x, y) => y.n - x.n)
    const due = group.filter(([, n]) => n > 0).map(([id, n]) => ({ id, n })).sort((x, y) => y.n - x.n)
    const out: Payment[] = []
    for (let i = 0, j = 0; i < owe.length && j < due.length;) {
      const amount = Math.min(owe[i].n, due[j].n)
      out.push({ from: owe[i].id, to: due[j].id, amount })
      owe[i].n -= amount; due[j].n -= amount
      if (!owe[i].n) i++
      if (!due[j].n) j++
    }
    return out
  }
  if (people.length > 12) return greedy(people)
  // Each group that adds up to zero saves one payment, so find the most such groups.
  const size = 1 << people.length, sum = new Array<number>(size).fill(0), best = new Array<number>(size).fill(0), from = new Array<number>(size).fill(0)
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask)
    sum[mask] = sum[mask & (mask - 1)] + people[low][1]
    best[mask] = -1
    for (let i = 0; i < people.length; i++) if (mask & (1 << i)) {
      const prev = mask ^ (1 << i), n = best[prev] + (sum[mask] === 0 ? 1 : 0)
      if (n > best[mask]) { best[mask] = n; from[mask] = prev }
    }
  }
  const out: Payment[] = []
  let group: [Id, number][] = []
  for (let mask = size - 1; mask; mask = from[mask]) {
    if (sum[mask] === 0 && group.length) { out.push(...greedy(group)); group = [] }
    group.push(people[31 - Math.clz32(mask ^ from[mask])])
  }
  return [...out, ...greedy(group)]
}
