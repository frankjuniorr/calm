import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Plus, X } from 'lucide-react'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function MultiSelect({ options, value, max, onChange, placeholder = 'Selecionar…', creatable }: {
  options: string[]; value: string[]; max?: number; onChange: (v: string[]) => void; placeholder?: string
  /** also accept a typed value that is not in the options */
  creatable?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const filter = useRef<HTMLInputElement>(null)
  const full = max !== undefined && value.length >= max

  useEffect(() => {
    const h = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const shown = useMemo(() => options.filter((o) => norm(o).includes(norm(q))), [options, q])
  const toggle = (o: string) => {
    if (value.includes(o)) onChange(value.filter((v) => v !== o))
    else if (!full) onChange([...value, o])
    filter.current?.focus() // keep typing right after picking with the mouse
  }
  const typed = q.trim()
  const canCreate = creatable && typed !== '' && !full
    && ![...options, ...value].some((o) => norm(o) === norm(typed))
  const create = () => { if (canCreate) { onChange([...value, typed]); setQ(''); filter.current?.focus() } }

  // preventDefault: an enclosing <label> would forward the click to the first button inside and trigger it
  return (
    <div ref={box} className="relative" onClick={(e) => e.preventDefault()}>
      <div className="input flex min-h-10 cursor-pointer flex-wrap items-center gap-1.5 pr-8" onClick={() => setOpen(!open)}>
        {value.length === 0 && <span className="text-zinc-500">{placeholder}</span>}
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1.5 bg-surface-2 px-2 py-1 text-xs text-ink">
            {v}
            <button type="button" className="hover:text-ink" onClick={(e) => { e.stopPropagation(); onChange(value.filter((x) => x !== v)) }}><X size={12} /></button>
          </span>
        ))}
        <ChevronDown size={16} className="absolute right-3 top-3 text-zinc-500" />
      </div>
      {max !== undefined && <div className="mt-1 text-right mono text-[11px] text-zinc-500">{value.length}/{max}</div>}
      {open && (
        <div className="absolute z-20 mt-1 w-full border border-line bg-surface p-2 shadow-[0_20px_40px_-12px_rgba(0,0,0,.7)]">
          <input ref={filter} autoFocus className="input mb-2" placeholder={creatable ? 'Filtrar ou digitar novo…' : 'Filtrar…'} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (canCreate) create(); else if (shown.length === 1) { toggle(shown[0]); setQ('') } } }} />
          {full && <p className="px-2 pb-1 text-xs text-accent">Máximo de {max} atingido — remova um para trocar.</p>}
          <ul className="max-h-56 overflow-y-auto">
            {canCreate && (
              <li><button type="button" onClick={create} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-accent hover:bg-white/5">
                <Plus size={14} /> Usar “{typed}” (novo)</button></li>
            )}
            {shown.map((o) => {
              const on = value.includes(o)
              return (
                <li key={o}>
                  <button type="button" disabled={!on && full} onClick={() => toggle(o)}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm transition hover:bg-white/5 disabled:opacity-40">
                    {o} {on && <Check size={14} className="text-accent" />}
                  </button>
                </li>
              )
            })}
            {shown.length === 0 && !canCreate && <li className="px-3 py-2 text-sm text-zinc-500">Nenhuma opção.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
