import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Disc3, Pause, Play, Search, Shuffle, X } from 'lucide-react'
import { BrandMark } from '../components/brand'
import { Empty, Loading, Sleeve } from '../components/ui'
import type { Item } from '../lib/api'
import { list, money, useAll, useRegistry } from '../lib/data'
import { isPending } from './Items'

const STORE = 'calm.nowplaying'
const today = () => new Date().toLocaleDateString('sv')
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** What is on the platter and what already played today; kept in this browser only. */
interface Session { day: string; current: string; played: string[] }
function load(): Session {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? '') as Session
    return s.day === today() ? s : { day: today(), current: s.current, played: [] }
  } catch { return { day: today(), current: '', played: [] } }
}
const random = (items: Item[], not?: string) => {
  const pool = items.length > 1 ? items.filter((i) => i.id !== not) : items
  return pool[Math.floor(Math.random() * pool.length)]
}

function pressing(d: Item['data']) {
  const kind = d.first_pressing == null ? '' : d.first_pressing ? '1ª prensagem' : 'Reedição'
  return [kind, d.pressing_year].filter(Boolean).join(kind ? ' de ' : '')
}

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 10_000); return () => clearInterval(t) }, [])
  return now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

/** Keeps the screen on while the record is on display (where the browser allows it). */
function useWakeLock() {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined
    let done = false
    const take = () => { if (document.visibilityState === 'visible') void navigator.wakeLock.request('screen').then((l) => { if (done) void l.release(); else lock = l }).catch(() => {}) }
    take()
    document.addEventListener('visibilitychange', take)
    return () => { done = true; document.removeEventListener('visibilitychange', take); void lock?.release() }
  }, [])
}

const nbtn = 'inline-flex min-h-[52px] items-center justify-center gap-2.5 border border-ink/25 px-5 text-[15px] transition hover:border-ink/60'

function SearchSheet({ items, onPick, onClose }: { items: Item[]; onPick: (i: Item) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const term = fold(q.trim())
  const found = term ? items.filter((i) => fold(`${i.data.title} ${list(i.data.artists).join(' ')}`).includes(term)) : items
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-[#0c0c0b]/95 px-4 py-6 md:px-16 md:py-10" role="dialog" aria-modal="true" aria-label="Buscar disco">
      <div className="flex items-center gap-3">
        <label className="flex flex-1 items-center gap-3 border-b border-ink py-2">
          <Search size={22} aria-hidden />
          <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar por álbum ou artista" placeholder="Álbum ou artista"
            onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) onPick(found[0]) }} className="serif min-w-0 flex-1 bg-transparent text-[clamp(26px,5vw,40px)] outline-none" />
        </label>
        <button type="button" className={`${nbtn} !px-3.5`} onClick={onClose} aria-label="Fechar busca"><X size={18} /></button>
      </div>
      <div className="label mb-3 mt-5 text-[11px]">{term ? `${found.length} ${found.length === 1 ? 'resultado' : 'resultados'}` : `Todos os discos · ${items.length}`}</div>
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4 overflow-y-auto">
        {found.slice(0, 60).map((i) => (
          <button key={i.id} type="button" onClick={() => onPick(i)} className="min-w-0 text-left">
            <Sleeve item={i} />
            <div className="serif mt-2 truncate text-[17px] leading-tight">{i.data.title}</div>
            <div className="truncate text-[12px] text-muted">{list(i.data.artists).join(', ')}</div>
          </button>
        ))}
      </div>
    </div>
  )
}

