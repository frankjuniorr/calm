import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Collection, type Item } from '../lib/api'
import { first, list, useAll } from '../lib/data'
import { BookCover, Empty, Loading, Spine } from '../components/ui'
import { BoxSpine } from '../components/Book3D'
import { STATUSES, booksIn, boxFor, boxPublisher, cloth, pagesOf, readIn, statusData, statusOf, surname, useBoxes, usePatchBook } from '../lib/books'
import type { Box } from '../lib/api'
import { Dots, WhoList } from '../components/Who'

const GROUPS: [string, string][] = [['tags', 'Tag'], ['authors', 'Autor'], ['types', 'Tipo'], ['publisher', 'Editora'], ['country', 'País'], ['box', 'Box']]

/** One object on a shelf: a book, or a box holding several. */
type Unit = { key: string; book: Item; box?: undefined } | { key: string; box: Box; book?: undefined }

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
  const { data: registered } = useBoxes()
  const [group, setGroup] = useState('tags')
  const [mode, setMode] = useState<'spines' | 'covers'>('spines')
  const [picked, setPick] = useState<{ key: string; shelf: string } | null>(null)
  const [limit, setLimit] = useState(8)
  const patch = usePatchBook()
  const items = useMemo(() => data?.items ?? [], [data])

  const shelves = useMemo(() => {
    const m = new Map<string, Item[]>()
    for (const b of items) {
      const keys = list(b.data[group])
      for (const k of keys.length ? keys : ['Sem ' + (GROUPS.find(([g]) => g === group)?.[1].toLowerCase() ?? '')]) {
        if (!m.has(k)) m.set(k, [])
        m.get(k)!.push(b)
      }
    }
    return [...m.entries()].map(([name, books]) => {
      books.sort((a, b) => surname(a).localeCompare(surname(b)) || String(a.data.title).localeCompare(String(b.data.title)))
      // books of a box become the box, where its first book would be
      const units: Unit[] = []
      for (const book of books) {
        const box = boxFor(registered, book)
        if (!box) units.push({ key: book.id, book })
        else if (!units.some((u) => u.key === box.id)) units.push({ key: box.id, box })
      }
      return { name, books, units }
    }).sort((a, b) => Number(a.name === 'Sem box') - Number(b.name === 'Sem box') || b.books.length - a.books.length || a.name.localeCompare(b.name))
  }, [items, group, registered])

  if (!data) return <Loading />
  if (!items.length) return <Empty>A estante está vazia.</Empty>
  const count = (s: string) => items.filter((b) => statusOf(b) === s).length
  const pick = (key: string, shelf: string) => setPick(picked?.key === key && picked.shelf === shelf ? null : { key, shelf })
  const on = (key: string, shelf: string) => picked?.key === key && picked.shelf === shelf

  return (
    <div>
      <div className="mb-12 flex flex-wrap items-center gap-x-8 gap-y-4 border-b border-line pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="label mr-2 text-[10px]">Agrupar por</span>
          {GROUPS.map(([k, l]) => <button key={k} className="chip" data-on={group === k} onClick={() => { setGroup(k); setLimit(8); setPick(null) }}>{l}</button>)}
        </div>
        <div className="flex items-center gap-5 text-[13px]">
          <span className="label text-[10px]">Leitura</span>
          <span className="inline-flex items-center gap-2"><span aria-hidden className="h-2.5 w-[18px] border-t-[3px] border-[#E9DFC8] bg-[#7A4A38]" />Lido {count('read')}</span>
          <span className="inline-flex items-center gap-2"><span aria-hidden className="h-2.5 w-[18px] bg-[#7A4A38]" />Quero ler {count('want')}</span>
          <span className="inline-flex items-center gap-2"><span aria-hidden className="h-3.5 w-[5px] bg-[#b4513d]" />Lendo {count('reading')}</span>
        </div>
        <div className="ml-auto flex items-center gap-4">
          <div className="seg">
            <button data-on={mode === 'spines'} onClick={() => setMode('spines')}>Lombadas</button>
            <button data-on={mode === 'covers'} onClick={() => setMode('covers')}>Capas</button>
          </div>
        </div>
      </div>

      {shelves.slice(0, limit).map((s) => {
        const unit = picked?.shelf === s.name ? s.units.find((u) => u.key === picked.key) : undefined
        const boxCount = s.units.filter((u) => u.box).length
        return (
          <Fragment key={s.name}>
            <section className="mb-16">
              <div className="mb-4 flex items-baseline justify-between gap-4">
                <div className="flex min-w-0 items-baseline gap-4">
                  <h2 className="serif truncate text-[34px] font-medium leading-none">{s.name}</h2>
                  <span className="mono shrink-0 text-[12px] text-muted">{s.books.length} {s.books.length === 1 ? 'livro' : 'livros'}{boxCount > 0 && ` · ${boxCount} ${boxCount === 1 ? 'box' : 'boxes'}`} · {readIn(s.books)} lidos</span>
                </div>
                <Link className="link shrink-0" to={`/c/book/gallery?${new URLSearchParams({ [`f.${group}`]: s.name })}`}>Ver prateleira inteira →</Link>
              </div>
              {mode === 'spines' ? (
                <div className="overflow-x-auto pt-5">
                  <div className="shelf w-max min-w-full">
                    {s.units.map((u) => (u.box
                      ? <BoxSpine key={u.key} box={u.box} books={booksIn(items, u.box.name)} on={on(u.key, s.name)} onClick={() => pick(u.key, s.name)} />
                      : <Spine key={u.key} item={u.book} on={on(u.key, s.name)} onClick={() => pick(u.key, s.name)} />))}
                  </div>
                </div>
              ) : (
                <div className="flex gap-5 overflow-x-auto pb-4">
                  {s.books.map((b) => (
                    <button key={b.id} className={`w-[132px] shrink-0 text-left transition ${on(b.id, s.name) ? '-translate-y-2' : 'hover:-translate-y-1'}`} onClick={() => pick(b.id, s.name)}>
                      <BookCover item={b} />
                      <div className="serif mt-2 line-clamp-2 text-[15px] leading-tight">{b.data.title}</div>
                    </button>
                  ))}
                </div>
              )}
            </section>
            {unit?.box && <BoxDrawer box={unit.box} books={booksIn(items, unit.box.name)} />}
            {picked?.shelf === s.name && (() => {
              const it = s.books.find((b) => b.id === picked.key)
              if (!it) return null
              return (
                <aside className="rise -mt-6 mb-16 grid items-center gap-6 border border-line bg-surface p-7 md:grid-cols-12">
                  <div className="md:col-span-2">
                    <div className="eyebrow">Selecionado</div>
                    <div className="mono mt-2 text-[12px] text-muted">{[first(it.data.tags), surname(it)].filter(Boolean).join(' · ')}</div>
                  </div>
                  <div className="md:col-span-5">
                    <div className="serif text-[clamp(28px,3vw,40px)] leading-none">{it.data.title}</div>
                    <div className="mt-2 text-muted"><Dots parts={[list(it.data.authors).length > 0 && <WhoList kind="authors" names={list(it.data.authors)} size={22} />, it.data.publisher as string, it.data.year as number, it.data.pages && `${it.data.pages} páginas`]} /></div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-5">
                    {STATUSES.map(([st, label]) => (
                      <button key={st} className={`btn ${statusOf(it) === st ? 'btn-ink' : ''}`} disabled={patch.isPending}
                        onClick={() => patch.mutate({ it, data: statusData(st) })}>{st === 'reading' && statusOf(it) !== 'reading' ? 'Começar a ler' : label}</button>
                    ))}
                    <Link to={`/c/book/item/${it.id}`} className="link px-3">Ficha →</Link>
                  </div>
                </aside>
              )
            })()}
          </Fragment>
        )
      })}
      {shelves.length > limit && (
        <div className="text-center"><button className="btn" onClick={() => setLimit(limit + 8)}>Mais prateleiras ({shelves.length - limit})</button></div>
      )}
    </div>
  )
}

