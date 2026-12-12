import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { Collection, Item, Stats } from '../lib/api'
import { list, money, num, useAll, useRegistry } from '../lib/data'
import { Bars, Empty, Loading, SectionHead, Sleeve } from '../components/ui'
import { isPending } from './Items'
import { Dots, Who, WhoList } from '../components/Who'
import { hasValue, useItemsDialog } from '../components/ItemsDialog'

const byRecent = (a: Item, b: Item) => String(b.data.purchase_date || '9999').localeCompare(String(a.data.purchase_date || '9999')) || b.created_at.localeCompare(a.created_at)

function Record({ it, no, big }: { it: Item; no?: number; big?: boolean }) {
  return (
    <Link to={`/c/vinyl/item/${it.id}`} className="group block">
      <Sleeve item={it} full={big} className="shadow-[0_18px_30px_-18px_rgba(0,0,0,.9)] transition duration-300 group-hover:-translate-y-1" />
      <div className={`serif mt-3 leading-tight ${big ? 'text-[30px]' : 'text-[19px]'}`}>{it.data.title}</div>
      <div className="text-[12px] text-muted"><WhoList kind="artists" names={list(it.data.artists)} /></div>
      <div className="meta mt-1"><Dots parts={[it.data.release_year as number, it.data.label && <Who kind="labels" name={String(it.data.label)} size={14} />, no && `Nº ${no}`]} /></div>
    </Link>
  )
}

