import { useEffect, useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { CalendarDays, CloudOff, House, Images, Menu, ReceiptIndianRupee } from 'lucide-react'
import type { Backend } from './lib/backend'
import { demoBackend } from './lib/demo'
import { supabaseBackend } from './lib/supabase'
import { TripProvider, useTrip } from './lib/store'
import type { Id } from './lib/types'
import { Button, cx, ErrorNote } from './components/ui'
import { useWaitingForMe } from './features/plan/shared'
import Join from './pages/Join'
import Home from './pages/Home'
import Expenses from './pages/Expenses'
import Settle from './pages/Settle'
import Gallery from './pages/Gallery'
import Plan from './pages/Plan'
import More from './pages/More'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined
// The demo can only run on a developer's machine, never on the published site.
const backend: Backend | null = url && key ? supabaseBackend(url, key) : import.meta.env.DEV ? demoBackend() : null
const LAST = 'kokan-member'

const Centre = ({ children }: { children: React.ReactNode }) => <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6 text-center">{children}</main>

export default function App() {
  const [member, setMember] = useState<Id | null | undefined>(undefined)
  useEffect(() => {
    // Without network, trust the last member on this phone: it only unlocks the copy already saved here.
    backend?.session().catch(() => localStorage.getItem(LAST)).then(setMember)
  }, [])
  if (!backend) return <Centre><h1>Setup is not finished</h1><p>The Supabase URL and key are missing. Follow SETUP.md.</p></Centre>
  if (member === undefined) return <Centre><p>Opening trip…</p></Centre>
  if (!member) return <Join backend={backend} onJoined={(id) => { localStorage.setItem(LAST, id); setMember(id) }} />
  return <TripProvider key={member} backend={backend} memberId={member} onSignedOut={() => { localStorage.removeItem(LAST); setMember(null) }}
    fallback={(error, retry) => <Centre>{error ? <><ErrorNote>{error}</ErrorNote><Button onClick={retry}>Try again</Button></> : <p>Loading trip…</p>}</Centre>}>
    <Shell />
  </TripProvider>
}

const tabs = [['/', 'Home', House], ['/expenses', 'Expenses', ReceiptIndianRupee], ['/gallery', 'Photos', Images], ['/plan', 'Plan', CalendarDays], ['/more', 'More', Menu]] as const

function Shell() {
  const { backend, online, stale, queue, retryQueue } = useTrip()
  const waiting = useWaitingForMe()
  const failed = queue.some((q) => q.error)
  return <div className="mx-auto min-h-dvh max-w-3xl pb-28">
    {backend.demo && <p className="bg-sun px-4 py-1 text-center text-sm font-semibold text-[#2b2000]">Demo with sample data. Nothing is shared.</p>}
    {(!online || stale) && <p role="status" className="flex items-center justify-center gap-2 bg-wash px-4 py-2 text-sm font-semibold"><CloudOff className="size-4" aria-hidden />{online ? 'Showing the copy saved on this phone' : 'No network. New expenses will be saved on this phone'}</p>}
    {queue.length > 0 && <div className="flex items-center justify-between gap-3 bg-sun px-4 py-2 text-sm font-semibold text-[#2b2000]"><span>{failed ? 'Some expenses could not sync. Check Expenses.' : `${queue.length} waiting to sync`}</span><button type="button" className="min-h-11 px-2 underline" onClick={() => void retryQueue()}>Try now</button></div>}
    <main className="grid gap-4 p-4">
      <Routes>
        <Route path="/" element={<Home />} /><Route path="/expenses" element={<Expenses />} /><Route path="/settle" element={<Settle />} />
        <Route path="/gallery" element={<Gallery />} /><Route path="/plan" element={<Plan />} /><Route path="/more" element={<More />} /><Route path="*" element={<Home />} />
      </Routes>
    </main>
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card pb-[env(safe-area-inset-bottom)]"><div className="mx-auto grid max-w-3xl grid-cols-5">
      {tabs.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cx('grid min-h-16 place-items-center content-center gap-1 text-[13px] font-semibold', isActive ? 'text-sea' : 'text-soft')}><span className="relative"><Icon className="size-6" aria-hidden />{to === '/plan' && waiting > 0 && <span className="absolute -top-1.5 -right-3 grid min-w-5 place-items-center rounded-full bg-sun px-1 text-xs text-[#2b2000]"><span className="sr-only">Places waiting for your OK: </span>{waiting}</span>}</span>{label}</NavLink>)}
    </div></nav>
  </div>
}
