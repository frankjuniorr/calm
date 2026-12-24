import { useMemo, useState } from 'react'
import { IconFrame } from '../components/brand'
import { Link, NavLink, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, ChevronDown, Disc3, Presentation, X } from 'lucide-react'
import { api, discogs, type Collection, type Stats } from '../lib/api'
import { meta, optionTabs } from '../lib/meta'
import { buildSeries, dateShort, money, num, useAll } from '../lib/data'
import Dashboard from './Dashboard'
import Items from './Items'
import Wishlist from './Wishlist'
import VinylHome from './VinylHome'
import Crate from './Crate'
import Shelf from './Shelf'
import Boxes from './Boxes'
import BoxDialog from '../components/BoxDialog'
import { useBoxes } from '../lib/books'
import SeriesPage from './Series'
import { AllLists, Labels, Options, People, Stores } from './Registry'
import ItemDialog from '../components/ItemDialog'
import { Loading } from '../components/ui'

const readCount = (s?: Stats) => s?.breakdowns.find((b) => b.kind === 'bool' && b.key.startsWith('read'))?.data.find((p) => p.label === 'Sim')?.count ?? 0
const top = (s: Stats | undefined, key: string) => s?.breakdowns.find((b) => b.key === key)?.data ?? []

function Facts({ schema, stats }: { schema: Collection; stats?: Stats }) {
  const { data: boxList } = useBoxes(schema.key === 'book')
  const col = schema.key
  const { data: all } = useAll(col, col === 'book' || col === 'comic')
  const series = useMemo(() => (col === 'comic' ? buildSeries(all?.items ?? []) : []), [all, col])
  if (!stats) return <span>&nbsp;</span>
  const since = stats.first_purchase ? `desde ${dateShort(stats.first_purchase)}` : ''
  let parts: (string | false)[]
  if (col === 'book') {
    const pages = all?.items.reduce((s, b) => s + (Number(b.data.pages) || 0), 0) ?? 0
    parts = [`${num(stats.total)} livros`, !!boxList?.length && `${boxList.length} ${boxList.length === 1 ? 'box' : 'boxes'}`, `${readCount(stats)} lidos`, pages > 0 && `${num(pages)} páginas`, since]
  } else if (col === 'comic') {
    const gaps = series.filter((s) => s.missing.length).length
    parts = [`${num(stats.total)} edições`, `${readCount(stats)} lidas`, series.length > 0 && `${series.length} séries`, gaps > 0 && `${gaps} com edições faltando`,
      top(stats, 'publisher:top').slice(0, 3).map((p) => `${p.label} ${p.count}`).join(' · ')]
  } else {
    parts = [`${num(stats.total)} ${meta[col]?.noun[stats.total === 1 ? 0 : 1]}`, stats.priced > 0 && `${money(stats.spent)} investidos`, stats.priced > 0 && `média ${money(stats.average)}`, since]
  }
  return <>{parts.filter(Boolean).join('  ·  ')}</>
}

