import { expect, it } from 'vitest'
import { csvCell, toCsv, tripCsv } from '../src/lib/csv'

it('writes paise as rupees with 2 decimals', () => { expect(csvCell(123450)).toBe('1234.50'); expect(csvCell(5)).toBe('0.05'); expect(csvCell(-2500)).toBe('-25.00') })
it('quotes commas, quotes and new lines', () => {
  expect(csvCell('Fish, rice')).toBe('"Fish, rice"'); expect(csvCell('a "big" one')).toBe('"a ""big"" one"')
  expect(csvCell('two\nlines')).toBe('"two\nlines"'); expect(csvCell('plain')).toBe('plain')
})
it.each(['=1+1', '+91 98', '-5', '@SUM(A1)', '  =1+1', '\t=1', '\r=1', '＝1'])('stops %j from running as a formula', (t) => expect(csvCell(t).replace(/^"/, '')[0]).toBe("'"))
it('starts with a BOM and ends lines with CRLF', () => expect(toCsv([['a', 100], ['ब']])).toBe('\uFEFFa,1.00\r\nब\r\n'))
it('exports expenses, advances, payments and balances', () => {
  const base = { created_by: 'a', created_at: '2027-01-02T10:00:00Z' }
  const lines = tripCsv({
    members: [{ id: 'a', name: 'Asha' }, { id: 'b', name: '=Bad' }], poolHolder: 'a', isPending: () => true,
    expenses: [{ ...base, id: '1', description: '=HYPERLINK("x")', category: 'food', amount_paise: 1001, spent_on: '2027-01-02', from_pool: false, payers: { a: 1001 }, shares: { a: 501, b: 500 }, split_mode: 'equal', bill_path: null }],
    advances: [{ ...base, id: '2', member_id: 'b', amount_paise: 300, paid_on: '2027-01-01' }],
    settlements: [{ ...base, id: '3', from_member: 'b', to_member: 'a', amount_paise: 100 }],
  }).split('\r\n')
  expect(lines[1]).toBe("Date,Description,Category,Amount,Paid from,Split,Asha paid,'=Bad paid,Asha share,'=Bad share,Added by,Status")
  expect(lines[2]).toBe(`2027-01-02,"'=HYPERLINK(""x"")",food,10.01,Members,equal,10.01,0.00,5.01,5.00,Asha,Waiting to sync`)
  expect(lines).toContain("2027-01-01,'=Bad,3.00")
  expect(lines).toContain("2027-01-02 10:00,'=Bad,Asha,1.00")
  expect(lines.slice(-3)).toEqual(['Asha,1.00', "'=Bad,-1.00", ''])
})
