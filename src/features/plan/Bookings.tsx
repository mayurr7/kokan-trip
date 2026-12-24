import { type FormEvent, useState } from 'react'
import { MapPin, Pencil, Phone, Plus, Trash2 } from 'lucide-react'
import { Button, Card, cx, Empty, ErrorNote, Input, Sheet, Textarea, useFeedback } from '../../components/ui'
import { dayLabel, money, moneyInput, parseMoney } from '../../lib/format'
import { useTrip } from '../../lib/store'
import type { Booking } from '../../lib/types'
import { mapsSearch, telHref, timeLabel } from './logic'
import { External, IconButton, OfflineNote, useSaveRow } from './shared'

export const checkInLabel = (at: string) => `${dayLabel(at.slice(0, 10))}, ${timeLabel(at.slice(11, 16))}`
export function PhoneLink({ phone }: { phone: string }) {
  const href = telHref(phone)
  const text = <><Phone className="size-5 shrink-0" aria-hidden /><span className="break-words">{phone}</span></>
  return href ? <a href={href} className="inline-flex min-h-11 items-center gap-2 font-semibold text-sea">{text}</a> : <p className="flex min-h-11 items-center gap-2">{text}</p>
}

function BookingForm({ booking, onClose }: { booking?: Booking; onClose: () => void }) {
  const { online, remove } = useTrip()
  const { toast, confirm } = useFeedback()
  const { busy, error, setError, run, save } = useSaveRow('bookings', booking)
  const [f, setF] = useState({
    name: booking?.name ?? '', address: booking?.address ?? '', phone: booking?.phone ?? '', check_in: booking?.check_in?.slice(0, 16) ?? '',
    total: booking ? moneyInput(booking.total_paise) : '', advance: booking ? moneyInput(booking.advance_paise) : '', notes: booking?.notes ?? '',
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((old) => ({ ...old, [k]: e.target.value }))
  const total = parseMoney(f.total), advance = f.advance.trim() ? parseMoney(f.advance) : 0
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.name.trim()) return setError('Write the name of the stay.')
    if (total === null) return setError('Enter the total amount, for example 12000.')
    if (advance === null) return setError('Enter the advance as an amount, for example 3000.')
    if (advance > total) return setError('The advance is more than the total.')
    const text = (s: string) => s.trim() || null
    if (await save({ name: f.name.trim(), address: text(f.address), phone: text(f.phone), check_in: f.check_in || null, total_paise: total, advance_paise: advance, notes: text(f.notes) })) { toast(booking ? 'Booking updated' : 'Booking added'); onClose() }
  }
  const del = async () => {
    if (!booking || !(await confirm({ title: 'Delete this booking?', text: booking.name, yes: 'Delete' }))) return
    if (await run(() => remove('bookings', booking.id))) { toast('Booking deleted'); onClose() }
  }
  return <Sheet title={booking ? 'Edit booking' : 'Add booking'} onClose={() => { if (!busy) onClose() }}>
    <form onSubmit={submit} noValidate className="grid gap-4">
      <Input label="Name of stay" value={f.name} maxLength={120} onChange={set('name')} />
      <Input label="Address (optional)" value={f.address} maxLength={300} onChange={set('address')} />
      <Input label="Phone (optional)" type="tel" value={f.phone} maxLength={40} onChange={set('phone')} />
      <Input label="Check-in (optional)" type="datetime-local" value={f.check_in} onChange={set('check_in')} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Total (₹)" inputMode="decimal" value={f.total} onChange={set('total')} />
        <Input label="Advance paid (₹)" inputMode="decimal" value={f.advance} onChange={set('advance')} />
      </div>
      {total !== null && advance !== null && advance <= total && <p className="text-sm font-semibold">Balance due: {money(total - advance)}</p>}
      <Textarea label="Notes (optional)" value={f.notes} maxLength={500} onChange={set('notes')} />
      <ErrorNote>{error}</ErrorNote><OfflineNote />
      <Button type="submit" busy={busy} disabled={!online}>Save</Button>
      {booking && <Button kind="danger" disabled={busy || !online} onClick={() => void del()}><Trash2 className="size-5" aria-hidden />Delete</Button>}
    </form>
  </Sheet>
}

export function Bookings() {
  const { data, online, canEdit } = useTrip()
  const [form, setForm] = useState<{ booking?: Booking } | null>(null)
  const list = [...data.bookings].sort((a, b) => (a.check_in ?? '9999').localeCompare(b.check_in ?? '9999'))
  return <><OfflineNote />
    <Button disabled={!online} onClick={() => setForm({})}><Plus className="size-5" aria-hidden />Add booking</Button>
    {!list.length && <Empty title="No bookings yet"><p className="text-soft">Add your stay with its phone number and the balance to pay.</p></Empty>}
    {list.map((b) => {
      const due = b.total_paise - b.advance_paise
      return <Card key={b.id} className="grid gap-3">
        <div className="flex items-start gap-3"><div className="flex-1"><h2 className="break-words">{b.name}</h2>
          <p className="text-sm font-semibold text-sea">{b.check_in ? `Check-in ${checkInLabel(b.check_in)}` : 'Check-in time not added'}</p></div>
          {canEdit(b) && <IconButton label={`Edit ${b.name}`} disabled={!online} onClick={() => setForm({ booking: b })}><Pencil className="size-4" /></IconButton>}</div>
        {b.address && <p className="break-words">{b.address}</p>}
        <div className="flex flex-wrap gap-x-6">{b.phone && <PhoneLink phone={b.phone} />}<External href={mapsSearch(b.name, b.address)}><MapPin className="size-5" aria-hidden />Open in Maps</External></div>
        <dl className="grid gap-1 rounded-2xl bg-wash p-3">
          {([['Total', b.total_paise], ['Advance paid', b.advance_paise], ['Balance due', due]] as const).map(([label, n], i) =>
            <div key={label} className={cx('flex justify-between gap-3', i === 2 && 'mt-1 border-t border-line pt-2 text-lg font-bold')}><dt>{label}</dt><dd className="tabular-nums">{money(n)}</dd></div>)}
        </dl>
        {b.notes && <p className="text-sm break-words whitespace-pre-line text-soft">{b.notes}</p>}
      </Card>
    })}
    {form && <BookingForm booking={form.booking} onClose={() => setForm(null)} />}
  </>
}
