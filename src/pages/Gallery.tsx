import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExternalLink, ImageOff, ImagePlus, Play, Trash2, Video as VideoIcon } from 'lucide-react'
import { Button, cx, ErrorNote, Sheet, useFeedback } from '../components/ui'
import { dayLabel, safeUrl, tripDays } from '../lib/format'
import { errorText, useTrip } from '../lib/store'
import type { Id, Photo, Video } from '../lib/types'
import { type DayGroup, groupByDay } from '../features/gallery/photo'
import { connectUploads } from '../features/gallery/queue'
import { PickPhotos, StorageBar, UploadPanel, UploadSheet } from '../features/gallery/Upload'
import { linkBroken, linkWorked, requestLinks, useLink } from '../features/gallery/urls'
import { DriveFolder, VideoSheet } from '../features/gallery/VideoForm'
import { Viewer } from '../features/gallery/Viewer'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export default function Gallery() {
  const { backend, data, me, online, insert, refresh } = useTrip()
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false), [files, setFiles] = useState<File[] | null>(null), [video, setVideo] = useState(false), [open, setOpen] = useState<Id | null>(null)
  const [day, setDay] = useState(''), [place, setPlace] = useState(''), [person, setPerson] = useState('')
  useEffect(() => { connectUploads(me.id, { backend, insert: (row) => insert('photos', row), refresh }) }, [backend, me.id, insert, refresh])
  useEffect(() => { if (params.get('add') === '1') { setAdding(true); setParams({}, { replace: true }) } }, [params, setParams])

  const groups = useMemo(() => {
    const keep = (r: Photo | Video) => (!day || r.taken_on === day) && (!place || (place === 'none' ? !r.place_id : r.place_id === place)) && (!person || r.created_by === person)
    return groupByDay(data.photos.filter(keep), data.videos.filter(keep))
  }, [data.photos, data.videos, day, place, person])
  const flat = useMemo(() => groups.flatMap((g) => g.photos), [groups])
  const all = [...data.photos, ...data.videos], used = (f: (r: Photo | Video) => string | null) => new Set(all.map(f))
  const days = [...used((r) => r.taken_on)].sort() as string[], people = used((r) => r.created_by), places = used((r) => r.place_id)
  const numbers = useMemo(() => new Map(tripDays(data.trip.start_date, data.trip.end_date).map((d, i) => [d, i + 1])), [data.trip.start_date, data.trip.end_date])
  const close = useCallback(() => setOpen(null), [])
  const pick = (f: File[]) => { setAdding(false); setFiles(f) }
  const addVideo = () => { setAdding(false); setFiles(null); setVideo(true) }

  return <>
    <header className="grid gap-3">
      <div className="flex items-end justify-between gap-3"><div><h1>Photos</h1>{all.length > 0 && <p className="text-sm text-soft">{count(data.photos.length, 'photo')}{data.videos.length > 0 && `, ${count(data.videos.length, 'video')}`}</p>}</div>
        {all.length > 0 && <PickPhotos onPick={pick} className="shrink-0"><ImagePlus className="size-5" aria-hidden />Add photos</PickPhotos>}</div>
      {!online && <p className="rounded-2xl bg-wash p-3 text-sm">No network. You can add photos when you are connected again.</p>}
    </header>
    <UploadPanel />
    {all.length > 0 && <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5">
      <Filter label="Day" value={day} onChange={setDay} options={days.map((d) => [d, dayLabel(d)])} all="All days" />
      <Filter label="Place" value={place} onChange={setPlace} options={[...data.places.filter((p) => places.has(p.id)).map((p) => [p.id, p.name] as const), ...(places.has(null) ? [['none', 'No place'] as const] : [])]} all="All places" />
      <Filter label="Person" value={person} onChange={setPerson} options={data.members.filter((m) => people.has(m.id)).map((m) => [m.id, m.name])} all="Everyone" />
    </div>}

    {all.length === 0 ? <Welcome onPick={pick} />
      : groups.length === 0 ? <div className="grid justify-items-center gap-3 rounded-3xl bg-wash p-6 text-center"><p className="font-semibold">Nothing matches these filters</p><Button kind="plain" onClick={() => { setDay(''); setPlace(''); setPerson('') }}>Show everything</Button></div>
        : <div className="grid gap-6">{groups.map((g) => <DaySection key={g.day} group={g} number={numbers.get(g.day)} onOpen={setOpen} />)}</div>}

    <section className="grid gap-3 border-t border-line pt-4"><StorageBar />
      <p className="text-sm text-soft">Originals and videos live in Google Drive. Smaller copies of photos are kept here.</p>
      <div className="flex flex-wrap items-center gap-2"><Button kind="soft" onClick={() => setVideo(true)}><VideoIcon className="size-5" aria-hidden />Add video link</Button><DriveFolder /></div></section>

    {adding && <Sheet title="Add to the gallery" onClose={() => setAdding(false)}>
      <PickPhotos onPick={pick} className="min-h-16 w-full text-lg"><ImagePlus className="size-6" aria-hidden />Choose photos</PickPhotos>
      <Button kind="soft" className="min-h-14" onClick={addVideo}><VideoIcon className="size-5" aria-hidden />Add video link</Button>
      <p className="text-sm text-soft">{online ? 'Originals and videos live in Google Drive. Smaller copies of photos are kept here.' : 'No network. You can add photos when you are connected again.'}</p></Sheet>}
    {files && <UploadSheet files={files} onClose={() => setFiles(null)} onAddVideo={addVideo} />}
    {video && <VideoSheet onClose={() => setVideo(false)} />}
    {open && <Viewer photos={flat} start={open} onClose={close} />}
  </>
}

