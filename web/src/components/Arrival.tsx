import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Item } from '../lib/api'
import { dateShort } from '../lib/data'

/** Local calendar day as "2026-12-24". */
const today = () => new Date().toLocaleDateString('sv')

/**
 * A record on its way arrives by getting today's date. `arrived` keeps the ones
 * registered on this screen, so they can be undone.
 */
export function useArrival() {
  const qc = useQueryClient()
  const [arrived, setArrived] = useState<Record<string, { item: Item; date: string }>>({})
  const save = useMutation({
    mutationFn: ({ item, date }: { item: Item; date: string }) => api.patch('vinyl', item.id, { purchase_date: date }),
    onSuccess: (_, { item, date }) => {
      setArrived((a) => {
        const n = { ...a }
        if (date) n[item.id] = { item, date }
        else delete n[item.id]
        return n
      })
      for (const k of ['items', 'item', 'stats', 'overview', 'collections']) qc.invalidateQueries({ queryKey: [k] })
    },
  })
  return {
    arrived,
    busy: (id: string) => save.isPending && save.variables?.item.id === id,
    error: (id: string) => (save.isError && save.variables?.item.id === id ? (save.error as Error).message : ''),
    arrive: (item: Item) => save.mutate({ item, date: today() }),
    undo: (item: Item) => save.mutate({ item, date: '' }),
  }
}

export type Arrival = ReturnType<typeof useArrival>

/** "Chegou" for a record on its way; "Chegou · date / Desfazer" right after it. */
export function ArrivalButton({ item, arrival, className = '' }: { item: Item; arrival: Arrival; className?: string }) {
  const done = arrival.arrived[item.id]
  const busy = arrival.busy(item.id)
  const error = arrival.error(item.id)
  if (!done && item.data.purchase_date) return null
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      {done ? (
        <>
          <span className="mono text-[11px] text-accent">✓ Chegou · {dateShort(done.date)}</span>
          <button type="button" className="link" disabled={busy} onClick={() => arrival.undo(item)}>{busy ? 'Desfazendo…' : 'Desfazer'}</button>
        </>
      ) : (
        <button type="button" className="btn btn-accent !min-h-8" disabled={busy} title="Registra a chegada com a data de hoje" onClick={() => arrival.arrive(item)}>
          {busy ? 'Salvando…' : 'Chegou'}
        </button>
      )}
      {error && <span role="alert" className="text-[12px] text-[#e8907f]">{error}</span>}
    </span>
  )
}
