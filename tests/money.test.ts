import { describe, expect, it } from 'vitest'
import { balances, pairDebts, poolTotals, splitEqually, sumSplit } from '../src/lib/money'
import { money, moneyInput, parseMoney } from '../src/lib/format'
import { type Draft, draftFrom, guessCategory, newDraft, readDraft } from '../src/features/money/draft'
import type { Advance, Expense, Settlement } from '../src/lib/types'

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
      const input = { memberIds: ids, expenses, advances: [advance('b', rand(9999)), advance('c', rand(9999))], settlements: [settlement('d', 'e', rand(9999))], poolHolder: round % 2 ? 'c' : null }
      const b = balances(input)
      expect(sumSplit(b)).toBe(0)
      const after = { ...b }
      for (const p of pairDebts(input)) { after[p.from] += p.amount; after[p.to] -= p.amount }
      expect(Object.values(after).every((x) => x === 0)).toBe(true)
    }
  })
})

describe('pairDebts', () => {
  const pairs = (p: Partial<Parameters<typeof pairDebts>[0]>) => pairDebts({ memberIds: ids, expenses: [], advances: [], settlements: [], poolHolder: 'a', ...p })
  const aPaid = expense({ amount_paise: 300, payers: { a: 300 }, shares: { a: 100, b: 100, c: 100 } })
  const bPaid = expense({ amount_paise: 200, payers: { b: 200 }, shares: { b: 100, c: 100 } })
  it('never moves a debt to a third person', () => {
    expect(pairs({ expenses: [aPaid, bPaid] })).toEqual([{ from: 'b', to: 'a', amount: 100 }, { from: 'c', to: 'a', amount: 100 }, { from: 'c', to: 'b', amount: 100 }])
  })
  it('sets off what two people owe each other', () => {
    expect(pairs({ expenses: [aPaid, expense({ amount_paise: 60, payers: { b: 60 }, shares: { a: 60 } })] })).toContainEqual({ from: 'b', to: 'a', amount: 40 })
  })
  it('A pays 100 for B, then B pays 50 for A: B owes A 50, and nothing after paying it', () => {
    const expenses = [expense({ amount_paise: 10000, payers: { a: 10000 }, shares: { b: 10000 } }), expense({ amount_paise: 5000, payers: { b: 5000 }, shares: { a: 5000 } })]
    expect(pairs({ expenses })).toEqual([{ from: 'b', to: 'a', amount: 5000 }])
    expect(pairs({ expenses, settlements: [settlement('b', 'a', 5000)] })).toEqual([])
  })
  it('a payment changes only that pair', () => {
    expect(pairs({ expenses: [aPaid], settlements: [settlement('b', 'a', 100)] })).toEqual([{ from: 'c', to: 'a', amount: 100 }])
  })
  it('keeps pool money between each member and the holder', () => {
    const pool = expense({ from_pool: true, amount_paise: 600, shares: { a: 300, b: 300 } })
    expect(pairs({ expenses: [pool], advances: [advance('a', 500), advance('b', 500)] })).toEqual([{ from: 'a', to: 'b', amount: 200 }])
  })
  it('shares out an expense that several people paid', () => {
    expect(pairs({ expenses: [expense({ amount_paise: 300, payers: { a: 200, b: 100 }, shares: { a: 100, b: 100, c: 100 } })] })).toEqual([{ from: 'c', to: 'a', amount: 100 }])
  })
})

it('pair debts always add up to each balance, whatever the mix', () => {
  const some = () => { const s = ids.filter(() => rand(2)); return s.length ? s : [ids[rand(6)]] }
  const flip = (s: Record<string, number>) => Object.fromEntries(Object.entries(s).reverse())
  for (let round = 0; round < 1000; round++) {
    const expenses = Array.from({ length: rand(12) }, () => {
      const amount = 1 + rand(round % 2 ? 9 : 1_000_000_000), pool = rand(3) === 0
      return expense({ amount_paise: amount, from_pool: pool, payers: pool ? {} : splitEqually(amount, some()), shares: splitEqually(amount, some()) })
    })
    const advances = Array.from({ length: rand(5) }, () => advance(ids[rand(6)], 1 + rand(500000)))
    const settlements = Array.from({ length: rand(5) }, () => { const i = rand(6); return settlement(ids[i], ids[(i + 1 + rand(5)) % 6], 1 + rand(500000)) })
    const input = { memberIds: ids, expenses, advances, settlements, poolHolder: rand(4) ? ids[rand(6)] : null }
    const pairs = pairDebts(input), sum = Object.fromEntries(ids.map((id) => [id, 0]))
    for (const p of pairs) { sum[p.from] -= p.amount; sum[p.to] += p.amount }
    expect(sum).toEqual(balances(input))
    expect(pairs.every((p) => p.amount > 0 && Number.isSafeInteger(p.amount) && p.from !== p.to)).toBe(true)
    expect(new Set(pairs.map((p) => [p.from, p.to].sort().join())).size).toBe(pairs.length)
    // The database may return people in another order. Nobody's amount may depend on that.
    expect(pairDebts({ ...input, expenses: expenses.map((e) => ({ ...e, payers: flip(e.payers), shares: flip(e.shares) })) })).toEqual(expect.arrayContaining(pairs))
    // Paying everything clears everyone.
    expect(pairDebts({ ...input, settlements: [...settlements, ...pairs.map((p) => settlement(p.from, p.to, p.amount))] })).toEqual([])
  }
})

describe('parseMoney', () => {
  it.each([['850', 85000], ['₹1,234.5', 123450], ['1,00,000', 10000000], ['12,34,567.89', 123456789], ['100,000', 10000000], ['0.01', 1], ['19.99', 1999], [' 12 ', 1200], ['0', 0], ['99999999.99', 9999999999]])('%s', (t, p) => expect(parseMoney(t)).toBe(p))
  it.each(['', 'abc', '-5', '1.234', '.5', '5.', '1.2.3', '1e3', '999999999', '+5', '1,50', '12,5', '1,2345', ',500', '500,', '1.50,000'])('rejects "%s"', (t) => expect(parseMoney(t)).toBeNull())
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
