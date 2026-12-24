import { type FormEvent, useState } from 'react'
import type { Backend } from '../lib/backend'
import { BackendError } from '../lib/backend'
import type { Id, Member } from '../lib/types'
import { Button, Chip, ErrorNote, Input } from '../components/ui'

export default function Join({ backend, onJoined }: { backend: Backend; onJoined: (id: Id) => void }) {
  const [code, setCode] = useState(''), [pin, setPin] = useState(''), [again, setAgain] = useState('')
  const [members, setMembers] = useState<Member[] | null>(null), [who, setWho] = useState<Member | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await fn() } catch (e) { setError(e instanceof BackendError && e.kind !== 'network' ? e.message : 'Could not connect. Check your network and try again.') } finally { setBusy(false) }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!members) return void run(async () => setMembers(await backend.listMembers(code)))
    if (!who) return setError('Choose your name.')
    if (!/^\d{4}$/.test(pin)) return setError('Enter a 4-digit PIN.')
    if (!who.joined && pin !== again) return setError('The two PINs do not match.')
    void run(async () => { const r = await backend.join(code, who.id, pin); if (r.ok) onJoined(r.member_id); else { setError(r.message); setPin('') } })
  }
  return <div className="min-h-dvh bg-sea">
    <svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMax slice" className="block h-[34dvh] w-full" aria-hidden>
      <rect width="400" height="240" fill="#ffd98a" /><circle cx="270" cy="112" r="42" fill="#ff8f4a" />
      <path d="M0 122q70-46 132-8t128 4 140-6v128H0z" fill="#3c8f86" /><path d="M0 152q50-22 100 0t100 0 100 0 100 0v88H0z" fill="#1fa39a" />
      <path d="M150 164h74l-14 20h-48z" fill="#7a3b1d" /><path d="M186 160v-62l34 58z" fill="#fff7e6" /><path d="M182 160v-50l-22 46z" fill="#ffe3b0" />
      <path d="M0 186q50-22 100 0t100 0 100 0 100 0v54H0z" fill="#0b6a70" />
      <path d="M44 214q10-60 4-112" stroke="#5b3a1e" strokeWidth="9" fill="none" /><path d="M48 102q-40-20-52 14 28-18 52-14 44-24 62 8-32-14-62-8-14-36 22-44-20 18-22 44-20-34-46-24 30 4 46 24z" fill="#14594a" />
    </svg>
    <form onSubmit={submit} className="relative -mt-4 grid min-h-[68dvh] content-start gap-4 rounded-t-3xl bg-card p-6 sm:mx-auto sm:max-w-lg">
      <h1>Kokan Trip</h1>
      {!members ? <Input label="Trip code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" required hint="Ask Mayur for the code." />
        : <><fieldset className="grid gap-2"><legend className="mb-2 font-semibold">Who are you?</legend><div className="flex flex-wrap gap-2">{members.map((m) => <Chip key={m.id} on={who?.id === m.id} onClick={() => { setWho(m); setPin(''); setAgain(''); setError('') }}>{m.name}</Chip>)}</div></fieldset>
          {who && <Input key={who.id} label={who.joined ? 'Your PIN' : 'Choose a 4-digit PIN'} hint={who.joined ? 'Forgot it? Ask the admin to reset it.' : 'You need it to join from another phone.'} type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />}
          {who && !who.joined && <Input label="Repeat the PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))} />}</>}
      <ErrorNote>{error}</ErrorNote>
      <Button type="submit" busy={busy}>{members ? 'Join trip' : 'Continue'}</Button>
      {members && <Button kind="plain" onClick={() => { setMembers(null); setWho(null); setError('') }}>Use another code</Button>}
    </form>
  </div>
}
