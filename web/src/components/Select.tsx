import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Plus } from 'lucide-react'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Single-value dropdown with search. `creatable` lets the user type a value that is not listed. */
export default function Select({ options, value, onChange, creatable = false, placeholder = 'Selecionar…', render }: {
  options: string[]; value: string; onChange: (v: string) => void; creatable?: boolean; placeholder?: string
  render?: (option: string) => React.ReactNode // e.g. thumbnail or flag before the label
}) {
  const label = (o: string) => (render ? <span className="flex min-w-0 items-center gap-2">{render(o)}<span className="truncate">{o}</span></span> : o)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const h = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const shown = useMemo(() => options.filter((o) => norm(o).includes(norm(q))), [options, q])
  const canCreate = creatable && q.trim() !== '' && !options.some((o) => norm(o) === norm(q.trim()))
  const pick = (v: string) => { onChange(v); setOpen(false); setQ('') }

  // preventDefault: an enclosing <label> would forward the click to the first button inside and trigger it
  return (
    <div ref={box} className="relative" onClick={(e) => e.preventDefault()}>
      <div className="input flex min-h-10 cursor-pointer items-center justify-between gap-2" onClick={() => setOpen(!open)}>
        <span className={`min-w-0 ${value ? '' : 'text-zinc-500'}`}>{value ? label(value) : placeholder}</span>
        <span className="flex items-center gap-2">
          {value && <button type="button" className="text-xs text-zinc-500 hover:text-ink" onClick={(e) => { e.stopPropagation(); onChange('') }}>limpar</button>}
          <ChevronDown size={16} className="text-zinc-500" />
        </span>
      </div>
      {open && (
        <div className="absolute z-20 mt-1 w-full border border-line bg-surface p-2 shadow-[0_20px_40px_-12px_rgba(0,0,0,.7)]">
          <input autoFocus className="input mb-2" placeholder={creatable ? 'Filtrar ou digitar novo…' : 'Filtrar…'} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (canCreate) pick(q.trim()); else if (shown[0]) pick(shown[0]) } }} />
          <ul className="max-h-56 overflow-y-auto">
            {canCreate && (
              <li><button type="button" onClick={() => pick(q.trim())} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-accent hover:bg-white/5">
                <Plus size={14} /> Usar “{q.trim()}”</button></li>
            )}
            {shown.map((o) => (
              <li key={o}>
                <button type="button" onClick={() => pick(o)} className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-white/5">
                  {label(o)} {o === value && <Check size={14} className="shrink-0 text-accent" />}
                </button>
              </li>
            ))}
            {shown.length === 0 && !canCreate && <li className="px-3 py-2 text-sm text-zinc-500">Nenhuma opção cadastrada.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
