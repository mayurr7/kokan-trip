import type { ReactNode } from 'react'
import { useTrip } from '../lib/store'
import { cx } from './ui'

const colours = ['#0b6a70', '#b4471f', '#7a4fa3', '#b0306a', '#2d6a3e', '#2b5c9e', '#8a5a00', '#5b4636']
export const Face = ({ name, index, className }: { name: string; index: number; className?: string }) =>
  <span aria-hidden style={{ backgroundColor: colours[Math.max(0, index) % colours.length] }} className={cx('grid size-10 shrink-0 place-items-center rounded-full text-base font-bold text-white', className)}>{[...name.trim()][0]?.toUpperCase()}</span>
/** Each friend keeps the same colour on every screen. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return <Face name={name} index={useTrip().data.members.findIndex((m) => m.name === name)} className={className} />
}

export const PersonGrid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-3 gap-2">{children}</div>
/** A friend to tap on. "radio" picks one, "checkbox" picks several. */
export function PersonTile({ name, note, type, group, on, onChange }: { name: string; note?: string; type: 'radio' | 'checkbox'; group: string; on: boolean; onChange: () => void }) {
  return <label className={cx('relative grid cursor-pointer justify-items-center gap-1 rounded-2xl p-2 text-center ring-inset focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-sun', on ? 'bg-wash ring-2 ring-sea' : 'bg-bg ring-1 ring-line')}>
    <input type={type} name={group} checked={on} onChange={onChange} className="absolute inset-0 z-10 size-full cursor-pointer appearance-none rounded-2xl opacity-0" />
    <Avatar name={name} className={cx(!on && type === 'checkbox' && 'opacity-45')} />
    <span className={cx('max-w-full truncate text-sm font-semibold', !on && type === 'checkbox' && 'text-soft')}>{name}</span>
    {note !== undefined && <span className="text-xs text-soft tabular-nums">{note}</span>}</label>
}
