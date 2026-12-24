import { createClient, isAuthRetryableFetchError, type AuthError, type RealtimeChannel } from '@supabase/supabase-js'
import { type Backend, BackendError, type JoinResult } from './backend'
import { STORAGE_LIMIT_BYTES, type Id, type Member, type Snapshot, type TableName } from './types'

const REQUEST_MS = 15_000, UPLOAD_MS = 120_000, SESSION_MS = 8_000
const URL_SECONDS = 24 * 3600, URL_REUSE_MS = (URL_SECONDS - 3600) * 1000

const network = () => new BackendError('network', 'Could not reach the server.')
const mustJoin = () => new BackendError('auth', 'Please join the trip again.')
const rejected = (message: string) => new BackendError('rejected', message)
const isKind = (e: unknown, kind: BackendError['kind']) => e instanceof BackendError && e.kind === kind
const NOT_YOURS = 'Only the person who added this, or the admin, can change it.'

interface DbError { code?: string; message: string }
interface Reply<T> { data: T | null; error: DbError | null; status: number }
interface FileError { message: string; status?: number; statusCode?: string }

/** Readable text for a database refusal. Our own triggers already raise friendly text (P0001). */
function dbMessage({ code, message }: DbError): string {
  if (code === 'P0001') return message
  if (code === '42501') return 'You do not have permission to do this.'
  if (code === '23503') return /delete on table "members"/.test(message)
    ? 'This person has entries in the trip, so they cannot be removed.' : 'Something this entry uses was already deleted.'
  if (code === '23505') return /members_name/.test(message) ? 'That name is already in the trip.' : 'This was already added.'
  if (code === '23502') return 'A required detail is missing.'
  if (code === '22003') return 'That number is too big.'
  if (code === '23514') {
    if (/_https"/.test(message)) return 'Links must start with https://'
    if (/_amount"/.test(message)) return 'Enter an amount between ₹0.01 and ₹1 crore.'
    if (/_length"/.test(message)) return 'Some text is empty or too long.'
    if (/bookings_advance"/.test(message)) return 'The advance cannot be more than the total.'
    if (/settlements_two_people"/.test(message)) return 'Choose two different people.'
    if (/trip_dates"/.test(message)) return 'The end date cannot be before the start date.'
  }
  if (code?.startsWith('PGRST')) return 'The database is not set up fully. Run schema.sql again (see SETUP.md).'
  return 'Some details are not valid. Please check them and try again.'
}

function dbError(error: DbError, status: number): BackendError {
  if (!status || status >= 500 || status === 429 || status === 408) return network()
  if (status === 401) return mustJoin()
  return rejected(dbMessage(error))
}

function authError(error: AuthError): BackendError {
  if (error.name === 'AuthSessionMissingError') return mustJoin()
  if (isAuthRetryableFetchError(error) || !error.status || error.status >= 500 || error.status === 429) return network()
  if (error.code === 'anonymous_provider_disabled') return rejected('Anonymous sign-in is off in Supabase. See SETUP.md.')
  return mustJoin()
}

async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try { return await Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(network()), ms) })]) } finally { clearTimeout(timer) }
}

const timedFetch: typeof fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input)
  const upload = init?.method === 'POST' && /\/storage\/v1\/object\/(?!sign|list|info)/.test(url)
  const stop = new AbortController()
  // Left running after the headers arrive, so a stalled body is cut off too.
  setTimeout(() => stop.abort(), upload ? UPLOAD_MS : REQUEST_MS)
  if (init?.signal?.aborted) stop.abort()
  init?.signal?.addEventListener('abort', () => stop.abort())
  return fetch(input, { ...init, signal: stop.signal })
}