function Player({ items }: { items: Item[] }) {
  const nav = useNavigate()
  const reg = useRegistry('vinyl')
  const clock = useClock()
  useWakeLock()
  const [session, setSession] = useState<Session>(() => {
    const s = load()
    if (items.some((i) => i.id === s.current)) return s
    return { ...s, current: random(items.filter((i) => i.image).length ? items.filter((i) => i.image) : items).id }
  })
  const [side, setSide] = useState<'A' | 'B'>('A')
  const [spinning, setSpinning] = useState(true)
  const [searching, setSearching] = useState(false)
  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(session)) }, [session])

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])
  const cur = byId.get(session.current) ?? items[0]
  const d = cur.data
  const history = session.played.filter((id) => id !== cur.id).map((id) => byId.get(id)).filter((i) => !!i).slice(0, 6)

  const pick = (i: Item) => {
    setSession((s) => ({ day: today(), current: i.id, played: [cur.id, ...(s.day === today() ? s.played : []).filter((id) => id !== cur.id && id !== i.id)].slice(0, 12) }))
    setSide('A'); setSearching(false); setSpinning(true)
  }

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (searching) setSearching(false); else nav('/c/vinyl') }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [searching, nav])

  const facts: [string, unknown][] = [
    ['Ano', d.release_year], ['Selo', d.label], ['Gêneros', list(d.genres).join(' · ')],
    ['Prensagem', pressing(d)], ['Onde comprei', d.store], ['Valor', d.price === 0 ? 'presente' : typeof d.price === 'number' ? money(d.price) : ''],
  ]

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-bg text-ink">
      {cur.image && <img src={cur.image.url} alt="" aria-hidden referrerPolicy="no-referrer" className="absolute -inset-20 h-[calc(100%+160px)] w-[calc(100%+160px)] max-w-none object-cover blur-[70px] brightness-[.42] saturate-[1.4]" />}
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_50%,rgba(24,24,23,.1),rgba(24,24,23,.85)_75%)]" />

      <header className="relative flex items-center gap-3.5 px-4 py-3 md:px-9 md:py-5">
        <Link to="/c/vinyl" aria-label="Sair do Now Playing"><BrandMark size={30} /></Link>
        <span className="inline-flex items-center gap-2.5 text-accent">
          <span className={`eq ${spinning ? '' : 'off'}`} aria-hidden><i /><i /><i /></span>
          <span className="mono text-[11px] uppercase tracking-[.16em]">Now Playing</span>
        </span>
        <span className="flex-1" />
        <span className="mono text-[13px] text-ink/70">{clock}</span>
        <Link to="/c/vinyl" className="grid size-10 place-items-center border border-ink/25" aria-label="Fechar"><X size={16} /></Link>
      </header>

      {/* portrait stacks sleeve over details; landscape (tablet by the turntable) puts them side by side */}
      <main className="np relative flex min-h-0 flex-1 flex-col items-center gap-6 overflow-y-auto overflow-x-hidden px-5 pb-6 landscape:flex-row landscape:gap-10 landscape:px-14">
        <div className="np-stage relative my-auto shrink-0">
          <div aria-hidden className={`np-disc ${spinning ? 'np-spin' : ''}`}>
            <div className="np-shine" />
            {cur.image && <img src={cur.image.thumb} alt="" referrerPolicy="no-referrer" className="absolute left-1/2 top-1/2 size-[34%] -translate-x-1/2 -translate-y-1/2 rounded-full object-cover" />}
            <span className="absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-bg" />
          </div>
          <div key={cur.id} className="rise np-sleeve">
            <Sleeve item={cur} full className="shadow-[0_40px_80px_-30px_rgba(0,0,0,.95)]" />
          </div>
        </div>

        <div key={cur.id} className="rise flex w-full min-w-0 flex-col gap-6 landscape:my-auto landscape:flex-1">
          <div>
            <div className="mono text-[12px] uppercase tracking-[.14em] text-ink/60">Registro Nº {reg.get(cur.id) ?? '—'} · Lado {side} · 33⅓ rpm</div>
            <h1 className="serif mt-3 line-clamp-3 text-[clamp(34px,5vw,64px)] font-medium leading-[.95]"><Link to={`/c/vinyl/item/${cur.id}`}>{d.title}</Link></h1>
            <div className="mt-3 text-[clamp(18px,2.4vw,26px)] text-ink/80">{list(d.artists).join(', ')}</div>
          </div>
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k} className="min-w-0 border-t border-ink/20 pt-2.5">
                <dt className="mono text-[10px] uppercase tracking-[.14em] text-ink/60">{k}</dt>
                <dd className="m-0 mt-1 truncate text-[16px]">{v ? String(v) : '—'}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" className={nbtn} onClick={() => setSearching(true)}><Search size={17} aria-hidden /> Buscar disco</button>
            <button type="button" className={`${nbtn} !border-accent bg-accent font-semibold text-on-accent`} onClick={() => pick(random(items, cur.id))}><Shuffle size={17} aria-hidden /> Aleatório</button>
            <button type="button" className={`${nbtn} !px-4`} onClick={() => setSpinning(!spinning)} aria-label={spinning ? 'Parar o disco' : 'Girar o disco'}>{spinning ? <Pause size={17} /> : <Play size={17} />}</button>
            <div className="flex">
              {(['A', 'B'] as const).map((s) => (
                <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={`${nbtn} mono -ml-px !px-3.5 !text-[13px] ${side === s ? 'bg-ink text-bg' : ''}`}>Lado {s}</button>
              ))}
            </div>
          </div>
          {history.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="mono text-[10px] uppercase tracking-[.14em] text-ink/55">Tocados hoje</span>
              {history.map((h) => (
                <button key={h.id} type="button" onClick={() => pick(h)} title={String(h.data.title)} aria-label={String(h.data.title)} className="size-10 overflow-hidden bg-surface-2 opacity-80 hover:opacity-100">
                  {h.image ? <img src={h.image.thumb} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : <Disc3 size={20} className="mx-auto text-muted" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </main>

      {searching && <SearchSheet items={items} onPick={pick} onClose={() => setSearching(false)} />}
    </div>
  )
}

/** Full screen showing the record on the turntable. */
export default function NowPlaying() {
  const { data } = useAll('vinyl')
  const owned = useMemo(() => (data?.items ?? []).filter((i) => !isPending(i)), [data])
  return (
    <div data-collection="vinyl" className="app-shell">
      {!data ? <Loading /> : owned.length === 0
        ? <div className="p-10"><Empty>Nenhum disco no acervo ainda. <Link className="link" to="/c/vinyl">Voltar →</Link></Empty></div>
        : <Player items={owned} />}
    </div>
  )
}
