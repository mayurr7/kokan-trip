import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Check, CircleAlert, Image as ImageIcon, LoaderCircle, RotateCw, X } from 'lucide-react'
import { Button, Chip, cx, ErrorNote, Input, Select, Sheet } from '../../components/ui'
import { dayLabel, localDate } from '../../lib/format'
import { errorText, useTrip } from '../../lib/store'
import { STORAGE_LIMIT_BYTES } from '../../lib/types'
import { dayTaken, isPhotoFile, isVideoFile, tinyPreview } from './photo'
import { addUploads, cancelUpload, clearDone, FULL_MESSAGE, isActive, retryUploads, STEPS, type UploadItem, useUploads } from './queue'

/** The input sits next to its button, so it also works inside a dialog. */
export function PickPhotos({ onPick, children, className, kind }: { onPick: (files: File[]) => void; children: ReactNode; className?: string; kind?: 'primary' | 'sun' | 'soft' }) {
  const ref = useRef<HTMLInputElement>(null), { online } = useTrip()
  return <><Button kind={kind} className={className} disabled={!online} onClick={() => ref.current?.click()}>{children}</Button>
    <input ref={ref} type="file" multiple accept="image/*,.heic,.heif" hidden aria-hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onPick(f) }} /></>
}

export function PlaceSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data } = useTrip()
  return <Select label="Place (optional)" value={value} onChange={(e) => onChange(e.target.value)}><option value="">No place</option>{data.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
}
/** Today during the trip, otherwise its first day. */
export function useDefaultDay() {
  const { trip } = useTrip().data, today = localDate()
  return today >= trip.start_date && today <= trip.end_date ? today : trip.start_date
}

export function UploadSheet({ files, onClose, onAddVideo }: { files: File[]; onClose: () => void; onAddVideo: () => void }) {
  const { backend, me, online } = useTrip(), first = useDefaultDay()
  const photos = useState(() => files.filter(isPhotoFile))[0]
  const videos = files.filter(isVideoFile).length, other = files.length - photos.length - videos
  const [days, setDays] = useState<string[] | null>(null), [previews, setPreviews] = useState<(string | null)[]>([])
  const [place, setPlace] = useState(''), [same, setSame] = useState(false), [day, setDay] = useState(first)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void (async () => {
      const found: string[] = []
      for (const f of photos) { found.push(await dayTaken(f)); if (!live) return }
      setDays(found)
      for (const f of photos.slice(0, 24)) { const p = await tinyPreview(f); if (!live) return; setPreviews((x) => [...x, p]) }
    })()
    return () => { live = false }
  }, [photos])
  const start = async () => {
    if (!days) return
    if (same && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return setError('Choose a day.')
    setBusy(true); setError('')
    try {
      if (await backend.storageUsed() >= STORAGE_LIMIT_BYTES) { setError(FULL_MESSAGE); setBusy(false); return }
      addUploads(me.id, photos.map((file, i) => ({ file, day: same ? day : days[i], placeId: place || null }))); onClose()
    } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return <Sheet title={photos.length ? `Add ${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}` : 'Add photos'} onClose={onClose}>
    {videos > 0 && <div className="grid gap-2 rounded-2xl bg-wash p-3 text-sm"><p>{videos === 1 ? '1 video was' : `${videos} videos were`} not added. Videos are too big for the free space here. Put them in the Drive folder, then add the link.</p><Button kind="plain" className="justify-self-start px-0" onClick={onAddVideo}>Add video link</Button></div>}
    {other > 0 && <p className="rounded-2xl bg-wash p-3 text-sm">{other === 1 ? '1 file is' : `${other} files are`} not a photo and will be skipped.</p>}
    {photos.length > 0 && <>
      <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Chosen photos">{photos.map((f, i) => <li key={i} className="w-20 shrink-0">
        <span className="grid size-20 place-items-center overflow-hidden rounded-xl bg-wash text-soft">{previews[i] ? <img src={previews[i]} alt={f.name} className="size-full object-cover" /> : <ImageIcon className="size-6" aria-label={f.name} />}</span>
        <span className="mt-1 block text-center text-xs text-soft">{same ? (day && dayLabel(day)) : days ? dayLabel(days[i]) : '…'}</span></li>)}</ul>
      <PlaceSelect value={place} onChange={setPlace} />
      <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-semibold">Day</legend>
        <div className="flex flex-wrap gap-2"><Chip on={!same} onClick={() => setSame(false)}>Date taken</Chip><Chip on={same} onClick={() => setSame(true)}>One day for all</Chip></div>
        {same && <Input label="Day for all photos" type="date" value={day} onChange={(e) => setDay(e.target.value)} />}</fieldset>
      <p className="text-sm text-soft">Photos are made smaller to save space. Keep the originals in Drive.</p>
      <ErrorNote>{online ? error : 'No network. Uploading needs a connection.'}</ErrorNote>
      <Button busy={busy || !days} disabled={!online} onClick={() => void start()}>{days ? 'Upload' : 'Reading dates'}</Button></>}
  </Sheet>
}

