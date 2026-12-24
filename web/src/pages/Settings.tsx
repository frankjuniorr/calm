import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, Link } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { SectionHead } from '../components/ui'
import { apify, discogs } from '../lib/api'
import { useDialogs } from '../components/Dialogs'
import Transfer, { ListsTransfer } from './Transfer'
import { SpotifyRefresh } from '../components/Spotify'
import { spotify } from '../lib/spotify'

function DiscogsCard() {
  const qc = useQueryClient()
  const { confirm } = useDialogs()
  const { data: st, isLoading } = useQuery({ queryKey: ['discogs-status'], queryFn: discogs.status })
  const [token, setToken] = useState('')
  const [err, setErr] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['discogs-status'] })
  const save = useMutation({
    mutationFn: () => discogs.save(token.trim()),
    onSuccess: () => { setToken(''); setErr(''); refresh() },
    onError: (e: Error) => setErr(e.message),
  })
  const remove = useMutation({ mutationFn: discogs.remove, onSuccess: refresh })

  return (
    <section className="grid gap-8 border-b border-line py-8 md:grid-cols-12">
      <div className="md:col-span-4">
        <h3 className="serif text-[30px] leading-none">Discogs</h3>
        <div className="mono mt-2 text-[11px]">
          {isLoading ? <Loader2 size={14} className="animate-spin text-muted" /> : st?.configured && !st.error
            ? <span className="text-[#86cca4]">Conectado{st.username && ` como ${st.username}`}</span>
            : <span className="text-muted">{st?.error ? 'Token inválido' : 'Não configurado'}</span>}
        </div>
        <p className="mt-3 text-[13px] text-muted">Ao adicionar um disco, busca o álbum e preenche artista, ano, selo, gêneros, formato e capa. Também alimenta a lista de desejos.</p>
      </div>
      <div className="md:col-span-8">
      {st?.error && <p className="mb-3 text-[13px] text-[#e8907f]">{st.error}</p>}
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (token.trim()) save.mutate() }}>
        <label className="min-w-72 flex-1">
          <span className="label mb-2 block text-[10px]">Personal access token</span>
          <input type="password" autoComplete="off" className="input-box w-full text-[14px] outline-none" value={token} onChange={(e) => setToken(e.target.value)}
            placeholder={st?.configured ? '•••••••• (salvo — cole outro para substituir)' : 'Cole o token do Discogs'} />
        </label>
        <button className="btn btn-outline min-h-[42px]" disabled={!token.trim() || save.isPending}>
          {save.isPending && <Loader2 size={16} className="animate-spin" />} Salvar e testar
        </button>
        {st?.configured && st.source === 'settings' && (
          <button type="button" className="btn btn-ghost min-h-[42px]" onClick={async () => (await confirm({ title: 'Remover token do Discogs?', message: 'A busca de discos, a wishlist e a sincronização param de funcionar até você cadastrar outro token.', confirmLabel: 'Remover', danger: true })) && remove.mutate()}>Remover</button>
        )}
      </form>
      {err && <p className="mt-3 text-[13px] text-[#e8907f]">{err}</p>}
      {st?.source === 'env' && <p className="meta mt-3">Token vindo da variável de ambiente CALM_DISCOGS_TOKEN do servidor.</p>}
      <p className="meta mt-3">Gere em discogs.com › Settings › Developers. O token fica no banco do CALM e não volta a ser exibido.</p>
      </div>
    </section>
  )
}

function ApifyCard() {
  const qc = useQueryClient()
  const { confirm } = useDialogs()
  const { data: st } = useQuery({ queryKey: ['apify-status'], queryFn: apify.status })
  const [token, setToken] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['apify-status'] })
  const save = useMutation({ mutationFn: () => apify.save(token.trim()), onSuccess: () => { setToken(''); refresh() } })
  const remove = useMutation({ mutationFn: apify.remove, onSuccess: refresh })
  return (
    <section className="grid gap-8 border-b border-line py-8 md:grid-cols-12">
      <div className="md:col-span-4">
        <h3 className="serif text-[30px] leading-none">Apify · Instagram</h3>
        <div className={`mono mt-2 text-[11px] ${st?.configured ? 'text-[#86cca4]' : 'text-muted'}`}>{st?.configured ? 'Configurado' : 'Não configurado'}</div>
        <p className="mt-3 text-[13px] text-muted">Busca a foto de perfil do Instagram de lojistas e amigos.</p>
      </div>
      <div className="md:col-span-8">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (token.trim()) save.mutate() }}>
        <label className="min-w-72 flex-1">
          <span className="label mb-2 block text-[10px]">API token</span>
          <input type="password" autoComplete="off" className="input-box w-full text-[14px] outline-none" value={token} onChange={(e) => setToken(e.target.value)}
            placeholder={st?.configured ? '•••••••• (salvo — cole outro para substituir)' : 'Cole o token do Apify'} />
        </label>
        <button className="btn btn-outline min-h-[42px]" disabled={!token.trim() || save.isPending}>Salvar</button>
        {st?.configured && <button type="button" className="btn btn-ghost min-h-[42px]" onClick={async () => (await confirm({ title: 'Remover token do Apify?', message: 'A busca de fotos do Instagram para de funcionar até você cadastrar outro token.', confirmLabel: 'Remover', danger: true })) && remove.mutate()}>Remover</button>}
      </form>
      <p className="meta mt-3">console.apify.com › Settings › Integrations. Usa o ator instagram-profile-scraper (consome créditos do Apify). O valor fica no servidor e não é exibido de volta.</p>
      </div>
    </section>
  )
}

