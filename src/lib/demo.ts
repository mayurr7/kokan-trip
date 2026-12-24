import { type Backend, BackendError } from './backend'
import { APPROVALS_NEEDED, type Id, type Settlement, type Snapshot, type TableName } from './types'

// Development only: a fake server in this browser's localStorage. Code KOKAN, any PIN.
const KEY = 'kokan-demo'
const names = ['Mayur', 'Pranita', 'Rutuja', 'Anjali', 'Rupesh', 'Sonu']
const mid = (i: number) => `00000000-0000-4000-8000-00000000000${i + 1}`
const rid = (i: number) => `10000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`
const now = '2026-12-24T10:00:00Z'
interface Db { me: Id | null; pins: Record<Id, string>; data: Snapshot }

function seed(): Db {
  const m = names.map((_, i) => mid(i))
  const base = (i: number, by = 0) => ({ id: rid(i), created_by: m[by], created_at: now })
  const all = (p: number) => Object.fromEntries(m.map((id) => [id, p]))
  return {
    me: null, pins: {},
    data: {
      trip: { id: 1, name: 'Kokan Trip', start_date: '2027-01-02', end_date: '2027-01-07', budget_paise: 1500000, advance_paise: 300000, drive_url: null, pool_holder: m[0] },
      members: names.map((name, i) => ({ id: m[i], name, is_admin: i === 0, joined: false })),
      expenses: [
        { ...base(1), description: 'Petrol, Pune to Dapoli', category: 'petrol', amount_paise: 360000, spent_on: '2027-01-02', from_pool: false, payers: { [m[4]]: 360000 }, shares: all(60000), split_mode: 'equal', bill_path: null, created_by: m[4] },
        { ...base(2, 1), description: 'Fish thali lunch', category: 'food', amount_paise: 180000, spent_on: '2027-01-02', from_pool: false, payers: { [m[1]]: 180000 }, shares: { [m[0]]: 60000, [m[1]]: 60000, [m[5]]: 60000 }, split_mode: 'equal', bill_path: null },
        { ...base(3), description: 'Homestay advance', category: 'stay', amount_paise: 600000, spent_on: '2027-01-02', from_pool: true, payers: {}, shares: all(100000), split_mode: 'equal', bill_path: null },
      ],
      advances: [0, 1, 2, 4].map((i) => ({ ...base(10 + i, i), member_id: m[i], amount_paise: 300000, paid_on: '2026-12-26' })),
      settlements: [], photos: [], videos: [],
      places: [
        { ...base(20, 1), name: 'Ganpatipule Beach', maps_url: 'https://maps.google.com/?q=Ganpatipule', note: 'Temple first, then beach', preferred_day: '2027-01-04' },
        { ...base(21, 4), name: 'Harnai fish market', maps_url: null, note: 'Best in the evening', preferred_day: null },
      ],
      place_votes: [{ place_id: rid(20), member_id: m[1] }, { place_id: rid(20), member_id: m[2] }, { place_id: rid(20), member_id: m[5] }, { place_id: rid(21), member_id: m[4] }],
      plan_items: [{ ...base(30), day: '2027-01-04', time: '09:30', title: 'Ganpatipule temple and beach', place_id: rid(20), notes: 'Leave early', maps_url: null }],
      bookings: [{ ...base(40), name: 'Sample homestay', address: 'Near the beach, Dapoli', phone: '555 0100', check_in: '2027-01-02T13:00', total_paise: 1200000, advance_paise: 600000, notes: 'Sample booking' }],
    },
  }
}

