import { useTrip } from '../../lib/store'
import { dayLabel } from '../../lib/format'
import { countdown } from '../plan/logic'

/** Day colour, dusk colour. */
const c = (day: string, dusk: string) => ({ fill: `light-dark(${day}, ${dusk})` })
const leaf = c('#14594a', '#082a2c'), wall = c('#7a3b1d', '#4a2216')

function Palm({ x, y, size, lean }: { x: number; y: number; size: number; lean: number }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path d={`M-4 0Q${lean / 4} -50 ${lean - 2} -98h5Q${lean / 4 + 8} -50 5 0z`} style={c('#5b3a1e', '#1d1712')} />
    <g transform={`translate(${lean} -98)`} style={leaf}>{[1, -1].map((side) => [-48, -14, 22, 52].map((turn) =>
      <path key={side + ':' + turn} transform={`scale(${side} 1) rotate(${turn})`} d="M0 0Q24 -20 52 5Q26 -5 0 7z" />))}</g>
  </g>
}

export function Hero({ today }: { today: string }) {
  const { trip } = useTrip().data
  return <header className="relative -mx-4 -mt-4 overflow-hidden sm:mx-0 sm:mt-0 sm:rounded-3xl">
    <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice" className="block aspect-[4/3] max-h-[24rem] w-full" aria-hidden>
      <rect width="400" height="300" style={c('#ffd98a', '#12304a')} />
      <circle cx="236" cy="150" r="78" style={c('#ffc873', '#1d4259')} /><circle cx="236" cy="150" r="46" style={c('#ff8f4a', '#ffb454')} />
      <path d="M0 176q60-40 126-14t126 2 148-4v60H0z" style={c('#63a896', '#1b4d5a')} />
      <path d="M0 190h400v110H0z" style={c('#1fa39a', '#12606a')} />
      <path d="M400 128h-84q-10 4-12 20l-12 12q-4 22-14 30l-14 26h136z" style={c('#c25a30', '#7f3a24')} />
      <path d="M400 150l-40 6-14 24-22 8-10 28h86z" style={c('#9c4322', '#602a1a')} />
      <path d="M400 122h-86q-8 2-8 9 24 7 46 2t48 3z" style={c('#2f7a5c', '#164a42')} />
      <path d="M318 124V96h7v6h7v-6h7v6h7v-6h7v14h9V84h8v7h8v-7h8v7h8v-7h6v40z" style={wall} />
      <path d="M340 124v-9q5-7 10 0v9z" style={c('#ffd98a', '#ffb454')} />
      <path d="M377 84V56h2.500v28z" style={wall} /><path d="M379 56l19 6-19 7z" style={c('#e8641b', '#e8641b')} />
      <path d="M0 218q50-14 100 0t100 0 100 0 100 0v82H0z" style={c('#0f7f82', '#0d4a55')} />
      <path d="M142 207h72l-13 18h-46z" style={wall} /><path d="M180 203v-58l33 55z" style={c('#fff7e6', '#f3e3c3')} /><path d="M176 203v-46l-22 43z" style={c('#ffe3b0', '#cdb68c')} />
      <path d="M0 246q50-14 100 0t100 0 100 0 100 0v54H0z" style={c('#0b6a70', '#0a3943')} />
      <path d="M0 262q70-20 150 4t160 34H0z" style={c('#f3d597', '#2c4744')} />
      <Palm x={38} y={284} size={1} lean={16} /><Palm x={86} y={290} size={0.72} lean={-10} />
    </svg>
    <div className="absolute inset-x-0 top-0 p-4 text-[light-dark(#3b2106,#fff4dc)]">
      <h1 className="text-lg break-words">{trip.name}</h1>
      <p className="text-4xl font-extrabold tracking-tight">{countdown(trip.start_date, trip.end_date, today)}</p>
      <p className="mt-1 font-semibold">{dayLabel(trip.start_date)} to {dayLabel(trip.end_date)}</p>
    </div>
  </header>
}
