import { useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'

export type Sort = { key: string; desc: boolean }
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/**
 * Click-to-sort state for a list. `columns` gives the value of each sortable column; empty values
 * always go last and ties fall back to the first column.
 */
export function useSort<T>(rows: T[], columns: Record<string, (row: T) => string | number | undefined>) {
  const first = Object.keys(columns)[0]
  const [sort, setSort] = useState<Sort>({ key: first, desc: false })
  const value = columns[sort.key] ?? columns[first]
  const sorted = [...rows].sort((a, b) => {
    const x = value(a) ?? '', y = value(b) ?? ''
    if ((x === '') !== (y === '')) return x === '' ? 1 : -1
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y))
    return c !== 0 ? c * (sort.desc ? -1 : 1) : collator.compare(String(columns[first](a)), String(columns[first](b)))
  })
  const toggle = (key: string) => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }))
  return { sorted, sort, toggle }
}

export function SortHeader({ column, label, sort, onSort }: { column: string; label: string; sort: Sort; onSort: (key: string) => void }) {
  const on = sort.key === column
  return (
    <th className="p-3" aria-sort={on ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => onSort(column)} title="Ordenar"
        className={`inline-flex cursor-pointer items-center gap-1 uppercase tracking-wider transition hover:text-ink ${on ? 'text-accent' : ''}`}>
        {label} {!on ? <ArrowUpDown size={12} className="opacity-50" /> : sort.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />}
      </button>
    </th>
  )
}
