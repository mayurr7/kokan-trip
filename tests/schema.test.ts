import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Snapshot } from '../src/lib/types'

const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8')
const CODE = 'Kokan Test 2027' // Only for this test database.
const names = ['Mayur', 'Pranita', 'Rutuja', 'Anjali', 'Rupesh', 'Sonu'] as const
type Name = (typeof names)[number]
type Row = Record<string, any>
const id = {} as Record<Name, string>, uid = {} as Record<Name, string>
let db: PGlite

/** Runs as the app does: the authenticated role, one transaction per request. */
async function as(user: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('test.uid', $1, true)`, [user ?? ''])
    await tx.exec(`set local role ${role}`)
    return (await tx.query<Row>(sql, params)).rows
  })
}
const by = (n: Name, sql: string, params: unknown[] = []) => as(uid[n], sql, params)
const newUser = async () => { const u = randomUUID(); await db.query('insert into auth.users values ($1)', [u]); return u }
const list = async (u: string | null, code: string) => (await as(u, 'select public.list_members($1) r', [code]))[0].r
const join = async (u: string | null, member: string, pin: string, code = CODE) => (await as(u, 'select public.join_trip($1, $2, $3) r', [code, member, pin]))[0].r
const add = (n: Name, table: string, row: Row) => {
  const all: Row = { id: randomUUID(), created_by: id[n], ...row }, keys = Object.keys(all)
  return by(n, `insert into public.${table} (${keys.map((k) => `"${k}"`)}) values (${keys.map((_, i) => `$${i + 1}`)}) returning *`, Object.values(all)).then((r) => r[0])
}
const expense = (over: Row = {}) => ({ description: 'Lunch', category: 'food', amount_paise: 100, spent_on: '2027-01-02', from_pool: false, payers: { [id.Mayur]: 100 }, shares: { [id.Mayur]: 50, [id.Pranita]: 50 }, split_mode: 'equal', ...over })
const vote = (n: Name, place: string, member = id[n]) => by(n, 'insert into public.place_votes values ($1, $2) on conflict (place_id, member_id) do nothing', [place, member])

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } })
  // Stand-ins for what Supabase provides. No default grants, as when
  // "Grant API access to new tables automatically" is off.
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    revoke all on schema public from public;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, metadata jsonb, unique (bucket_id, name));
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    grant usage on schema auth, storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;`)
  await db.exec(schema)
  for (const r of (await db.query<Row>('select id, name from public.members')).rows) id[r.name as Name] = r.id
  for (const n of names) uid[n] = await newUser()
})

