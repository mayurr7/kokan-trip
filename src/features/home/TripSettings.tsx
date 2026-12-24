import { type FormEvent, useState } from 'react'
import { Button, ErrorNote, Input, Select, Sheet, useFeedback } from '../../components/ui'
import { moneyInput, parseMoney, safeUrl, tripDays } from '../../lib/format'
import { useTrip } from '../../lib/store'
import type { Member } from '../../lib/types'
import { OfflineNote, useAction, useSaveRow } from '../plan/shared'

/** Empty means not decided (null). Undefined means the text is not a usable amount. */
const optionalMoney = (text: string) => (text.trim() ? parseMoney(text) || undefined : null)

export function TripForm({ onClose }: { onClose: () => void }) {
  const { data: { trip, members }, online, updateTrip } = useTrip()
  const { toast } = useFeedback()
  const { busy, error, setError, run } = useAction()
  const [f, setF] = useState({
    name: trip.name, start: trip.start_date, end: trip.end_date, drive: trip.drive_url ?? '', holder: trip.pool_holder ?? '',
    budget: trip.budget_paise ? moneyInput(trip.budget_paise) : '', advance: trip.advance_paise ? moneyInput(trip.advance_paise) : '',
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((old) => ({ ...old, [k]: e.target.value }))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const budget = optionalMoney(f.budget), advance = optionalMoney(f.advance)
    if (!f.name.trim()) return setError('Write the trip name.')
    if (!f.start || !f.end) return setError('Choose both dates.')
    if (f.end < f.start) return setError('The last day is before the first day.')
    if (tripDays(f.start, f.end).at(-1) !== f.end) return setError('The trip can be 60 days at most.')
    if (budget === undefined) return setError('Enter the budget as an amount, or leave it empty.')
    if (advance === undefined) return setError('Enter the advance as an amount, or leave it empty.')
    if (f.drive.trim() && !safeUrl(f.drive)) return setError('The Drive link must start with https://')
    if (await run(() => updateTrip({ name: f.name.trim(), start_date: f.start, end_date: f.end, budget_paise: budget, advance_paise: advance, drive_url: safeUrl(f.drive), pool_holder: f.holder || null }))) { toast('Trip details saved'); onClose() }
  }
  return <Sheet title="Edit trip" onClose={() => { if (!busy) onClose() }}><form onSubmit={submit} noValidate className="grid gap-4">
    <Input label="Trip name" value={f.name} maxLength={60} onChange={set('name')} />
    <Input label="First day" type="date" value={f.start} onChange={set('start')} />
    <Input label="Last day" type="date" value={f.end} onChange={set('end')} />
    <Input label="Budget per person (₹)" inputMode="decimal" value={f.budget} onChange={set('budget')} hint="Leave empty if not decided." />
    <Input label="Advance per person (₹)" inputMode="decimal" value={f.advance} onChange={set('advance')} hint="Leave empty if not decided." />
    <Select label="Who keeps the advance money" value={f.holder} onChange={set('holder')} hint={`If not chosen, it is counted with ${members[0]?.name}.`}>
      <option value="">Not chosen</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
    <Input label="Google Drive folder link" type="url" inputMode="url" placeholder="https://" value={f.drive} onChange={set('drive')} hint="Set the folder so your friends can open it." />
    <ErrorNote>{error}</ErrorNote><OfflineNote />
    <Button type="submit" busy={busy} disabled={!online}>Save</Button>
  </form></Sheet>
}

export function MemberForm({ member, onClose }: { member?: Member; onClose: () => void }) {
  const { data, online } = useTrip()
  const { toast } = useFeedback()
  const { busy, error, setError, save } = useSaveRow('members', member)
  const [name, setName] = useState(member?.name ?? '')
  const [known] = useState(data.members)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const clean = name.trim().replace(/\s+/g, ' ')
    if (!clean) return setError('Write a name.')
    if (known.some((m) => m.id !== member?.id && m.name.toLowerCase() === clean.toLowerCase())) return setError('This name is already used. Add a last name or initial.')
    if (await save({ name: clean }, { is_admin: false, joined: false })) { toast(member ? 'Name changed' : `${clean} added`); onClose() }
  }
  return <Sheet title={member ? 'Change name' : 'Add friend'} onClose={() => { if (!busy) onClose() }}><form onSubmit={submit} noValidate className="grid gap-4">
    <Input label="Name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} hint={member ? undefined : 'They join with the trip code and choose their own PIN.'} />
    <ErrorNote>{error}</ErrorNote><OfflineNote />
    <Button type="submit" busy={busy} disabled={!online}>{member ? 'Save' : 'Add friend'}</Button>
  </form></Sheet>
}
