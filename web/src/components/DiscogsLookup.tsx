import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { discogs, type DiscogsResult } from '../lib/api'

export default function DiscogsLookup({ onPick }: { onPick: (data: Record<string, any>) => void }) {
  const { data: status } = useQuery({ queryKey: ['discogs-status'], queryFn: discogs.status })
  const [artist, setArtist] = useState('')
  const [title, setTitle] = useState('')
  const [results, setResults] = useState<DiscogsResult[] | null>(null)
  const [err, setErr] = useState('')

  const search = useMutation({
    mutationFn: () => discogs.search(artist, title),
    onSuccess: (r) => { setResults(r.results); setErr('') },
    onError: (e: Error) => setErr(e.message),
  })
  const pick = useMutation({
    mutationFn: (id: number) => discogs.release(id),
    onSuccess: (r) => { onPick(r.data); setResults(null) },
    onError: (e: Error) => setErr(e.message),
  })

  if (status && !status.configured) {
    return (
      <div className="border-b border-line px-6 py-4 text-[13px] text-muted md:px-8">
        Quer preencher os campos automaticamente? Configure o Discogs em <Link className="link" to="/settings">Configurações → Integrações</Link>.
      </div>
    )
  }

  return (
    <div className="border-b border-line px-6 py-5 md:px-8">
      <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); if (artist || title) search.mutate() }}>
        <span className="eyebrow mr-2 text-[10px]">Buscar no Discogs</span>
        <label className="flex min-w-48 flex-1 items-center gap-2 border border-line bg-bg px-3 py-2 focus-within:border-accent">
          <Search size={13} className="text-muted" />
          <input className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint" placeholder="Artista" value={artist} onChange={(e) => setArtist(e.target.value)} />
        </label>
        <label className="flex min-w-48 flex-[2] items-center border border-line bg-bg px-3 py-2 focus-within:border-accent">
          <input className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint" placeholder="Álbum" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <button className="btn border-accent text-accent hover:border-accent" disabled={search.isPending || (!artist && !title)}>
          {search.isPending ? <Loader2 size={14} className="animate-spin" /> : null} Buscar
        </button>
      </form>
      {err && <p className="mt-3 text-[13px] text-[#e8907f]">{err}</p>}
      {results && results.length === 0 && <p className="meta mt-3">Nada encontrado. Preencha manualmente abaixo.</p>}
      {results && results.length > 0 && (
        <>
          <ul className="mt-4 grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
            {results.map((r) => (
              <li key={r.id}>
                <button type="button" disabled={pick.isPending} onClick={() => pick.mutate(r.id)}
                  className="flex w-full items-center gap-3 border border-line bg-bg p-2 text-left transition hover:border-accent">
                  {r.thumb ? <img src={r.thumb} alt="" className="size-12 shrink-0 object-cover" referrerPolicy="no-referrer" /> : <div className="size-12 shrink-0 bg-surface-2" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{r.title}</div>
                    <div className="truncate text-[11px] text-muted">{[r.artist, r.format, r.label].filter(Boolean).join(' · ')}</div>
                    <div className="meta truncate">{[r.year, r.country].filter(Boolean).join(' · ')}</div>
                  </div>
                  {pick.isPending && pick.variables === r.id ? <Loader2 size={14} className="animate-spin text-accent" /> : <span className="mono shrink-0 text-[10px] text-accent">Escolher</span>}
                </button>
              </li>
            ))}
          </ul>
          <p className="meta mt-3">O release escolhido preenche artista, ano, selo, formato, gêneros e capa. Você revisa antes de salvar.</p>
        </>
      )}
    </div>
  )
}
