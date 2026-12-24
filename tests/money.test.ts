import { describe, expect, it } from 'vitest'
import { balances, poolTotals, settleUp, splitEqually, sumSplit } from '../src/lib/money'
import { money, moneyInput, parseMoney } from '../src/lib/format'
import { type Draft, draftFrom, guessCategory, newDraft, readDraft } from '../src/features/money/draft'
import type { Advance, Expense, Settlement, Split } from '../src/lib/types'

const ids = ['a', 'b', 'c', 'd', 'e', 'f']
let n = 0
const base = () => ({ id: String(++n), created_by: 'a', created_at: '2027-01-02T00:00:00Z' })
const expense = (p: Partial<Expense>): Expense => ({ ...base(), description: 'x', category: 'food', amount_paise: 0, spent_on: '2027-01-02', from_pool: false, payers: {}, shares: {}, split_mode: 'equal', bill_path: null, ...p })
const advance = (member_id: string, amount_paise: number): Advance => ({ ...base(), member_id, amount_paise, paid_on: '2027-01-01' })
const settlement = (from_member: string, to_member: string, amount_paise: number): Settlement => ({ ...base(), from_member, to_member, amount_paise })

let seed = 7
const rand = (max: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * max) }

describe('splitEqually', () => {
  it('gives leftover paise to the first people', () => {
    expect(splitEqually(100, ['a', 'b', 'c'])).toEqual({ a: 34, b: 33, c: 33 })
    expect(splitEqually(2, ['a', 'b', 'c'])).toEqual({ a: 1, b: 1, c: 0 })
    expect(splitEqually(100, [])).toEqual({})
  })
  it('always adds up', () => { for (let t = 0; t < 500; t++) for (let k = 1; k <= 6; k++) expect(sumSplit(splitEqually(t, ids.slice(0, k)))).toBe(t) })
})

describe('pool and balances', () => {
  it('counts pool money, including an overspent pool', () => {
    const e = [expense({ from_pool: true, amount_paise: 700, shares: { a: 700 } }), expense({ amount_paise: 50, payers: { a: 50 }, shares: { a: 50 } })]
    expect(poolTotals(e, [advance('a', 500), advance('b', 500)])).toEqual({ collected: 1000, spent: 700, left: 300 })
    expect(poolTotals(e, [advance('a', 500)]).left).toBe(-200)
  })
  it('puts unspent pool cash with the holder', () => {
    const b = balances({ memberIds: ['a', 'b'], expenses: [expense({ from_pool: true, amount_paise: 600, shares: { a: 300, b: 300 } })], advances: [advance('a', 500), advance('b', 500)], settlements: [], poolHolder: 'a' })
    expect(b).toEqual({ a: -200, b: 200 })
  })
  it('credits the holder for covering an overspent pool', () => {
    expect(balances({ memberIds: ['a', 'b'], expenses: [expense({ from_pool: true, amount_paise: 600, shares: { a: 300, b: 300 } })], advances: [], settlements: [], poolHolder: 'a' })).toEqual({ a: 300, b: -300 })
  })
  it('a full payment settles, and a partial one reduces the debt', () => {
    const input = { memberIds: ['a', 'b'], expenses: [expense({ amount_paise: 1000, payers: { a: 1000 }, shares: { a: 500, b: 500 } })], advances: [], poolHolder: null }
    expect(balances({ ...input, settlements: [settlement('b', 'a', 200)] })).toEqual({ a: 300, b: -300 })
    expect(balances({ ...input, settlements: [settlement('b', 'a', 500)] })).toEqual({ a: 0, b: 0 })
  })
  it('always adds up to zero with everything mixed', () => {
    for (let round = 0; round < 200; round++) {
      const expenses = Array.from({ length: 6 }, () => {
        const amount = 1 + rand(99999), pool = rand(3) === 0
        return expense({ amount_paise: amount, from_pool: pool, payers: pool ? {} : splitEqually(amount, ids.slice(rand(3), 3 + rand(3))), shares: splitEqually(amount, ids.slice(rand(3), 3 + rand(4))) })
      })
      const b = balances({ memberIds: ids, expenses, advances: [advance('b', rand(9999)), advance('c', rand(9999))], settlements: [settlement('d', 'e', rand(9999))], poolHolder: round % 2 ? 'c' : null })
      expect(sumSplit(b)).toBe(0)
      const after = { ...b }
      for (const p of settleUp(b)) { after[p.from] += p.amount; after[p.to] -= p.amount }
      expect(Object.values(after).every((x) => x === 0)).toBe(true)
    }
  })
})