const label = (i: UploadItem) => i.cancelled && isActive(i) ? 'Cancelling' : ({
  waiting: 'Waiting', preparing: 'Preparing photo', uploading: `Uploading, step ${i.step + 1} of ${STEPS}`, saving: 'Saving', removing: 'Removing', done: 'Added', failed: i.error ?? 'Failed',
})[i.status]

export function UploadPanel() {
  const items = useUploads(), { online } = useTrip()
  if (!items.length) return null
  const done = items.filter((i) => i.status === 'done').length, failed = items.filter((i) => i.status === 'failed').length, active = items.some(isActive)
  return <section aria-label="Uploads" className="grid gap-3 rounded-3xl bg-card p-4 ring-1 ring-line">
    <div className="flex items-center justify-between gap-3"><p role="status" className="font-semibold">{active ? `Uploading, ${done} of ${items.length} done` : failed ? `${done} of ${items.length} added, ${failed} not added` : `${done} ${done === 1 ? 'photo' : 'photos'} added`}</p>
      {!active && failed > 1 && <Button kind="soft" className="shrink-0" disabled={!online} onClick={() => retryUploads()}>Retry all</Button>}
      {!active && !failed && <button type="button" aria-label="Hide upload list" onClick={clearDone} className="grid size-11 shrink-0 place-items-center rounded-full bg-wash"><X className="size-5" /></button>}</div>
    <div className="h-2 overflow-hidden rounded-full bg-wash" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}><div className="h-full rounded-full bg-sea transition-[width]" style={{ width: `${(100 * items.reduce((n, i) => n + i.step, 0)) / (items.length * STEPS)}%` }} /></div>
    {active && <p className="text-sm text-soft">You can use other tabs of this app. Do not close it yet.</p>}
    {(active || failed > 0) && <ul className="max-h-72 divide-y divide-line overflow-y-auto">{items.map((i) => <li key={i.row.id} className="flex min-h-14 items-center gap-3 py-1">
      <span aria-hidden className={cx('shrink-0', i.status === 'done' ? 'text-good' : i.status === 'failed' ? 'text-bad' : 'text-soft')}>{i.status === 'done' ? <Check className="size-5" /> : i.status === 'failed' ? <CircleAlert className="size-5" /> : i.status === 'waiting' ? <ImageIcon className="size-5" /> : <LoaderCircle className="size-5 animate-spin" />}</span>
      <span className="flex-1"><span className="block truncate text-sm font-semibold">{i.file.name}</span><span className={cx('block text-sm', i.status === 'failed' ? 'text-bad' : 'text-soft')}>{label(i)}</span></span>
      {i.status === 'failed' && <button type="button" aria-label={`Retry ${i.file.name}`} disabled={!online} onClick={() => retryUploads(i.row.id)} className="grid size-11 shrink-0 place-items-center rounded-full bg-wash disabled:opacity-50"><RotateCw className="size-5" /></button>}
      {!i.cancelled && ['waiting', 'preparing', 'uploading', 'failed'].includes(i.status) && <button type="button" aria-label={`Cancel ${i.file.name}`} onClick={() => cancelUpload(i.row.id)} className="grid size-11 shrink-0 place-items-center rounded-full"><X className="size-5" /></button>}
    </li>)}</ul>}
  </section>
}

export function StorageBar() {
  const { backend, data, online } = useTrip(), total = data.photos.length
  const [used, setUsed] = useState<number | null>(null), [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    backend.storageUsed().then((n) => { if (live) { setUsed(n); setFailed(false) } }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [backend, total, online])
  if (used === null) return failed ? <p className="text-sm text-soft">Could not check the space used.</p> : null
  const mb = used / 1048576, part = Math.min(100, (used / STORAGE_LIMIT_BYTES) * 100)
  return <div className="grid gap-1"><div className="h-1.5 overflow-hidden rounded-full bg-wash"><div className={cx('h-full rounded-full', part >= 90 ? 'bg-bad' : 'bg-sea')} style={{ width: `${part}%` }} /></div>
    <p className="text-sm text-soft">{mb > 0 && mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB of 900 MB used</p></div>
}