/** The drawer that opens under the shelf when a box is clicked. */
function BoxDrawer({ box, books }: { box: Box; books: Item[] }) {
  return (
    <aside className="rise -mt-6 mb-16 grid gap-8 border border-accent bg-surface p-7 md:grid-cols-[minmax(0,1fr)_260px]">
      <div>
        <div className="eyebrow">Box aberto</div>
        <div className="serif mt-2 text-[36px] leading-none">{box.name}</div>
        <div className="meta mt-2">{[boxPublisher(box, books), `${books.length} livros`, `${pagesOf(books)} páginas`].filter(Boolean).join(' · ')}</div>
        <ol className="mt-5">
          {books.map((b, i) => (
            <li key={b.id}>
              <Link to={`/c/book/item/${b.id}`} className="flex items-center gap-3 border-t border-line py-2.5 hover:text-accent">
                <span className="mono w-5 text-[11px] text-faint">{String(i + 1).padStart(2, '0')}</span>
                <span aria-hidden className="h-6 w-2" style={{ background: cloth(b.data.title) }} />
                <span className="serif min-w-0 flex-1 truncate text-[19px]">{b.data.title}</span>
                <span className="mono text-[11px] text-muted">{[b.data.year, b.data.pages && `${b.data.pages} p.`].filter(Boolean).join(' · ')}</span>
                <span className="mono w-20 text-right text-[10px] uppercase text-muted">{STATUSES.find(([s]) => s === statusOf(b))![1]}</span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-col justify-between gap-4">
        <div>
          <div className="label text-[10px]">Leitura do box</div>
          <div className="serif my-3 text-[34px] leading-none">{readIn(books)} de {books.length}</div>
          <div className="flex h-1.5 gap-px">{books.map((b) => <span key={b.id} className="flex-1" style={{ background: b.data.read === true ? 'var(--accent)' : b.data.reading === true ? '#b4513d' : 'var(--line)' }} />)}</div>
        </div>
        <Link to={`/c/book/box/${box.id}`} className="btn btn-outline">Abrir ficha do box →</Link>
      </div>
    </aside>
  )
}
