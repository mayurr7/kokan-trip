import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { ChevronRight, FolderOpen, HandCoins, KeyRound, LogOut, Pencil, Phone, Share2, UserPlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Avatar } from '../components/people'
import { Button, Card, cx, ErrorNote, Textarea, useFeedback } from '../components/ui'
import { MemberForm, TripForm } from '../features/home/TripSettings'
import { External, IconButton, OfflineNote, useAction } from '../features/plan/shared'
import { dayLabel, money, safeUrl } from '../lib/format'
import { useTrip } from '../lib/store'
import { type Member, STORAGE_LIMIT_BYTES } from '../lib/types'

const Fact = ({ label, children }: { label: string; children: ReactNode }) =>
  <div className="flex flex-wrap justify-between gap-x-4"><dt className="text-soft">{label}</dt><dd className="text-right font-semibold break-words">{children}</dd></div>
const megabytes = (bytes: number) => `${bytes > 0 && bytes < 1_048_576 ? 'under 1' : Math.round(bytes / 1_048_576)} MB`

function Storage() {
  const { backend, online, data } = useTrip()
  const [used, setUsed] = useState<number | 'loading' | 'failed'>('loading')
  const load = useCallback(() => {
    let live = true
    setUsed('loading')
    backend.storageUsed().then((n) => { if (live) setUsed(n) }, () => { if (live) setUsed('failed') })
    return () => { live = false }
  }, [backend])
  useEffect(load, [load, online, data.photos.length])
  const part = typeof used === 'number' ? used / STORAGE_LIMIT_BYTES : 0
  return <Card className="grid gap-3"><h2>Photo storage</h2>
    {used === 'loading' ? <p className="text-soft">Checking…</p> : used === 'failed' ? <><p>Could not check the storage used.</p><Button kind="soft" disabled={!online} onClick={load}>Try again</Button></>
      : <><p>{megabytes(used)} used of {megabytes(STORAGE_LIMIT_BYTES)}</p>
        <div className="h-2.5 overflow-hidden rounded-full bg-wash" aria-hidden><div className={cx('h-full rounded-full', part >= 0.9 ? 'bg-bad' : 'bg-sea')} style={{ width: `${Math.min(100, part * 100)}%` }} /></div>
        {part >= 0.9 && <p className="text-sm font-semibold text-bad">{part >= 1 ? 'Storage is full. Put new photos in the Drive folder.' : 'Storage is almost full. Use the Drive folder for more photos.'}</p>}</>}
  </Card>
}

const Help = ({ title, children }: { title: string; children: ReactNode }) => <details className="group rounded-3xl bg-card px-4 ring-1 ring-line">
  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between font-bold [&::-webkit-details-marker]:hidden">{title}<ChevronRight className="size-5 text-soft transition-transform group-open:rotate-90" aria-hidden /></summary><div className="grid gap-3 pb-4">{children}</div></details>

/** The trip code is left out on purpose: whoever has the link and the code can join. */
function InviteButton() {
  const { data } = useTrip(), { toast } = useFeedback(), [text, setText] = useState('')
  if (['localhost', '127.0.0.1'].includes(location.hostname)) return <p className="text-sm text-soft">You can invite friends once the app is online.</p>
  const invite = async () => {
    const message = `Join ${data.trip.name}: ${location.origin}\nI will send you the trip code separately. Choose only your own name, then set a 4-digit PIN.`
    try {
      if (navigator.share) await navigator.share({ text: message })
      else { await navigator.clipboard.writeText(message); toast('Invite copied') }
    } catch (e) { if ((e as Error).name !== 'AbortError') setText(message) }
  }
  return <><Button onClick={() => void invite()}><Share2 className="size-5" aria-hidden />Invite friends</Button>{text && <Textarea label="Copy this message" readOnly rows={5} value={text} />}</>
}

