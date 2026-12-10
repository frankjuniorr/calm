import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Collection, type Item } from '../lib/api'
import { first, list, useAll } from '../lib/data'
import { BookCover, Empty, Loading, Spine } from '../components/ui'
import { Dots, WhoList } from '../components/Who'

const GROUPS: [string, string][] = [['tags', 'Tag'], ['authors', 'Autor'], ['types', 'Tipo'], ['publisher', 'Editora'], ['country', 'País']]
const surname = (b: Item) => first(b.data.authors).split(/\s+/).pop() ?? ''

export function useToggleRead(col: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ it, read }: { it: Item; read: boolean }) => api.update(col, it.id, { ...it.data, read }),
    onSuccess: (saved) => {
      qc.setQueriesData<{ items: Item[]; total: number } | undefined>({ queryKey: ['items', col] },
        (d) => (d && Array.isArray(d.items) ? { ...d, items: d.items.map((x) => (x.id === saved.id ? saved : x)) } : d))
      qc.setQueryData(['item', col, saved.id], saved)
      for (const k of ['stats', 'overview']) qc.invalidateQueries({ queryKey: [k] })
    },
  })
}

export default function Shelf({ schema }: { schema: Collection }) {
  const { data } = useAll(schema.key)
  const [group, setGroup] = useState('tags')
  const [mode, setMode] = useState<'spines' | 'covers'>('spines')
  const [pickd, setPick] = useState<{ id: string; shelf: string } | null>(null)
  const sel = pickd?.id
  const [limit, setLimit] = useState(8)
  const toggle = useToggleRead(schema.key)
  const items = data?.items ?? []

  const shelves = useMemo(() => {
    const m = new Map<string, Item[]>()
    for (const b of items) {
      const keys = list(b.data[group])
      for (const k of keys.length ? keys : ['Sem ' + (GROUPS.find(([g]) => g === group)?.[1].toLowerCase() ?? '')]) {
        if (!m.has(k)) m.set(k, [])
        m.get(k)!.push(b)
      }
    }
    return [...m.entries()].map(([name, books]) => ({
      name, books: books.sort((a, b) => surname(a).localeCompare(surname(b)) || String(a.data.title).localeCompare(String(b.data.title))),
    })).sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name))
  }, [items, group])

  if (!data) return <Loading />
  if (!items.length) return <Empty>A estante está vazia.</Empty>
  const read = items.filter((b) => b.data.read === true).length
  const selected = items.find((b) => b.id === sel)
  const selShelf = pickd?.shelf

  return (
    <div>
      <div className="mb-12 flex flex-wrap items-center gap-x-8 gap-y-4 border-b border-line pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="label mr-2 text-[10px]">Agrupar por</span>
          {GROUPS.map(([k, l]) => <button key={k} className="chip" data-on={group === k} onClick={() => { setGroup(k); setLimit(8) }}>{l}</button>)}
        </div>
        <div className="flex items-center gap-5 text-[13px]">
          <span className="label text-[10px]">Leitura</span>
          <span className="inline-flex items-center gap-2"><span aria-hidden className="h-2.5 w-[18px] border-t-[3px] border-[#E9DFC8] bg-[#7A4A38]" />Lido {read}</span>
          <span className="inline-flex items-center gap-2"><span aria-hidden className="h-2.5 w-[18px] bg-[#7A4A38]" />Quero ler {items.length - read}</span>
        </div>
        <div className="ml-auto flex items-center gap-4">
          <div className="seg">
            <button data-on={mode === 'spines'} onClick={() => setMode('spines')}>Lombadas</button>
            <button data-on={mode === 'covers'} onClick={() => setMode('covers')}>Capas</button>
          </div>
        </div>
      </div>

      {shelves.slice(0, limit).map((s) => (
        <Fragment key={s.name}>
          <section className="mb-16">
            <div className="mb-4 flex items-baseline justify-between gap-4">
              <div className="flex min-w-0 items-baseline gap-4">
                <h2 className="serif truncate text-[34px] font-medium leading-none">{s.name}</h2>
                <span className="mono shrink-0 text-[12px] text-muted">{s.books.length} {s.books.length === 1 ? 'livro' : 'livros'} · {s.books.filter((b) => b.data.read === true).length} lidos</span>
              </div>
              <Link className="link shrink-0" to={`/c/book/gallery?${new URLSearchParams({ [`f.${group}`]: s.name })}`}>Ver prateleira inteira →</Link>
            </div>
            {mode === 'spines' ? (
              <div className="overflow-x-auto pt-5">
                <div className="shelf w-max min-w-full">
                  {s.books.map((b) => <Spine key={b.id} item={b} on={sel === b.id && selShelf === s.name} onClick={() => setPick(sel === b.id && selShelf === s.name ? null : { id: b.id, shelf: s.name })} />)}
                </div>
              </div>
            ) : (
              <div className="flex gap-5 overflow-x-auto pb-4">
                {s.books.map((b) => (
                  <button key={b.id} className={`w-[132px] shrink-0 text-left transition ${sel === b.id && selShelf === s.name ? '-translate-y-2' : 'hover:-translate-y-1'}`} onClick={() => setPick(sel === b.id && selShelf === s.name ? null : { id: b.id, shelf: s.name })}>
                    <BookCover item={b} />
                    <div className="serif mt-2 line-clamp-2 text-[15px] leading-tight">{b.data.title}</div>
                  </button>
                ))}
              </div>
            )}
          </section>
          {selected && selShelf === s.name && (
            <aside className="rise -mt-6 mb-16 grid items-center gap-6 border border-line bg-surface p-7 md:grid-cols-12">
              <div className="md:col-span-2">
                <div className="eyebrow">Selecionado</div>
                <div className="mono mt-2 text-[12px] text-muted">{[first(selected.data.tags), surname(selected)].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="md:col-span-6">
                <div className="serif text-[clamp(28px,3vw,40px)] leading-none">{selected.data.title}</div>
                <div className="mt-2 text-muted"><Dots parts={[list(selected.data.authors).length > 0 && <WhoList kind="authors" names={list(selected.data.authors)} size={22} />, selected.data.publisher as string, selected.data.year as number, selected.data.pages && `${selected.data.pages} páginas`]} /></div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-4">
                <button className="btn" disabled={toggle.isPending} onClick={() => toggle.mutate({ it: selected, read: false })}
                  style={selected.data.read !== true ? { background: 'var(--ink)', color: 'var(--bg)', borderColor: 'var(--ink)' } : undefined}>Quero ler</button>
                <button className="btn" disabled={toggle.isPending} onClick={() => toggle.mutate({ it: selected, read: true })}
                  style={selected.data.read === true ? { background: 'var(--ink)', color: 'var(--bg)', borderColor: 'var(--ink)' } : undefined}>Lido</button>
                <Link to={`/c/book/item/${selected.id}`} className="link px-3">Ficha →</Link>
              </div>
            </aside>
          )}
        </Fragment>
      ))}
      {shelves.length > limit && (
        <div className="text-center"><button className="btn" onClick={() => setLimit(limit + 8)}>Mais prateleiras ({shelves.length - limit})</button></div>
      )}
    </div>
  )
}
