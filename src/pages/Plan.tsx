import { useSearchParams } from 'react-router-dom'
import { Segmented } from '../components/ui'
import { Bookings } from '../features/plan/Bookings'
import { Days } from '../features/plan/Days'
import { useWaitingForMe } from '../features/plan/shared'
import { Places } from '../features/plan/Places'

const TABS = [['days', 'Days', Days], ['places', 'Places', Places], ['bookings', 'Bookings', Bookings]] as const
export default function Plan() {
  const [params, setParams] = useSearchParams()
  const [tab, , Section] = TABS.find(([id]) => id === params.get('tab')) ?? TABS[0]
  const waiting = useWaitingForMe()
  return <><h1>Plan</h1>
    <Segmented label="Plan sections" value={tab} onChange={(id) => setParams({ tab: id }, { replace: true })} options={TABS.map(([id, label]) => [id, label, id === 'places' ? waiting : 0] as const)} />
    <Section /></>
}
