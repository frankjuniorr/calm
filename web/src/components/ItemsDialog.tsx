import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Item } from '../lib/api'
import { list, num } from '../lib/data'
import Modal from './Modal'
import { Img } from './ui'

export interface Picked { title: string; items: Item[]; href?: string }

const sub = (it: Item) => list(it.data.artists ?? it.data.authors ?? it.data.brand).join(', ')
const year = (it: Item) => it.data.release_year ?? it.data.year ?? ''

/** Does the item hold this chart label in `field`? Handles lists and yes/no fields. */
export function hasValue(it: Item, field: string, label: string): boolean {
  const v = it.data[field]
  if (typeof v === 'boolean') return v === (label === 'Sim')
  return list(v).includes(label)
}

/** Dialog listing the items behind a chart bar. */
export function ItemsDialog({ col, picked, onClose }: { col: string; picked: Picked; onClose: () => void }) {
  const { title, items, href } = picked
  return (
    <Modal wide title={title} eyebrow={`${num(items.length)} ${items.length === 1 ? 'item' : 'itens'}`} onClose={onClose}>
      {items.length === 0 ? <p className="text-muted">Nenhum item nesta faixa.</p> : (
        <ul className="max-h-[60vh] overflow-y-auto">
          {items.map((it) => (
            <li key={it.id}>
              <Link to={`/c/${col}/item/${it.id}`} className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-2.5 hover:text-accent">
                {it.image ? <Img item={it} className="size-10" /> : <span className="hatch size-10 border border-line" />}
                <span className="min-w-0">
                  <span className="serif block truncate text-[17px] leading-tight">{String(it.data.title ?? '')}</span>
                  {sub(it) && <span className="block truncate text-[11px] text-muted">{sub(it)}</span>}
                </span>
                <span className="mono text-[11px] text-muted">{String(year(it))}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {href && <Link to={href} className="link mt-4 inline-block">Abrir na galeria →</Link>}
    </Modal>
  )
}

/** State + element for charts: `open(title, items, href)` then render `dialog`. */
export function useItemsDialog(col: string) {
  const [picked, setPicked] = useState<Picked | null>(null)
  return {
    open: (title: string, items: Item[], href?: string) => setPicked({ title, items, href }),
    dialog: picked ? <ItemsDialog col={col} picked={picked} onClose={() => setPicked(null)} /> : null,
  }
}
