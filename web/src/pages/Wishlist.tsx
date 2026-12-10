import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { api, discogs } from '../lib/api'
import { useDialogs } from '../components/Dialogs'
import { Dots, Who } from '../components/Who'

export default function Wishlist({ onAdd }: { onAdd: (discogsId: number) => void }) {
  const qc = useQueryClient()
  const { confirm, alert } = useDialogs()
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const { data, error, isLoading } = useQuery({ queryKey: ['wants', page, q], queryFn: () => discogs.wants(page, q), placeholderData: keepPreviousData, retry: false })
  const { data: mine } = useQuery({ queryKey: ['items', 'vinyl', 'discogs-ids'], queryFn: () => api.items('vinyl', new URLSearchParams({ per_page: '1000' })) })
  const del = useMutation({
    mutationFn: (id: number) => discogs.removeWant(id),
    onMutate: (id: number) => { // optimistic: the disc leaves the grid right away
      qc.setQueriesData<{ items: { id: number }[]; total: number } | undefined>({ queryKey: ['wants'] },
        (d) => d && { ...d, items: d.items.filter((w) => w.id !== id), total: Math.max(0, d.total - 1) })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['wants'] }),
    onError: (e: Error) => alert(e.message, 'Não foi possível remover'),
  })
  const owned = new Set((mine?.items ?? []).map((i) => i.data.discogs_id).filter(Boolean))

  if (error) {
    return (
      <div className="hatch border border-dashed border-line p-12 text-center text-muted">
        <p>{(error as Error).message}</p>
        <p className="mt-2 text-[13px]">Configure em <Link className="link" to="/settings">Configurações → Integrações</Link>.</p>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <div className="serif text-[30px] leading-none">Lista de desejos do Discogs</div>
          <p className="mono mt-2 text-[12px] text-muted">{data ? `${data.total} discos que você quer` : 'Carregando…'} · ao adicionar à coleção, o disco sai da lista no Discogs.</p>
        </div>
        <label className="flex min-w-60 items-center gap-2 border-b border-muted pb-1">
          <Search size={13} className="text-muted" />
          <input className="min-w-0 flex-1 bg-transparent py-1 text-[13px] outline-none placeholder:text-faint" placeholder="Artista, álbum, selo…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        </label>
      </div>
      {isLoading && <p className="meta">Carregando…</p>}
      {data && data.items.length === 0 && <p className="hatch border border-dashed border-line p-12 text-center text-muted">Nada encontrado.</p>}
      <div className="grid grid-cols-2 gap-x-7 gap-y-12 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
        {data?.items.map((w) => {
          const have = owned.has(String(w.id))
          return (
            <div key={w.id} className="flex flex-col">
              <div className="relative aspect-square overflow-hidden bg-surface-2 shadow-[0_14px_24px_-16px_rgba(0,0,0,.9)]">
                {w.thumb ? <img loading="lazy" src={w.thumb} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : <div className="hatch size-full" />}
                <span className="stamp absolute right-2 top-3 bg-bg/60 text-accent">Procura-se</span>
              </div>
              <div className="serif mt-3 line-clamp-2 text-[19px] leading-[1.1]">{w.title}</div>
              <div className="truncate text-[12px] text-muted"><Who kind="artists" name={w.artist} size={16} /></div>
              <div className="meta truncate"><Dots parts={[w.year || null, w.label && <Who kind="labels" name={w.label} size={14} />]} /></div>
              <a className="meta mt-1 hover:text-accent" href={`https://www.discogs.com/release/${w.id}`} target="_blank" rel="noreferrer">ver no Discogs ↗</a>
              <div className="mt-auto flex gap-2 pt-3">
                {have ? <span className="mono flex flex-1 items-center gap-1 text-[11px] text-[#86cca4]"><Check size={13} /> Já na coleção</span>
                  : <button className="btn btn-accent min-h-8 flex-1 text-[12px]" onClick={() => onAdd(w.id)}><Plus size={13} /> Adicionar</button>}
                <button title="Remover da lista de desejos" aria-label="Remover da lista de desejos" className="btn btn-danger min-h-8 px-2.5" disabled={del.isPending}
                  onClick={async () => (await confirm({ title: 'Remover da lista de desejos?', message: `“${w.title}” (${w.artist}) será removido da sua wishlist no Discogs.`, confirmLabel: 'Remover', danger: true })) && del.mutate(w.id)}>
                  {del.isPending && del.variables === w.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}</button>
              </div>
            </div>
          )
        })}
      </div>
      {data && data.pages > 1 && (
        <div className="mt-10 flex items-center justify-end gap-3">
          <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Anterior</button>
          <span className="mono text-[12px] text-muted">{String(page).padStart(2, '0')} / {String(data.pages).padStart(2, '0')}</span>
          <button className="btn" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Próxima →</button>
        </div>
      )}
    </div>
  )
}