function Filter({ label, value, onChange, options, all }: { label: string; value: string; onChange: (v: string) => void; options: (readonly [string, string])[]; all: string }) {
  return <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cx('min-h-11 max-w-44 shrink-0 rounded-full px-3 text-base font-semibold ring-1', value ? 'bg-sea text-onsea ring-sea' : 'bg-card text-ink ring-line')}>
    <option value="">{all}</option>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
}

function DaySection({ group, number, onOpen }: { group: DayGroup<Photo, Video>; number?: number; onOpen: (id: Id) => void }) {
  const { backend, online } = useTrip(), ref = useRef<HTMLElement>(null), [near, setNear] = useState(false)
  useEffect(() => {
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setNear(true); o.disconnect() } }, { rootMargin: '600px' })
    o.observe(ref.current!); return () => o.disconnect()
  }, [])
  useEffect(() => { if (near) void requestLinks(backend, group.photos.map((p) => p.thumb_path)) }, [near, online, backend, group.photos])
  return <section ref={ref} aria-label={dayLabel(group.day)} className="grid gap-2">
    <div className="sticky top-0 z-10 -mx-4 flex items-baseline gap-2 bg-bg/95 px-4 py-2"><h2>{dayLabel(group.day)}</h2><p className="text-sm text-soft">{number ? `Day ${number}` : ''}</p></div>
    {group.photos.length > 0 && <ul className={cx('-mx-4 grid gap-0.5 sm:mx-0 sm:overflow-hidden sm:rounded-2xl', group.photos.length === 1 ? 'grid-cols-1' : group.photos.length === 2 ? 'grid-cols-2' : 'grid-cols-3 sm:grid-cols-4')}>{group.photos.map((p, i) =>
      <li key={p.id} className={cx(group.photos.length === 1 ? 'aspect-[3/2]' : 'aspect-square', i === 0 && group.photos.length > 2 && 'col-span-2 row-span-2')}><Tile photo={p} onOpen={onOpen} /></li>)}</ul>}
    {group.videos.map((v) => <VideoCard key={v.id} video={v} />)}
  </section>
}

function Tile({ photo, onOpen }: { photo: Photo; onOpen: (id: Id) => void }) {
  const { backend, name, data } = useTrip(), link = useLink(photo.thumb_path)
  const place = data.places.find((p) => p.id === photo.place_id)?.name
  return <button type="button" onClick={() => onOpen(photo.id)} aria-label={`Open photo by ${name(photo.created_by)}, ${dayLabel(photo.taken_on)}${place ? `, ${place}` : ''}`} className="grid size-full place-items-center overflow-hidden bg-wash text-soft focus-visible:-outline-offset-4">
    {link?.url ? <img src={link.url} alt="" loading="lazy" decoding="async" onLoad={() => linkWorked(photo.thumb_path)} onError={() => linkBroken(backend, photo.thumb_path)} className="size-full object-cover" />
      : link && link.state !== 'loading' ? <ImageOff className="size-6" aria-hidden /> : null}</button>
}

