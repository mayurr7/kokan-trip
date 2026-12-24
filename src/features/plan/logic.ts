import { tripDays } from '../../lib/format'
import { APPROVALS_NEEDED, type Booking, type Id, type Place, type PlaceVote, type PlanItem, type Trip } from '../../lib/types'

const dayNo = (day: string) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000 }

export type Phase = 'before' | 'during' | 'after'
export function tripPhase(start: string, end: string, today: string): Phase {
  return today < start ? 'before' : today > end ? 'after' : 'during'
}
export function countdown(start: string, end: string, today: string): string {
  const phase = tripPhase(start, end, today)
  if (phase === 'after') return 'Trip finished'
  if (phase === 'during') return `Day ${dayNo(today) - dayNo(start) + 1} of ${dayNo(end) - dayNo(start) + 1}`
  const left = dayNo(start) - dayNo(today)
  return left === 1 ? '1 day to go' : `${left} days to go`
}

/** By day, then time, with untimed items at the end of their day. */
export const sortItems = (items: PlanItem[]) => [...items].sort((a, b) =>
  a.day.localeCompare(b.day) || (a.time || '99:99').localeCompare(b.time || '99:99') || a.created_at.localeCompare(b.created_at))

export interface PlanDay { day: string; inTrip: boolean; items: PlanItem[] }
/** Every trip day, plus any other day that has items (for example after the dates were changed). */
export function planDays(items: PlanItem[], trip: Pick<Trip, 'start_date' | 'end_date'>): PlanDay[] {
  const inside = new Set(tripDays(trip.start_date, trip.end_date))
  const sorted = sortItems(items)
  return [...new Set([...inside, ...sorted.map((i) => i.day)])].sort()
    .map((day) => ({ day, inTrip: inside.has(day), items: sorted.filter((i) => i.day === day) }))
}

export interface Approval { voters: Id[]; count: number; approved: boolean; mine: boolean }
export function approval(placeId: Id, votes: PlaceVote[], me: Id): Approval {
  const voters = [...new Set(votes.filter((v) => v.place_id === placeId).map((v) => v.member_id))]
  return { voters, count: voters.length, approved: voters.length >= APPROVALS_NEEDED, mine: voters.includes(me) }
}

/** A tel: link for the first phone number in the text, or null when there is no usable one. */
export function telHref(text: string | null | undefined): string | null {
  for (const [part] of (text ?? '').matchAll(/\+?\s*\d[\d\s().-]*/g)) {
    const plus = part.startsWith('+')
    const digits = (plus ? part.replace(/\(0\)/g, '') : part).replace(/\D/g, '')
    if (digits.length >= 3) return digits.length <= 15 ? `tel:${plus ? '+' : ''}${digits}` : null
  }
  return null
}

const COMMON = new Set(['the', 'beach', 'fort', 'temple', 'market', 'mandir', 'point', 'lighthouse', 'waterfall', 'hotel', 'village', 'and', 'of'])
const words = (name: string): string[] => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
export function similarNames(a: string, b: string): boolean {
  const x = words(a), y = words(b)
  if (!x.length || !y.length) return false
  const p = x.join(''), q = y.join('')
  if (p === q) return true
  const [few, many] = x.length <= y.length ? [x, y] : [y, x]
  if (few.some((w) => w.length > 2 && !COMMON.has(w)) && few.every((w) => many.includes(w))) return true
  const shortest = Math.min(p.length, q.length)
  return shortest >= 6 && distance(p, q) <= (shortest >= 10 ? 2 : 1)
}
export const findSimilar = (name: string, places: Place[], exceptId?: Id) => places.filter((p) => p.id !== exceptId && similarNames(name, p.name))

export const mapsSearch = (...parts: (string | null | undefined)[]) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.filter(Boolean).join(', '))}`

/** "13:05" or "13:05:00" -> "1:05 pm" */
export function timeLabel(time: string): string {
  const [h, m] = time.split(':')
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? 'am' : 'pm'}`
}
/** The next check-in, including one from earlier today. */
export const nextBooking = (bookings: Booking[], today: string) =>
  bookings.filter((b) => b.check_in && b.check_in.slice(0, 10) >= today).sort((a, b) => a.check_in!.localeCompare(b.check_in!))[0] ?? null

export type BudgetLevel = 'ok' | 'near' | 'over'
export const budgetLevel = (share: number, budget: number): BudgetLevel => (share > budget ? 'over' : share >= budget * 0.8 ? 'near' : 'ok')
