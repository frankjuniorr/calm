import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Plus, X } from 'lucide-react'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function MultiSelect({ options, value, max, onChange, placeholder = 'Selecionar…', creatable, render }: {
  options: string[]; value: string[]; max?: number; onChange: (v: string[]) => void; placeholder?: string
  /** also accept a typed value that is not in the options */
  creatable?: boolean
  render?: (option: string) => React.ReactNode // e.g. photo before the label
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
    <div ref={box} className="relative" onClick={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
      <div className="input flex min-h-10 cursor-pointer flex-wrap items-center gap-1.5 pr-8" onClick={() => setOpen(!open)}>
        {value.length === 0 && <span className="text-zinc-500">{placeholder}</span>}
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1.5 bg-surface-2 px-2 py-1 text-xs text-ink">
            {render?.(v)}{v}
            <button type="button" className="hover:text-ink" onClick={(e) => { e.stopPropagation(); onChange(value.filter((x) => x !== v)) }}><X size={12} /></button>
          </span>
        ))}
        <ChevronDown size={16} className="absolute right-3 top-3 text-zinc-500" />
      </div>
      {max !== undefined && <div className="mt-1 text-right mono text-[11px] text-zinc-500">{value.length}/{max}</div>}
      {open && (
        <div className="menu w-full p-2">
          <input ref={filter} autoFocus className="input mb-2" placeholder={creatable ? 'Filtrar ou digitar novo…' : 'Filtrar…'} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (canCreate) create(); else if (shown.length === 1) { toggle(shown[0]); setQ('') } } }} />
          {full && <p className="px-2 pb-1 text-xs text-accent">Máximo de {max} atingido — remova um para trocar.</p>}
          <ul className="menu-list">
            {canCreate && (
              <li><button type="button" onClick={create} className="menu-item !justify-start !gap-2 text-sm text-accent">
                <Plus size={14} /> Usar “{typed}” (novo)</button></li>
            )}
            {shown.map((o) => {
              const on = value.includes(o)
              return (
                <li key={o}>
                  <button type="button" aria-selected={on} disabled={!on && full} onClick={() => toggle(o)} className="menu-item text-sm">
                    <span className="flex min-w-0 items-center gap-2">{render?.(o)}<span className="truncate">{o}</span></span> {on && <Check size={14} className="shrink-0 text-accent" />}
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