function VideoCard({ video }: { video: Video }) {
  const { name, data, canEdit, online, remove } = useTrip(), { confirm, toast } = useFeedback(), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const url = safeUrl(video.url), place = data.places.find((p) => p.id === video.place_id)?.name
  const body = <><span className="grid size-12 shrink-0 place-items-center rounded-full bg-sun text-[#2b2000]"><Play className="size-5 fill-current" aria-hidden /></span>
    <span className="flex-1"><span className="block truncate font-semibold">{video.title}</span><span className="block truncate text-sm text-soft">{url ? <>By {name(video.created_by)}{place && `, ${place}`}</> : 'This link is not safe to open'}</span></span>
    {url && <ExternalLink className="size-4 shrink-0 text-soft" aria-label="Opens in a new tab" />}</>
  const del = async () => {
    if (!await confirm({ title: 'Delete this video link?', text: 'The video itself stays in Drive.', yes: 'Delete' })) return
    setBusy(true); setError('')
    try { await remove('videos', video.id); toast('Video link deleted') } catch (e) { setError(errorText(e).replace('This was not saved.', 'Nothing was deleted.')); setBusy(false) }
  }
  return <div className="grid gap-2"><div className="flex items-center rounded-2xl bg-card pr-1 ring-1 ring-line">
    {url ? <a href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-16 flex-1 items-center gap-3 p-2">{body}</a> : <div className="flex min-h-16 flex-1 items-center gap-3 p-2">{body}</div>}
    {canEdit(video) && <button type="button" aria-label={`Delete ${video.title}`} disabled={busy || !online} onClick={() => void del()} className="grid size-11 shrink-0 place-items-center rounded-full text-soft disabled:opacity-40"><Trash2 className="size-5" /></button>}</div>
    <ErrorNote>{error}</ErrorNote></div>
}

function Welcome({ onPick }: { onPick: (f: File[]) => void }) {
  return <section className="-mx-4 overflow-hidden bg-wash sm:mx-0 sm:rounded-3xl">
    <svg viewBox="0 0 400 230" className="block w-full" aria-hidden>
      <rect width="400" height="230" fill="#ffd98a" /><circle cx="290" cy="104" r="38" fill="#ff8f4a" /><path d="M0 128q80-50 150-6t120 4 130-8v112H0z" fill="#3c8f86" />
      <path d="M0 154q50-18 100 0t100 0 100 0 100 0v76H0z" fill="#1fa39a" /><path d="M0 190q50-18 100 0t100 0 100 0 100 0v40H0z" fill="#0b6a70" />
      <g transform="rotate(-9 130 120)"><rect x="70" y="62" width="112" height="126" rx="6" fill="#fff" /><rect x="79" y="71" width="94" height="86" fill="#9fe0d6" /><path d="M79 136q24-22 47 0t47-6v27H79z" fill="#0b6a70" /><circle cx="150" cy="92" r="10" fill="#ffc247" /></g>
      <g transform="rotate(7 236 116)"><rect x="184" y="52" width="112" height="126" rx="6" fill="#fff" /><rect x="193" y="61" width="94" height="86" fill="#ffb27a" /><path d="M193 126h94v21h-94z" fill="#14594a" /><path d="M236 128q6-26 1-44" stroke="#5b3a1e" strokeWidth="5" fill="none" /><path d="M237 84q-22-10-28 8 14-9 27-7 22-12 32 5-16-7-32-3-6-18 12-22-10 9-11 19z" fill="#14594a" /></g>
    </svg>
    <div className="grid justify-items-center gap-3 p-6 text-center"><h2 className="text-xl">Your trip album starts here</h2><p className="max-w-xs text-soft">Add photos from your phone. All friends will see them, sorted by day.</p>
      <PickPhotos onPick={onPick} className="w-full max-w-xs"><ImagePlus className="size-5" aria-hidden />Add photos</PickPhotos></div></section>
}
