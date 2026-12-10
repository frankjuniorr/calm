import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { registry, thumbOf } from '../lib/api'

/** Registries whose entries have a photo. */
export type Registry = 'artists' | 'authors' | 'labels' | 'stores'

const FIELD: Record<string, Registry> = { artists: 'artists', authors: 'authors', label: 'labels', store: 'stores' }
/** Registry behind an item field ("label" → labels), if the field has one. */
export const registryOf = (field: string): Registry | undefined => FIELD[field]

type Entry = { name: string; image?: string }
const load: Record<Registry, () => Promise<Entry[]>> = {
  artists: () => registry.people('artists'),
  authors: () => registry.people('authors'),
  labels: registry.labels,
  stores: registry.stores,
}
// one name index per fetched list, shared by every row that renders a name
const indexes = new WeakMap<Entry[], Map<string, Entry>>()

function useEntry(kind: Registry, name: string): Entry | undefined {
  const { data } = useQuery({ queryKey: [kind], queryFn: load[kind], staleTime: 60_000 })
  if (!data) return undefined
  let index = indexes.get(data)
  if (!index) indexes.set(data, (index = new Map(data.map((e) => [e.name.toLowerCase(), e]))))
  return index.get(name.toLowerCase())
}

/** Round photo, or the initial when there is none. `path` is the stored image of a registry entry. */
export function Avatar({ path, name, size = 40 }: { path?: string; name: string; size?: number }) {
  return path ? <img src={thumbOf(path)} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
    : <span style={{ width: size, height: size, fontSize: Math.max(9, size * 0.42) }} aria-hidden
        className="grid shrink-0 place-items-center rounded-full bg-surface-2 font-sans font-semibold not-italic leading-none text-muted">{name.slice(0, 1).toUpperCase()}</span>
}

/** A registered name with its photo; names that are not registered stay as plain text. */
export function Who({ kind, name, size = 18 }: { kind: Registry; name: string; size?: number }) {
  const entry = useEntry(kind, name)
  if (!entry) return <>{name}</>
  return (
    <span className="inline-flex max-w-full items-center gap-[.4em] align-middle">
      <Avatar path={entry.image} name={entry.name} size={size} />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  )
}

export function WhoList({ kind, names, size }: { kind: Registry; names: string[]; size?: number }) {
  return <>{names.map((n, i) => <Fragment key={n}>{i > 0 && ', '}<Who kind={kind} name={n} size={size} /></Fragment>)}</>
}

/** Joins the non-empty parts of a metadata line with " · " (parts may be elements). */
export function Dots({ parts }: { parts: React.ReactNode[] }) {
  return <>{parts.filter(Boolean).map((p, i) => <Fragment key={i}>{i > 0 && ' · '}{p}</Fragment>)}</>
}