function SpotifyCard() {
  const qc = useQueryClient()
  const { confirm } = useDialogs()
  const { data: st } = useQuery({ queryKey: ['spotify', 'status'], queryFn: spotify.status })
  const [id, setId] = useState('')
  const [secret, setSecret] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['spotify'] })
  const save = useMutation({ mutationFn: () => spotify.save(id.trim(), secret.trim()), onSuccess: () => { setId(''); setSecret(''); refresh() } })
  const remove = useMutation({ mutationFn: spotify.remove, onSuccess: refresh })
  const saved = st?.configured ? '•••••••• (salvo)' : ''
  return (
    <section className="grid gap-8 border-b border-line py-8 md:grid-cols-12">
      <div className="md:col-span-4">
        <h3 className="serif text-[30px] leading-none">Spotify</h3>
        <div className={`mono mt-2 text-[11px] ${st?.configured ? 'text-[#86cca4]' : 'text-muted'}`}>{st?.configured ? 'Configurado' : 'Não configurado'}</div>
        <p className="mt-3 text-[13px] text-muted">Procura seus discos de vinil no Spotify para ouvi-los na galeria e na página de cada disco.</p>
      </div>
      <div className="md:col-span-8">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (id.trim() && secret.trim()) save.mutate() }}>
        <label className="min-w-52 flex-1">
          <span className="label mb-2 block text-[10px]">Client ID</span>
          <input autoComplete="off" className="input-box w-full text-[14px] outline-none" value={id} onChange={(e) => setId(e.target.value)} placeholder={saved || 'Cole o Client ID'} />
        </label>
        <label className="min-w-52 flex-1">
          <span className="label mb-2 block text-[10px]">Client secret</span>
          <input type="password" autoComplete="off" className="input-box w-full text-[14px] outline-none" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={saved || 'Cole o Client secret'} />
        </label>
        <button className="btn btn-outline min-h-[42px]" disabled={!id.trim() || !secret.trim() || save.isPending}>
          {save.isPending && <Loader2 size={16} className="animate-spin" />} Salvar e testar
        </button>
        {st?.configured && st.source === 'settings' && <button type="button" className="btn btn-ghost min-h-[42px]" onClick={async () => (await confirm({ title: 'Remover credenciais do Spotify?', message: 'O player e a busca no Spotify somem até você cadastrar de novo. Os discos já vinculados continuam guardados.', confirmLabel: 'Remover', danger: true })) && remove.mutate()}>Remover</button>}
      </form>
      {save.error && <p className="mt-3 text-[13px] text-[#e8907f]">{save.error.message}</p>}
      {save.data?.warning && <p role="status" className="mt-3 text-[13px] text-muted">{save.data.warning}</p>}
      {st?.source === 'env' && <p className="meta mt-3">Credenciais vindas das variáveis CALM_SPOTIFY_CLIENT_ID e CALM_SPOTIFY_CLIENT_SECRET do servidor.</p>}
      <p className="meta mt-3">Crie um app em developer.spotify.com/dashboard (exige Premium). Os valores ficam no banco do CALM e não voltam a ser exibidos.</p>
      <div className="mt-4"><SpotifyRefresh /></div>
      </div>
    </section>
  )
}

const THEMES: [string, string, string][] = [
  ['Início', 'Midnight Archive', ''], ['Discos de Vinil', 'Midnight Archive', 'vinyl'], ['Livros', 'Midnight Library', 'book'],
  ['Quadrinhos', 'Pulp Night', 'comic'], ['Eletrônicos', 'Graphite', 'electronic'],
]

function Appearance() {
  const [tex, setTex] = useState(() => localStorage.getItem('calm.textures') !== 'off')
  useEffect(() => { document.documentElement.dataset.textures = tex ? 'on' : 'off'; localStorage.setItem('calm.textures', tex ? 'on' : 'off') }, [tex])
  return (
    <ul>
      {THEMES.map(([l, t, c]) => (
        <li key={l} data-collection={c || undefined} className="flex items-center justify-between border-b border-line py-3 text-[14px]" style={{ color: 'var(--ink)' }}>
          <span>{l}</span>
          <span className="flex items-center gap-2"><span className="mono text-[11px] text-muted">{t}</span>
            {['--bg', '--surface', '--accent'].map((v) => <span key={v} className="size-3 border border-line" style={{ background: `var(${v})` }} />)}</span>
        </li>
      ))}
      <li className="flex items-center justify-between border-b border-line py-3 text-[14px]">
        <span>Texturas de impressão</span>
        <span className="seg"><button data-on={tex} onClick={() => setTex(true)}>Sutis</button><button data-on={!tex} onClick={() => setTex(false)}>Desligadas</button></span>
      </li>
    </ul>
  )
}

export default function Settings() {
  const { hash } = useLocation()
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView() }, [hash])
  return (
    <div className="rise">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <h1 className="serif text-[clamp(56px,7vw,88px)] font-normal leading-none">Configurações</h1>
        <Link to="/about" className="link">Sobre o CALM →</Link>
      </div>
      <SectionHead n="01" title="Integrações" className="mt-12" />
      <DiscogsCard /><ApifyCard /><SpotifyCard />
      <div className="mt-16 grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-7"><SectionHead n="02" title="Importar e exportar" /><Transfer /><ListsTransfer /></div>
        <div className="lg:col-span-5"><SectionHead n="03" title="Aparência" /><Appearance /></div>
      </div>
    </div>
  )
}
