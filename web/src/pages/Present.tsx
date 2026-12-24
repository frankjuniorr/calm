import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Maximize, Pause, Play, SlidersHorizontal, X } from 'lucide-react'
import { BrandMark, ColIcon } from '../components/brand'
import { Loading } from '../components/ui'
import { api, discogs, type Collection } from '../lib/api'
import { money, num, useAll } from '../lib/data'
import { applyFilter, chartData, presentations, toRecs, type Chart, type Extra, type Filter, type Rec, type Strip } from '../lib/present'
import { noun, shortName } from '../lib/meta'
import { Cover } from './Items'

const INTERVALS = [5, 10, 15, 30, 60, 120]
interface Prefs { playing: boolean; interval: number; keep: boolean; hidden: string[] }
const DEFAULTS: Prefs = { playing: false, interval: 15, keep: true, hidden: [] }
function loadPrefs(key: string): Prefs {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(key) ?? '{}') } } catch { return DEFAULTS }
}

const iconBtn = 'grid size-10 shrink-0 place-items-center border border-white/15 transition hover:border-ink'
const panel = 'min-w-0 border border-line bg-surface p-4 md:p-5'
const head = 'mono text-[11px] uppercase tracking-[.12em] text-muted'

function Bars({ all, filter, chart, onPick }: { all: Rec[]; filter: Filter | null; chart: Chart; onPick: (f: Filter | null) => void }) {
  const rows = chartData(all, filter, chart)
  const max = Math.max(1, ...rows.map((r) => r.v))
  const selected = filter?.dim === chart.dim ? filter.val : null
  const pick = (key: string, label: string) => onPick(selected === key ? null : { dim: chart.dim, val: key, label: `${chart.label}: ${label}` })
  const state = (key: string) => ({ 'aria-pressed': selected === key, style: { opacity: selected && selected !== key ? 0.45 : 1 } })
  return (
    <div className={panel}>
      <div className="mb-4 flex items-baseline justify-between gap-3"><span className={head}>{chart.title}</span><span className="meta shrink-0">{selected ? 'filtrando' : 'clique para filtrar'}</span></div>
      {rows.length === 0 ? <p className="meta">sem dados</p> : chart.type === 'cols' ? (
        <div className="flex items-stretch gap-1.5">
          {rows.map((r) => (
            <button key={r.key} type="button" {...state(r.key)} onClick={() => pick(r.key, r.label)} title={`${r.label}: ${r.text}`} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
              <span className="flex h-28 w-full flex-col items-center justify-end gap-1 border-b border-line">
                <span className="mono max-w-full truncate text-[11px]">{r.text}</span>
                <span className="w-full max-w-16 rounded-t-[3px] bg-accent" style={{ height: `${Math.max(2, (r.v / max) * 80)}%` }} />
              </span>
              <span className="meta max-w-full truncate">{r.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {rows.map((r) => (
            <button key={r.key} type="button" {...state(r.key)} onClick={() => pick(r.key, r.label)} title={`${r.label}: ${r.text}`} className="grid min-h-7 grid-cols-[minmax(0,36%)_minmax(0,1fr)_auto] items-center gap-3 text-left">
              <span className="truncate text-[13px]">{r.label}</span>
              <span className="h-2.5 bg-surface-2"><span className="block h-full rounded-r-[3px] bg-accent" style={{ width: `${Math.max(1.5, (r.v / max) * 100)}%` }} /></span>
              <span className="mono min-w-12 text-right text-[12px] text-muted">{r.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface Focus { list: Rec[]; i: number }

function ExtraPanel({ extra, rows, schema, onFocus }: { extra: Extra; rows: Rec[]; schema: Collection; onFocus: (f: Focus) => void }) {
  if (extra.type === 'covers') {
    const shown = rows.filter((r) => r.item.image).slice(0, 12)
    return (
      <div className={panel}>
        <div className={`mb-3 flex justify-between gap-3 ${head}`}><span>{extra.title}</span><span>{shown.length} com capa no filtro</span></div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-6">
          {shown.map((r, i) => (
            <button key={r.item.id} type="button" onClick={() => onFocus({ list: shown, i })} className="min-w-0 text-left" title={`${r.title} — ${r.by}`}>
              <Cover item={r.item} schema={schema} className="aspect-square w-full object-cover" />
              <div className="serif mt-1.5 truncate text-[15px] leading-tight">{r.title}</div>
              <div className="truncate text-[11px] text-muted">{r.by}</div>
            </button>
          ))}
        </div>
      </div>
    )
  }
  if (extra.type === 'top') {
    const top = rows.filter((r) => r[extra.field]).sort((a, b) => b[extra.field]! - a[extra.field]!).slice(0, 10)
    return (
      <div className={panel}>
        <div className={`mb-2 ${head}`}>{extra.title}</div>
        <div className="grid gap-x-6 lg:grid-cols-2 lg:grid-flow-col lg:grid-rows-5">
          {top.map((r, i) => (
            <button key={r.item.id} type="button" onClick={() => onFocus({ list: top, i })} className="grid grid-cols-[24px_40px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-1.5 text-left">
              <span className="meta">{String(i + 1).padStart(2, '0')}</span>
              <span className="block size-10 overflow-hidden bg-surface-2">{r.item.image && <img src={r.item.image.thumb} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />}</span>
              <span className="min-w-0"><span className="serif block truncate text-[18px] leading-tight">{r.title}</span><span className="block truncate text-[12px] text-muted">{r.by}</span></span>
              <span className="mono text-[13px]">{extra.fmt(r[extra.field]!)}</span>
            </button>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div className={panel}>
      <div className={`mb-2 ${head}`}>{extra.title}</div>
      {extra.rows.map((r) => (
        <div key={r.t + r.a} className="flex items-center gap-4 border-b border-line py-3">
          {r.rec && <span className="w-16 shrink-0"><Cover item={r.rec.item} schema={schema} className="aspect-square w-full" /></span>}
          <span className="min-w-0">
            <span className="eyebrow block">{r.k}</span>
            <span className="serif mt-1 block text-[24px] leading-tight">{r.t}</span>
            <span className="block text-[13px] text-muted">{r.a}</span>
          </span>
        </div>
      ))}
      {extra.note && <p className="meta mt-3">{extra.note}</p>}
    </div>
  )
}

function StripPanel({ strip, rows, all, filter, schema, onPick, onFocus }: {
  strip: Strip; rows: Rec[]; all: Rec[]; filter: Filter | null; schema: Collection; onPick: (f: Filter | null) => void; onFocus: (f: Focus) => void
}) {
  const title = (count: string, hint: string) => (
    <div className="mb-3 flex items-baseline justify-between gap-3"><span className={head}>{strip.title} <span className="text-accent">· {count}</span></span><span className="meta shrink-0">{hint}</span></div>
  )
  if (strip.mode === 'groups') {
    const by = new Map<string, Rec[]>()
    for (const r of filter?.dim === strip.dim ? all : rows) for (const g of r.dims[strip.dim] ?? []) by.set(g, [...(by.get(g) ?? []), r])
    const groups = [...by].sort((a, b) => b[1].length - a[1].length)
    return (
      <section className={panel}>
        {title(`${groups.length} no filtro`, 'clique para filtrar')}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5">
          {groups.slice(0, 6).map(([name, rs]) => {
            const on = filter?.dim === strip.dim && filter.val === name
            return (
              <button key={name} type="button" aria-pressed={on} onClick={() => onPick(on ? null : { dim: strip.dim, val: name, label: `${strip.label}: ${name}` })}
                className={`flex items-center gap-3 border bg-bg p-2.5 text-left ${on ? 'border-accent' : 'border-line'}`}>
                <span className="flex shrink-0 gap-[3px]">{rs.slice(0, 3).map((r) => <span key={r.item.id} className="block size-[30px] overflow-hidden bg-surface-2">{r.item.image && <img src={r.item.image.thumb} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />}</span>)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-2"><span className="serif truncate text-[19px] leading-tight">{name}</span><span className="mono text-[12px] text-accent">{rs.length}</span></span>
                  <span className="block truncate text-[12px] text-muted">{rs.slice(0, 3).map((r) => r.title).join(' · ')}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>
    )
  }
  const dir = strip.asc ? 1 : -1
  const sorted = [...rows].sort((a, b) => {
    const x = a[strip.sort], y = b[strip.sort]
    if (x == null) return 1
    if (y == null) return -1
    return (typeof x === 'number' ? x - (y as number) : x.localeCompare(y as string, 'pt')) * dir
  })
  const shown = sorted.slice(0, 24)
  return (
    <section className={panel}>
      {title(`${num(sorted.length)} ${sorted.length === 1 ? 'item' : 'itens'}`, sorted.length > shown.length ? `mostrando ${shown.length} · clique para destacar` : 'clique para destacar')}
      <div className="flex gap-4 overflow-x-auto pb-2">
        {shown.map((r, i) => (
          <button key={r.item.id} type="button" onClick={() => onFocus({ list: sorted, i })} title={r.title} className="w-[110px] shrink-0 text-left">
            <Cover item={r.item} schema={schema} className={schema.key === 'electronic' || schema.key === 'vinyl' ? 'aspect-square w-full' : 'w-full'} />
            <span className="serif mt-2 block truncate text-[16px] leading-tight">{r.title}</span>
            <span className="block truncate text-[11px] text-muted">{[r.by, r.year].filter(Boolean).join(' · ')}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/** One item in the spotlight, over the current page. */
function Spotlight({ focus, col, schema, onMove, onClose, onFilter }: {
  focus: Focus; col: string; schema: Collection; onMove: (d: number) => void; onClose: () => void; onFilter: (f: Filter) => void
}) {
  const r = focus.list[focus.i]
  const d = r.item.data
  const fields = ([
    ['Ano', col === 'electronic' ? undefined : r.year], ['Selo', d.label], ['Editora', d.publisher], ['Gêneros', r.dims.genre?.join(' · ')], ['Tags', r.dims.tag?.join(' · ')],
    ['Formato', d.format], ['Páginas', r.pages], ['Universo', d.universe], ['Categoria', d.category], ['Onde comprei', d.store], ['Valor', r.value ? money(r.value) : undefined],
  ] as [string, unknown][]).filter(([, v]) => v !== undefined && v !== null && v !== '')
  const dim = col === 'vinyl' ? 'artist' : col === 'electronic' ? 'brand' : 'author'
  const value = r.dims[dim]?.[0]
  return (
    <div className="absolute inset-0 z-20 overflow-y-auto bg-bg/[.97]" role="dialog" aria-label={r.title}>
      <div className="mx-auto flex min-h-full max-w-5xl flex-col items-center justify-center gap-8 p-6 md:flex-row">
        <Cover item={{ ...r.item, image: r.item.image && { ...r.item.image, thumb: r.item.image.url } }} schema={schema} className="w-full max-w-[min(360px,70vw)] shrink-0" />
        <div className="w-full min-w-0 md:flex-1">
          <div className="meta">{focus.i + 1} de {focus.list.length} no filtro</div>
          <h2 className="serif mt-2 text-[clamp(34px,5vw,56px)] font-normal leading-[.95]">{r.title}</h2>
          <div className="mt-2 text-[17px] text-muted">{r.by}</div>
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-5">
            {fields.map(([k, v]) => <div key={k} className="min-w-0"><dt className="label text-[10px]">{k}</dt><dd className="mono m-0 mt-1 break-words text-[13px]">{String(v)}</dd></div>)}
          </dl>
          <div className="mt-7 flex flex-wrap gap-3">
            <button type="button" className="btn" onClick={() => onMove(-1)} aria-label="Anterior">←</button>
            <button type="button" className="btn" onClick={() => onMove(1)} aria-label="Próximo">→</button>
            {value && <button type="button" className="btn btn-accent" onClick={() => onFilter({ dim, val: value, label: value })}>Ver tudo de {value}</button>}
            <Link className="btn" to={`/c/${col}/item/${r.item.id}`}>Abrir ficha</Link>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Voltar</button>
          </div>
        </div>
      </div>
    </div>
  )
}

const fullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.() }

function Show({ col, schema }: { col: string; schema: Collection }) {
  const nav = useNavigate()
  const { data } = useAll(col)
  const { data: wants } = useQuery({ queryKey: ['wants', 1, ''], queryFn: () => discogs.wants(1, ''), enabled: col === 'vinyl', retry: false })
  const all = useMemo(() => toRecs(col, data?.items ?? []), [col, data])
  const pages = useMemo(() => {
    const build = Object.hasOwn(presentations, col) ? presentations[col] : presentations.vinyl
    return build(all, { wishlist: wants?.total })
  }, [col, all, wants])
  const storageKey = `calm.presentation.${col}`
  const [prefs, setPrefs] = useState(() => loadPrefs(storageKey))
  const [name, setName] = useState(pages[0].name)
  const [filter, setFilter] = useState<Filter | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const [settings, setSettings] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const clock = useRef(0)
  const rewind = useCallback(() => { clock.current = 0; setElapsed(0) }, [])
  const touch = useRef<number | null>(null)

  const visible = pages.filter((p) => !prefs.hidden.includes(p.name))
  const shown = visible.length ? visible : pages.slice(0, 1)
  const at = Math.max(0, shown.findIndex((p) => p.name === name))
  const page = shown[at]
  const rows = applyFilter(all, filter)

  const update = (p: Partial<Prefs>) => setPrefs((cur) => {
    const next = { ...cur, ...p }
    localStorage.setItem(storageKey, JSON.stringify(next))
    return next
  })
  const goTo = useCallback((n: string) => {
    setName(n); setFocus(null); rewind()
    if (!prefs.keep) setFilter(null)
  }, [prefs.keep, rewind])
  const next = shown[(at + 1) % shown.length].name
  const prev = shown[(at - 1 + shown.length) % shown.length].name
  const moveFocus = useCallback((d: number) => setFocus((f) => f && { list: f.list, i: (f.i + d + f.list.length) % f.list.length }), [])

  // automatic page turning, paused while an item or the settings are open
  const running = prefs.playing && !focus && !settings
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => {
      clock.current += 0.25
      if (clock.current >= prefs.interval) goTo(next)
      else setElapsed(clock.current)
    }, 250)
    return () => clearInterval(t)
  }, [running, prefs.interval, next, goTo])

  // keep the screen of the tablet on while the pages turn by themselves
  useEffect(() => {
    if (!prefs.playing || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined
    let done = false
    const take = () => { if (document.visibilityState === 'visible') void navigator.wakeLock.request('screen').then((l) => { if (done) void l.release(); else lock = l }).catch(() => {}) }
    take()
    document.addEventListener('visibilitychange', take)
    return () => { done = true; document.removeEventListener('visibilitychange', take); void lock?.release() }
  }, [prefs.playing])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') { if (focus) moveFocus(1); else goTo(next) }
      else if (e.key === 'ArrowLeft') { if (focus) moveFocus(-1); else goTo(prev) }
      else if (e.key === 'Escape') { if (focus) setFocus(null); else if (settings) setSettings(false); else nav(`/c/${col}`) }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [focus, settings, next, prev, goTo, moveFocus, nav, col])

  if (!data) return <Loading />
  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-bg text-ink"
      onTouchStart={(e) => { touch.current = (e.target as HTMLElement).closest('.overflow-x-auto') ? null : e.touches[0].clientX }}
      onTouchEnd={(e) => {
        if (touch.current == null) return
        const d = e.changedTouches[0].clientX - touch.current
        touch.current = null
        if (Math.abs(d) <= 60) return
        if (focus) moveFocus(d < 0 ? 1 : -1); else goTo(d < 0 ? next : prev)
      }}>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-line px-4 py-3 sm:gap-x-5 md:px-8">
        <Link to={`/c/${col}`} aria-label="Sair da apresentação"><BrandMark size={30} /></Link>
        <span className="flex min-w-0 items-center gap-2.5"><ColIcon col={col} size={18} /><span className={`truncate ${head}`}>{shortName[col]}<span className="hidden sm:inline"> · Apresentação</span></span></span>
        <span className="flex-1" />
        {filter && <button type="button" onClick={() => setFilter(null)} className="btn btn-accent max-w-full"><span className="truncate">{filter.label}</span> <X size={14} aria-label="Limpar filtro" /></button>}
        <button type="button" className={iconBtn} onClick={() => setSettings(!settings)} aria-label="Ajustes da apresentação" aria-expanded={settings}><SlidersHorizontal size={16} /></button>
        <button type="button" className={iconBtn} onClick={fullscreen} aria-label="Tela cheia"><Maximize size={16} /></button>
        <Link to={`/c/${col}`} className={iconBtn} aria-label="Fechar"><X size={16} /></Link>
      </header>

      <main key={page.name} className="rise flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <div className="eyebrow">{String(at + 1).padStart(2, '0')} / {String(shown.length).padStart(2, '0')} · {page.kicker}</div>
            <h1 className="serif mt-1.5 text-[clamp(32px,4.5vw,44px)] font-medium leading-none">{page.title}</h1>
          </div>
          <p className="max-w-[460px] text-[14px] text-muted">{page.desc}</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          {page.kpis.map((k) => {
            const [value, sub] = k.get(rows)
            return (
              <div key={k.label} className="min-w-0 border border-line bg-surface px-4 py-3">
                <div className="label text-[10px]">{k.label}</div>
                <div className="serif mt-1 truncate text-[28px] leading-tight">{value}</div>
                <div className="truncate text-[12px] text-muted">{sub ?? ' '}</div>
              </div>
            )
          })}
        </div>
        <div className={`grid items-start gap-3 ${page.side.length ? 'lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]' : ''}`}>
          <div className="flex min-w-0 flex-col gap-3">
            {page.main && <Bars all={all} filter={filter} chart={page.main} onPick={setFilter} />}
            {page.extra && <ExtraPanel extra={page.extra} rows={rows} schema={schema} onFocus={setFocus} />}
            {page.strip && <StripPanel strip={page.strip} rows={rows} all={all} filter={filter} schema={schema} onPick={setFilter} onFocus={setFocus} />}
          </div>
          {page.side.length > 0 && <div className="flex min-w-0 flex-col gap-3">{page.side.map((c) => <Bars key={c.title} all={all} filter={filter} chart={c} onPick={setFilter} />)}</div>}
        </div>
        <p className="meta mt-auto pt-2">{num(rows.length)} {noun(col, rows.length)} {filter ? 'no filtro' : 'no arquivo'}</p>
      </main>

      <nav aria-label="Páginas da apresentação" className="flex items-center gap-3 border-t border-line px-4 py-2 md:px-8">
        <button type="button" className={iconBtn} onClick={() => goTo(prev)} aria-label="Página anterior">←</button>
        <button type="button" className={iconBtn} onClick={() => { update({ playing: !prefs.playing }); rewind() }} aria-label={prefs.playing ? 'Pausar' : 'Reproduzir'}>{prefs.playing ? <Pause size={15} /> : <Play size={15} />}</button>
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
          {shown.map((p, i) => (
            <button key={p.name} type="button" onClick={() => goTo(p.name)} aria-current={i === at ? 'page' : undefined} className={`min-w-[84px] flex-1 py-1 text-left ${i === at ? 'text-ink' : 'text-muted'}`}>
              <span className="block h-0.5 bg-line"><span className="block h-full bg-accent" style={{ width: `${i < at ? 100 : i > at ? 0 : prefs.playing ? Math.min(100, (elapsed / prefs.interval) * 100) : 100}%` }} /></span>
              <span className="mono mt-1.5 block truncate text-[11px]">{p.name}</span>
            </button>
          ))}
        </div>
        <span className="meta hidden shrink-0 sm:inline">{prefs.playing ? `auto · ${prefs.interval} s` : 'manual'}</span>
        <button type="button" className={iconBtn} onClick={() => goTo(next)} aria-label="Próxima página">→</button>
      </nav>

      {focus && <Spotlight focus={focus} col={col} schema={schema} onMove={moveFocus} onClose={() => setFocus(null)} onFilter={(f) => { setFilter(f); setFocus(null) }} />}

      {settings && (
        <aside className="absolute inset-y-0 right-0 z-30 w-full max-w-[360px] overflow-y-auto border-l border-line bg-surface p-6 shadow-2xl" aria-label="Ajustes">
          <div className="flex items-center justify-between"><h2 className="serif text-[30px] leading-none">Ajustes</h2><button type="button" className={iconBtn} onClick={() => setSettings(false)} aria-label="Fechar ajustes"><X size={16} /></button></div>
          <div className="label mb-2 mt-6 text-[10px]">Passagem de página</div>
          <div className="seg">
            <button type="button" data-on={!prefs.playing} onClick={() => update({ playing: false })}>Manual</button>
            <button type="button" data-on={prefs.playing} onClick={() => { update({ playing: true }); rewind() }}>Automático</button>
          </div>
          <div className="label mb-2 mt-6 text-[10px]">Intervalo do modo automático</div>
          <div className="flex flex-wrap gap-2">
            {INTERVALS.map((s) => <button key={s} type="button" className="chip mono" data-on={prefs.interval === s} onClick={() => { update({ interval: s }); rewind() }}>{s < 60 ? `${s} s` : `${s / 60} min`}</button>)}
          </div>
          <div className="label mb-2 mt-6 text-[10px]">Filtros</div>
          <label className="flex cursor-pointer items-center gap-3 text-[14px]"><input type="checkbox" checked={prefs.keep} onChange={(e) => update({ keep: e.target.checked })} className="accent-[var(--accent)]" />Manter o filtro ao trocar de página</label>
          <div className="label mb-2 mt-6 text-[10px]">Páginas da apresentação</div>
          {pages.map((p) => {
            const off = prefs.hidden.includes(p.name)
            return (
              <button key={p.name} type="button" aria-pressed={!off} onClick={() => update({ hidden: off ? prefs.hidden.filter((x) => x !== p.name) : [...prefs.hidden, p.name] })}
                className={`flex w-full items-center justify-between border-b border-line py-2.5 text-left text-[14px] ${off ? 'text-muted' : ''}`}>
                {p.name}<span className="meta">{off ? 'oculta' : 'visível'}</span>
              </button>
            )
          })}
          <p className="meta mt-6 leading-relaxed">Clique numa barra para filtrar a apresentação inteira. Clique de novo para limpar. No tablet e no celular, deslize para os lados para trocar de página.</p>
        </aside>
      )}
    </div>
  )
}

/** Full-screen presentation of a collection. */
export default function Present() {
  const { col = '' } = useParams()
  const known = Object.hasOwn(presentations, col) // "constructor" and friends are not collections
  const { data: schema } = useQuery({ queryKey: ['schema', col], queryFn: () => api.schema(col), enabled: known })
  const { data } = useAll(col, known)
  if (!known) return <Navigate to="/" replace />
  return (
    <div data-collection={col} className="app-shell">
      {schema && data ? <Show key={col} col={col} schema={schema} /> : <Loading />}
    </div>
  )
}
