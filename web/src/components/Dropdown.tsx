import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Who, type Registry } from './Who'

export type Option = { value: string; label: string }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const SEARCH_FROM = 12 // longer lists get a filter box

/**
 * Themed replacement for a native <select>, whose popup the browser draws without our theme.
 * `filter`: boxed trigger named after the field, showing "Field: value" while a value is set.
 * `plain`: bare text trigger showing the current option (sorting).
 */
export default function Dropdown({ label, options, value, onChange, variant = 'filter', registry }: {
  label: string; options: Option[]; value: string; onChange: (v: string) => void; variant?: 'filter' | 'plain'
  registry?: Registry // options are registered names: show their photo
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [alignRight, setAlignRight] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  const all = variant === 'filter' ? [{ value: '', label: 'Todos' }, ...options] : options
  const searchable = all.length > SEARCH_FROM
  const shown = q ? all.filter((o) => norm(o.label).includes(norm(q))) : all
  const selected = options.find((o) => o.value === value)
  const active = variant === 'filter' && value !== ''

  const close = (refocus = true) => {
    setOpen(false)
    setQ('')
    if (refocus) trigger.current?.focus()
  }
  const pick = (v: string) => { onChange(v); close() }

  // keep the menu inside the viewport, then focus the filter box or the current option
  useLayoutEffect(() => {
    const m = menu.current
    if (!open || !m || !box.current) return
    setAlignRight(box.current.getBoundingClientRect().left + m.offsetWidth > document.documentElement.clientWidth - 8)
    const target = m.querySelector<HTMLElement>('input') ?? m.querySelector<HTMLElement>('[aria-selected="true"]') ?? m.querySelector<HTMLElement>('[role="option"]')
    target?.focus({ preventScroll: true })
    m.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [open])

  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (box.current?.contains(e.target as Node)) return
      setOpen(false)
      setQ('')
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true) }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return }
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? Math.min(i + 1, items.length - 1) : e.key === 'ArrowUp' ? Math.max(i - 1, 0)
      : e.key === 'Home' && i >= 0 ? 0 : e.key === 'End' && i >= 0 ? items.length - 1 : -1
    if (to >= 0) { e.preventDefault(); items[to]?.focus() }
  }

  return (
    <div ref={box} className="relative" onKeyDown={onKeyDown}
      onBlur={(e) => { if (open && e.relatedTarget && !box.current?.contains(e.relatedTarget)) close(false) }}>
      <button ref={trigger} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={variant === 'plain' ? label : undefined}
        className={variant === 'plain' ? 'dd-plain' : 'dd-trigger'} data-active={active || undefined} onClick={() => (open ? close() : setOpen(true))}>
        <span className="max-w-56 truncate">
          {variant === 'plain' ? selected?.label ?? label : active ? <><span className="text-muted">{label}:</span> {selected?.label ?? value}</> : label}
        </span>
        <ChevronDown size={13} aria-hidden className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div ref={menu} className={`menu w-max min-w-full max-w-72 ${alignRight ? 'right-0' : 'left-0'}`}>
          {searchable && (
            <div className="border-b border-line px-3">
              <input className="input mono !border-0 !text-[12px]" aria-label={`Filtrar ${label}`} placeholder="Filtrar…" value={q}
                onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); pick(shown[0].value) } }} />
            </div>
          )}
          <ul role="listbox" aria-label={label} className="menu-list">
            {shown.map((o) => (
              <li key={o.value} role="presentation">
                <button type="button" role="option" aria-selected={o.value === value} tabIndex={-1} className="menu-item mono text-[12px]" onClick={() => pick(o.value)}>
                  <span className="truncate">{registry && o.value ? <Who kind={registry} name={o.label} size={20} /> : o.label}</span>
                  {o.value === value && <Check size={13} aria-hidden className="shrink-0 text-accent" />}
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="mono px-3 py-2 text-[12px] text-faint">Nada encontrado.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
