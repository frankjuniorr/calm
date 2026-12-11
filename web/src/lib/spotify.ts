import { createContext, useContext } from 'react'
import { useQuery } from '@tanstack/react-query'

export interface SpotifyLink { album_id: string; manual: boolean; checked_at: string }
export interface SpotifyLinks {
  configured: boolean
  links: Record<string, SpotifyLink>
  counts: { found: number; missing: number; unchecked: number; stale: number; retry: number }
  blocked_until: string | null
}
export interface SpotifyJob { running: boolean; total: number; done: number; found: number; missing: number; error?: string }
export interface SpotifyAlbum { id: string; name: string; artists: string[]; year?: string; type?: string; tracks?: number; thumb?: string; url: string }

async function req<T>(method: string, path: string, body?: object): Promise<T> {
  const res = await fetch(path, { method, body: body && JSON.stringify(body), headers: body ? { 'Content-Type': 'application/json' } : undefined })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try { msg = (await res.json()).error ?? msg } catch { /* ignore */ }
    throw new Error(msg)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

const item = (id: string) => `/api/v1/spotify/items/${id}`
export const spotify = {
  status: () => req<{ configured: boolean; source: string; blocked_until: string | null }>('GET', '/api/v1/settings/spotify'),
  save: (client_id: string, client_secret: string) => req<{ configured: boolean; warning?: string }>('PUT', '/api/v1/settings/spotify', { client_id, client_secret }),
  remove: () => req<void>('DELETE', '/api/v1/settings/spotify'),
  links: () => req<SpotifyLinks>('GET', '/api/v1/spotify/links'),
  job: () => req<SpotifyJob>('GET', '/api/v1/spotify/refresh'),
  refresh: (scope: 'pending' | 'stale') => req<SpotifyJob>('POST', `/api/v1/spotify/refresh?scope=${scope}`),
  check: (id: string) => req<SpotifyLink>('POST', `${item(id)}/check`),
  candidates: (id: string) => req<{ results: SpotifyAlbum[] }>('GET', `${item(id)}/candidates`),
  link: (id: string, url: string) => req<SpotifyLink>('PUT', item(id), { url }),
  unlink: (id: string) => req<SpotifyLink>('DELETE', item(id)),
}

export const blockedMessage = (until: string) =>
  `O Spotify está recusando requisições até ${new Date(until).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`

export const useSpotifyLinks = (enabled = true) => useQuery({ queryKey: ['spotify', 'links'], queryFn: spotify.links, enabled })

export interface Track { itemId: string; albumId: string; title: string }
export const PlayerContext = createContext<{ track: Track | null; play: (t: Track | null) => void }>({ track: null, play: () => {} })
export const usePlayer = () => useContext(PlayerContext)