export default function VinylHome({ schema, stats, onNew }: { schema: Collection; stats?: Stats; onNew: () => void }) {
  const { data } = useAll(schema.key)
  const dlg = useItemsDialog(schema.key)
  const reg = useRegistry(schema.key)
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6))
  const qc = useQueryClient()
  const receive = useMutation({
    mutationFn: (it: Item) => api.update('vinyl', it.id, { ...it.data, purchase_date: new Date().toLocaleDateString('sv') }),
    onSuccess: () => { for (const k of ['items', 'stats', 'overview', 'collections']) qc.invalidateQueries({ queryKey: [k] }) },
  })
  const items = data?.items ?? []
  const owned = useMemo(() => items.filter((i) => !isPending(i)).sort(byRecent), [items])
  const pending = items.filter(isPending)
  const pool = items.filter((i) => i.image && !isPending(i))
  const lucky = pool.length ? pool[seed % pool.length] : undefined
  if (!data) return <Loading />
  if (items.length === 0) return <Empty>Nenhum disco ainda. <button className="link" onClick={onNew}>Cadastrar o primeiro →</button></Empty>

  const latest = owned.slice(0, 5)
  const b = (k: string) => stats?.breakdowns.find((x) => x.key === k)?.data ?? []
  const artists = b('artists:top').slice(0, 8)
  const genres = b('genres:top').slice(0, 8)
  const formats = b('format:pie')
  const decades = b('release_year:decade')
  const totalFmt = formats.reduce((s, p) => s + p.count, 0) || 1

  return (
    <div>
      <SectionHead n="01" title="Recém-chegados" aside={`últimos ${latest.length} cadastros`} />
      <div className="grid gap-x-8 gap-y-10 md:grid-cols-12">
        {latest[0] && <div className="md:col-span-5"><Record it={latest[0]} no={reg.get(latest[0].id)} big /></div>}
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 md:col-span-7">
          {latest.slice(1).map((it) => <Record key={it.id} it={it} no={reg.get(it.id)} />)}
        </div>
      </div>

      {pending.length > 0 && (
        <div className="mt-12 space-y-2">
          {pending.map((p) => (
            <div key={p.id} className="flex items-center gap-4 border border-dashed border-line px-4 py-3 transition hover:border-muted">
              <Sleeve item={p} className="w-10 shrink-0" />
              <Link to={`/c/vinyl/item/${p.id}`} className="min-w-0 flex-1">
                <div className="eyebrow text-[10px]">A caminho</div>
                <div className="truncate"><span className="serif text-[18px]">{p.data.title}</span> <span className="text-[12px] text-muted"><Dots parts={[<WhoList key="a" kind="artists" names={list(p.data.artists)} />, p.data.store && <Who key="s" kind="stores" name={String(p.data.store)} />, p.data.price === 0 && 'presente']} /></span></div>
              </Link>
              <button className="link hidden sm:inline" disabled={receive.isPending} onClick={() => receive.mutate(p)}
                title="Define a data de cadastro como hoje">{receive.isPending && receive.variables?.id === p.id ? 'Salvando…' : 'Marcar como recebido →'}</button>
            </div>
          ))}
        </div>
      )}

      {lucky && (
        <>
          <SectionHead n="02" title="Tirado ao acaso" aside="uma seleção da coleção" className="mt-20" />
          <div className="grid items-center gap-10 border border-line bg-surface p-8 md:grid-cols-12 md:p-10">
            <Link to={`/c/vinyl/item/${lucky.id}`} className="md:col-span-4"><Sleeve item={lucky} full className="shadow-[0_30px_50px_-20px_rgba(0,0,0,.9)]" /></Link>
            <div className="md:col-span-8">
              <div className="meta">Nº {reg.get(lucky.id)}</div>
              <div className="serif mt-3 text-[clamp(40px,5vw,64px)] leading-[.95]">{lucky.data.title}</div>
              <div className="mt-2 text-[18px] text-muted"><WhoList kind="artists" names={list(lucky.data.artists)} size={26} /></div>
              <dl className="mt-8 grid grid-cols-2 gap-6 border-t border-line pt-5 sm:grid-cols-4">
                {[['Lançamento', lucky.data.release_year], ['Selo', lucky.data.label], ['Gênero', list(lucky.data.genres)[0]], ['Onde comprei', lucky.data.store]].map(([k, v]) => (
                  <div key={String(k)}><dt className="text-[11px] text-faint">{k}</dt><dd className="mono m-0 mt-1 text-[13px]">{!v ? '—' : k === 'Selo' || k === 'Onde comprei' ? <Who kind={k === 'Selo' ? 'labels' : 'stores'} name={String(v)} /> : String(v)}</dd></div>
                ))}
              </dl>
              <div className="mt-8 flex gap-3">
                <button className="btn btn-accent" onClick={() => setSeed(Math.floor(Math.random() * 1e6))}>Tirar outro</button>
                <Link className="btn" to={`/c/vinyl/item/${lucky.id}`}>Abrir ficha</Link>
              </div>
            </div>
          </div>
        </>
      )}

      {dlg.dialog}
      <SectionHead n="03" title="O perfil da coleção" aside={stats ? `dados de ${num(stats.total)} discos catalogados` : ''} className="mt-20" />
      <div className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="label mb-3 text-[10px]">Artistas mais presentes</div>
          <ol>
            {artists.map((a, i) => (
              <li key={a.label}>
                <Link to={`/c/vinyl/gallery?f.artists=${encodeURIComponent(a.label)}`} className="flex items-baseline gap-4 border-b border-line py-2.5 hover:text-accent">
                  <span className="meta w-5">{String(i + 1).padStart(2, '0')}</span>
                  <span className="serif flex-1 truncate text-[20px]"><Who kind="artists" name={a.label} size={26} /></span>
                  <span className="mono text-[12px] text-muted">{a.count}</span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
        <div className="space-y-10 lg:col-span-7">
          <div>
            <div className="label mb-4 text-[10px]">Gêneros</div>
            <Bars data={genres.map((g) => ({ label: g.label, value: g.count }))} labelWidth={110} onPick={(v) => dlg.open(v, (data?.items ?? []).filter((i) => hasValue(i, 'genres', v)), `/c/vinyl/gallery?f.genres=${encodeURIComponent(v)}`)} />
          </div>
          <div className="grid gap-10 sm:grid-cols-2">
            <div>
              <div className="label mb-4 text-[10px]">Formatos</div>
              <div className="flex h-2 w-full overflow-hidden">
                {formats.map((f, i) => <span key={f.label} style={{ width: `${(f.count / totalFmt) * 100}%`, background: i === 0 ? 'var(--accent)' : i === 1 ? '#A8A193' : '#4a4740' }} />)}
              </div>
              <ul className="mono mt-3 space-y-1 text-[11px] text-muted">
                {formats.map((f) => <li key={f.label}>{f.label} · {f.count} · {Math.round((f.count / totalFmt) * 100)}%</li>)}
              </ul>
            </div>
            <div>
              <div className="label mb-4 text-[10px]">Por década</div>
              <div className="flex h-24 items-end gap-1.5">
                {decades.map((d) => {
                  const mx = Math.max(...decades.map((x) => x.count))
                  return <div key={d.label} className="flex flex-1 flex-col items-center gap-1" title={`${d.label}: ${d.count}`}>
                    <span className="w-full bg-accent" style={{ height: `${Math.max(3, (d.count / mx) * 80)}px` }} />
                    <span className="mono text-[9px] text-faint">{d.label.replace(/^\d\d(\d0)s$/, "$1s")}</span>
                  </div>
                })}
              </div>
            </div>
          </div>
          {stats && stats.priced > 0 && (
            <p className="mono text-[12px] text-muted">{money(stats.spent)} investidos · média {money(stats.average)} · <Link className="link" to="/c/vinyl/dashboard">Dashboard completo →</Link></p>
          )}
        </div>
      </div>
    </div>
  )
}
