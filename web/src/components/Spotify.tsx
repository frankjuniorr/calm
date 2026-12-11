import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Play, RefreshCw, X } from 'lucide-react'
import type { Item } from '../lib/api'
import { PlayerContext, blockedMessage, spotify, usePlayer, useSpotifyLinks, type Track } from '../lib/spotify'

/* ───────────── embed ───────────── */
interface Controller {
  play: () => void
  pause: () => void
  destroy: () => void
  addListener: (e: string, cb: (ev: { data: { isPaused: boolean } }) => void) => void
}
interface IFrameAPI { createController: (el: HTMLElement, o: object, cb: (c: Controller) => void) => void }
declare global { interface Window { onSpotifyIframeApiReady?: (api: IFrameAPI) => void } }

let apiPromise: Promise<IFrameAPI> | null = null
/** Loads Spotify's iFrame API once, only when something is actually going to play. */
function loadApi() {
  apiPromise ??= new Promise<IFrameAPI>((resolve, reject) => {
    window.onSpotifyIframeApiReady = resolve
    const s = document.createElement('script')
    s.src = 'https://open.spotify.com/embed/iframe-api/v1'
    s.async = true
    s.onerror = () => { apiPromise = null; s.remove(); reject(new Error('iframe api')) }
    document.body.appendChild(s)
  })
  return apiPromise
}

const players = new Set<Controller>()

// theme=0: neutral dark background instead of a colour taken from the cover
const embedUrl = (albumId: string) => `https://open.spotify.com/embed/album/${albumId}?theme=0`

/** Official Spotify player. Only one plays at a time. */
function Embed({ albumId, height, autoplay = false }: { albumId: string; height: number; autoplay?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let dead = false
    let ctl: Controller | undefined
    loadApi().then((api) => {
      if (dead || !box.current) return
      const el = document.createElement('div') // the API replaces it with the iframe
      box.current.replaceChildren(el)
      api.createController(el, { uri: `spotify:album:${albumId}`, theme: 'dark', width: '100%', height }, (c) => {
        if (dead) return c.destroy()
        ctl = c
        players.add(c)
        c.addListener('playback_update', (e) => { if (!e.data.isPaused) players.forEach((o) => o !== c && o.pause()) })
        if (autoplay) c.addListener('ready', () => c.play())
      })
    }, () => setFailed(true))
    return () => {
      dead = true
      if (ctl) { players.delete(ctl); ctl.destroy() }
    }
  }, [albumId, height, autoplay])
  if (failed) {
    return <iframe title="Player do Spotify" src={embedUrl(albumId)} width="100%" height={height}
      allow="autoplay; encrypted-media; clipboard-write; fullscreen" loading="lazy" className="rounded-xl border-0" style={{ colorScheme: 'normal' }} />
  }
  // the embed is a light document: without color-scheme the dark theme paints white corners
  return <div ref={box} className="overflow-hidden rounded-xl [&_iframe]:block" style={{ height, colorScheme: 'normal' }} />
}

/* ───────────── mini player ───────────── */
export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [track, play] = useState<Track | null>(null)
  const { data } = useSpotifyLinks()
  const shown = data?.configured ? track : null
  return (
    <PlayerContext.Provider value={{ track: shown, play }}>
      {children}
      {shown && (
        <>
          <div aria-hidden className="h-32" />
          <aside aria-label="Mini player" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface px-3 pb-3 pt-2">
            <div className="mx-auto max-w-[760px]">
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <Link to={`/c/vinyl/item/${shown.itemId}`} className="mono truncate text-[11px] text-muted hover:text-accent">{shown.title}</Link>
                <button aria-label="Fechar player" className="shrink-0 text-muted hover:text-ink" onClick={() => play(null)}><X size={16} /></button>
              </div>
              <Embed key={shown.albumId} albumId={shown.albumId} height={80} autoplay />
            </div>
          </aside>
        </>
      )}
    </PlayerContext.Provider>
  )
}

/** Play button laid over the square cover of a gallery card; nothing when there is no album. */
export function CoverPlay({ item }: { item: Item }) {
  const { play } = usePlayer()
  const { data } = useSpotifyLinks()
  const albumId = data?.configured ? data.links[item.id]?.album_id : ''
  if (!albumId) return null
  const title = String(item.data.title ?? '')
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 aspect-square">
      <button type="button" aria-label={`Ouvir ${title} no Spotify`} title="Ouvir no Spotify"
        onClick={() => play({ itemId: item.id, albumId, title })}
        className="pointer-events-auto absolute bottom-2 right-2 grid size-11 place-items-center rounded-full bg-accent text-on-accent opacity-0 shadow-lg transition hover:scale-105 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
        <Play size={18} fill="currentColor" className="translate-x-px" />
      </button>
    </div>
  )
}

/* ───────────── record page ───────────── */
function useLinkChanged() {
  const qc = useQueryClient()
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['spotify', 'links'] }), qc.invalidateQueries({ queryKey: ['items', 'vinyl'] })])
}