export default function More() {
  const { data, me, isAdmin, online, queue, backend, name, refresh, leave } = useTrip()
  const { toast, confirm } = useFeedback()
  const { trip, members } = data
  const [editTrip, setEditTrip] = useState(false), [member, setMember] = useState<{ row?: Member } | null>(null)
  const pin = useAction(), leaving = useAction()
  const drive = safeUrl(trip.drive_url)
  const resetPin = async (m: Member) => {
    if (!(await confirm({ title: `Reset PIN for ${m.name}?`, text: `${m.name} will choose a new PIN when joining again.`, yes: 'Reset PIN' }))) return
    if (await pin.run(async () => { await backend.resetPin(m.id); await refresh() })) toast(`PIN reset for ${m.name}`)
  }
  const leaveTrip = async () => {
    const text = queue.length
      ? `${queue.length === 1 ? '1 expense is' : `${queue.length} expenses are`} still only on this phone. Your friends cannot see ${queue.length === 1 ? 'it' : 'them'} until ${me.name} joins again on this phone.`
      : 'You need the trip code and your PIN to join again.'
    if (!(await confirm({ title: 'Leave on this phone?', text, yes: 'Leave' }))) return
    await leaving.run(leave, () => 'Could not leave. Check your network and try again.')
  }
  return <>
    <div className="flex items-center gap-3"><Avatar name={me.name} className="size-14 text-2xl" /><div><h1>{me.name}</h1><p className="text-soft">{isAdmin ? 'You are the trip admin' : 'You are in this trip'}</p></div></div>
    <OfflineNote />
    <Card className="grid gap-1">
      <Link to="/settle" className="flex min-h-12 items-center gap-3 font-semibold"><HandCoins className="size-5 text-sea" aria-hidden /><span className="flex-1">Settle up</span><ChevronRight className="size-5 text-soft" aria-hidden /></Link>
      {drive ? <External href={drive} className="min-h-12 border-t border-line"><FolderOpen className="size-5" aria-hidden />Open Drive folder</External>
        : isAdmin ? <button type="button" disabled={!online} onClick={() => setEditTrip(true)} className="flex min-h-12 items-center gap-3 border-t border-line text-left font-semibold disabled:opacity-50"><FolderOpen className="size-5 shrink-0 text-sea" aria-hidden /><span className="flex-1">Add the Drive folder link</span><ChevronRight className="size-5 text-soft" aria-hidden /></button>
          : <p className="flex min-h-12 items-center gap-3 border-t border-line text-soft"><FolderOpen className="size-5 shrink-0" aria-hidden />No Drive folder yet</p>}
      <a href="tel:112" className="flex min-h-12 items-center gap-3 border-t border-line font-semibold text-bad"><Phone className="size-5" aria-hidden />Emergency: call 112</a>
    </Card>

    <Card className="grid gap-3"><h2>Trip</h2>
      <dl className="grid gap-2">
        <Fact label="Name">{trip.name}</Fact><Fact label="Dates">{dayLabel(trip.start_date)} to {dayLabel(trip.end_date)}</Fact>
        <Fact label="Budget per person">{trip.budget_paise ? money(trip.budget_paise) : 'Not decided'}</Fact>
        <Fact label="Advance per person">{trip.advance_paise ? money(trip.advance_paise) : 'Not decided'}</Fact>
        <Fact label="Keeps the advance">{trip.pool_holder ? name(trip.pool_holder) : 'Not chosen'}</Fact>
      </dl>
      {isAdmin && <Button kind="soft" disabled={!online} onClick={() => setEditTrip(true)}><Pencil className="size-4" aria-hidden />Edit trip</Button>}
    </Card>

    <Card className="grid gap-3"><h2>Friends</h2>
      <ul className="divide-y divide-line">{members.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-2 py-2"><Avatar name={m.name} />
        <div className="flex-1"><p className="font-semibold break-words">{m.name}{m.id === me.id && ' (you)'}</p>
          <p className={cx('text-sm', m.joined ? 'text-good' : 'text-soft')}>{m.joined ? 'Joined' : 'Not joined yet'}{m.is_admin && ', admin'}</p></div>
        {isAdmin && <>{m.joined && m.id !== me.id && <button type="button" aria-label={`Reset PIN for ${m.name}`} disabled={!online || pin.busy} onClick={() => void resetPin(m)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-wash px-3 text-sm font-semibold disabled:opacity-50"><KeyRound className="size-4" aria-hidden />Reset PIN</button>}
          <IconButton label={`Change name of ${m.name}`} disabled={!online} onClick={() => setMember({ row: m })}><Pencil className="size-4" /></IconButton></>}
      </li>)}</ul>
      <ErrorNote>{pin.error}</ErrorNote>
      {isAdmin && <Button kind="soft" disabled={!online} onClick={() => setMember({})}><UserPlus className="size-5" aria-hidden />Add friend</Button>}
      <InviteButton />
    </Card>

    <Storage />
    <Help title="Keep a backup">
      <p>This app has no automatic backup. Open Expenses and tap Export CSV from time to time to save a copy.</p>
      <Link to="/expenses" className="inline-flex min-h-11 items-center gap-1 font-semibold text-sea">Go to Expenses<ChevronRight className="size-5" aria-hidden /></Link></Help>
    <Help title="Install on your phone">
      <div><h3 className="font-semibold">Android (Chrome)</h3><p className="text-soft">Open the menu with three dots, then tap Add to Home screen.</p></div>
      <div><h3 className="font-semibold">iPhone (Safari)</h3><p className="text-soft">Tap Share, then Add to Home Screen. You may need to join again in the installed app.</p></div></Help>

    <div className="grid gap-2"><ErrorNote>{leaving.error}</ErrorNote>
      <Button kind="danger" busy={leaving.busy} disabled={!online} onClick={() => void leaveTrip()}><LogOut className="size-5" aria-hidden />Leave on this phone</Button></div>
    {editTrip && <TripForm onClose={() => setEditTrip(false)} />}
    {member && <MemberForm member={member.row} onClose={() => setMember(null)} />}
  </>
}
