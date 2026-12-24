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
/** Clears one expense: whoever paid less than their share owes whoever paid more. */
function clearExpense(b: Split): Payment[] {
  // Ties go by id, so every phone matches the same people.
  const side = (sign: number) => Object.entries(b).map(([id, n]) => ({ id, n: n * sign })).filter((x) => x.n > 0).sort((x, y) => y.n - x.n || (x.id < y.id ? -1 : 1))
  const owe = side(-1), due = side(1), out: Payment[] = []
  for (let i = 0, j = 0; i < owe.length && j < due.length;) {
    const amount = Math.min(owe[i].n, due[j].n)
    out.push({ from: owe[i].id, to: due[j].id, amount })
    owe[i].n -= amount; due[j].n -= amount
    if (!owe[i].n) i++
    if (!due[j].n) j++
  }
  return out
}

/**
 * What each pair of people owe each other. A debt is never moved to a third person.
 * Pool money is between each member and the holder. One person's pairs add up to their balance.
 */
export function pairDebts({ memberIds, expenses, advances, settlements, poolHolder }: MoneyInput): Payment[] {
  const pairs = new Map<string, Payment>()
  const owes = (from: Id, to: Id, n: number) => {
    if (from === to) return
    const [a, b] = from < to ? [from, to] : [to, from], key = `${a}|${b}`, pair = pairs.get(key) ?? { from: a, to: b, amount: 0 }
    pair.amount += from === a ? n : -n
    pairs.set(key, pair)
  }
  const holder = poolHolder ?? memberIds[0]
  for (const e of expenses) {
    const net: Split = e.from_pool ? { [holder]: e.amount_paise } : { ...e.payers }
    for (const [id, n] of Object.entries(e.shares)) net[id] = (net[id] ?? 0) - n
    for (const p of clearExpense(net)) owes(p.from, p.to, p.amount)
  }
  for (const a of advances) owes(holder, a.member_id, a.amount_paise)
  for (const s of settlements) owes(s.to_member, s.from_member, s.amount_paise)
  return [...pairs.values()].filter((p) => p.amount).map((p) => (p.amount > 0 ? p : { from: p.to, to: p.from, amount: -p.amount }))
}
