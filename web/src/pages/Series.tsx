import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { Collection } from '../lib/api'
import { buildSeries, first, list, num, parseComic, useAll, type Series } from '../lib/data'
import { ComicCover, Empty, Loading } from '../components/ui'
import ItemDialog from '../components/ItemDialog'
import { ViewSwitch } from './Items'
import { Dots, Who } from '../components/Who'

const KEY = 'calm.series.total'
const loadTotals = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} } }

/** Segmented progress: one cell per volume (filled = owned, red dashed = missing). */
export function Progress({ s, total, h = 8 }: { s: Series; total: number; h?: number }) {
  return (
    <div className="flex gap-[3px]">
      {Array.from({ length: total }, (_, k) => k + 1).map((v) => {
        const have = s.volumes.includes(v)
        const read = s.items.some((i) => i.vol === v && i.data.read === true)
        return <span key={v} title={`Vol. ${v}${have ? (read ? ' · lido' : ' · na pilha') : ' · falta'}`} className="flex-1"
          style={{ height: h, background: have ? (read ? 'var(--accent)' : '#EDE4CF') : 'transparent', border: have ? 0 : '1px dashed #E0604F' }} />
      })}
    </div>
  )
}

export default function SeriesPage({ schema }: { schema: Collection }) {
  const { data } = useAll(schema.key)
  const [sp, setSp] = useSearchParams()
  const [totals, setTotals] = useState(loadTotals)
  const [preset, setPreset] = useState<Record<string, string> | null>(null)
  const series = useMemo(() => buildSeries(data?.items ?? []), [data])
  if (!data) return <Loading />
  if (!series.length) return <Empty>Nenhuma série numerada ainda. Use títulos como “Sandman Vol. 1” ou “Tex | Volume 1 | Título”.</Empty>

  const cur = series.find((s) => s.name === sp.get('s')) ?? series[0]
  const total = Math.max(cur.max, totals[cur.name] ?? 0)
  const missing = Array.from({ length: total }, (_, k) => k + 1).filter((v) => !cur.volumes.includes(v))
  const pages = cur.items.reduce((s, i) => s + (Number(i.data.pages) || 0), 0)
  const last = cur.items[cur.items.length - 1]
  const setTotal = (n: number) => {
    const t = { ...totals, [cur.name]: n }
    if (!n || n <= cur.max) delete t[cur.name]
    setTotals(t)
    localStorage.setItem(KEY, JSON.stringify(t))
  }
  const titleFor = (v: number) => {
    const t = String(last.data.title)
    if (/\|\s*vol/i.test(t)) return t.replace(/(\|\s*vol(?:ume)?\.?\s*)\d+.*$/i, `$1${v} | `)
    return t.replace(/((?:vol(?:ume)?\.?|parte|#)\s*)0*\d+.*$/i, `$1${v}`)
  }
  const add = (v: number) => setPreset({
    title: titleFor(v), authors: list(last.data.authors).join('; '), publisher: String(last.data.publisher ?? ''), country: String(last.data.country ?? ''),
    tags: list(last.data.tags).join('; '), universe: String(last.data.universe ?? ''),
  })
  const cells = Array.from({ length: total }, (_, k) => k + 1)

  return (
    <div>
      <div className="mb-8 flex items-center justify-between gap-4">
        <h2 className="cond text-[26px] font-extrabold uppercase leading-none">Séries em andamento</h2>
        <ViewSwitch col={schema.key} />
      </div>
      <div className="mb-14 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {series.map((s) => {
          const t = Math.max(s.max, totals[s.name] ?? 0)
          const gaps = t - s.volumes.length
          return (
            <button key={s.name} onClick={() => setSp({ s: s.name }, { replace: true })}
              className={`border p-3 text-left transition ${s === cur ? 'border-accent bg-surface-2' : 'border-line bg-surface hover:border-muted'}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="cond truncate text-[18px] font-extrabold uppercase leading-none">{s.name}</span>
                <span className="mono shrink-0 text-[9px] uppercase text-faint">{s.publisher}</span>
              </div>
              <div className="mt-3"><Progress s={s} total={t} h={5} /></div>
              <div className={`mono mt-2 text-[10px] ${gaps ? 'text-accent' : 'text-faint'}`}>{gaps ? `falta Vol. ${Array.from({ length: t }, (_, k) => k + 1).filter((v) => !s.volumes.includes(v)).join(', ')}` : `Vol. 1–${t}`}</div>
            </button>
          )
        })}
      </div>

      <section className="grid items-end gap-10 border-t border-ink pt-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="label text-[10px]">Série · <Dots parts={[cur.publisher, first(last.data.authors) && <Who kind="authors" name={first(last.data.authors)} />, last.data.country as string]} /></div>
          <h2 className="anton mis mt-2 text-[clamp(64px,10vw,150px)] font-normal uppercase leading-[.85] text-paper">{cur.name}</h2>
        </div>
        <div className="lg:col-span-5">
          <div className="flex items-baseline justify-between">
            <div className="anton text-[64px] leading-none">{cur.volumes.length}<span className="cond ml-1 text-[28px] text-muted">/ {total}</span></div>
            <span className={`mono text-[12px] ${missing.length ? 'text-accent' : 'text-muted'}`}>{missing.length ? `${missing.length} ${missing.length === 1 ? 'edição faltando' : 'edições faltando'}` : 'série completa'}</span>
          </div>
          <div className="mt-3"><Progress s={cur} total={total} h={10} /></div>
          <div className="mono mt-2 flex justify-between text-[11px] text-muted"><span>{cur.read} lidos · {cur.items.length - cur.read} na pilha</span><span>{pages ? `${num(pages)} páginas` : ''}</span></div>
          <label className="mt-5 flex items-center gap-4">
            <span className="label w-20 text-[10px] leading-tight">Total previsto</span>
            <input type="number" min={cur.max} className="mono w-20 border border-line bg-transparent px-2 py-1.5 text-[13px] outline-none focus:border-accent" value={totals[cur.name] ?? cur.max}
              onChange={(e) => setTotal(Number(e.target.value))} />
            <span className="text-[12px] text-muted">Lacunas vêm da numeração; o total define até onde contar (fica salvo neste navegador).</span>
          </label>
        </div>
      </section>

      <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
        {cells.map((v) => {
          const it = cur.items.find((i) => i.vol === v)
          if (!it) {
            return (
              <div key={v}>
                <div className="hatch grid aspect-[2/3] place-items-center border border-dashed border-accent/70">
                  <div className="text-center"><div className="anton text-[56px] leading-none text-muted">{v}</div><div className="mono mt-1 text-[10px] uppercase tracking-[.14em] text-muted">falta</div></div>
                </div>
                <button className="btn btn-accent cond mt-3 w-full text-[14px] font-semibold uppercase" onClick={() => add(v)}>+ Cadastrar Vol. {v}</button>
              </div>
            )
          }
          const ref = parseComic(String(it.data.title))
          return (
            <Link key={it.id} to={`/c/comic/item/${it.id}`} className="group block">
              <div className="transition group-hover:-translate-y-1"><ComicCover item={it} /></div>
              <div className="cond mt-3 line-clamp-2 text-[16px] font-semibold uppercase leading-tight">{ref.subtitle || `${ref.series} ${v}`}</div>
              <div className={`mono mt-1 text-[10px] uppercase tracking-[.1em] ${it.data.read ? 'text-[#8DA9D6]' : 'text-faint'}`}>{it.data.read ? 'Lido' : 'Não lido'}</div>
            </Link>
          )
        })}
      </div>
      {preset && <ItemDialog schema={schema} preset={preset} onClose={() => setPreset(null)} />}
    </div>
  )
}
