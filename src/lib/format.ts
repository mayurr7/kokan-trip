const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 })
const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
/** 123450 -> ₹1,234.50; whole rupees drop the decimals. */
export const money = (paise: number) => (paise % 100 === 0 ? inr0 : inr).format(paise / 100)

/** "1,234.5" -> 123450. Null for anything that is not a non-negative amount with at most 2 decimals. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[₹\s]/g, '')
  // Commas only between thousands or lakhs. "1,50" may mean 1.50, so it must not become 150.
  if (clean.includes(',') && !/^\d{1,3}(,\d{2,3})*,\d{3}(\.|$)/.test(clean)) return null
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(clean.replace(/,/g, ''))
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null
}
export const moneyInput = (paise: number) => (paise % 100 ? (paise / 100).toFixed(2) : String(paise / 100))

const pad = (n: number) => String(n).padStart(2, '0')
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const asLocal = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d) }
/** "Sat, 2 Jan" */
export const dayLabel = (day: string) => asLocal(day).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
export function tripDays(start: string, end: string): string[] {
  const out: string[] = []
  for (const d = asLocal(start); localDate(d) <= end && out.length < 60; d.setDate(d.getDate() + 1)) out.push(localDate(d))
  return out
}
/** Returns the URL only when it is a real https link. */
export function safeUrl(url: string | null | undefined): string | null {
  try { const u = new URL((url ?? '').trim()); return u.protocol === 'https:' ? u.href : null } catch { return null }
}
