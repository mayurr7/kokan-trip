import { type FormEvent, useState } from 'react'
import { CalendarPlus, Check, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, Card, cx, Empty, ErrorNote, Input, Select, Sheet, Textarea, useFeedback } from '../../components/ui'
import { dayLabel, safeUrl, tripDays } from '../../lib/format'
import { useTrip } from '../../lib/store'
import { APPROVALS_NEEDED, type Place } from '../../lib/types'
import { approval, findSimilar, mapsSearch, sortItems } from './logic'
import { PlanItemForm } from './PlanItemForm'
import { DayOptions, External, IconButton, OfflineNote, useAction, useSaveRow, useToday } from './shared'

/** One dot for each OK that is needed. */
const Dots = ({ count }: { count: number }) => <span className="flex gap-1" aria-hidden>{Array.from({ length: APPROVALS_NEEDED }, (_, i) =>
  <span key={i} className={cx('size-3 rounded-full', i < count ? 'bg-good' : 'ring-2 ring-line ring-inset')} />)}</span>

export function OkButton({ place, compact }: { place: Place; compact?: boolean }) {
  const { data, me, online, setVote } = useTrip()
  const { toast } = useFeedback()
  const { busy, error, run } = useAction()
  const { mine } = approval(place.id, data.place_votes, me.id)
  const toggle = async () => { if (await run(() => setVote(place.id, !mine))) toast(mine ? 'Your OK is removed' : 'Your OK is saved') }
  return <div className={cx('grid gap-2', !compact && 'flex-1')}>
    <Button kind={mine ? 'soft' : 'primary'} aria-label={`${mine ? 'Remove my OK for' : 'OK for'} ${place.name}`} busy={busy} disabled={!online} onClick={() => void toggle()}>
      {!busy && !mine && <Check className="size-5" aria-hidden />}{mine ? 'Remove my OK' : 'OK'}</Button>
    <ErrorNote>{error}</ErrorNote></div>
}

function PlaceForm({ place, onClose }: { place?: Place; onClose: () => void }) {
  const { data, online, remove } = useTrip()
  const { toast, confirm } = useFeedback()
  const { busy, error, setError, run, save } = useSaveRow('places', place)
  const [name, setName] = useState(place?.name ?? ''), [link, setLink] = useState(place?.maps_url ?? '')
  const [note, setNote] = useState(place?.note ?? ''), [day, setDay] = useState(place?.preferred_day ?? '')
  // While saving, the new place itself can already be in the list.
  const similar = busy ? [] : findSimilar(name, data.places, place?.id)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Write the name of the place.')
    if (link.trim() && !safeUrl(link)) return setError('The map link must start with https://')
    if (await save({ name: name.trim(), maps_url: safeUrl(link), note: note.trim() || null, preferred_day: day || null })) { toast(place ? 'Place updated' : 'Place suggested'); onClose() }
  }
  const del = async () => {
    if (!place) return
    const planned = data.plan_items.some((i) => i.place_id === place.id)
    if (!(await confirm({ title: `Delete ${place.name}?`, text: planned ? 'Its OKs are deleted too. The plan entry stays, without this place.' : 'Its OKs are deleted too.', yes: 'Delete' }))) return
    if (await run(() => remove('places', place.id))) { toast('Place deleted'); onClose() }
  }
  return <Sheet title={place ? 'Edit place' : 'Suggest a place'} onClose={() => { if (!busy) onClose() }}>
    <form onSubmit={submit} noValidate className="grid gap-4">
      <Input label="Name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      {similar.length > 0 && <p role="status" className="rounded-2xl bg-sun px-3 py-2 text-sm font-medium text-[#2b2000]">Already in the list: {similar.map((p) => p.name).join(', ')}. Check that this is a different place.</p>}
      <Input label="Map link (optional)" type="url" inputMode="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
      <Select label="Preferred day (optional)" value={day} onChange={(e) => setDay(e.target.value)}><option value="">Any day</option><DayOptions days={tripDays(data.trip.start_date, data.trip.end_date)} current={day} /></Select>
      <Textarea label="Note (optional)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      <ErrorNote>{error}</ErrorNote><OfflineNote />
      <Button type="submit" busy={busy} disabled={!online}>{place ? 'Save' : 'Suggest place'}</Button>
      {place && <Button kind="danger" disabled={busy || !online} onClick={() => void del()}><Trash2 className="size-5" aria-hidden />Delete</Button>}
    </form>
  </Sheet>
}

export function Places() {
  const { data, me, online, name, canEdit } = useTrip()
  const today = useToday()
  const [form, setForm] = useState<{ place?: Place } | null>(null), [adding, setAdding] = useState<Place | null>(null)
  const all = [...data.places].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((place) => ({ place, ok: approval(place.id, data.place_votes, me.id) }))
  const days = tripDays(data.trip.start_date, data.trip.end_date)
  const groups = [['Waiting for OKs', all.filter((p) => !p.ok.approved)], ['Approved', all.filter((p) => p.ok.approved)]] as const
  return <><OfflineNote />
    <Button disabled={!online} onClick={() => setForm({})}><Plus className="size-5" aria-hidden />Suggest a place</Button>
    {!all.length && <Empty title="No places yet"><p className="text-soft">Anyone can suggest a place. It is approved when {APPROVALS_NEEDED} people say OK.</p></Empty>}
    {groups.map(([title, list]) => list.length > 0 && <section key={title} className="grid gap-3"><h2>{title}</h2>
      {list.map(({ place, ok }) => {
        const planned = sortItems(data.plan_items.filter((i) => i.place_id === place.id))
        return <Card key={place.id} className="grid gap-3">
          <div className="flex items-start gap-3">
            <div className="flex-1"><h3 className="text-lg font-bold break-words">{place.name}</h3>
              <p className="text-sm text-soft">Suggested by {name(place.created_by)}{place.preferred_day && `, for ${dayLabel(place.preferred_day)}`}</p></div>
            {canEdit(place) && <IconButton label={`Edit ${place.name}`} disabled={!online} onClick={() => setForm({ place })}><Pencil className="size-4" /></IconButton>}
          </div>
          {place.note && <p className="break-words whitespace-pre-line">{place.note}</p>}
          <div className="flex items-center gap-3 text-sm"><Dots count={ok.count} />
            <p><span className="font-semibold">{ok.approved ? `${ok.count} OKs` : `${ok.count} of ${APPROVALS_NEEDED} OK`}</span>{ok.count > 0 && `: ${ok.voters.map((id) => (id === me.id ? 'You' : name(id))).join(', ')}`}</p></div>
          {planned.length > 0 && <p className="text-sm font-semibold text-good">In the plan: {[...new Set(planned.map((i) => dayLabel(i.day)))].join('; ')}</p>}
          <External href={safeUrl(place.maps_url) ?? mapsSearch(place.name)} className="justify-self-start"><MapPin className="size-5" aria-hidden />Open in Maps</External>
          <div className="flex flex-wrap items-start gap-3">
            {ok.approved && <Button className="flex-1" kind={planned.length ? 'soft' : 'primary'} disabled={!online} onClick={() => setAdding(place)}><CalendarPlus className="size-5" aria-hidden />{planned.length ? 'Add again' : 'Add to plan'}</Button>}
            <OkButton place={place} />
          </div>
        </Card>
      })}
    </section>)}
    {form && <PlaceForm place={form.place} onClose={() => setForm(null)} />}
    {adding && <PlanItemForm start={{ title: adding.name, place_id: adding.id, day: adding.preferred_day ?? (days.includes(today) ? today : undefined) }} onClose={() => setAdding(null)} />}
  </>
}
