import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { LoaderCircle, X } from 'lucide-react'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
export { cx }

const kinds = {
  primary: 'bg-sea text-onsea', soft: 'bg-wash text-ink', plain: 'text-sea',
  danger: 'border border-bad text-bad', sun: 'bg-sun text-[#2b2000]',
}
export function Button({ kind = 'primary', busy, className, children, disabled, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof kinds; busy?: boolean }) {
  return <button type="button" {...p} disabled={disabled || busy} className={cx('inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 font-semibold disabled:opacity-50', kinds[kind], className)}>
    {busy && <LoaderCircle className="size-5 animate-spin" aria-hidden />}{children}</button>
}
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => <section className={cx('rounded-3xl bg-card p-4 ring-1 ring-line', className)}>{children}</section>
export const Chip = ({ on, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) =>
  <button type="button" aria-pressed={!!on} {...p} className={cx('min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ring-1', on ? 'bg-sea text-onsea ring-sea' : 'bg-card text-ink ring-line', className)} />
/** One choice out of a few, across the full width. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string, number?])[]; onChange: (v: T) => void }) {
  return <div role="group" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-wash p-1">{options.map(([v, text, count]) =>
    <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cx('flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-1 text-sm font-semibold', v === value ? 'bg-sea text-onsea' : 'text-ink')}>{text}
      {!!count && <span className="grid min-w-5 place-items-center rounded-full bg-sun px-1 text-xs text-[#2b2000]">{count}</span>}</button>)}</div>
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="grid gap-3 rounded-3xl bg-wash p-6 text-center"><p className="font-semibold">{title}</p>{children}</div>
export const ErrorNote = ({ children }: { children: ReactNode }) => children ? <p role="alert" className="rounded-2xl bg-bad/10 p-3 text-sm font-medium text-bad">{children}</p> : null

const field = 'min-h-12 w-full rounded-2xl bg-bg px-3 text-base text-ink ring-1 ring-line'
const Label = ({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) =>
  <div className="grid gap-1"><label htmlFor={id} className="text-sm font-semibold">{label}</label>{children}{hint && <p className="text-sm text-soft">{hint}</p>}</div>
export function Input({ label, hint, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId(); return <Label id={id} label={label} hint={hint}><input id={id} {...p} className={cx(field, className)} /></Label>
}
export function Select({ label, hint, className, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string }) {
  const id = useId(); return <Label id={id} label={label} hint={hint}><select id={id} {...p} className={cx(field, className)} /></Label>
}
export function Textarea({ label, hint, className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId(); return <Label id={id} label={label} hint={hint}><textarea id={id} rows={3} {...p} className={cx(field, 'py-3', className)} /></Label>
}

/** Bottom sheet. Render it only while open. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = '' } }, [])
  return <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}
    className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-card p-0 text-ink backdrop:bg-black/50 sm:mx-auto sm:mb-auto sm:max-w-lg sm:rounded-3xl">
    <div className="sticky top-0 z-10 flex items-center justify-between bg-card px-4 pt-3 pb-2"><h2>{title}</h2>
      <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 place-items-center rounded-full bg-wash"><X className="size-5" /></button></div>
    <div className="grid gap-4 px-4 pt-2 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">{children}</div></dialog>
}

/** kind is the look of the yes button. Red by default, because most questions are about deleting. */
type Question = { title: string; text?: string; yes: string; kind?: 'danger' | 'primary' }
type Feedback = { toast: (text: string) => void; confirm: (o: Question) => Promise<boolean> }
const FeedbackCtx = createContext<Feedback>({ toast: () => {}, confirm: async () => false })
/** toast("Saved") only after a save really succeeded; confirm() before deleting. */
export const useFeedback = () => useContext(FeedbackCtx)
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState(''); const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [ask, setAsk] = useState<Question & { done: (ok: boolean) => void } | null>(null)
  const toast = useCallback((t: string) => { setText(t); clearTimeout(timer.current); timer.current = setTimeout(() => setText(''), 3500) }, [])
  const confirm = useCallback((o: Question) => new Promise<boolean>((done) => setAsk({ ...o, done })), [])
  const answer = (ok: boolean) => { ask?.done(ok); setAsk(null) }
  const [api] = useState<Feedback>({ toast, confirm })
  return <FeedbackCtx.Provider value={api}>{children}
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-28 z-50 text-center">{text && <span className="inline-block rounded-full bg-ink px-5 py-3 font-semibold text-bg">{text}</span>}</div>
    {ask && <Sheet title={ask.title} onClose={() => answer(false)}>{ask.text && <p className="break-words">{ask.text}</p>}<div className="grid grid-cols-2 gap-3"><Button kind="soft" onClick={() => answer(false)}>Cancel</Button><Button kind={ask.kind ?? 'danger'} className="px-2!" onClick={() => answer(true)}>{ask.yes}</Button></div></Sheet>}
  </FeedbackCtx.Provider>
}
