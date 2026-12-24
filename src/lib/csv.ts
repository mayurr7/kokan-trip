import type { Advance, Expense, Id, Member, Settlement } from './types'
import { balances } from './money'

/** Text, or a whole number of paise that is written as rupees. */
export type Cell = string | number
export function csvCell(cell: Cell): string {
  if (typeof cell === 'number') return (cell / 100).toFixed(2)
  // A spreadsheet would run text such as "=1+1" as a formula. A leading quote keeps it as text.
  const text = /^\s*[=+\-@＝＋－＠]/.test(cell) || /^[\t\r\n]/.test(cell) ? `'${cell}` : cell
  return /[",;\r\n\t]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text
}
export const toCsv = (rows: Cell[][]) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'

export function tripCsv({ members, expenses, advances, settlements, poolHolder, isPending = () => false }: {
  members: Pick<Member, 'id' | 'name'>[]; expenses: Expense[]; advances: Advance[]; settlements: Settlement[]
  poolHolder: Id | null; isPending?: (id: Id) => boolean
}): string {
  const names = new Map(members.map((m) => [m.id, m.name])), name = (id: Id) => names.get(id) ?? 'Someone'
  const net = balances({ memberIds: members.map((m) => m.id), expenses, advances, settlements, poolHolder })
  const byDay = [...expenses].sort((a, b) => a.spent_on.localeCompare(b.spent_on) || a.created_at.localeCompare(b.created_at))
  return toCsv([
    ['EXPENSES (rupees)'],
    ['Date', 'Description', 'Category', 'Amount', 'Paid from', 'Split', ...members.map((m) => `${m.name} paid`), ...members.map((m) => `${m.name} share`), 'Added by', 'Status'],
    ...byDay.map((e): Cell[] => [e.spent_on, e.description, e.category, e.amount_paise, e.from_pool ? 'Advance pool' : 'Members', e.split_mode,
      ...members.map((m) => e.payers[m.id] ?? 0), ...members.map((m) => e.shares[m.id] ?? 0), name(e.created_by), isPending(e.id) ? 'Waiting to sync' : 'Saved']),
    [], ['ADVANCES PAID INTO THE POOL (rupees)'], ['Date', 'Member', 'Amount'],
    ...[...advances].sort((a, b) => a.paid_on.localeCompare(b.paid_on)).map((a): Cell[] => [a.paid_on, name(a.member_id), a.amount_paise]),
    [], ['PAYMENTS BETWEEN MEMBERS (rupees)'], ['Recorded at (UTC)', 'From', 'To', 'Amount'],
    ...[...settlements].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((s): Cell[] => [s.created_at.slice(0, 16).replace('T', ' '), name(s.from_member), name(s.to_member), s.amount_paise]),
    [], ['BALANCES (rupees, minus means owes)'], ['Member', 'Balance'],
    ...Object.entries(net).map(([id, n]): Cell[] => [name(id), n]),
  ])
}

export function downloadCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
