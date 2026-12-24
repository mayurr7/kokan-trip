// Row shapes match the database columns exactly. All money is whole paise.
export type Id = string
/** member id -> paise */
export type Split = Record<Id, number>

export const CATEGORIES = ['petrol', 'toll', 'stay', 'food', 'ferry', 'activities', 'shopping', 'other'] as const
export type Category = (typeof CATEGORIES)[number]

export interface Member { id: Id; name: string; is_admin: boolean; joined: boolean }
export interface Trip {
  id: 1; name: string; start_date: string; end_date: string
  budget_paise: number | null; advance_paise: number | null
  drive_url: string | null
  /** The person physically holding the advance-pool cash. */
  pool_holder: Id | null
}
export interface Expense {
  id: Id; description: string; category: Category; amount_paise: number
  spent_on: string // YYYY-MM-DD
  from_pool: boolean
  payers: Split // {} when from_pool, otherwise sums to amount_paise
  shares: Split // sums to amount_paise
  split_mode: 'equal' | 'exact'
  bill_path: string | null
  created_by: Id; created_at: string
}
export interface Advance { id: Id; member_id: Id; amount_paise: number; paid_on: string; created_by: Id; created_at: string }
export interface Settlement { id: Id; from_member: Id; to_member: Id; amount_paise: number; created_by: Id; created_at: string }
export interface Photo {
  id: Id; path: string; thumb_path: string; taken_on: string; place_id: Id | null
  size_bytes: number; created_by: Id; created_at: string
}
export interface Video { id: Id; title: string; url: string; taken_on: string; place_id: Id | null; created_by: Id; created_at: string }
export interface Place {
  id: Id; name: string; maps_url: string | null; note: string | null; preferred_day: string | null
  created_by: Id; created_at: string
}
export interface PlaceVote { place_id: Id; member_id: Id }
export interface PlanItem {
  id: Id; day: string; time: string | null /* HH:MM */; title: string; place_id: Id | null
  notes: string | null; maps_url: string | null; created_by: Id; created_at: string
}
export interface Booking {
  id: Id; name: string; address: string | null; phone: string | null
  check_in: string | null /* local YYYY-MM-DDTHH:MM */; total_paise: number; advance_paise: number
  notes: string | null; created_by: Id; created_at: string
}
export interface Tables {
  members: Member; expenses: Expense; advances: Advance; settlements: Settlement; photos: Photo
  videos: Video; places: Place; plan_items: PlanItem; bookings: Booking
}
export type TableName = keyof Tables
export const TABLES: TableName[] = ['members', 'expenses', 'advances', 'settlements', 'photos', 'videos', 'places', 'plan_items', 'bookings']
export type Snapshot = { [K in TableName]: Tables[K][] } & { trip: Trip; place_votes: PlaceVote[] }
/** A place needs this many OKs (the suggester counts as one). */
export const APPROVALS_NEEDED = 3
/** Uploads stop here, safely below Supabase's free 1 GB. */
export const STORAGE_LIMIT_BYTES = 900 * 1024 * 1024
