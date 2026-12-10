import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Collection, Item } from '../lib/api'
import { list, money, useAll, useRegistry } from '../lib/data'
import { Empty, Img, Loading } from '../components/ui'
import { ViewSwitch } from './Items'
import { Who, WhoList } from '../components/Who'

function shuffle<T>(xs: T[], seed: number): T[] {
  const a = [...xs]
  let s = seed
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    const j = s % (i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export default function Crate({ schema }: { schema: Collection }) {
  const { data } = useAll(schema.key)
  const reg = useRegistry(schema.key)
  const [c, setC] = useState(0)
  const [i, setI] = useState(0)
  const [seed] = useState(() => Math.floor(Math.random() * 1e6))

  const crates = useMemo(() => {
    const items = shuffle((data?.items ?? []).filter((x) => x.image), seed)
    const count = new Map<string, number>()
    for (const it of items) for (const g of list(it.data.genres)) count.set(g, (count.get(g) ?? 0) + 1)
    const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([g]) => g)
    return [{ name: 'Todos', items }, ...top.map((g) => ({ name: g, items: items.filter((it) => list(it.data.genres).includes(g)) }))]
  }, [data, seed])

  const cr = crates[c] ?? crates[0]
  const n = cr?.items.length ?? 0
  const at = n ? ((i % n) + n) % n : 0
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); setI((x) => x + 1) }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); setI((x) => x - 1) }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  if (!data) return <Loading />
  if (!n) return <Empty>Nenhum disco com capa para garimpar ainda.</Empty>
  const cur: Item = cr.items[at]
  const depth = Math.min(6, n - 1)
  const behind = Array.from({ length: depth }, (_, idx) => { const k = depth - idx; return { it: cr.items[(at + k) % n], k } })

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5">
        <p className="mono text-[12px] text-muted">Folheie como numa loja: ← → no teclado, ou os botões.</p>
        <ViewSwitch col={schema.key} />
      </div>
      <section className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <div className="flex gap-1.5 overflow-x-auto">
            {crates.map((d, j) => (
              <button key={d.name} type="button" onClick={() => { setC(j); setI(0) }}
                className="mono min-h-11 shrink-0 rounded-t-md px-4 pb-1.5 pt-2 text-[12px] uppercase tracking-[.08em] transition"
                style={{ background: j === c ? '#E6D8BC' : '#2A2926', color: j === c ? '#181817' : '#A8A193', transform: `translateY(${j === c ? 0 : 6}px)` }}>
                {d.name} <span className="opacity-60">{d.items.length}</span>
              </button>
            ))}
          </div>
          <div className="relative h-[clamp(480px,52vw,700px)] overflow-hidden border border-[#3A342D] border-t-[3px] border-t-[#E6D8BC]" style={{ background: 'linear-gradient(#2A2622, #1F1C19)' }}>
            <div aria-hidden className="absolute inset-x-0 bottom-0 z-[3] h-28" style={{ background: 'linear-gradient(transparent, rgba(0,0,0,.55))' }} />
            {behind.map(({ it, k }) => (
              <div key={it.id + k} className="absolute left-1/2 aspect-square -translate-x-1/2 overflow-hidden shadow-[0_-2px_0_rgba(255,255,255,.06),0_-12px_18px_-8px_rgba(0,0,0,.7)] transition-all duration-300"
                style={{ top: `calc(28% - ${k * 4.3}%)`, width: `calc(min(470px, 68%) - ${k * 22}px)`, filter: `brightness(${(0.95 - k * 0.1).toFixed(2)})` }}>
                <Img item={it} className="size-full" />
              </div>
            ))}
            <Link key={cur.id} to={`/c/vinyl/item/${cur.id}`} aria-label={`${cur.data.title} — abrir ficha`}
              className="rise absolute left-1/2 top-[30%] z-[2] aspect-square w-[min(470px,68%)] -translate-x-1/2 -rotate-[1.2deg] overflow-hidden shadow-[0_-18px_30px_-10px_rgba(0,0,0,.85),0_40px_60px_-20px_rgba(0,0,0,.9)]">
              <Img item={cur} full className="size-full" alt={String(cur.data.title)} />
            </Link>
            <div className="mono absolute bottom-4 left-5 z-[4] text-[12px] text-[#D8CCB4]">{String(at + 1).padStart(2, '0')} / {String(n).padStart(2, '0')}</div>
            <div className="mono absolute bottom-4 right-5 z-[4] text-[11px] uppercase tracking-[.1em] text-[#A8A193]">caixote · {cr.name}</div>
          </div>
        </div>
        <div className="flex flex-col justify-between gap-10 pt-2 lg:col-span-4 lg:pt-14">
          <div>
            <div className="eyebrow">Na sua mão</div>
            <div className="serif mt-4 text-[clamp(40px,4vw,56px)] leading-[.95]">{cur.data.title}</div>
            <div className="mt-2.5 text-[18px] text-muted"><WhoList kind="artists" names={list(cur.data.artists)} size={26} /></div>
            <dl className="mt-8 grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-3 border-t border-line pt-5 text-[14px]">
              {([['Registro', reg.get(cur.id) ? `Nº ${reg.get(cur.id)}` : '—', true], ['Ano', cur.data.release_year], ['Selo', cur.data.label], ['Gênero', list(cur.data.genres).join(', ')],
                ['Procedência', cur.data.store], ['Valor', typeof cur.data.price === 'number' ? (cur.data.price ? money(cur.data.price) : 'presente') : '', true]] as [string, unknown, boolean?][]).map(([k, v, m]) => (
                <div key={k} className="contents">
                  <dt className="label text-[10px] leading-6">{k}</dt><dd className={`m-0 ${m ? 'mono' : ''}`}>{!v ? '—' : k === 'Selo' || k === 'Procedência' ? <Who kind={k === 'Selo' ? 'labels' : 'stores'} name={String(v)} /> : String(v)}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" className="btn min-h-[52px] text-[14px]" onClick={() => setI(at - 1)}>← Voltar</button>
              <button type="button" className="btn btn-outline min-h-[52px] text-[14px]" onClick={() => setI(at + 1)}>Próximo →</button>
            </div>
            <Link to={`/c/vinyl/item/${cur.id}`} className="btn btn-accent mt-2.5 min-h-[52px] w-full text-[14px]">Puxar este disco</Link>
            <p className="meta mt-3.5">Os discos de trás mostram só a borda superior da capa.</p>
          </div>
        </div>
      </section>
    </div>
  )
}
