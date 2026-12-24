import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, LoaderCircle, Pencil, RotateCw, Trash2, X } from 'lucide-react'
import { Button, ErrorNote, Input, Sheet, useFeedback } from '../../components/ui'
import { dayLabel } from '../../lib/format'
import { errorText, useTrip } from '../../lib/store'
import type { Id, Photo } from '../../lib/types'
import { PlaceSelect } from './Upload'
import { linkBroken, linkWorked, requestLinks, retryLink, useLink } from './urls'

const isIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
const round = 'grid size-12 shrink-0 place-items-center rounded-full bg-white/15 text-white disabled:opacity-30'

export function Viewer({ photos, start, onClose }: { photos: Photo[]; start: Id; onClose: () => void }) {
  const { backend, name, data, canEdit, online, remove } = useTrip(), { toast, confirm } = useFeedback()
  const ref = useRef<HTMLDialogElement>(null), touch = useRef<{ x: number; y: number } | null>(null), last = useRef(0)
  const [id, setId] = useState(start), [shown, setShown] = useState<Id | null>(null)
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [note, setNote] = useState(''), [error, setError] = useState('')
  // If this photo goes away (deleted, or moved out of the filter), show its neighbour.
  const found = photos.findIndex((p) => p.id === id), at = found >= 0 ? found : Math.min(last.current, photos.length - 1)
  const photo: Photo | undefined = photos[at]
  useEffect(() => { last.current = Math.max(0, at) }, [at])
  useEffect(() => { if (!photo) onClose() }, [photo, onClose])
  useEffect(() => {
    const d = ref.current!, html = document.documentElement
    if (!d.open) d.showModal()
    html.style.overflow = 'hidden'; return () => { html.style.overflow = '' }
  }, [])
  const path = photo?.path ?? ''
  useEffect(() => { if (path) void requestLinks(backend, [path]) }, [backend, path, online])
  const link = useLink(path), thumb = useLink(photo?.thumb_path ?? '')
  if (!photo) return <dialog ref={ref} />

  const go = (n: number) => { const p = photos[at + n]; if (p && !busy) { setId(p.id); setNote(''); setError('') } }
  const place = data.places.find((p) => p.id === photo.place_id)?.name
  const broken = link?.state === 'missing' || link?.state === 'error'
  const download = async () => {
    if (!link?.url) return
    setBusy(true); setNote(''); setError('')
    try {
      const res = await fetch(link.url)
      if (!res.ok) throw new Error(String(res.status))
      const file = new File([await res.blob()], `kokan-${photo.taken_on}-${photo.id.slice(0, 6)}.jpg`, { type: 'image/jpeg' })
      if (isIos() && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }) } catch (e) { if ((e as Error).name !== 'AbortError') throw e }
      } else {
        const url = URL.createObjectURL(file), a = document.createElement('a')
        a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000)
        setNote('Download started')
      }
    } catch { setError('Could not download here. Open the photo, then hold it to save.') } finally { setBusy(false) }
  }
  const del = async () => {
    if (!await confirm({ title: 'Delete this photo?', text: 'It will be removed for everyone.', yes: 'Delete' })) return
    setBusy(true); setNote(''); setError('')
    try {
      await remove('photos', photo.id)
      backend.removeFiles([photo.path, photo.thumb_path]).catch((e) => console.warn('Photo files were left in storage', e))
      toast('Photo deleted'); setNote('Photo deleted')
    } catch (e) { setError(errorText(e).replace('This was not saved.', 'Nothing was deleted.')) } finally { setBusy(false) }
  }
  return <><dialog ref={ref} aria-label="Photo viewer" onCancel={(e) => { e.preventDefault(); onClose() }}
    onKeyDown={(e) => { if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1) }}
    className="m-0 h-dvh max-h-none w-screen max-w-none bg-black p-0 text-white">
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2"><button type="button" aria-label="Close" onClick={onClose} className={round}><X className="size-6" /></button>
        <p className="text-sm font-semibold tabular-nums" aria-live="polite">{at + 1} of {photos.length}</p>
        <button type="button" aria-label="Download" disabled={busy || !link?.url} onClick={() => void download()} className={round}>{busy ? <LoaderCircle className="size-5 animate-spin" /> : <Download className="size-5" />}</button></div>
      <div className="relative flex-1 touch-pan-y touch-pinch-zoom overflow-hidden"
        onTouchStart={(e) => { touch.current = e.touches.length === 1 && (visualViewport?.scale ?? 1) < 1.05 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null }}
        onTouchEnd={(e) => { const s = touch.current, t = e.changedTouches[0]; touch.current = null; if (!s) return; const dx = t.clientX - s.x; if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(t.clientY - s.y)) go(dx < 0 ? 1 : -1) }}>
        {thumb?.url && shown !== photo.id && <img src={thumb.url} alt="" className="absolute inset-0 size-full object-contain opacity-60 blur-sm" />}
        {link?.url && <img key={link.url} src={link.url} alt={`Photo by ${name(photo.created_by)}${place ? ` at ${place}` : ''}`} draggable={false} onLoad={() => { linkWorked(path); setShown(photo.id) }} onError={() => linkBroken(backend, path)}
          className={`absolute inset-0 size-full object-contain transition-opacity ${shown === photo.id ? '' : 'opacity-0'}`} />}
        {broken ? <div className="absolute inset-0 grid place-content-center gap-3 bg-black/60 p-6 text-center"><p>{link.state === 'missing' ? 'This photo file is missing.' : online ? 'Could not load this photo.' : 'No network. The full photo needs a connection.'}</p>
          <button type="button" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-white/15 px-4 font-semibold" onClick={() => retryLink(backend, path)}><RotateCw className="size-5" aria-hidden />Try again</button></div>
          : shown !== photo.id && <LoaderCircle className="absolute inset-0 m-auto size-8 animate-spin" aria-label="Loading photo" />}
      </div>
      <div className="grid gap-2 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-3"><button type="button" aria-label="Previous photo" disabled={at === 0} onClick={() => go(-1)} className={round}><ChevronLeft className="size-6" /></button>
          <div className="flex-1 text-center"><p className="truncate font-semibold">{place ?? dayLabel(photo.taken_on)}</p><p className="truncate text-sm text-white/75">{place && `${dayLabel(photo.taken_on)}, `}by {name(photo.created_by)}</p></div>
          <button type="button" aria-label="Next photo" disabled={at === photos.length - 1} onClick={() => go(1)} className={round}><ChevronRight className="size-6" /></button></div>
        {canEdit(photo) && <div className="flex justify-center gap-2">
          <button type="button" disabled={busy || !online} onClick={() => setEditing(true)} className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold disabled:opacity-40"><Pencil className="size-4" aria-hidden />Edit</button>
          <button type="button" disabled={busy || !online} onClick={() => void del()} className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold disabled:opacity-40"><Trash2 className="size-4" aria-hidden />Delete</button></div>}
        <p role="status" className="text-center text-sm empty:hidden">{note}</p>
        {error && <div role="alert" className="rounded-2xl bg-white/15 p-3 text-sm">{error} {link?.url && error.startsWith('Could not download') && <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold underline">Open photo</a>}</div>}
      </div></div></dialog>
    {editing && <EditPhoto photo={photo} onClose={() => setEditing(false)} />}</>
}

function EditPhoto({ photo, onClose }: { photo: Photo; onClose: () => void }) {
  const { update, online } = useTrip(), { toast } = useFeedback()
  const [day, setDay] = useState(photo.taken_on), [place, setPlace] = useState(photo.place_id ?? ''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const save = async () => {
    if (!day) return setError('Choose a day.')
    setBusy(true); setError('')
    try { await update('photos', photo.id, { taken_on: day, place_id: place || null }); toast('Photo updated'); onClose() } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return <Sheet title="Edit photo" onClose={onClose}><Input label="Day" type="date" value={day} onChange={(e) => setDay(e.target.value)} /><PlaceSelect value={place} onChange={setPlace} /><ErrorNote>{error}</ErrorNote><Button busy={busy} disabled={!online} onClick={() => void save()}>Save</Button></Sheet>
}