/** Choose another album: candidates from the search, a pasted link, or none. */
function Chooser({ id, linked, onDone }: { id: string; linked: boolean; onDone: () => void }) {
  const changed = useLinkChanged()
  const [url, setUrl] = useState('')
  const found = useQuery({ queryKey: ['spotify', 'candidates', id], queryFn: () => spotify.candidates(id), retry: false })
  const done = async () => { await changed(); onDone() }
  const link = useMutation({ mutationFn: (u: string) => spotify.link(id, u), onSuccess: done })
  const unlink = useMutation({ mutationFn: () => spotify.unlink(id), onSuccess: done })
  const error = (link.error ?? unlink.error ?? found.error) as Error | null
  const results = found.data?.results
  return (
    <div className="mt-3 border border-line bg-surface p-4">
      {found.isLoading && <Loader2 size={16} className="animate-spin text-muted" />}
      {results?.length === 0 && <p className="text-[13px] text-muted">A busca não trouxe nenhum álbum.</p>}
      <ul>
        {results?.map((a) => (
          <li key={a.id} className="flex items-center gap-3 border-b border-line py-2">
            {a.thumb && <img src={a.thumb} alt="" className="size-10" />}
            <div className="min-w-0 flex-1">
              <a href={a.url} target="_blank" rel="noreferrer" className="block truncate text-[13px] hover:text-accent">{a.name}</a>
              <div className="meta truncate">{[a.artists?.join(', '), a.year, a.tracks && `${a.tracks} faixas`].filter(Boolean).join(' · ')}</div>
            </div>
            <button className="btn" disabled={link.isPending} onClick={() => link.mutate(a.url)}>É este</button>
          </li>
        ))}
      </ul>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (url.trim()) link.mutate(url.trim()) }}>
        <input className="input-box min-w-52 flex-1 text-[13px] outline-none" aria-label="Link do álbum no Spotify" placeholder="Ou cole o link do álbum no Spotify" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn btn-outline" disabled={!url.trim() || link.isPending}>Vincular</button>
        {linked && <button type="button" className="btn btn-danger" disabled={unlink.isPending} onClick={() => unlink.mutate()}>Nenhum, remover</button>}
      </form>
      {error && <p className="mt-2 text-[12px] text-[#e8907f]">{error.message}</p>}
    </div>
  )
}

export function SpotifyRecord({ item }: { item: Item }) {
  const { data } = useSpotifyLinks()
  const changed = useLinkChanged()
  const [open, setOpen] = useState(false)
  const configured = !!data?.configured
  const link = data?.links[item.id]
  // a record not checked yet is checked on the first visit
  const check = useQuery({ queryKey: ['spotify', 'check', item.id], queryFn: async () => { const l = await spotify.check(item.id); await changed(); return l },
    enabled: configured && !link, retry: false, gcTime: 0 })
  if (!configured) return null
  if (!link && !check.error) return null
  const search = `https://open.spotify.com/search/${encodeURIComponent(String(item.data.title ?? ''))}`
  return (
    <div className="mt-8">
      {!link ? <p className="meta">{(check.error as Error).message}</p>
        : link.album_id ? <Embed key={link.album_id} albumId={link.album_id} height={352} />
        : <span className="tag-label">Não encontrado no Spotify</span>}
      <div className="meta mt-3 flex flex-wrap justify-between gap-2">
        <a className="hover:text-accent" href={link?.album_id ? `https://open.spotify.com/album/${link.album_id}` : search} target="_blank" rel="noreferrer">
          {link?.album_id ? 'Abrir no Spotify ↗' : 'Procurar no Spotify ↗'}
        </a>
        <button className="hover:text-ink" onClick={() => setOpen(!open)}>{open ? 'Fechar' : link?.album_id ? 'Não é esse disco?' : 'Vincular manualmente'}</button>
      </div>
      {open && <Chooser id={item.id} linked={!!link?.album_id} onDone={() => setOpen(false)} />}
    </div>
  )
}

/* ───────────── bulk refresh ───────────── */
export function SpotifyRefresh() {
  const qc = useQueryClient()
  const { data } = useSpotifyLinks()
  const job = useQuery({ queryKey: ['spotify', 'job'], queryFn: spotify.job, enabled: !!data?.configured,
    refetchInterval: (q) => (q.state.data?.running ? 1000 : false) })
  const start = useMutation({ mutationFn: spotify.refresh, onSuccess: (j) => qc.setQueryData(['spotify', 'job'], j) })
  const running = !!job.data?.running
  const was = useRef(false)
  useEffect(() => {
    if (was.current && !running) {
      qc.invalidateQueries({ queryKey: ['spotify', 'links'] })
      qc.invalidateQueries({ queryKey: ['items', 'vinyl'] })
    }
    was.current = running
  }, [running, qc])
  if (!data?.configured) return null
  const { counts } = data
  const pending = counts.unchecked + counts.retry
  const blocked = data.blocked_until
  const j = job.data
  const error = (start.error as Error | null)?.message ?? j?.error
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn" disabled={running || start.isPending || !pending || !!blocked} onClick={() => start.mutate('pending')}
        title="Procura os discos ainda não verificados ou não encontrados há mais de 7 dias">
        <RefreshCw size={14} className={running ? 'animate-spin' : ''} />
        {running ? `Verificando ${j?.done} de ${j?.total}` : `Verificar no Spotify (${pending})`}
      </button>
      {!running && counts.stale > 0 && (
        <button type="button" className="btn btn-ghost" disabled={start.isPending || !!blocked} onClick={() => start.mutate('stale')}>Reverificar encontrados ({counts.stale})</button>
      )}
      {!running && !!j?.total && <span role="status" className="meta">{j.found} encontrados · {j.missing} não encontrados</span>}
      {blocked && <span role="status" className="meta">{blockedMessage(blocked)}</span>}
      {error && <span className="text-[12px] text-[#e8907f]">{error}</span>}
    </div>
  )
}