export default function CollectionPage() {
  const { col = '', tab = '' } = useParams()
  const { data: schema, error } = useQuery({ queryKey: ['schema', col], queryFn: () => api.schema(col) })
  const { data: stats } = useQuery({ queryKey: ['stats', col], queryFn: () => api.stats(col), enabled: !!schema })
  const { data: wants } = useQuery({ queryKey: ['wants', 1, ''], queryFn: () => discogs.wants(1, ''), enabled: col === 'vinyl', retry: false })
  const { data: all } = useAll(col, col === 'comic')
  const seriesCount = useMemo(() => (col === 'comic' ? buildSeries(all?.items ?? []).length : 0), [all, col])
  const [sp, setSp] = useSearchParams()
  const nav = useNavigate()
  // ?novo=1 opens the "new item" dialog (deep link / shortcut)
  const [dialog, setDialog] = useState<{ id?: string; discogsId?: number } | null>(() => (sp.get('novo') ? {} : null))
  const [toast, setToast] = useState('')
  const m = meta[col]
  const { data: boxList } = useBoxes(col === 'book')
  const [boxDialog, setBoxDialog] = useState(false)
  const [menu, setMenu] = useState(false)

  if (error) return <p className="text-[#e8907f]">Coleção não encontrada.</p>
  if (!schema || !m) return <Loading />
  const tabs = m.tabs
  if (!tabs.some((t) => t.key === tab)) return <Navigate to={`/c/${col}/${m.home}`} replace />
  const isComic = col === 'comic'
  const close = (message?: string) => {
    setDialog(null); if (message) setToast(message)
    if (sp.get('novo')) { const n = new URLSearchParams(sp); n.delete('novo'); setSp(n, { replace: true }) }
  }
  const badge = (k: string) => (k === 'boxes' ? boxList?.length || undefined : k === 'wishlist' ? wants?.total : k === 'series' ? seriesCount || undefined : undefined)

  const view = (() => {
    switch (tab) {
      case 'home': return <VinylHome schema={schema} stats={stats} onNew={() => setDialog({})} />
      case 'dashboard': return <Dashboard schema={schema} />
      case 'crate': return <Crate schema={schema} />
      case 'shelf': return <Shelf schema={schema} />
      case 'boxes': return <Boxes schema={schema} onNew={() => setBoxDialog(true)} />
      case 'series': return <SeriesPage schema={schema} />
      case 'gallery': return <Items key="g" schema={schema} view="gallery" />
      case 'catalog': return <Items key="t" schema={schema} view="table" />
      case 'wishlist': return <Wishlist onAdd={(discogsId) => setDialog({ discogsId })} />
      case 'stores': return <Stores />
      case 'labels': return <Labels vinyl={schema} />
      case 'authors': return <People key="authors" schema={schema} kind="authors" />
      case 'artists': return <People key="artists" schema={schema} kind="artists" />
      case 'lists': return <AllLists schema={schema} />
    }
    if (optionTabs[col]?.includes(tab)) return <Options key={tab} schema={schema} field={tab} title={tabs.find((t) => t.key === tab)!.label} />
    return null
  })()

  return (
    <div className="rise" data-collection={col}>
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0">
          {isComic ? (
            <div className="flex items-center gap-3">
              <span className="mono bg-accent px-2 py-1 text-[11px] text-on-accent">Nº {stats?.total ?? '—'}</span>
              <span className="label text-[10px]">{m.eyebrow}</span>
            </div>
          ) : <div className="eyebrow">{m.eyebrow}</div>}
          <div className="mt-3 flex items-center gap-[22px]">
            <span className="hidden sm:inline-flex"><IconFrame col={col} box={isComic ? 92 : 64} /></span>
            {isComic
              ? <h1 className="anton mis text-[clamp(64px,9vw,112px)] font-normal uppercase leading-[.9] text-paper">{schema.label}</h1>
              : <h1 className="serif text-[clamp(48px,6vw,64px)] font-normal leading-none">{schema.label}</h1>}
          </div>
          <p className="mono mt-3 whitespace-pre-wrap text-[12px] text-muted"><Facts schema={schema} stats={stats} /></p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link to={`/present/${col}`} className="btn"><Presentation size={15} aria-hidden /> Apresentar</Link>
          {col === 'vinyl' && <Link to="/now-playing" className="btn"><Disc3 size={15} aria-hidden /> Now Playing</Link>}
        <div className="relative flex">
          <button data-shortcut="new" title="Atalho: n" className={isComic ? 'btn btn-ink cond px-5 text-[15px] font-extrabold uppercase tracking-wide' : 'btn btn-outline'} onClick={() => setDialog({})}>
          + {m.newLabel}
          </button>
          {col === 'book' && (
            <button type="button" aria-label="Mais opções de cadastro" aria-expanded={menu} className="btn btn-outline -ml-px px-2.5" onClick={() => setMenu(!menu)}><ChevronDown size={15} /></button>
          )}
          {menu && (
            <div className="menu right-0 w-[300px] py-1" onClick={() => setMenu(false)}>
              {([['Novo livro', 'Cadastro de um livro, com box opcional', () => setDialog({})],
                ['Novo box', 'Agrupar livros do acervo ou cadastrar um box inteiro', () => setBoxDialog(true)],
                ['Importar planilha', '.xlsx, .csv ou .json', () => nav('/settings#transfer')]] as [string, string, () => void][]).map(([title, hint, run]) => (
                <button key={title} type="button" className="menu-item !block py-2" onClick={run}>
                  <span className="block text-[14px]">{title}</span><span className="meta">{hint}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        </div>
      </header>

      <nav className={`mt-9 flex gap-7 overflow-x-auto border-b ${isComic ? 'border-ink' : 'border-line'}`}>
        {tabs.map((t) => (
          <NavLink key={t.key} to={`/c/${col}/${t.key}`}
            className={({ isActive }) => `-mb-px whitespace-nowrap border-b-2 pb-3 pt-1 transition ${isComic ? 'cond text-[15px] font-semibold uppercase tracking-wide' : 'text-[14px]'} ${
              isActive ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            {t.label}{badge(t.key) != null && <span className="mono ml-1.5 text-[11px] text-faint">{badge(t.key)}</span>}
          </NavLink>
        ))}
      </nav>

      {toast && (
        <div className="mt-6 flex items-center gap-3 border border-accent/40 bg-accent-soft px-4 py-3 text-[13px]">
          <CheckCircle2 size={15} className="text-accent" /> <span className="flex-1 first-letter:uppercase">{toast}</span>
          <button aria-label="Fechar aviso" onClick={() => setToast('')} className="text-muted hover:text-ink"><X size={14} /></button>
        </div>
      )}

      <div className="mt-10">{view}</div>
      {boxDialog && <BoxDialog schema={schema} onClose={(saved, message) => { setBoxDialog(false); if (message) setToast(message); if (saved) nav(`/c/book/box/${saved.id}`) }} />}
      {dialog && <ItemDialog schema={schema} id={dialog.id} discogsId={dialog.discogsId} onClose={close} />}
    </div>
  )
}