export function supabaseBackend(url: string, key: string): Backend {
  const client = createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    global: { fetch: timedFetch },
  })
  const files = client.storage.from('media')
  const urls = new Map<string, { url: string; until: number }>()
  let signingIn: Promise<void> | null = null
  let channels = 0

  const hasSession = async () => {
    const { data, error } = await within(REQUEST_MS, client.auth.getSession())
    if (data.session) return true
    if (error) { const e = authError(error); if (e.kind !== 'auth') throw e }
    return false
  }
  const signIn = () => signingIn ??= (async () => {
    if (await hasSession()) return
    const { error } = await within(REQUEST_MS, client.auth.signInAnonymously())
    if (error) { const e = authError(error); throw e.kind === 'auth' ? rejected('Could not sign in. Please try again.') : e }
  })().finally(() => { signingIn = null })

  /** One database request. A 401 gets one token refresh, as the phone's clock may be wrong. */
  async function call<T>(send: () => PromiseLike<unknown>): Promise<T | null> {
    if (!(await hasSession())) throw mustJoin()
    let r = await send() as Reply<T>
    if (r.error && r.status === 401) {
      const { error } = await within(REQUEST_MS, client.auth.refreshSession())
      if (error) throw authError(error)
      r = await send() as Reply<T>
    }
    if (r.error) throw dbError(r.error, r.status)
    return r.data
  }
  const myId = () => call<Id>(() => client.rpc('current_member'))
  /** Security rules refuse a removed device in the same way as a real refusal. Tell them apart. */
  async function refuse(e: unknown): Promise<never> {
    if (isKind(e, 'rejected') && !(await myId())) throw mustJoin()
    throw e
  }
  const exists = async (table: TableName, id: Id) =>
    !!(await call<unknown[]>(() => client.from(table).select('id').eq('id', id)))?.length

  /** For joining: signs in first, and once more if the saved sign-in no longer exists on the server. */
  async function asDevice<T extends { status: string }>(send: () => PromiseLike<unknown>): Promise<T> {
    for (let again = false; ; again = true) {
      await signIn()
      try {
        const r = await call<T>(send)
        if (r && r.status !== 'auth') return r
      } catch (e) { if (!isKind(e, 'auth')) throw e }
      if (again) throw rejected('Could not sign in. Please try again.')
      await client.auth.signOut({ scope: 'local' })
    }
  }
  const codeProblem = (status: string) => ({
    wrong_code: 'That trip code is not correct.',
    throttled: 'Too many wrong trip codes. Please wait 10 minutes and try again.',
    not_ready: 'The trip code is not set yet. See SETUP.md.',
  })[status] ?? 'Could not join. Please try again.'

  async function fileError(error: FileError): Promise<BackendError> {
    const status = Number(error.statusCode) || error.status || 0
    if (!status || status >= 500 || status === 429 || status === 408) return network()
    if (status === 413) return rejected('This file is too big. The limit is 5 MB.')
    if (status === 415 || /mime/i.test(error.message)) return rejected('Only JPEG and WebP pictures can be saved.')
    if (!(await myId())) return mustJoin()
    return rejected('The server did not accept this file.')
  }
  async function signed(paths: string[]): Promise<Record<string, string>> {
    if (!(await hasSession())) throw mustJoin()
    const found: Record<string, string> = {}
    for (let i = 0; i < paths.length; i += 200) {
      const { data, error } = await files.createSignedUrls(paths.slice(i, i + 200), URL_SECONDS)
      if (error) throw await fileError(error)
      for (const f of data) if (f.path && f.signedUrl && !f.error) found[f.path] = f.signedUrl
    }
    return found
  }
  const storageUsed = async () => Number(await call<number>(() => client.rpc('storage_used')).catch(refuse))

  return {
    demo: false,

    session: () => within(SESSION_MS, (async () => {
      if (!(await hasSession())) return null
      try { return await myId() } catch (e) {
        if (isKind(e, 'auth')) return null
        throw e
      }
    })()),

    async listMembers(code) {
      const r = await asDevice<{ status: string; members: Member[] }>(() => client.rpc('list_members', { code }))
      if (r.status !== 'ok') throw rejected(codeProblem(r.status))
      return r.members
    },

    async join(code, memberId, pin): Promise<JoinResult> {
      const r = await asDevice<{ status: string; member_id: Id; minutes: number; left: number }>(() => client.rpc('join_trip', { code, member_id: memberId, pin }))
      switch (r.status) {
        case 'ok': return { ok: true, member_id: r.member_id }
        case 'wrong_pin': return { ok: false, message: `Wrong PIN. ${r.left} ${r.left === 1 ? 'try' : 'tries'} left.` }
        case 'locked': return { ok: false, message: `Too many wrong PINs. Try again in ${r.minutes} min.` }
        case 'bad_pin': return { ok: false, message: 'Enter a 4-digit PIN.' }
        case 'no_member': return { ok: false, message: 'That name is no longer in the trip.' }
        default: return { ok: false, message: codeProblem(r.status) }
      }
    },

    async leave() {
      // The anonymous sign-in is kept for the next join: Supabase limits how many can be made.
      try { await call(() => client.rpc('leave_trip')) } catch (e) { if (!isKind(e, 'auth')) throw e }
      urls.clear()
    },

    // One function returns everything, so there is no 1000-row limit and no half-changed copy.
    async loadAll() {
      const data = await call<Snapshot>(() => client.rpc('load_trip'))
      if (!data) throw mustJoin()
      return data
    },

    async insert(table, row) {
      try { await call(() => client.from(table).insert(row as never)) } catch (e) {
        // Already saved by an earlier try whose reply was lost.
        if (isKind(e, 'rejected') && await exists(table, row.id)) return
        await refuse(e)
      }
    },

    async update(table, id, patch) {
      if (!Object.keys(patch).length) return
      const changed = await call<unknown[]>(() => client.from(table).update(patch as never).eq('id', id).select('id')).catch(refuse)
      if (changed?.length) return
      await refuse(rejected(await exists(table, id) ? NOT_YOURS : 'This entry was already deleted.'))
    },

    async remove(table, id) {
      const gone = await call<unknown[]>(() => client.from(table).delete().eq('id', id).select('id')).catch(refuse)
      if (gone?.length) return
      if (await exists(table, id)) throw rejected(NOT_YOURS)
      if (!(await myId())) throw mustJoin()
    },

    async updateTrip(patch) {
      if (!Object.keys(patch).length) return
      const changed = await call<unknown[]>(() => client.from('trip').update(patch as never).eq('id', 1).select('id')).catch(refuse)
      if (!changed?.length) await refuse(rejected('Only the admin can change this.'))
    },

    async setVote(placeId, on) {
      const me = await myId()
      if (!me) throw mustJoin()
      await call(() => on
        ? client.from('place_votes').upsert({ place_id: placeId, member_id: me }, { onConflict: 'place_id,member_id', ignoreDuplicates: true })
        : client.from('place_votes').delete().eq('place_id', placeId).eq('member_id', me)).catch(refuse)
    },

    async resetPin(memberId) { await call(() => client.rpc('reset_pin', { member_id: memberId })).catch(refuse) },

    async uploadFile(path, file) {
      if (!(await hasSession())) throw mustJoin()
      const { error } = await files.upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false })
      if (!error) return
      const { status, statusCode } = error as FileError
      if (statusCode === '409' || status === 409) {
        // An earlier try may have been saved although its reply was lost.
        const { data, error: e } = await files.info(path)
        if (e) throw await fileError(e)
        if (data.size === file.size) return
        throw rejected('A different file was already saved here. Please choose the picture again.')
      }
      const e = await fileError(error)
      if (e.kind === 'rejected' && (statusCode === '403' || status === 403) && await storageUsed() >= STORAGE_LIMIT_BYTES)
        throw rejected('Photo storage is full. Delete some photos first.')
      throw e
    },

    async removeFiles(paths) {
      if (!paths.length) return
      if (!(await hasSession())) throw mustJoin()
      const left = new Set(paths)
      for (let i = 0; i < paths.length; i += 200) {
        const { data, error } = await files.remove(paths.slice(i, i + 200))
        if (error) throw await fileError(error)
        for (const f of data) { left.delete(f.name); urls.delete(f.name) }
      }
      if (!left.size) return
      // A refused delete is not reported as an error. Files we can still open were refused.
      if (Object.keys(await signed([...left])).length) throw rejected('Only the person who added this file, or the admin, can delete it.')
      if (!(await myId())) throw mustJoin()
      left.forEach((p) => urls.delete(p))
    },

    async fileUrls(paths) {
      const now = Date.now(), out: Record<string, string> = {}, need: string[] = []
      for (const p of new Set(paths)) {
        const saved = urls.get(p)
        if (saved && saved.until > now) out[p] = saved.url
        else need.push(p)
      }
      if (need.length) for (const [p, u] of Object.entries(await signed(need))) {
        // Two screens may ask at once. Keep the first link, so the browser downloads the picture once.
        const saved = urls.get(p)
        if (!saved || saved.until <= now) urls.set(p, { url: u, until: now + URL_REUSE_MS })
        out[p] = urls.get(p)!.url
      }
      return out
    },

    storageUsed,

    subscribe(onChange) {
      let live = true, channel: RealtimeChannel | undefined
      void (async () => {
        // Join with the member's own token, or the security rules hide every change. If this
        // fails the client still refreshes the token by itself when it connects.
        await client.realtime.setAuth().catch(() => {})
        if (!live) return
        channel = client.channel(`trip-${++channels}`)
          .on('postgres_changes', { event: '*', schema: 'public' }, () => { if (live) onChange() })
          // Also after every reconnect, as changes made in between were missed.
          .subscribe((status) => { if (live && status === 'SUBSCRIBED') onChange() })
      })()
      return () => { live = false; if (channel) void client.removeChannel(channel) }
    },
  }
}
