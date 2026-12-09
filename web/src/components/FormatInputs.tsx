import { useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { fmtBRLInput, fmtDate, numericDate, parseBRL, parseDate } from '../lib/format'

/** Date field: shows "27/Ago/2026", accepts typing 27/08/2026, and has a calendar picker. Value is ISO yyyy-mm-dd. */
export function DateInput({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null) // text while typing
  const native = useRef<HTMLInputElement>(null)
  const [bad, setBad] = useState(false)
  const commit = () => {
    if (draft === null) return
    if (draft.trim() === '') { onChange(''); setBad(false) }
    else {
      const iso = parseDate(draft)
      if (iso) { onChange(iso); setBad(false) } else setBad(true)
    }
    setDraft(null)
  }
  const shown = draft ?? (bad ? '' : fmtDate(value))
  return (
    <div className="relative">
      <input className={`input pr-10 ${bad ? 'border-red-500/60' : ''}`} placeholder="DD/MM/AAAA" value={shown}
        onFocus={() => setDraft(numericDate(value))}
        onChange={(e) => { setDraft(e.target.value); setBad(false) }} onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()} />
      <button type="button" tabIndex={-1} title="Escolher no calendário" className="absolute right-0 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-ink"
        onClick={() => native.current?.showPicker?.()}><CalendarDays size={16} /></button>
      <input ref={native} type="date" tabIndex={-1} className="pointer-events-none absolute bottom-0 right-0 size-0 opacity-0" value={value}
        onChange={(e) => { onChange(e.target.value); setDraft(null); setBad(false) }} />
      {bad && <span className="mt-1 block text-xs text-red-400">Data inválida — use DD/MM/AAAA</span>}
    </div>
  )
}

/** Money field in Brazilian reais: "R$ 1.234,56". Value is a plain number string ("1234.56"). */
export function CurrencyInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const n = value === '' ? null : Number(value)
  const shown = draft ?? (n !== null && Number.isFinite(n) ? fmtBRLInput(n) : '')
  const commit = () => {
    if (draft === null) return
    const v = parseBRL(draft)
    onChange(draft.trim() === '' ? '' : v === null ? value : String(v))
    setDraft(null)
  }
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-0 top-1/2 mono -translate-y-1/2 text-sm text-zinc-500">R$</span>
      <input className="input pl-8 mono" inputMode="decimal" placeholder="0,00" value={shown}
        onFocus={() => setDraft(n !== null && Number.isFinite(n) ? String(n).replace('.', ',') : '')}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
    </div>
  )
}
