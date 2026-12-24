import { useMemo } from 'react'
import { Link, NavLink, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { fmtDate } from '../lib/format'
import { noun } from '../lib/meta'
import { findTrack } from '../lib/tracks'
import { api, type Collection, type Item, type Stats } from '../lib/api'
import { dateShort, first, list, money, useAll, useRegistry } from '../lib/data'
import Dropdown from '../components/Dropdown'
import { CoverPlay, SpotifyRefresh } from '../components/Spotify'
import { ArrivalButton, useArrival, type Arrival } from '../components/Arrival'
import { useSpotifyLinks } from '../lib/spotify'
import { Book3D, Box3D } from '../components/Book3D'
import { booksIn, boxFor, statusData, statusOf, useBoxes, usePatchBook } from '../lib/books'
import { BookCover, ComicCover, DeviceImg, Empty, Img, Loading, Sleeve } from '../components/ui'
import { Dots, Who, WhoList, registryOf } from '../components/Who'

export function show(v: unknown, type?: string): string {
  if (v == null || v === '') return ''
  if (Array.isArray(v)) return v.join(', ')
  if (type === 'bool') return v ? 'Sim' : 'Não'
  if (type === 'date') return fmtDate(String(v))
  if (type === 'number' && typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toLocaleString('pt-BR')
  return String(v)
}

/** Generic cover used by dialogs (square, or 2:3 for books and comics). */
export function Cover({ item, schema, className = '' }: { item: Item; schema: Collection; className?: string }) {
  if (schema.key === 'comic') return <ComicCover item={item} className={className} seal={!item.image} />
  if (schema.key === 'book') return <BookCover item={item} className={className} />
  if (item.image) return <Img item={item} className={className} />
  return <div className={`hatch grid place-items-center bg-surface-2 ${className}`}><span className="meta">sem imagem</span></div>
}

export const isPending = (it: Item) => !it.data.purchase_date
export const isGift = (it: Item) => it.data.price === 0

export function Badges({ item, schema }: { item: Item; schema: Collection }) {
  if (schema.key !== 'vinyl') return null
  return (
    <>
      {isPending(item) && <span className="mono bg-accent px-1.5 py-0.5 text-[9px] uppercase tracking-[.1em] text-on-accent">◷ A caminho</span>}
      {isGift(item) && <span className="mono bg-paper px-1.5 py-0.5 text-[9px] uppercase tracking-[.1em] text-bg">Presente</span>}
    </>
  )
}

/** Device status shown as an asset-registry pill (derived from "Tenho" and "Status"). */
export function DeviceStatus({ item }: { item: Item }) {
  const st = list(item.data.status).map((s) => s.toLowerCase())
  if (item.data.owned === false) return <span className="pill pill-grey">Descartado</span>
  if (st.includes('archive')) return <span className="pill pill-blue">Guardado</span>
  if (st.some((s) => s.includes('loan') || s.includes('empresta'))) return <span className="pill pill-amber">Emprestado</span>
  return <span className="pill pill-green">Em uso</span>
}
export const regE = (n?: number) => (n ? `E-${String(n).padStart(3, '0')}` : '—')
const today = () => new Date().toLocaleDateString('sv')

function ReadStamp({ read, col }: { read: unknown; col: string }) {
  if (read === undefined) return null
  return read === true
    ? <span className="stamp shrink-0" style={{ color: col === 'comic' ? '#8DA9D6' : 'var(--accent)' }}>Lido</span>
    : <span className="stamp shrink-0" style={{ color: col === 'comic' ? '#E0604F' : 'var(--faint)' }}>{col === 'comic' ? 'Na pilha' : 'Quero ler'}</span>
}

/** A book standing in 3D: turns to the front on hover, with quick actions. */
function Card3D({ it }: { it: Item }) {
  const patch = usePatchBook()
  const to = `/c/book/item/${it.id}`
  return (
    <div className="group">
      <div className="relative">
        <Link to={to} className="block"><Book3D item={it} height={240} hoverFront /></Link>
        <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
          <Link to={to} className="btn !min-h-7 bg-bg !px-2 !text-[11px]">Abrir</Link>
          <button type="button" className="btn !min-h-7 bg-bg !px-2 !text-[11px]" disabled={patch.isPending} onClick={() => patch.mutate({ it, data: statusData(statusOf(it) === 'read' ? 'want' : 'read') })}>{statusOf(it) === 'read' ? 'Quero ler' : 'Lido'}</button>
        </div>
      </div>
      <div className="mt-3 flex items-start justify-between gap-2">
        <Link to={to} className="serif line-clamp-2 text-[19px] leading-[1.1]">{it.data.title}</Link>
        {it.data.read === true && <span className="mono mt-1 shrink-0 text-[10px] uppercase tracking-[.1em] text-accent">lido</span>}
      </div>
      <div className="mt-1 truncate text-[12px] text-muted"><WhoList kind="authors" names={list(it.data.authors)} size={16} /></div>
      <div className="meta mt-1 truncate">{[it.data.year, it.data.publisher].filter(Boolean).join(' · ')}</div>
      <div className="meta mt-1">{it.image ? '●' : '○'} capa&nbsp;&nbsp;{it.spine ? '●' : '○'} lombada</div>
    </div>
  )
}

/** Gallery grid of books, optionally showing each box as a single object. */
function BookGrid({ items, flat, grouped, schema, reg, q }: { items: Item[]; flat: boolean; grouped: boolean; schema: Collection; reg: Map<string, number>; q: string }) {
  const { data: registered } = useBoxes()
  const { data: all } = useAll('book')
  const seen = new Set<string>()
  return (
    <div className="grid grid-cols-2 gap-x-7 gap-y-12 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
      {items.map((it) => {
        const box = grouped ? boxFor(registered, it) : undefined
        if (!box) return flat ? <Card key={it.id} it={it} schema={schema} no={reg.get(it.id)} q={q} /> : <Card3D key={it.id} it={it} />
        if (seen.has(box.id)) return null
        seen.add(box.id)
        const books = booksIn(all?.items ?? [], box.name)
        return (
          <Link key={box.id} to={`/c/book/box/${box.id}`} className="block">
            <Box3D box={box} books={books} height={flat ? 220 : 240} />
            <div className="serif mt-3 line-clamp-2 text-[19px] leading-[1.1]">{box.name}</div>
            <div className="mono mt-1 text-[10px] uppercase tracking-[.1em] text-accent">box · {books.length} livros</div>
          </Link>
        )
      })}
    </div>
  )
}

function Card({ it, schema, no, q, arrival }: { it: Item; schema: Collection; no?: number; q: string; arrival?: Arrival }) {
  const col = schema.key
  const to = `/c/${col}/item/${it.id}`
  const track = q ? findTrack(it.data.tracklist, q) : undefined
  if (col === 'comic') {
    return (
      <Link to={to} className="group block">
        <div className="transition duration-300 group-hover:-translate-y-1"><ComicCover item={it} /></div>
        <div className="mt-3 flex items-start justify-between gap-2">
          <div className="cond line-clamp-3 text-[19px] font-semibold uppercase leading-[1.05]">{it.data.title}</div>
          <ReadStamp read={it.data.read} col={col} />
        </div>
        <div className="mono mt-1.5 truncate text-[11px] text-muted"><Dots parts={[first(it.data.authors) && <Who kind="authors" name={first(it.data.authors)} size={16} />, it.data.year as number]} /></div>
      </Link>
    )
  }
  if (col === 'book') {
    return (
      <Link to={to} className="group block">
        <div className="transition duration-300 group-hover:-translate-y-1"><BookCover item={it} /></div>
        <div className="mt-3 flex items-start justify-between gap-2">
          <div className="serif line-clamp-2 text-[19px] leading-[1.1]">{it.data.title}</div>
          {it.data.read === true && <span className="mono mt-1 shrink-0 text-[10px] uppercase tracking-[.1em] text-accent">lido</span>}
        </div>
        <div className="mt-1 truncate text-[12px] text-muted"><WhoList kind="authors" names={list(it.data.authors)} size={16} /></div>
        <div className="meta mt-1 truncate">{[it.data.year, it.data.publisher].filter(Boolean).join(' · ')}</div>
      </Link>
    )
  }
  if (col === 'electronic') {
    return (
      <Link to={to} className="group block">
        <DeviceImg item={it} className="aspect-[4/3] transition group-hover:border-muted" label="sem foto" />
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <span className="mono text-[11px] text-muted">{regE(no)}</span><DeviceStatus item={it} />
        </div>
        <div className="mt-1 line-clamp-2 text-[15px] leading-tight">{it.data.title}</div>
        <div className="meta mt-1 truncate">{[it.data.brand, it.data.type].filter(Boolean).join(' · ')}</div>
      </Link>
    )
  }
  const pending = col === 'vinyl' && isPending(it)
  return (
    <div className="group relative">
      <Link to={to} className="block">
        <div className="relative">
          <Sleeve item={it} dim={pending} className="shadow-[0_14px_24px_-16px_rgba(0,0,0,.9)] transition duration-300 group-hover:-translate-y-1" />
          <div className="absolute left-2 top-2 flex flex-col items-start gap-1"><Badges item={it} schema={schema} /></div>
        </div>
        <div className="mt-3 flex items-start justify-between gap-2">
          <div className="serif line-clamp-2 text-[19px] leading-[1.1]">{it.data.title}</div>
          <span className="mono mt-1 shrink-0 text-[10px] text-faint">{no ?? ''}</span>
        </div>
        <div className="mt-0.5 truncate text-[12px] text-muted">{registryOf(schema.primary) ? <WhoList kind={registryOf(schema.primary)!} names={list(it.data[schema.primary])} size={16} /> : show(it.data[schema.primary])}</div>
        <div className="meta mt-1 truncate"><Dots parts={[(it.data.release_year ?? it.data.year) as number, it.data.label ? <Who kind="labels" name={String(it.data.label)} size={14} /> : it.data.publisher as string]} /></div>
        {track && <div className="mono mt-1 truncate text-[11px] text-accent" title={track}>♪ {track}</div>}
      </Link>
      {col === 'vinyl' && <CoverPlay item={it} />}
      {arrival && <ArrivalButton item={it} arrival={arrival} className="mt-2" />}
    </div>
  )
}

type Col = { key: string; label: string; sort?: string; cell: (it: Item, no?: number) => React.ReactNode; className?: string }

function columns(col: string): Col[] {
  const thumb = (it: Item, square = true) => (
    <div className={`${square ? 'size-9' : 'h-11 w-8'} overflow-hidden border border-line bg-surface-2`}>
      {it.image ? <Img item={it} className="size-full" /> : col === 'comic' ? <ComicCover item={it} seal={false} /> : null}
    </div>
  )
  const price = (it: Item) => (typeof it.data.price === 'number' && it.data.price > 0 ? money(it.data.price) : it.data.price === 0 ? 'presente' : '—')
  const title: Col = { key: 'title', label: col === 'electronic' ? 'Equipamento' : col === 'vinyl' ? 'Álbum' : 'Título', sort: 'title', className: 'min-w-64',
    cell: (it) => col === 'electronic'
      ? <><div className="text-[14px]">{it.data.title}</div><div className="meta">{it.data.brand}</div></>
      : <span className={col === 'comic' ? 'cond text-[17px] font-semibold uppercase' : 'serif text-[18px]'}>{it.data.title}</span> }
  const no: Col = { key: 'no', label: col === 'electronic' ? 'Reg.' : 'Nº', cell: (_, n) => <span className="mono text-[11px] text-faint">{col === 'electronic' ? regE(n) : n ?? ''}</span> }
  const pic: Col = { key: 'pic', label: '', cell: (it) => thumb(it, col === 'vinyl' || col === 'electronic') }
  const txt = (key: string, label: string, opts: Partial<Col> = {}): Col => ({ key, label, sort: key, cell: (it) => <span className="text-muted">{registryOf(key) && list(it.data[key]).length ? <WhoList kind={registryOf(key)!} names={list(it.data[key])} size={22} /> : list(it.data[key]).join(', ') || '—'}</span>, ...opts })
  const mono = (key: string, label: string): Col => ({ key, label, sort: key, cell: (it) => <span className="mono text-[12px]">{show(it.data[key]) || '—'}</span> })
  const read: Col = { key: 'read', label: 'Leitura', sort: 'read', cell: (it) => <span className={`mono text-[11px] uppercase tracking-[.08em] ${it.data.read ? 'text-accent' : 'text-faint'}`}>{it.data.read ? (col === 'comic' ? 'lida' : 'lido') : col === 'comic' ? 'na pilha' : 'quero ler'}</span> }
  switch (col) {
    case 'vinyl': return [no, pic, title, txt('artists', 'Artista'), mono('release_year', 'Ano'),
      { key: 'pressing_year', label: 'Prensagem', sort: 'pressing_year', cell: (it) => <span className="mono whitespace-nowrap text-[12px]">{show(it.data.pressing_year) || '—'} <span title={it.data.first_pressing ? '1ª prensagem' : 'reedição'} className={`ml-1 inline-block size-[7px] rounded-full align-middle ${it.data.first_pressing ? 'bg-accent' : 'border border-faint'}`} /></span> },
      txt('label', 'Selo', { cell: (it) => <span>{it.data.label ? <Who kind="labels" name={String(it.data.label)} size={22} /> : '—'}</span> }), txt('genres', 'Gênero', { cell: (it) => <span>{first(it.data.genres) || '—'}</span> }),
      txt('format', 'Formato'), txt('store', 'Procedência'),
      { key: 'price', label: 'Valor', sort: 'price', className: 'text-right', cell: (it) => <span className="mono whitespace-nowrap text-[12px]">{price(it)}</span> }]
    case 'book': return [no, pic, title, txt('authors', 'Autoria'), mono('year', 'Ano'), txt('publisher', 'Editora'), txt('tags', 'Tags', { cell: (it) => <span className="text-muted">{first(it.data.tags) || '—'}</span> }), mono('pages', 'Págs.'), read]
    case 'comic': return [no, pic, title, txt('authors', 'Roteiro'), txt('publisher', 'Editora'), txt('universe', 'Universo'), mono('year', 'Ano'), mono('pages', 'Págs.'), read]
    case 'electronic': return [no, pic, title, txt('type', 'Tipo', { cell: (it) => <span>{it.data.type || '—'}</span> }), txt('category', 'Categoria', { cell: (it) => <span>{it.data.category || '—'}</span> }),
      { key: 'warranty_until', label: 'Garantia', sort: 'warranty_until', cell: (it) => <span className="mono whitespace-nowrap text-[11px] text-muted">{it.data.warranty_until ? (String(it.data.warranty_until) < today() ? 'vencida' : dateShort(String(it.data.warranty_until))) : '—'}</span> },
      { key: 'owned', label: 'Status', sort: 'owned', cell: (it) => <DeviceStatus item={it} /> },
      { key: 'price', label: 'Valor', sort: 'price', className: 'text-right', cell: (it) => <span className="mono whitespace-nowrap text-[12px]">{price(it)}</span> }]
  }
  return [no, pic, title]
}

function DeviceStrip({ stats, items }: { stats?: Stats; items: Item[] }) {
  const owned = items.filter((i) => i.data.owned !== false).length
  const warranty = items.filter((i) => i.data.warranty_until && String(i.data.warranty_until) >= today()).length
  const serial = items.filter((i) => i.data.serial).length
  const cells: [string, string, string][] = [
    ['Tenho', String(owned).padStart(2, '0'), `de ${items.length} registrados`],
    ['Não tenho mais', String(items.length - owned).padStart(2, '0'), 'vendidos, doados ou descartados'],
    ['Investido', stats ? Math.round(stats.spent).toLocaleString('pt-BR') : '—', stats?.first_purchase ? `reais, desde ${stats.first_purchase.slice(0, 4)}` : 'reais'],
    ['Garantias ativas', String(warranty).padStart(2, '0'), 'com data de garantia no futuro'],
    ['Com nº de série', String(serial).padStart(2, '0'), 'identificados para patrimônio'],
  ]
  return (
    <div className="mb-8 grid border border-line bg-surface sm:grid-cols-5">
      {cells.map(([l, v, h]) => (
        <div key={l} className="border-b border-line p-4 last:border-0 sm:border-b-0 sm:border-r">
          <div className="label text-[10px]">{l}</div>
          <div className="mono mt-2 text-[34px] leading-none">{v}</div>
          <div className="mt-2 text-[11px] text-muted">{h}</div>
        </div>
      ))}
    </div>
  )
}

const VIEWS: Record<string, [string, string][]> = {
  vinyl: [['gallery', 'Galeria'], ['crate', 'Caixotes'], ['catalog', 'Catálogo']],
  book: [['shelf', 'Estante'], ['gallery', 'Galeria'], ['catalog', 'Catálogo']],
  comic: [['gallery', 'Capas'], ['series', 'Séries'], ['catalog', 'Catálogo']],
  electronic: [['catalog', 'Registro'], ['gallery', 'Fotos']],
}
/** Chip row on top of the gallery: the field that best splits each collection. */
const CHIPS: Record<string, string> = { comic: 'tags', electronic: 'category' }

export function ViewSwitch({ col }: { col: string }) {
  return (
    <div className="seg">
      {(VIEWS[col] ?? []).map(([k, l]) => (
        <NavLink key={k} to={`/c/${col}/${k}`} style={({ isActive }) => (isActive ? { background: 'var(--ink)', color: 'var(--bg)' } : undefined)}>{l}</NavLink>
      ))}
    </div>
  )
}

export default function Items({ schema, view }: { schema: Collection; view: 'gallery' | 'table' }) {
  const col = schema.key
  const [sp, setSp] = useSearchParams()
  const q = sp.get('q') ?? ''
  const sort = sp.get('sort') ?? (col === 'electronic' && view === 'table' ? '-price' : '-created_at')
  const page = Number(sp.get('page') ?? 1)
  const per = view === 'table' ? 60 : 48
  const filterFields = schema.fields.filter((f) => f.filter && f.key !== CHIPS[col])
  const isVinyl = col === 'vinyl'
  const pending = sp.get('pending') ?? ''
  const gift = sp.get('gift') ?? ''
  const cover = sp.get('cover') ?? ''
  const isBook = col === 'book'
  const spine = isBook ? sp.get('spine') ?? '' : ''
  const flat = sp.get('v') === 'flat'
  const grouped = sp.get('boxes') !== '0'
  const { data: spot } = useSpotifyLinks(isVinyl)
  const onSpotify = isVinyl && spot?.configured ? sp.get('spotify') ?? '' : ''

  const params = useMemo(() => {
    const p = new URLSearchParams({ q, sort, page: String(page), per_page: String(per) })
    for (const [k, v] of sp) if (k.startsWith('f.') && v) p.set(k, v)
    if (pending) p.set('pending', pending)
    if (gift) p.set('gift', gift)
    if (cover) p.set('cover', cover)
    if (onSpotify) p.set('spotify', onSpotify)
    if (spine) p.set('spine', spine)
    return p
  }, [q, sort, page, per, sp, pending, gift, cover, onSpotify, spine])

  const { data } = useQuery({ queryKey: ['items', col, params.toString()], queryFn: () => api.items(col, params), placeholderData: keepPreviousData })
  const { data: stats } = useQuery({ queryKey: ['stats', col], queryFn: () => api.stats(col) })
  const { data: all } = useQuery({ queryKey: ['items', col, 'all'], queryFn: () => api.items(col, new URLSearchParams({ per_page: '1000', sort: '-created_at' })), enabled: col === 'electronic' })
  const reg = useRegistry(col)
  const arrival = useArrival()

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp)
    if (v) n.set(k, v)
    else n.delete(k)
    if (k !== 'page') n.delete('page')
    setSp(n, { replace: true })
  }
  const options = (key: string) => stats?.breakdowns.find((x) => x.key.startsWith(key + ':') && (x.kind === 'top' || x.kind === 'bool' || x.kind === 'pie'))?.data.map((p) => p.label) ?? []
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / per))
  const cols = columns(col)
  const toggleSort = (key: string) => set('sort', sort === key ? '-' + key : key)
  const chipField = CHIPS[col]
  const chipValue = chipField ? sp.get('f.' + chipField) ?? '' : ''

  return (
    <div>
      {col === 'electronic' && view === 'table' && <DeviceStrip stats={stats} items={all?.items ?? []} />}
      {chipField && (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <button className={`chip ${col === 'comic' ? 'cond text-[14px] font-semibold uppercase' : 'mono text-[12px]'}`} data-on={!chipValue} onClick={() => set('f.' + chipField, '')}>Todas</button>
          {options(chipField).map((o) => (
            <button key={o} className={`chip ${col === 'comic' ? 'cond text-[14px] font-semibold uppercase' : 'mono text-[12px]'}`} data-on={chipValue === o} onClick={() => set('f.' + chipField, chipValue === o ? '' : o)}>{o}</button>
          ))}
          {col === 'electronic' && <div className="ml-auto hidden gap-2 md:flex"><span className="pill pill-green">Em uso</span><span className="pill pill-blue">Guardado</span><span className="pill pill-amber">Emprestado</span><span className="pill pill-grey">Descartado</span></div>}
        </div>
      )}

      <div className="mb-8 flex flex-wrap items-center gap-3 border-b border-line pb-5">
        <label className="flex min-w-60 flex-1 items-center gap-2 border-b border-muted pb-1 md:max-w-[260px] md:flex-none">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-muted" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input data-shortcut="filter" onClick={(e) => e.currentTarget.focus()} className="min-w-0 flex-1 bg-transparent py-1 text-[13px] outline-none placeholder:text-faint" aria-label="Buscar"
            placeholder={col === 'vinyl' ? 'Álbum, artista, selo, faixa…' : col === 'electronic' ? 'Modelo, marca, série…' : 'Título, autor, editora…'} value={q} onChange={(e) => set('q', e.target.value)} />
        </label>
        {filterFields.map((f) => {
          const opts = f.type === 'bool' ? ['Sim', 'Não'] : f.input === 'box' ? f.options ?? [] : options(f.key)
          if (opts.length === 0) return null
          return (
            <Dropdown key={f.key} label={f.label} value={sp.get('f.' + f.key) ?? ''}
              onChange={(v) => set('f.' + f.key, v)}
              options={opts.map((o) => ({ value: f.type === 'bool' ? String(o === 'Sim') : o, label: o }))}
              registry={registryOf(f.key)} />
          )
        })}
        <Dropdown label={col === 'electronic' ? 'Foto' : 'Capa'} value={cover} onChange={(v) => set('cover', v)}
          options={[{ value: '0', label: 'Sem imagem' }, { value: '1', label: 'Com imagem' }]} />
        {isBook && <Dropdown label="Lombada" value={spine} onChange={(v) => set('spine', v)} options={[{ value: '0', label: 'Sem foto' }, { value: '1', label: 'Com foto' }]} />}
        {isBook && view === 'gallery' && (
          <>
            <button type="button" className="chip" data-on={grouped} aria-pressed={grouped} onClick={() => set('boxes', grouped ? '0' : '')}>Agrupar boxes</button>
            <div className="seg">
              <button type="button" data-on={!flat} onClick={() => set('v', '')}>Livro 3D</button>
              <button type="button" data-on={flat} onClick={() => set('v', 'flat')}>Capa plana</button>
            </div>
          </>
        )}
        {isVinyl && (
          <>
            <Dropdown label="Situação" value={pending} onChange={(v) => set('pending', v)}
              options={[{ value: '0', label: 'Na coleção' }, { value: '1', label: 'A caminho' }]} />
            <Dropdown label="Presente" value={gift} onChange={(v) => set('gift', v)}
              options={[{ value: '1', label: 'Só presentes' }, { value: '0', label: 'Comprados' }]} />
            {spot?.configured && (
              <Dropdown label="Spotify" value={onSpotify} onChange={(v) => set('spotify', v)}
                options={[{ value: '1', label: 'No Spotify' }, { value: '0', label: 'Sem Spotify' }]} />
            )}
          </>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          <ViewSwitch col={col} />
          <Dropdown variant="plain" label="Ordenar" value={sort} onChange={(v) => set('sort', v)}
            options={[
              { value: '-created_at', label: 'Mais recentes' },
              { value: 'created_at', label: 'Mais antigos' },
              ...schema.fields.filter((f) => !f.hidden && f.type !== 'longtext' && f.type !== 'url').flatMap((f) => [
                { value: f.key, label: `${f.label} ↑` },
                { value: '-' + f.key, label: `${f.label} ↓` },
              ]),
            ]} />
        </div>
      </div>

      {isVinyl && view === 'gallery' && spot?.configured && <div className="mb-8 flex justify-end"><SpotifyRefresh /></div>}

      {!data ? <Loading /> : data.items.length === 0 ? <Empty>Nada encontrado com esses filtros.</Empty> : view === 'gallery' && isBook ? (
        <BookGrid items={data.items} flat={flat} grouped={grouped} schema={schema} reg={reg} q={q} />
      ) : view === 'gallery' ? (
        <div className={`grid gap-x-7 gap-y-12 ${col === 'electronic' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6'}`}>
          {data.items.map((it) => <Card key={it.id} it={it} schema={schema} no={reg.get(it.id)} q={q} arrival={isVinyl ? arrival : undefined} />)}
        </div>
      ) : (
        <div className={`overflow-x-auto ${col === 'electronic' ? 'border border-line bg-surface px-4' : ''}`}>
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-ink text-left">
                {cols.map((c) => (
                  <th key={c.key} className={`label whitespace-nowrap px-3 py-3 text-[10px] font-normal ${c.sort ? 'cursor-pointer hover:text-ink' : ''} ${c.className?.includes('text-right') ? 'text-right' : ''}`}
                    onClick={c.sort ? () => toggleSort(c.sort!) : undefined}>
                    {c.label}{sort === c.sort ? ' ↑' : sort === '-' + c.sort ? ' ↓' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((it) => (
                <tr key={it.id} className={`group border-b border-line transition hover:bg-surface-2/60 ${isVinyl && isPending(it) ? 'opacity-60' : ''}`}>
                  {cols.map((c, i) => (
                    <td key={c.key} className={`max-w-72 truncate px-3 py-2.5 ${c.className ?? ''}`}>
                      {i === 2 ? <Link to={`/c/${col}/item/${it.id}`} className="block truncate group-hover:text-accent">{c.cell(it, reg.get(it.id))}</Link> : c.cell(it, reg.get(it.id))}
                      {c.key === 'title' && isVinyl && <span className="ml-2 inline-flex items-center gap-1 align-middle"><Badges item={it} schema={schema} /><ArrivalButton item={it} arrival={arrival} className="ml-2" /></span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-10 flex items-center justify-between">
        <span className="mono text-[12px] text-muted">{data?.total ?? 0} {noun(col, data?.total ?? 0)}</span>
        {pages > 1 && (
          <div className="flex items-center gap-3">
            <button className="btn" disabled={page <= 1} onClick={() => set('page', String(page - 1))}>← Anterior</button>
            <span className="mono text-[12px] text-muted">{String(page).padStart(2, '0')} / {String(pages).padStart(2, '0')}</span>
            <button className="btn" disabled={page >= pages} onClick={() => set('page', String(page + 1))}>Próxima →</button>
          </div>
        )}
      </div>
    </div>
  )
}
