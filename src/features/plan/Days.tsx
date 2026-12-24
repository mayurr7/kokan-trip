import { useState } from 'react'
import { MapPin, Pencil, Plus, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cx } from '../../components/ui'
import { dayLabel, safeUrl } from '../../lib/format'
import { useTrip } from '../../lib/store'
import { APPROVALS_NEEDED, type PlanItem } from '../../lib/types'
import { approval, mapsSearch, planDays, timeLabel } from './logic'
import { PlanItemForm } from './PlanItemForm'
import { External, IconButton, OfflineNote, useToday } from './shared'

export function PlanEntry({ item, showDay, onEdit }: { item: PlanItem; showDay?: boolean; onEdit?: () => void }) {
  const { data, me } = useTrip()
  const place = data.places.find((p) => p.id === item.place_id)
  const votes = place && approval(place.id, data.place_votes, me.id)
  const map = safeUrl(item.maps_url) ?? safeUrl(place?.maps_url) ?? (place ? mapsSearch(place.name) : null)
  return <li className="grid grid-cols-[4.5rem_1fr_auto] gap-x-3 py-3">
    <p className="text-sm font-semibold text-sea">{showDay && <span className="block text-ink">{dayLabel(item.day)}</span>}{item.time ? timeLabel(item.time) : <span className="text-soft">Any time</span>}</p>
    <div>
      <p className="font-semibold break-words">{item.title}</p>
      {place && place.name !== item.title && <p className="text-sm break-words text-soft">{place.name}</p>}
      {item.notes && <p className="text-sm break-words whitespace-pre-line text-soft">{item.notes}</p>}
      {votes && !votes.approved && <Link to="/plan?tab=places" className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-bad"><TriangleAlert className="size-4 shrink-0" aria-hidden />Needs OKs again ({votes.count} of {APPROVALS_NEEDED})</Link>}
      {map && <div><External href={map} className="text-sm"><MapPin className="size-4" aria-hidden />Open in Maps</External></div>}
    </div>
    {onEdit && <IconButton label={`Edit ${item.title}`} onClick={onEdit}><Pencil className="size-4" /></IconButton>}
  </li>
}

export function Days() {
  const { data, online, canEdit } = useTrip()
  const today = useToday()
  const [form, setForm] = useState<{ item?: PlanItem; day?: string } | null>(null)
  return <><OfflineNote />
    {planDays(data.plan_items, data.trip).map(({ day, inTrip, items }) => {
      const label = dayLabel(day), now = day === today
      return <section key={day} aria-label={label} className={cx('overflow-hidden rounded-3xl bg-card ring-line', now ? 'ring-2 ring-sea' : 'ring-1')}>
        <header className={cx('flex items-center gap-3 py-1 pr-2 pl-4', now ? 'bg-sea text-onsea' : 'bg-wash')}>
          <h2 className="flex-1 text-base">{label}{now && ', today'}{!inTrip && <span className="block text-sm font-medium text-bad">Outside the trip dates</span>}{!items.length && <span className={cx('block text-sm font-normal', now ? '' : 'text-soft')}>Nothing planned yet</span>}</h2>
          <button type="button" aria-label={`Add to ${label}`} disabled={!online} onClick={() => setForm({ day })} className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold disabled:opacity-50"><Plus className="size-5" aria-hidden />Add</button>
        </header>
        {items.length > 0 && <ul className="divide-y divide-line px-4">{items.map((i) => <PlanEntry key={i.id} item={i} onEdit={canEdit(i) && online ? () => setForm({ item: i }) : undefined} />)}</ul>}
      </section>
    })}
    {form && <PlanItemForm item={form.item} start={{ day: form.day }} onClose={() => setForm(null)} />}
  </>
}
