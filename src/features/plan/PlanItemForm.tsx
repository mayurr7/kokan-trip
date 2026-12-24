import { type FormEvent, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button, ErrorNote, Input, Select, Sheet, Textarea, useFeedback } from '../../components/ui'
import { safeUrl, tripDays } from '../../lib/format'
import { useTrip } from '../../lib/store'
import type { Id, PlanItem } from '../../lib/types'
import { approval } from './logic'
import { DayOptions, OfflineNote, useSaveRow } from './shared'

export function PlanItemForm({ item, start, onClose }: { item?: PlanItem; start?: { day?: string; title?: string; place_id?: Id }; onClose: () => void }) {
  const { data, me, online, remove } = useTrip()
  const { toast, confirm } = useFeedback()
  const { busy, error, setError, run, save } = useSaveRow('plan_items', item)
  const days = tripDays(data.trip.start_date, data.trip.end_date)
  const [day, setDay] = useState(item?.day ?? start?.day ?? days[0] ?? '')
  const [time, setTime] = useState(item?.time?.slice(0, 5) ?? '')
  const [title, setTitle] = useState(item?.title ?? start?.title ?? '')
  const [placeId, setPlaceId] = useState(item?.place_id ?? start?.place_id ?? '')
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [link, setLink] = useState(item?.maps_url ?? '')
  const places = data.places.filter((p) => p.id === item?.place_id || approval(p.id, data.place_votes, me.id).approved)

  const pickPlace = (id: string) => {
    setPlaceId(id)
    const place = data.places.find((p) => p.id === id)
    if (place && !title.trim()) setTitle(place.name)
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return setError('Write what you will do.')
    if (!day) return setError('Choose a day.')
    if (link.trim() && !safeUrl(link)) return setError('The map link must start with https://')
    if (await save({ day, time: time || null, title: title.trim(), place_id: placeId || null, notes: notes.trim() || null, maps_url: safeUrl(link) })) { toast(item ? 'Plan updated' : 'Added to plan'); onClose() }
  }
  const del = async () => {
    if (!item || !(await confirm({ title: 'Delete from plan?', text: item.title, yes: 'Delete' }))) return
    if (await run(() => remove('plan_items', item.id))) { toast('Deleted from plan'); onClose() }
  }
  return <Sheet title={item ? 'Edit plan' : 'Add to plan'} onClose={() => { if (!busy) onClose() }}>
    <form onSubmit={submit} noValidate className="grid gap-4">
      <Input label="What" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Select label="Day" value={day} onChange={(e) => setDay(e.target.value)}><DayOptions days={days} current={day} /></Select>
        <Input label="Time (optional)" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <Select label="Place (optional)" value={placeId} onChange={(e) => pickPlace(e.target.value)} hint="Only places with 3 OKs are listed.">
        <option value="">No place</option>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
      <Textarea label="Notes (optional)" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      <Input label="Map link (optional)" type="url" inputMode="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
      <ErrorNote>{error}</ErrorNote><OfflineNote />
      <Button type="submit" busy={busy} disabled={!online}>Save</Button>
      {item && <Button kind="danger" disabled={busy || !online} onClick={() => void del()}><Trash2 className="size-5" aria-hidden />Delete</Button>}
    </form>
  </Sheet>
}