describe('joining', () => {
  it('is closed until the owner sets a code', async () => {
    expect((await list(uid.Mayur, CODE)).status).toBe('not_ready')
    await expect(db.query(`select private.set_trip_code('short 1')`)).rejects.toThrow('8 to 72')
    await db.query('select private.set_trip_code($1)', [CODE])
  })
  it('shows an outsider nothing', async () => {
    const out = await newUser()
    for (const t of ['trip', 'members', 'expenses', 'advances', 'settlements', 'photos', 'videos', 'places', 'place_votes', 'plan_items', 'bookings']) {
      expect(await as(out, `select * from public.${t}`)).toEqual([])
      await expect(as(null, `select * from public.${t}`, [], 'anon')).rejects.toThrow('permission denied')
    }
    expect((await as(out, 'select public.load_trip() r'))[0].r).toBeNull()
    await expect(as(out, 'select public.storage_used()')).rejects.toThrow('join again')
    await expect(as(null, 'select public.list_members($1)', [CODE], 'anon')).rejects.toThrow('permission denied')
    expect((await list(null, CODE)).status).toBe('auth')
    expect((await list(randomUUID(), CODE)).status).toBe('auth')
  })
  it('checks the code, ignoring case and spaces, and counts wrong tries', async () => {
    const guesser = await newUser()
    expect((await list(guesser, ' kokantest2027 ')).members.map((m: Row) => m.name)).toEqual(['Mayur', 'Anjali', 'Pranita', 'Rupesh', 'Rutuja', 'Sonu'])
    for (let i = 0; i < 5; i++) expect((await list(guesser, 'wrong')).status).toBe('wrong_code')
    expect((await list(guesser, CODE)).status).toBe('throttled')
    expect((await join(guesser, id.Mayur, '1234')).status).toBe('throttled')
    expect((await list(uid.Mayur, CODE)).status).toBe('ok')
    await db.exec(`update private.code_failures set at = now() - interval '11 minutes'`)
    expect((await list(guesser, CODE)).status).toBe('ok')
  })
  it('limits wrong codes from everyone together', async () => {
    await db.exec('insert into private.code_failures (user_id) select gen_random_uuid() from generate_series(1, 100)')
    expect((await list(uid.Mayur, CODE)).status).toBe('throttled')
    await db.exec('delete from private.code_failures')
  })
  it('cannot be used in a read-only request, where wrong tries would not be counted', async () => {
    await expect(db.transaction(async (tx) => {
      await tx.query(`select set_config('test.uid', $1, true)`, [uid.Sonu])
      await tx.exec('set local role authenticated; set transaction read only')
      await tx.query('select public.list_members($1)', [CODE])
    })).rejects.toThrow('read-only')
  })
  it('lets the first person set the PIN, then requires it, and locks after 5 wrong tries', async () => {
    expect((await join(uid.Mayur, id.Mayur, '12a4')).status).toBe('bad_pin')
    expect((await join(uid.Mayur, randomUUID(), '1234')).status).toBe('no_member')
    expect((await join(uid.Mayur, id.Mayur, '1234', 'wrong')).status).toBe('wrong_code')
    for (const n of names) expect(await join(uid[n], id[n], '1234')).toEqual({ status: 'ok', member_id: id[n] })
    const second = await newUser()
    for (const left of [4, 3, 2, 1]) expect(await join(second, id.Sonu, '9999')).toEqual({ status: 'wrong_pin', left })
    expect((await join(second, id.Sonu, '9999')).status).toBe('locked')
    expect((await join(second, id.Sonu, '1234')).status).toBe('locked')
    expect(await as(second, 'select * from public.members')).toEqual([])
    expect(await by('Sonu', 'select * from public.members')).toHaveLength(6)
    await db.exec(`update private.member_secrets set locked_until = now() - interval '1 second' where locked_until is not null`)
    expect((await join(second, id.Sonu, '1234')).status).toBe('ok')
    await as(second, 'select public.leave_trip()')
    expect(await as(second, 'select * from public.members')).toEqual([])
  })
  it('keeps private things private', async () => {
    for (const sql of ['select * from private.config', 'select * from private.sessions', 'select * from private.member_secrets', `select private.set_trip_code('abcdefgh1')`, `select private.set_pin('Mayur', '0000')`, 'select private.my_member()'])
      await expect(by('Mayur', sql)).rejects.toThrow('permission denied')
    const { rows } = await db.query<Row>(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute') order by 1`)
    expect(rows.map((r) => r.proname)).toEqual(['is_admin', 'media_has_room', 'my_member'])
  })
})

describe('trip data', () => {
  it('loads in the formats the app expects', async () => {
    await add('Rupesh', 'bookings', { name: 'Homestay', check_in: '2027-01-02T13:00', total_paise: 500, advance_paise: 500 })
    await add('Rupesh', 'plan_items', { day: '2027-01-03', time: '09:30', title: 'Beach' })
    const s: Snapshot = (await by('Pranita', 'select public.load_trip() r'))[0].r
    expect(s.trip).toEqual({ id: 1, name: 'Kokan Trip', start_date: '2027-01-02', end_date: '2027-01-07', budget_paise: null, advance_paise: null, drive_url: null, pool_holder: id.Mayur })
    expect(s.members[0]).toEqual({ id: id.Mayur, name: 'Mayur', is_admin: true, joined: true })
    expect(s.bookings[0]).toMatchObject({ check_in: '2027-01-02T13:00', phone: null })
    expect(s.plan_items[0]).toMatchObject({ day: '2027-01-03', time: '09:30' })
    expect(s.plan_items[0].created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/)
    expect(s.expenses).toEqual([])
  })
  it('accepts only splits that add up', async () => {
    const e = await add('Sonu', 'expenses', expense())
    await add('Sonu', 'expenses', expense({ from_pool: true, payers: {} }))
    const bad: [Row, string][] = [
      [{ shares: { [id.Mayur]: 99 } }, 'add up'], [{ payers: { [id.Mayur]: 101 } }, 'add up'], [{ shares: {} }, 'at least one'], [{ payers: {} }, 'at least one'],
      [{ shares: { [id.Mayur]: 150, [id.Sonu]: -50 } }, 'not valid'], [{ shares: { [id.Mayur]: 50.5, [id.Sonu]: 49.5 } }, 'not valid'], [{ shares: { [id.Mayur]: '100' } }, 'not valid'],
      [{ shares: { [randomUUID()]: 100 } }, 'no longer'], [{ from_pool: true }, 'pool'], [{ amount_paise: 0 }, 'add up'], [{ amount_paise: 200 }, 'add up'],
    ]
    for (const [over, message] of bad) await expect(add('Sonu', 'expenses', expense(over)), JSON.stringify(over)).rejects.toThrow(message)
    await expect(by('Sonu', 'update public.expenses set amount_paise = 5 where id = $1', [e.id])).rejects.toThrow('add up')
  })
  it('rejects bad links, amounts and dates', async () => {
    await expect(add('Sonu', 'videos', { title: 'x', url: 'javascript:alert(1)', taken_on: '2027-01-02' })).rejects.toThrow('videos_url_https')
    await expect(add('Sonu', 'places', { name: 'x', maps_url: 'http://maps.example' })).rejects.toThrow('places_maps_https')
    await expect(add('Sonu', 'places', { name: '  ' })).rejects.toThrow('places_name_length')
    await expect(add('Sonu', 'bookings', { name: 'x', total_paise: 5, advance_paise: 6 })).rejects.toThrow('bookings_advance')
    await expect(add('Sonu', 'plan_items', { day: '2027-01-03', time: '9:30', title: 'x' })).rejects.toThrow('plan_items_time')
    await expect(add('Sonu', 'advances', { member_id: id.Sonu, amount_paise: 0, paid_on: '2027-01-01' })).rejects.toThrow('advances_amount')
  })
  it('lets only the author or the admin change an entry, and never its author', async () => {
    const e = await add('Pranita', 'expenses', expense())
    const edit = `update public.expenses set description = 'Dinner' where id = $1 returning id`
    expect(await by('Sonu', edit, [e.id])).toEqual([])
    expect(await by('Sonu', 'delete from public.expenses where id = $1 returning id', [e.id])).toEqual([])
    expect(await by('Pranita', edit, [e.id])).toHaveLength(1)
    expect(await by('Mayur', edit, [e.id])).toHaveLength(1)
    await expect(by('Pranita', 'update public.expenses set created_by = $2 where id = $1', [e.id, id.Sonu])).rejects.toThrow('cannot be changed')
    await expect(by('Mayur', 'update public.expenses set id = gen_random_uuid() where id = $1', [e.id])).rejects.toThrow('cannot be changed')
    await expect(add('Pranita', 'expenses', { ...expense(), created_by: id.Sonu })).rejects.toThrow('row-level security')
    expect(await by('Mayur', 'delete from public.expenses where id = $1 returning id', [e.id])).toHaveLength(1)
    await expect(as(await newUser(), `insert into public.expenses (description, category, amount_paise, spent_on, payers, shares, created_by) values ('x', 'food', 1, now(), $1, $1, $2)`, [{ [id.Sonu]: 1 }, id.Sonu])).rejects.toThrow('row-level security')
  })
  it('keeps the first copy when an add is repeated, and accepts the edit that follows', async () => {
    const e = await add('Pranita', 'expenses', expense())
    await expect(add('Pranita', 'expenses', { ...expense({ description: 'Typed again' }), id: e.id })).rejects.toThrow('expenses_pkey')
    expect(await by('Pranita', 'select description from public.expenses where id = $1', [e.id])).toEqual([{ description: 'Lunch' }])
    expect(await by('Pranita', `update public.expenses set description = 'Typed again', amount_paise = 80, payers = $2, shares = $2 where id = $1 returning description`, [e.id, { [id.Sonu]: 80 }])).toEqual([{ description: 'Typed again' }])
    expect(await by('Pranita', 'delete from public.expenses where id = $1 returning id', [e.id])).toHaveLength(1)
  })
  it('limits who records advances and settlements', async () => {
    const adv = (n: Name, m: Name) => add(n, 'advances', { member_id: id[m], amount_paise: 100, paid_on: '2027-01-01' })
    const own = await adv('Sonu', 'Sonu')
    await adv('Mayur', 'Anjali')
    await expect(adv('Sonu', 'Anjali')).rejects.toThrow('row-level security')
    await expect(by('Sonu', 'update public.advances set member_id = $2 where id = $1', [own.id, id.Anjali])).rejects.toThrow('row-level security')
    const pay = (n: Name, a: Name, b: Name) => add(n, 'settlements', { from_member: id[a], to_member: id[b], amount_paise: 100 })
    await pay('Sonu', 'Anjali', 'Sonu'); await pay('Mayur', 'Anjali', 'Mayur')
    await expect(pay('Sonu', 'Sonu', 'Anjali')).rejects.toThrow('row-level security') // The payer cannot record it.
    await expect(pay('Mayur', 'Sonu', 'Anjali')).rejects.toThrow('row-level security') // Not even the admin.
    await expect(pay('Rupesh', 'Sonu', 'Anjali')).rejects.toThrow('row-level security')
    await expect(pay('Sonu', 'Sonu', 'Sonu')).rejects.toThrow('two_people')
  })
  it('lets only the admin change the trip and the members', async () => {
    const trip = 'update public.trip set budget_paise = 500 returning id'
    expect(await by('Sonu', trip)).toEqual([])
    expect(await by('Mayur', trip)).toHaveLength(1)
    const insert = 'insert into public.members (id, name, is_admin, joined) values ($1, $2, $3, false)', extra = randomUUID()
    await expect(by('Sonu', insert, [extra, 'Friend', false])).rejects.toThrow('row-level security')
    await expect(by('Mayur', insert, [extra, 'Friend', true])).rejects.toThrow('row-level security')
    await by('Mayur', insert, [extra, 'Friend', false])
    await expect(by('Mayur', insert, [randomUUID(), 'friend', false])).rejects.toThrow('members_name_unique')
    expect(await by('Mayur', `update public.members set name = 'Friend 2' where id = $1 returning id`, [extra])).toHaveLength(1)
    await expect(by('Sonu', 'update public.members set is_admin = true')).rejects.toThrow('permission denied')
    expect(await by('Sonu', `update public.members set name = 'x' returning id`)).toEqual([])
    expect(await by('Mayur', 'delete from public.members where id = $1 returning id', [extra])).toHaveLength(1)
    await expect(by('Mayur', 'delete from public.members where id = $1', [id.Pranita])).rejects.toThrow('part of an expense')
    await expect(by('Mayur', 'delete from public.members where id = $1', [id.Anjali])).rejects.toThrow(/delete on table "members".*foreign key/)
  })
})

describe('places', () => {
  it('needs 3 OKs before a place goes in the plan, and deleting it keeps the plan', async () => {
    const p = await add('Pranita', 'places', { name: 'Beach' })
    expect(await by('Sonu', 'select member_id from public.place_votes where place_id = $1', [p.id])).toEqual([{ member_id: id.Pranita }])
    await expect(vote('Sonu', p.id, id.Anjali)).rejects.toThrow('row-level security')
    await vote('Sonu', p.id); await vote('Sonu', p.id)
    const plan = () => add('Rupesh', 'plan_items', { day: '2027-01-03', title: 'Beach', place_id: p.id })
    await expect(plan()).rejects.toThrow('3 OKs')
    await vote('Anjali', p.id)
    const item = await plan()
    // Another member cannot take an OK away. Taking back your own does not break the saved plan.
    expect(await by('Rutuja', 'delete from public.place_votes where place_id = $1 returning *', [p.id])).toEqual([])
    expect(await by('Anjali', 'delete from public.place_votes where place_id = $1 returning *', [p.id])).toHaveLength(1)
    expect(await by('Rupesh', `update public.plan_items set title = 'Swim' where id = $1 returning id`, [item.id])).toHaveLength(1)
    expect(await by('Rupesh', `update public.plan_items set title = 'Swim', place_id = $2 where id = $1 returning id`, [item.id, p.id])).toHaveLength(1)
    const blank = await add('Rupesh', 'plan_items', { day: '2027-01-03', title: 'Later' })
    await expect(by('Rupesh', 'update public.plan_items set place_id = $2 where id = $1', [blank.id, p.id])).rejects.toThrow('3 OKs')
    const v = await add('Sonu', 'videos', { title: 'Sea', url: 'https://youtu.be/x', taken_on: '2027-01-03', place_id: p.id })
    const ph = await add('Sonu', 'photos', { path: `${id.Sonu}/a.jpg`, thumb_path: `${id.Sonu}/a-t.jpg`, taken_on: '2027-01-03', place_id: p.id, size_bytes: 9 })
    // Pranita owns the place, but not the photo, video or plan item.
    expect(await by('Pranita', 'delete from public.places where id = $1 returning id', [p.id])).toHaveLength(1)
    for (const [t, i] of [['videos', v.id], ['photos', ph.id], ['plan_items', item.id]])
      expect(await by('Sonu', `select place_id from public.${t} where id = $1`, [i])).toEqual([{ place_id: null }])
    expect(await by('Sonu', 'select * from public.place_votes where place_id = $1', [p.id])).toEqual([])
    await expect(vote('Sonu', p.id)).rejects.toThrow('foreign key')
    await expect(plan()).rejects.toThrow('already deleted')
  })
})

describe('files', () => {
  const put = (n: Name, name: string, size = 100) => by(n, `insert into storage.objects (bucket_id, name, metadata) values ('media', $1, $2)`, [name, { size }])
  it('keeps each member to their own folder and stops at 900 MB', async () => {
    expect((await db.query<Row>('select public, file_size_limit::int n from storage.buckets')).rows).toEqual([{ public: false, n: 5242880 }])
    await expect(add('Sonu', 'photos', { path: `${id.Mayur}/a.jpg`, thumb_path: `${id.Sonu}/a.jpg`, taken_on: '2027-01-03', size_bytes: 9 })).rejects.toThrow('photos_own_folder')
    await put('Sonu', `${id.Sonu}/1.jpg`)
    await expect(put('Sonu', `${id.Mayur}/1.jpg`)).rejects.toThrow('row-level security')
    await expect(put('Sonu', '1.jpg')).rejects.toThrow('row-level security')
    expect(await by('Anjali', 'select name from storage.objects')).toHaveLength(1)
    expect(await as(await newUser(), 'select name from storage.objects')).toEqual([])
    const del = 'delete from storage.objects where name = $1 returning name'
    expect(await by('Anjali', del, [`${id.Sonu}/1.jpg`])).toEqual([])
    expect(await by('Mayur', del, [`${id.Sonu}/1.jpg`])).toHaveLength(1)
    await put('Sonu', `${id.Sonu}/big.jpg`, 900 * 1024 * 1024)
    expect(Number((await by('Sonu', 'select public.storage_used() n'))[0].n)).toBe(900 * 1024 * 1024)
    await expect(put('Sonu', `${id.Sonu}/2.jpg`)).rejects.toThrow('row-level security')
    expect(await by('Sonu', del, [`${id.Sonu}/big.jpg`])).toHaveLength(1)
  })
})

describe('upkeep', () => {
  it('lets only the admin reset a PIN, which signs that person out', async () => {
    await expect(by('Sonu', 'select public.reset_pin($1)', [id.Mayur])).rejects.toThrow('Only the admin')
    await by('Mayur', 'select public.reset_pin($1)', [id.Sonu])
    expect(await by('Sonu', 'select * from public.members')).toEqual([])
    expect(await by('Mayur', 'select joined from public.members where id = $1', [id.Sonu])).toEqual([{ joined: false }])
    expect((await join(uid.Sonu, id.Sonu, '5678')).status).toBe('ok')
  })
  it('never leaves the admin name open to claim', async () => {
    await expect(by('Mayur', 'select public.reset_pin($1)', [id.Mayur])).rejects.toThrow('Reset your own PIN in Supabase. See SETUP.md.')
    await expect(db.query(`select private.set_pin('Mayur', '12')`)).rejects.toThrow('4 digits')
    await db.query(`select private.set_pin('mayur', '4321')`)
    expect(await by('Mayur', 'select * from public.members')).toEqual([])
    expect((await join(uid.Mayur, id.Mayur, '1234')).status).toBe('wrong_pin')
    expect((await join(uid.Mayur, id.Mayur, '4321')).status).toBe('ok')
  })
  it('can run again without losing data, and removes grants Supabase may have added', async () => {
    const before = (await by('Mayur', 'select public.load_trip() r'))[0].r
    await db.exec(`create publication supabase_realtime; grant all on all tables in schema public to anon, authenticated; grant execute on all functions in schema public to anon, public;`)
    await db.exec(schema)
    await db.exec(schema)
    expect((await by('Mayur', 'select public.load_trip() r'))[0].r).toEqual(before)
    expect((await list(await newUser(), CODE)).status).toBe('ok')
    expect((await db.query(`select * from pg_publication_tables where pubname = 'supabase_realtime'`)).rows).toHaveLength(11)
    await db.exec('grant usage on schema public to anon')
    await expect(as(null, 'select * from public.members', [], 'anon')).rejects.toThrow('permission denied')
    await expect(as(null, 'select public.load_trip()', [], 'anon')).rejects.toThrow('permission denied')
    await expect(by('Sonu', 'update public.members set joined = false')).rejects.toThrow('permission denied')
    await expect(by('Sonu', 'truncate public.expenses cascade')).rejects.toThrow('permission denied')
    const { rows } = await db.query(`select relname from pg_class where relnamespace in ('public'::regnamespace, 'private'::regnamespace) and relkind = 'r' and not relrowsecurity`)
    expect(rows).toEqual([])
  })
})