export function demoBackend(): Backend {
  const read = (): Db => { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : seed() }
  const listeners = new Set<() => void>()
  const files = new Map<string, Blob>(), urls = new Map<string, string>()
  const write = (db: Db) => { localStorage.setItem(KEY, JSON.stringify(db)); listeners.forEach((f) => f()) }
  const online = () => { if (!navigator.onLine) throw new BackendError('network', 'No network') }
  const change = async (fn: (db: Db) => void) => { online(); const db = read(); if (!db.me) throw new BackendError('auth', 'Please join again.'); fn(db); write(db) }
  const isAdmin = (db: Db) => db.data.members.some((m) => m.id === db.me && m.is_admin)
  const rows = (db: Db, t: TableName) => db.data[t] as unknown as Record<string, unknown>[]
  const own = (db: Db, r: Record<string, unknown>) => { if (r.created_by !== db.me && !isAdmin(db)) throw new BackendError('rejected', 'Only the person who added this, or the admin, can change it.') }
  const checkPlan = (db: Db, r: Record<string, unknown>) => {
    if (r.place_id && db.data.place_votes.filter((v) => v.place_id === r.place_id).length < APPROVALS_NEEDED) throw new BackendError('rejected', 'This place is not approved yet.')
  }
  const checkCode = (code: string) => { online(); if (code.trim().toUpperCase() !== 'KOKAN') throw new BackendError('rejected', 'That trip code is not correct.') }
  return {
    demo: true,
    session: async () => read().me,
    listMembers: async (code) => { checkCode(code); return read().data.members },
    join: async (code, id, pin) => {
      checkCode(code); const db = read()
      if (db.pins[id] && db.pins[id] !== pin) return { ok: false, message: 'Wrong PIN.' }
      db.pins[id] = pin; db.me = id
      db.data.members = db.data.members.map((m) => (m.id === id ? { ...m, joined: true } : m))
      write(db); return { ok: true, member_id: id }
    },
    leave: async () => { const db = read(); db.me = null; write(db) },
    loadAll: async () => { online(); return read().data },
    insert: (t, row) => change((db) => {
      if (rows(db, t).some((r) => r.id === row.id)) return
      if (t === 'plan_items') checkPlan(db, row as never)
      if (t === 'settlements' && (row as Settlement).to_member !== db.me) throw new BackendError('rejected', 'Only the person who received the money can record it.')
      rows(db, t).push(row as never)
      if (t === 'places') db.data.place_votes.push({ place_id: row.id, member_id: db.me! })
    }),
    update: (t, id, patch) => change((db) => {
      const r = rows(db, t).find((x) => x.id === id)
      if (!r) throw new BackendError('rejected', 'This entry was already deleted.')
      own(db, r); if (t === 'plan_items' && (patch as { place_id?: string }).place_id) checkPlan(db, patch as never)
      Object.assign(r, patch)
    }),
    remove: (t, id) => change((db) => {
      const list = rows(db, t), i = list.findIndex((x) => x.id === id)
      if (i < 0) return
      own(db, list[i]); list.splice(i, 1)
      if (t === 'places') {
        db.data.place_votes = db.data.place_votes.filter((v) => v.place_id !== id)
        for (const x of ['photos', 'videos', 'plan_items'] as const) for (const r of db.data[x]) if (r.place_id === id) r.place_id = null
      }
    }),
    updateTrip: (patch) => change((db) => { if (!isAdmin(db)) throw new BackendError('rejected', 'Only the admin can change this.'); Object.assign(db.data.trip, patch) }),
    setVote: (place, on) => change((db) => {
      db.data.place_votes = db.data.place_votes.filter((v) => !(v.place_id === place && v.member_id === db.me))
      if (on) db.data.place_votes.push({ place_id: place, member_id: db.me! })
    }),
    resetPin: (id) => change((db) => { delete db.pins[id]; db.data.members.find((m) => m.id === id)!.joined = false }),
    uploadFile: async (path, file) => { online(); files.set(path, file) },
    removeFiles: async (paths) => { online(); paths.forEach((p) => files.delete(p)) },
    fileUrls: async (paths) => Object.fromEntries(paths.filter((p) => files.has(p)).map((p) => {
      if (!urls.has(p)) urls.set(p, URL.createObjectURL(files.get(p)!))
      return [p, urls.get(p)!]
    })),
    storageUsed: async () => [...files.values()].reduce((n, f) => n + f.size, 0),
    subscribe: (f) => { listeners.add(f); return () => { listeners.delete(f) } },
  }
}
