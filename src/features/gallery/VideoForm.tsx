import { type FormEvent, useState } from 'react'
import { ExternalLink, FolderOpen } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button, ErrorNote, Input, Sheet, useFeedback } from '../../components/ui'
import { safeUrl } from '../../lib/format'
import { errorText, newRow, useTrip } from '../../lib/store'
import { PlaceSelect, useDefaultDay } from './Upload'

const driveLink = (text: string) => { const u = safeUrl(text); return u && new URL(u).hostname === 'drive.google.com' ? u : null }

export function DriveFolder() {
  const { data, isAdmin } = useTrip(), url = safeUrl(data.trip.drive_url)
  if (url) return <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-wash px-4 font-semibold"><FolderOpen className="size-5" aria-hidden />Open Drive folder<ExternalLink className="size-4 text-soft" aria-hidden /></a>
  return <p className="text-sm text-soft">{isAdmin ? <>The Drive folder link is not added yet. <Link to="/more" className="inline-flex min-h-11 items-center font-semibold text-sea underline">Add it in More</Link></> : 'The Drive folder link is not added yet. Ask the admin to add it.'}</p>
}

export function VideoSheet({ onClose }: { onClose: () => void }) {
  const { insert, me, online } = useTrip(), { toast } = useFeedback()
  const [base] = useState(() => newRow(me.id)) // Same id on every try, so a retry cannot add it twice.
  const [title, setTitle] = useState(''), [url, setUrl] = useState(''), [day, setDay] = useState(useDefaultDay()), [place, setPlace] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const link = driveLink(url)
    if (!title.trim()) return setError('Enter a title.')
    if (!link) return setError('Paste a Google Drive link that starts with https://drive.google.com')
    if (!day) return setError('Choose a day.')
    setBusy(true); setError('')
    try { await insert('videos', { ...base, title: title.trim(), url: link, taken_on: day, place_id: place || null }); toast('Video link added'); onClose() } catch (x) { setError(errorText(x)); setBusy(false) }
  }
  return <Sheet title="Add video link" onClose={onClose}>
    <p className="text-sm text-soft">Put the video in the Drive folder, copy its link, then paste it here.</p><DriveFolder />
    <form onSubmit={save} className="grid gap-4" noValidate>
      <Input label="Title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Sunset at the beach" />
      <Input label="Google Drive link" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/…" hint="Set sharing to anyone with the link." />
      <Input label="Day" type="date" value={day} onChange={(e) => setDay(e.target.value)} /><PlaceSelect value={place} onChange={setPlace} />
      <ErrorNote>{online ? error : 'No network. Adding a link needs a connection.'}</ErrorNote>
      <Button type="submit" busy={busy} disabled={!online}>Add video link</Button>
    </form></Sheet>
}