/** Tries every way for the first debtor or creditor to clear their balance against someone on the other side. */
function fewest(list: number[]): number {
  const left = list.filter((x) => x !== 0)
  if (!left.length) return 0
  const [first, ...rest] = left
  let best = Infinity
  rest.forEach((x, i) => { if (Math.sign(x) !== Math.sign(first)) best = Math.min(best, 1 + fewest(rest.map((y, j) => (j === i ? y + first : y)))) })
  return best
}
describe('settleUp', () => {
  it('finds separate pairs that greedy matching would miss', () => {
    expect(settleUp({ a: 500, b: 400, c: 300, d: -400, e: -300, f: -500 })).toHaveLength(3)
    expect(settleUp({ a: 600, b: 400, c: -500, d: -500, e: 0 })).toHaveLength(3)
  })
  it('returns nothing when settled', () => expect(settleUp({ a: 0, b: 0 })).toEqual([]))
  it('uses the fewest payments, all positive', () => {
    for (let round = 0; round < 300; round++) {
      const list = Array.from({ length: 2 + rand(4) }, () => rand(13) - 6)
      list.push(-list.reduce((x, y) => x + y, 0))
      const b: Split = Object.fromEntries(list.map((x, i) => [ids[i], x])), out = settleUp(b)
      expect(out).toHaveLength(fewest(list))
      expect(out.every((p) => p.amount > 0 && p.from !== p.to)).toBe(true)
    }
  })
  it('clears balances for a large group too', () => {
    const b: Split = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`p${i}`, i - 7]))
    for (const p of settleUp(b)) { b[p.from] += p.amount; b[p.to] -= p.amount }
    expect(Object.values(b).every((x) => x === 0)).toBe(true)
  })
})

describe('parseMoney', () => {
  it.each([['850', 85000], ['₹1,234.5', 123450], ['0.01', 1], ['19.99', 1999], [' 12 ', 1200], ['0', 0], ['99999999.99', 9999999999]])('%s', (t, p) => expect(parseMoney(t)).toBe(p))
  it.each(['', 'abc', '-5', '1.234', '.5', '5.', '1.2.3', '1e3', '999999999', '+5'])('rejects "%s"', (t) => expect(parseMoney(t)).toBeNull())
  it('reads back what it writes', () => { for (const p of [1, 10, 99, 100, 12345, 123400]) expect(parseMoney(moneyInput(p))).toBe(p); expect(money(123450)).toBe('₹1,234.50') })
})

describe('expense form', () => {
  const trip = { start_date: '2027-01-02', end_date: '2027-01-07' }
  const filled = (p: Partial<Draft> = {}): Draft => ({ ...newDraft('b', ids, trip, '2027-01-03'), amount: '100', description: 'Chai', ...p })
  const fields = (d: Draft, original?: Expense) => { const r = readDraft(d, ids, original); if ('error' in r) throw new Error(r.error); return r.fields }
  it('starts on today during the trip, otherwise on the first day', () => {
    expect(newDraft('a', ids, trip, '2027-01-05').date).toBe('2027-01-05')
    expect(newDraft('a', ids, trip, '2026-12-24').date).toBe('2027-01-02')
  })
  it('splits in member order, whatever order people were ticked in', () => {
    const f = fields(filled({ sharers: ['c', 'b', 'a'] }))
    expect(f.shares).toEqual({ a: 3334, b: 3333, c: 3333 }); expect(f.payers).toEqual({ b: 10000 })
  })
  it('needs exact amounts to match to the paisa', () => {
    expect(readDraft(filled({ splitMode: 'exact', sharers: ['a', 'b'], exact: { a: '33.33', b: '66.66' } }), ids)).toHaveProperty('error')
    expect(fields(filled({ splitMode: 'exact', sharers: ['a', 'b'], exact: { a: '33.33', b: '66.67', c: '5' } })).shares).toEqual({ a: 3333, b: 6667 })
    expect(readDraft(filled({ payMode: 'many', paid: { a: '50' } }), ids)).toHaveProperty('error')
    expect(readDraft(filled({ sharers: [] }), ids)).toHaveProperty('error')
  })
  it('keeps saved splits when editing', () => {
    const exact = expense({ amount_paise: 10000, payers: { a: 4000, b: 6000 }, shares: { a: 1234, c: 8766 }, split_mode: 'exact' })
    expect(fields(draftFrom(exact, 'b'), exact)).toMatchObject({ payers: exact.payers, shares: exact.shares, split_mode: 'exact' })
    const equal = expense({ amount_paise: 100, from_pool: true, shares: { a: 33, b: 33, c: 34 } })
    expect(fields(draftFrom(equal, 'b'), equal)).toMatchObject({ from_pool: true, payers: {}, shares: equal.shares })
  })
})

it('guesses the category from the description', () => {
  expect(guessCategory('Petrol at Mahad')).toBe('petrol'); expect(guessCategory('Fish thali')).toBe('food'); expect(guessCategory('Ferry tickets')).toBe('ferry')
  expect(guessCategory('Homestay advance')).toBe('stay'); expect(guessCategory('Bride gift')).toBe('shopping'); expect(guessCategory('Misc')).toBeNull()
})
