import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, ExternalLink, Globe, ImagePlus, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, registry, type Collection, type LabelEntry, type PeopleKind, type PersonEntry, type PersonFound, type Shop } from '../lib/api'
import Modal from '../components/Modal'
import Select from '../components/Select'
import { SortHeader, useSort } from '../components/Sortable'
import { flag } from '../lib/flags'
import { noun } from '../lib/meta'
import Markdown from '../components/Markdown'
import { useDialogs } from '../components/Dialogs'
import { Donut, Kpi, Panel } from './Dashboard'
import { meta, optionTabs } from '../lib/meta'
import { Avatar } from '../components/Who'

function PhotoButton({ table, id, onDone }: { table: 'stores' | 'labels' | PeopleKind; id: string; onDone: (image: string) => void }) {
  const qc = useQueryClient()
  const { alert } = useDialogs()
  const ref = useRef<HTMLInputElement>(null)
  const up = useMutation({
    mutationFn: (f: File) => registry.uploadImage(table, id, f),
    onSuccess: (x) => { qc.invalidateQueries({ queryKey: [table] }); onDone(x.image) },
    onError: (e: Error) => alert(e.message, 'Não foi possível concluir'),
  })
  return (
    <>
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f); e.target.value = '' }} />
      <button type="button" className="btn px-3 py-1.5 text-xs" disabled={up.isPending} onClick={() => ref.current?.click()}>
        {up.isPending ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} Atualizar foto</button>
    </>
  )
}

const igUrl = (v: string) => (v.startsWith('http') ? v : `https://instagram.com/${v.replace(/^@/, '')}`)

function Header({ title, hint, onNew, label }: { title: string; hint: string; onNew?: () => void; label?: string }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div>
        <h2 className="serif text-[30px] leading-none">{title}</h2>
        <p className="mono mt-2 max-w-[720px] text-[12px] text-muted">{hint}</p>
      </div>
      {onNew && <button data-shortcut="add" title="Atalho: a" className="btn btn-outline" onClick={onNew}><Plus size={14} /> {label}</button>}
    </div>
  )
}

/** Covers of the items of a collection whose `filter` field matches `name` (store, label, genre, tag…), newest first. */
function DiscGrid({ filter, name, col = 'vinyl', caption }: { filter: string; name: string; col?: string; caption: string }) {
  const { data } = useQuery({
    queryKey: ['items', col, 'by', filter, name],
    queryFn: () => api.items(col, new URLSearchParams({ [`f.${filter}`]: name, per_page: '500', sort: '-created_at' })),
  })
  const nav = useNavigate()
  const empty = `Nenhum ${noun(col, 1)} ainda.`
  return (
    <div className="mt-5">
      <div className="label mb-3 text-[10px]">{caption}{data ? ` (${data.total})` : ''}</div>
      {!data ? <p className="text-sm text-zinc-600">Carregando…</p> : data.items.length === 0 ? <p className="text-sm text-zinc-600">{empty}</p> : (
        <div className="grid max-h-80 grid-cols-4 gap-3 overflow-y-auto pr-1 sm:grid-cols-5">
          {data.items.map((it) => (
            <button key={it.id} title={`${it.data.title} — ${(it.data.artists as string[] | undefined)?.join(', ') ?? ''}`} onClick={() => nav(`/c/${col}/item/${it.id}`)} className="group text-left">
              {it.image ? <img src={it.image.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full object-cover transition group-hover:-translate-y-0.5"
                  onError={(e) => { const fb = it.image?.fallback; if (fb && e.currentTarget.src !== fb) e.currentTarget.src = fb }} />
                : <div className="grid aspect-square w-full place-items-center bg-surface-2 text-[10px] text-faint">sem capa</div>}
              <div className="mt-1 line-clamp-2 text-[11px] leading-tight text-zinc-400">{String(it.data.title)}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Info({ label, value, wide }: { label: string; value?: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <dt className="label text-[10px]">{label}</dt>
      <dd className="mt-0.5 text-zinc-200">{value || <span className="text-zinc-600">—</span>}</dd>
    </div>
  )
}

// ---------------- Lojistas ----------------

const emptyShop: Partial<Shop> = { name: '', phone: '', address: '', city: '', state: '', instagram: '', kind: 'loja', owner: '', notes: '' }

export function Stores() {
  const qc = useQueryClient()
  const { confirm, alert } = useDialogs()
  const { data } = useQuery({ queryKey: ['stores'], queryFn: registry.stores })
  const [edit, setEdit] = useState<Partial<Shop> | null>(null)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'' | 'loja' | 'amigo'>('')
  const [viewId, setViewId] = useState<string | null>(null)
  const viewing = data?.find((x) => x.id === viewId)
  const [err, setErr] = useState('')
  const done = () => { qc.invalidateQueries({ queryKey: ['stores'] }); qc.invalidateQueries({ queryKey: ['schema'] }); qc.invalidateQueries({ queryKey: ['items'] }) }
  const save = useMutation({
    mutationFn: () => registry.saveStore(edit!),
    onSuccess: () => {
      done(); setEdit(null); setErr('')
      // the photo is fetched in the background; refresh the list while it arrives
      for (const t of [6000, 15000, 40000]) setTimeout(() => qc.invalidateQueries({ queryKey: ['stores'] }), t)
    },
    onError: (e: Error) => setErr(e.message) })
  const del = useMutation({ mutationFn: (id: string) => registry.deleteStore(id), onSuccess: done, onError: (e: Error) => alert(e.message, 'Não foi possível concluir') })
  const pic = useMutation({
    mutationFn: (id: string) => registry.storeImage(id),
    onSuccess: (x) => { done(); setEdit((e) => (e && e.id === x.id ? { ...e, image: x.image } : e)); setErr('') },
    onError: (e: Error) => { setErr(e.message); alert(e.message, 'Não foi possível buscar a foto') },
  })
  const { sorted: rows, sort, toggle } = useSort((data ?? []).filter((s) => (!kind || s.kind === kind) && `${s.name} ${s.city} ${s.owner}`.toLowerCase().includes(q.toLowerCase())), {
    name: (s) => s.name, kind: (s) => s.kind, phone: (s) => s.phone, city: (s) => [s.state, s.city].filter(Boolean).join(' '), instagram: (s) => s.instagram, items: (s) => s.items,
  })
  const set = (k: keyof Shop, v: string) => setEdit({ ...edit, [k]: v })

  return (
    <div>
      <Header title="Lojistas e amigos" hint="Lojas de onde você compra e amigos que te deram discos. Aparecem no campo “Onde comprei”." onNew={() => { setEdit(emptyShop); setErr('') }} label="Novo cadastro" />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input data-shortcut="filter" onClick={(e) => e.currentTarget.focus()} className="input max-w-sm" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex gap-1 border border-line p-[3px]">
          {([['', 'Todos'], ['loja', 'Lojas'], ['amigo', 'Amigos']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setKind(k)} className={`px-3 py-1.5 text-[13px] ${kind === k ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}>{label}</button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-ink text-left label text-[10px]">
            <th className="p-3" />
            {([['name', 'Nome'], ['kind', 'Tipo'], ['phone', 'Contato'], ['city', 'Cidade / UF'], ['instagram', 'Instagram'], ['items', 'Discos']] as const).map(([k, h]) => <SortHeader key={k} column={k} label={h} sort={sort} onSort={toggle} />)}
            <th className="p-3" />
          </tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} onClick={() => setViewId(s.id)} className="cursor-pointer border-b border-line hover:bg-surface-2/60">
                <td className="w-14 p-2"><Avatar path={s.image} name={s.name} /></td>
                <td className="p-3 serif text-[18px]">{s.name}{s.owner && <div className="text-xs font-normal text-zinc-500">Dono: {s.owner}</div>}</td>
                <td className="p-3 text-zinc-400">{s.kind === 'amigo' ? 'Amigo' : 'Loja'}</td>
                <td className="p-3 text-zinc-300">{s.phone}</td>
                <td className="p-3 text-zinc-300">{[s.city, s.state].filter(Boolean).join(' / ')}</td>
                <td className="p-3">{s.instagram && <a className="inline-flex items-center gap-1 text-accent hover:underline" onClick={(e) => e.stopPropagation()} href={igUrl(s.instagram)} target="_blank" rel="noreferrer">{s.instagram.replace(/^https?:\/\/(www\.)?instagram\.com\//, '@')} <ExternalLink size={12} /></a>}</td>
                <td className="p-3 text-zinc-400">{s.items}</td>
                <td className="whitespace-nowrap p-3 text-right" onClick={(e) => e.stopPropagation()}>
                  {s.instagram && <><button title="Buscar foto do Instagram" className="btn px-2 py-1" disabled={pic.isPending} onClick={() => pic.mutate(s.id)}>
                    {pic.isPending && pic.variables === s.id ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}</button>{' '}</>}
                  <button className="btn px-2 py-1" onClick={() => { setEdit(s); setErr('') }}><Pencil size={14} /></button>{' '}
                  <button className="btn px-2 py-1 text-[#e8907f]" onClick={async () => (await confirm({ title: 'Excluir cadastro?', message: `“${s.name}” será excluído. Só é possível se nenhum disco usar esse cadastro.`, confirmLabel: 'Excluir', danger: true })) && del.mutate(s.id)}><Trash2 size={14} /></button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-zinc-500">Nenhum lojista.</td></tr>}
          </tbody>
        </table>
      </div>
      {viewing && (
        <Modal title={viewing.name} onClose={() => setViewId(null)}>
          <div className="flex items-center gap-4">
            <Avatar path={viewing.image} name={viewing.name} size={64} />
            <div className="min-w-0">
              <span className=" mono bg-accent-soft px-2 py-0.5 text-[10px] uppercase tracking-[.1em] text-accent">{viewing.kind === 'amigo' ? 'Amigo' : 'Loja'}</span>
              <div className="mt-1 text-sm text-zinc-400">{viewing.items} {viewing.items === 1 ? 'disco' : 'discos'}</div>
            </div>
          </div>
          <dl className="mt-5 grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
            {viewing.kind !== 'amigo' && <Info label="Nome do dono" value={viewing.owner} />}
            <Info label="Telefone / contato" value={viewing.phone} />
            <Info label="Instagram" value={viewing.instagram && (
              <a className="inline-flex items-center gap-1 text-accent hover:underline" href={igUrl(viewing.instagram)} target="_blank" rel="noreferrer">
                {viewing.instagram.replace(/^https?:\/\/(www\.)?instagram\.com\//, '@')} <ExternalLink size={12} /></a>)} />
            <Info label="Endereço" value={viewing.address} wide />
            <Info label="Cidade" value={viewing.city} />
            <Info label="Estado" value={viewing.state} />
          </dl>
          <div className="mt-5">
            <div className="label mb-2 text-[10px]">Notas</div>
            {viewing.notes ? <Markdown>{viewing.notes}</Markdown> : <span className="text-sm text-zinc-600">—</span>}
          </div>
          <DiscGrid filter="store" name={viewing.name} caption="Discos comprados aqui" />
          <div className="mt-6 flex justify-end gap-2">
            <button className="btn" onClick={() => setViewId(null)}>Fechar</button>
            <button className="btn btn-accent" onClick={() => { setEdit(viewing); setErr(''); setViewId(null) }}><Pencil size={14} /> Editar</button>
          </div>
        </Modal>
      )}
      {edit && (
        <Modal title={edit.id ? 'Editar cadastro' : 'Novo cadastro'} onClose={() => setEdit(null)}>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="flex items-center gap-4 sm:col-span-2">
              <div className="flex flex-col items-center gap-2">
                <Avatar path={edit.image} name={edit.name || '?'} size={64} />
                {edit.id && <PhotoButton table="stores" id={edit.id} onDone={(image) => setEdit((e) => e && { ...e, image })} />}
              </div>
              <div className="flex flex-1 gap-1 border border-line p-1">
                {(['loja', 'amigo'] as const).map((k) => (
                  <button type="button" key={k} onClick={() => set('kind', k)}
                    className={`flex-1 px-3 py-1.5 text-sm ${edit.kind === k ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}>{k === 'loja' ? 'Loja' : 'Amigo'}</button>
                ))}
              </div>
            </div>
            <label className="sm:col-span-2"><span className="label mb-1.5 block text-[10px]">{edit.kind === 'amigo' ? 'Nome do amigo' : 'Nome da loja'} *</span><input autoFocus className="input" value={edit.name ?? ''} onChange={(e) => set('name', e.target.value)} /></label>
            {edit.kind !== 'amigo' && <label className="sm:col-span-2"><span className="label mb-1.5 block text-[10px]">Nome do dono</span><input className="input" value={edit.owner ?? ''} onChange={(e) => set('owner', e.target.value)} /></label>}
            <label><span className="label mb-1.5 block text-[10px]">Telefone / contato</span><input className="input" value={edit.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></label>
            <label><span className="label mb-1.5 block text-[10px]">Instagram</span><input className="input" placeholder="@usuario ou link" value={edit.instagram ?? ''} onChange={(e) => set('instagram', e.target.value)} />
              {edit.id && edit.instagram && <button type="button" className="mt-1 flex items-center gap-1 text-xs text-accent hover:underline" disabled={pic.isPending} onClick={() => pic.mutate(edit.id!)}>
                {pic.isPending ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} />} Buscar foto do Instagram agora (salve antes se alterou o link)</button>}</label>
            <label className="sm:col-span-2"><span className="label mb-1.5 block text-[10px]">Endereço</span><input className="input" value={edit.address ?? ''} onChange={(e) => set('address', e.target.value)} /></label>
            <label><span className="label mb-1.5 block text-[10px]">Cidade</span><input className="input" value={edit.city ?? ''} onChange={(e) => set('city', e.target.value)} /></label>
            <label><span className="label mb-1.5 block text-[10px]">Estado</span><input className="input" maxLength={2} placeholder="PE" value={edit.state ?? ''} onChange={(e) => set('state', e.target.value.toUpperCase())} /></label>
            <label className="sm:col-span-2"><span className="label mb-1.5 block text-[10px]">Notas <span className="text-zinc-600">(aceita Markdown)</span></span><textarea className="input min-h-20" value={edit.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></label>
            {err && <p className="text-sm text-red-400 sm:col-span-2">{err}</p>}
            <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
              <button type="button" className="btn" onClick={() => setEdit(null)}>Cancelar</button>
              <button className="btn btn-accent" disabled={!edit.name?.trim() || save.isPending}>{save.isPending && <Loader2 size={16} className="animate-spin" />} Salvar</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

// ---------------- Selos ----------------

export function Labels({ vinyl }: { vinyl: Collection }) {
  const qc = useQueryClient()
  const { confirm, alert } = useDialogs()
  const { data } = useQuery({ queryKey: ['labels'], queryFn: registry.labels })
  const [edit, setEdit] = useState<Partial<LabelEntry> | null>(null)
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const countries = vinyl.fields.find((f) => f.key === 'country')?.options ?? []
  const done = () => { for (const k of ['labels', 'schema', 'items', 'stats']) qc.invalidateQueries({ queryKey: [k] }) }
  const save = useMutation({ mutationFn: () => registry.saveLabel(edit!), onSuccess: () => { done(); setEdit(null); setErr('') }, onError: (e: Error) => setErr(e.message) })
  const del = useMutation({ mutationFn: (id: string) => registry.deleteLabel(id), onSuccess: done, onError: (e: Error) => alert(e.message, 'Não foi possível concluir') })
  const pic = useMutation({ mutationFn: (id: string) => registry.labelImage(id), onSuccess: done })
  const [bulk, setBulk] = useState('')
  const fetchAll = async () => {
    const todo = (data ?? []).filter((l) => !l.image)
    let ok = 0
    for (const [i, l] of todo.entries()) {
      setBulk(`Buscando ${i + 1}/${todo.length}: ${l.name}`)
      try { await registry.labelImage(l.id); ok++ } catch { /* no image on Discogs */ } // the server paces Discogs calls
    }
    setBulk(`${ok} de ${todo.length} imagens encontradas`)
    done()
  }
  const [edition, setEdition] = useState<'' | 'nacional' | 'importada'>('')
  const [viewId, setViewId] = useState<string | null>(null)
  const viewing = data?.find((x) => x.id === viewId)
  const isBr = (c: string) => c.trim().toLowerCase() === 'brasil'
  const { sorted: rows, sort, toggle } = useSort((data ?? []).filter((l) => l.name.toLowerCase().includes(q.toLowerCase())
    && (!edition || (l.country && (edition === 'nacional') === isBr(l.country)))), {
    name: (l) => l.name, country: (l) => l.country, edition: (l) => (l.country ? (isBr(l.country) ? 'Nacional' : 'Importado') : ''), items: (l) => l.items,
  })

  return (
    <div>
      <Header title="Selos" hint="Gravadoras e seus países. Se o país do selo não for Brasil, o disco é “Importado”; se for Brasil, “Nacional”." onNew={() => { setEdit({ name: '', country: 'Brasil' }); setErr('') }} label="Novo selo" />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input data-shortcut="filter" onClick={(e) => e.currentTarget.focus()} className="input max-w-sm" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex gap-1 border border-line p-[3px]">
          {([['', 'Todos'], ['nacional', 'Nacional'], ['importada', 'Importado']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setEdition(k)} className={`px-3 py-1.5 text-[13px] ${edition === k ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}>{label}</button>
          ))}
        </div>
        <button className="btn" disabled={!!bulk && bulk.startsWith('Buscando')} onClick={fetchAll}><Camera size={16} /> Buscar imagens no Discogs</button>
        {bulk && <span className="text-sm text-zinc-400">{bulk}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-ink text-left label text-[10px]">
            <th className="p-3" />
            {([['name', 'Selo'], ['country', 'País'], ['edition', 'Edição dos discos'], ['items', 'Discos']] as const).map(([k, h]) => <SortHeader key={k} column={k} label={h} sort={sort} onSort={toggle} />)}
            <th className="p-3" /></tr></thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} onClick={() => setViewId(l.id)} className="cursor-pointer border-b border-line hover:bg-surface-2/60">
                <td className="w-14 p-2"><Avatar path={l.image} name={l.name} /></td>
                <td className="p-3 serif text-[18px]">{l.name}</td>
                <td className="p-3 text-zinc-300">{l.country ? <>{flag(l.country)} {l.country}</> : <span className="text-amber-400">sem país</span>}</td>
                <td className="p-3 text-zinc-400">{l.country ? (l.country.toLowerCase() === 'brasil' ? 'Nacional' : 'Importado') : '—'}</td>
                <td className="p-3 text-zinc-400">{l.items}</td>
                <td className="whitespace-nowrap p-3 text-right" onClick={(e) => e.stopPropagation()}>
                  <button title="Buscar imagem no Discogs" className="btn px-2 py-1" disabled={pic.isPending} onClick={() => pic.mutate(l.id, { onError: (e) => alert(e.message, 'Imagem não encontrada') })}>
                    {pic.isPending && pic.variables === l.id ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}</button>{' '}
                  <button className="btn px-2 py-1" onClick={() => { setEdit(l); setErr('') }}><Pencil size={14} /></button>{' '}
                  <button className="btn px-2 py-1 text-[#e8907f]" onClick={async () => (await confirm({ title: 'Excluir selo?', message: `“${l.name}” será excluído. Só é possível se nenhum disco usar esse selo.`, confirmLabel: 'Excluir', danger: true })) && del.mutate(l.id)}><Trash2 size={14} /></button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-zinc-500">Nenhum selo.</td></tr>}
          </tbody>
        </table>
      </div>
      {viewing && (
        <Modal title={viewing.name} onClose={() => setViewId(null)}>
          <div className="flex items-center gap-4">
            <Avatar path={viewing.image} name={viewing.name} size={64} />
            <div className="min-w-0">
              <div className="text-lg">{viewing.country ? <>{flag(viewing.country)} {viewing.country}</> : <span className="text-amber-400">sem país</span>}</div>
              <div className="mt-1 flex items-center gap-2 text-sm text-zinc-400">
                {viewing.country && <span className=" mono bg-accent-soft px-2 py-0.5 text-[10px] uppercase tracking-[.1em] text-accent">{isBr(viewing.country) ? 'Nacional' : 'Importado'}</span>}
                {viewing.items} {viewing.items === 1 ? 'disco' : 'discos'}
              </div>
            </div>
          </div>
          <DiscGrid filter="label" name={viewing.name} caption="Discos deste selo" />
          <div className="mt-6 flex justify-end gap-2">
            <button className="btn" onClick={() => setViewId(null)}>Fechar</button>
            <button className="btn btn-accent" onClick={() => { setEdit(viewing); setErr(''); setViewId(null) }}><Pencil size={14} /> Editar</button>
          </div>
        </Modal>
      )}
      {edit && (
        <Modal title={edit.id ? 'Editar selo' : 'Novo selo'} onClose={() => setEdit(null)}>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            {edit.id && (
              <div className="flex items-center gap-4">
                <Avatar path={edit.image} name={edit.name || '?'} size={64} />
                <PhotoButton table="labels" id={edit.id} onDone={(image) => setEdit((e) => e && { ...e, image })} />
              </div>
            )}
            <label><span className="label mb-1.5 block text-[10px]">Nome do selo *</span><input autoFocus className="input" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <div><span className="label mb-1.5 block text-[10px]">País do selo</span>
              <Select options={countries} creatable value={edit.country ?? ''} onChange={(v) => setEdit({ ...edit, country: v })}
                render={(o) => <span className="w-6 text-center text-lg leading-none">{flag(o) || '🏳️'}</span>} /></div>
            {edit.id && <p className="text-xs text-zinc-500">Alterar o país recalcula a edição (Nacional/Importado) de todos os discos desse selo.</p>}
            {err && <p className="text-sm text-red-400">{err}</p>}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn" onClick={() => setEdit(null)}>Cancelar</button>
              <button className="btn btn-accent" disabled={!edit.name?.trim() || save.isPending}>{save.isPending && <Loader2 size={16} className="animate-spin" />} Salvar</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

// ---------------- Pessoas: Autores (livros) e Artistas (discos) ----------------

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** Pie data: the 7 biggest countries, the rest grouped in "Outros", plus "Sem país". */
function byCountry(list: PersonEntry[]): { label: string; count: number }[] {
  const counts = new Map<string, number>()
  let none = 0
  for (const a of list) {
    const c = a.country.trim()
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1)
    else none++
  }
  const sorted = [...counts].sort((x, y) => y[1] - x[1] || collator.compare(x[0], y[0]))
  const out = sorted.slice(0, 7).map(([label, count]) => ({ label, count }))
  const rest = sorted.slice(7).reduce((n, [, c]) => n + c, 0)
  if (rest) out.push({ label: 'Outros', count: rest })
  if (none) out.push({ label: 'Sem país', count: none })
  return out
}

/** Texts of each people registry; `noun` comes from the collection (livro/disco). */
const PEOPLE: Record<PeopleKind, { title: string; one: string; New: string; hint: string; col: string; source: string }> = {
  authors: { title: 'Autores', one: 'autor', New: 'Novo autor', col: 'book', source: 'Wikidata',
    hint: 'Autores dos livros, com país e foto. Nomes digitados em um livro aparecem aqui automaticamente.' },
  artists: { title: 'Artistas', one: 'artista', New: 'Novo artista', col: 'vinyl', source: 'Wikidata e Discogs',
    hint: 'Artistas e bandas dos discos, com país e foto. Nomes digitados em um disco aparecem aqui automaticamente.' },
}

export function People({ schema, kind }: { schema: Collection; kind: PeopleKind }) {
  const qc = useQueryClient()
  const { confirm, alert } = useDialogs()
  const cfg = PEOPLE[kind]
  const [one, many] = meta[schema.key]?.noun ?? ['item', 'itens']
  const Many = many.replace(/^./, (c) => c.toUpperCase())
  const { data } = useQuery({ queryKey: [kind], queryFn: () => registry.people(kind) })
  // image_url: picture found on the internet, downloaded by the server when the form is saved
  const [edit, setEdit] = useState<(Partial<PersonEntry> & { image_url?: string }) | null>(null)
  const [found, setFound] = useState<PersonFound | null>(null)
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const countries = schema.fields.find((f) => f.key === 'country')?.options ?? []
  const done = () => { for (const k of [kind, 'schema', 'items', 'stats']) qc.invalidateQueries({ queryKey: [k] }) }
  const open = (x: Partial<PersonEntry>) => { setEdit(x); setFound(null); setErr('') }
  const save = useMutation({ mutationFn: () => registry.savePerson(kind, edit!), onSuccess: () => { done(); setEdit(null) }, onError: (e: Error) => setErr(e.message) })
  const del = useMutation({ mutationFn: (id: string) => registry.deletePerson(kind, id), onSuccess: done, onError: (e: Error) => alert(e.message, 'Não foi possível concluir') })
  const pic = useMutation({ mutationFn: (id: string) => registry.fetchPerson(kind, id), onSuccess: done })
  const lookup = useMutation({
    mutationFn: () => registry.findPerson(kind, edit?.name ?? ''),
    onSuccess: (f) => {
      setFound(f); setErr('')
      setEdit((e) => e && { ...e, country: f.country || e.country, image_url: f.image_url })
    },
    onError: (e: Error) => { setFound(null); setErr(e.message) },
  })
  const [bulk, setBulk] = useState('')
  const fetchAll = async () => {
    const todo = (data ?? []).filter((a) => !a.image)
    let ok = 0
    for (const [i, a] of todo.entries()) {
      setBulk(`Buscando ${i + 1}/${todo.length}: ${a.name}`)
      try { await registry.fetchPerson(kind, a.id); ok++ } catch { /* not on the internet */ }
      await new Promise((r) => setTimeout(r, 300)) // be gentle with Wikidata
    }
    setBulk(`${ok} de ${todo.length} encontrados`)
    done()
  }
  const [origin, setOrigin] = useState<'' | 'br' | 'foreign'>('')
  const [viewId, setViewId] = useState<string | null>(null)
  const viewing = data?.find((x) => x.id === viewId)
  const isBr = (c: string) => c.trim().toLowerCase() === 'brasil'
  const { sorted: rows, sort, toggle } = useSort((data ?? []).filter((a) => a.name.toLowerCase().includes(q.toLowerCase())
    && (!origin || (a.country && (origin === 'br') === isBr(a.country)))), { name: (a) => a.name, country: (a) => a.country, items: (a) => a.items })
  const count = (n: number) => `${n} ${n === 1 ? one : many}`
  const all = data ?? []
  const nCountries = new Set(all.map((a) => a.country.trim().toLowerCase()).filter(Boolean)).size

  return (
    <div>
      <Header title={cfg.title} hint={cfg.hint} onNew={() => open({ name: '', country: '' })} label={cfg.New} />
      {all.length > 0 && (
        <div className="mb-6 grid gap-4 lg:grid-cols-3">
          <div className="grid content-start gap-4">
            <Kpi label={`${cfg.title} cadastrados`} value={String(all.length)} />
            <Kpi label="Países" value={String(nCountries)} />
            <Kpi label="Brasileiros / estrangeiros" value={`${all.filter((a) => a.country && isBr(a.country)).length} / ${all.filter((a) => a.country && !isBr(a.country)).length}`} />
          </div>
          <Panel title={`${cfg.title} por país`} className="lg:col-span-2">
            <Donut data={byCountry(all)} accent={meta[schema.key]?.accent ?? '#818cf8'} />
          </Panel>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input data-shortcut="filter" onClick={(e) => e.currentTarget.focus()} className="input max-w-sm" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex gap-1 border border-line p-[3px]">
          {([['', 'Todos'], ['br', 'Brasileiros'], ['foreign', 'Estrangeiros']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setOrigin(k)} className={`px-3 py-1.5 text-[13px] ${origin === k ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`}>{label}</button>
          ))}
        </div>
        <button className="btn" disabled={!!bulk && bulk.startsWith('Buscando')} onClick={fetchAll} title="Busca foto e país de quem ainda não tem foto"><Globe size={16} /> Buscar na internet</button>
        {bulk && <span className="text-sm text-zinc-400">{bulk}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-ink text-left label text-[10px]">
            <th className="p-3" />
            {([['name', cfg.one.replace(/^./, (c) => c.toUpperCase())], ['country', 'País'], ['items', Many]] as const).map(([k, h]) => <SortHeader key={k} column={k} label={h} sort={sort} onSort={toggle} />)}
            <th className="p-3" /></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} onClick={() => setViewId(a.id)} className="cursor-pointer border-b border-line hover:bg-surface-2/60">
                <td className="w-14 p-2"><Avatar path={a.image} name={a.name} /></td>
                <td className="p-3 serif text-[18px]">{a.name}</td>
                <td className="p-3 text-zinc-300">{a.country ? <>{flag(a.country)} {a.country}</> : <span className="text-amber-400">sem país</span>}</td>
                <td className="p-3 text-zinc-400">{a.items}</td>
                <td className="whitespace-nowrap p-3 text-right" onClick={(e) => e.stopPropagation()}>
                  <button title="Buscar foto e país na internet" className="btn px-2 py-1" disabled={pic.isPending} onClick={() => pic.mutate(a.id, { onError: (e) => alert(e.message, 'Não encontrado') })}>
                    {pic.isPending && pic.variables === a.id ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}</button>{' '}
                  <button className="btn px-2 py-1" onClick={() => open(a)}><Pencil size={14} /></button>{' '}
                  <button className="btn px-2 py-1 text-[#e8907f]" onClick={async () => (await confirm({ title: `Excluir ${cfg.one}?`, message: `“${a.name}” será excluído. Só é possível se nenhum ${one} usar esse nome.`, confirmLabel: 'Excluir', danger: true })) && del.mutate(a.id)}><Trash2 size={14} /></button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-zinc-500">Nenhum {cfg.one}.</td></tr>}
          </tbody>
        </table>
      </div>
      {viewing && (
        <Modal title={viewing.name} onClose={() => setViewId(null)}>
          <div className="flex items-center gap-4">
            <Avatar path={viewing.image} name={viewing.name} size={64} />
            <div className="min-w-0">
              <div className="text-lg">{viewing.country ? <>{flag(viewing.country)} {viewing.country}</> : <span className="text-amber-400">sem país</span>}</div>
              <div className="mt-1 text-sm text-zinc-400">{count(viewing.items)}</div>
            </div>
          </div>
          <DiscGrid col={cfg.col} filter={kind} name={viewing.name} caption={`${Many} de ${viewing.name}`} />
          <div className="mt-6 flex justify-end gap-2">
            <button className="btn" onClick={() => setViewId(null)}>Fechar</button>
            <button className="btn btn-accent" onClick={() => { open(viewing); setViewId(null) }}><Pencil size={14} /> Editar</button>
          </div>
        </Modal>
      )}
      {edit && (
        <Modal title={edit.id ? `Editar ${cfg.one}` : cfg.New} onClose={() => setEdit(null)}>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="flex items-center gap-4">
              {edit.image_url ? <img src={edit.image_url} alt="" className="size-16 rounded-full object-cover" />
                : <Avatar path={edit.image} name={edit.name || '?'} size={64} />}
              {edit.id && <PhotoButton table={kind} id={edit.id} onDone={(image) => setEdit((e) => e && { ...e, image, image_url: undefined })} />}
            </div>
            <label><span className="label mb-1.5 block text-[10px]">Nome do {cfg.one} *</span>
              <div className="flex gap-2">
                <input autoFocus className="input" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                <button type="button" className="btn shrink-0" disabled={!edit.name?.trim() || lookup.isPending} onClick={() => lookup.mutate()} title={`Busca foto e país na internet (${cfg.source})`}>
                  {lookup.isPending ? <Loader2 size={16} className="animate-spin" /> : <Globe size={16} />} Buscar na internet</button>
              </div>
            </label>
            {found && (
              <p className=" bg-white/[0.03] p-3 text-xs text-zinc-400">
                Encontrado no {found.source}: <b className="text-zinc-200">{found.name}</b>{found.description && <> — {found.description}</>}.{' '}
                {found.image_url ? `Foto${found.image_source ? ` (do ${found.image_source})` : ''}` : 'Sem foto'}{found.country ? ' e país preenchidos' : ', país não informado'}; a foto é gravada ao salvar.{' '}
                {found.source_url && <a className="inline-flex items-center gap-1 text-accent hover:underline" href={found.source_url} target="_blank" rel="noreferrer">conferir <ExternalLink size={11} /></a>}
              </p>
            )}
            <div><span className="label mb-1.5 block text-[10px]">País do {cfg.one}</span>
              <Select options={countries} creatable value={edit.country ?? ''} onChange={(v) => setEdit({ ...edit, country: v })}
                render={(o) => <span className="w-6 text-center text-lg leading-none">{flag(o) || '🏳️'}</span>} /></div>
            {edit.id && <p className="text-xs text-zinc-500">Renomear atualiza o nome em todos os {many} desse {cfg.one}.</p>}
            {err && <p className="text-sm text-red-400">{err}</p>}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn" onClick={() => setEdit(null)}>Cancelar</button>
              <button className="btn btn-accent" disabled={!edit.name?.trim() || save.isPending}>{save.isPending && <Loader2 size={16} className="animate-spin" />} Salvar</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

// ---------------- Gêneros / Tags ----------------

export function Options({ schema, field, title }: { schema: Collection; field: string; title: string }) {
  const qc = useQueryClient()
  const { alert } = useDialogs()
  const label = title
  const { data } = useQuery({ queryKey: ['options', schema.key, field], queryFn: () => registry.options(schema.key, field) })
  const [value, setValue] = useState('')
  const [err, setErr] = useState('')
  const done = () => { for (const k of ['options', 'schema', 'stats']) qc.invalidateQueries({ queryKey: [k] }) }
  const add = useMutation({ mutationFn: () => registry.addOption(schema.key, field, value.trim()), onSuccess: () => { setValue(''); setErr(''); done() }, onError: (e: Error) => setErr(e.message) })
  const del = useMutation({ mutationFn: (v: string) => registry.deleteOption(schema.key, field, v), onSuccess: done, onError: (e: Error) => alert(e.message, 'Não foi possível concluir') })
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null)
  const ren = useMutation({
    mutationFn: (x: { from: string; to: string }) => registry.renameOption(schema.key, field, x.from, x.to),
    onSuccess: () => { setRenaming(null); setViewing(null); for (const k of ['items', 'item']) qc.invalidateQueries({ queryKey: [k] }); done() },
    onError: (e: Error) => alert(e.message, 'Não foi possível renomear'),
  })
  const max = schema.fields.find((f) => f.key === field)?.max
  const [viewing, setViewing] = useState<{ value: string; count: number } | null>(null)
  const { sorted: rows, sort, toggle } = useSort(data ?? [], { value: (o) => o.value, count: (o) => o.count })
  const Many = noun(schema.key, 2).replace(/^./, (c) => c.toUpperCase())

  return (
    <div>
      <Header title={label} hint={`Valores disponíveis no cadastro${max ? ` (cada item aceita até ${max})` : ''}. Clique em um valor para ver os ${noun(schema.key, 2)} ou renomeá-lo (os itens são atualizados). Só dá para remover valores que não estão em uso.`} />
      <form className="mb-6 flex max-w-lg gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) add.mutate() }}>
        <input data-shortcut="add" onClick={(e) => e.currentTarget.focus()} className="input" placeholder={`Adicionar em ${label.toLowerCase()}…`} value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn btn-accent" disabled={!value.trim() || add.isPending}><Plus size={16} /> Adicionar</button>
      </form>
      {err && <p className="-mt-4 mb-4 text-sm text-red-400">{err}</p>}
      <div className="max-w-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-ink text-left label text-[10px]">
            <SortHeader column="value" label="Nome" sort={sort} onSort={toggle} />
            <SortHeader column="count" label={Many} sort={sort} onSort={toggle} />
            <th className="p-3" /></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.value} tabIndex={0} title={`Ver ${noun(schema.key, 2)}`} onClick={() => setViewing(o)}
                onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setViewing(o))}
                className="cursor-pointer border-b border-line hover:bg-surface-2/60">
                <td className="p-3 serif text-[18px]">{o.value}</td>
                <td className="p-3 text-zinc-400">{o.count}</td>
                <td className="w-14 p-2 text-right" onClick={(e) => e.stopPropagation()}>
                  {o.count === 0 && <button title="Remover" aria-label={`Remover ${o.value}`} className="btn px-2 py-1 text-[#e8907f]" onClick={() => del.mutate(o.value)}><Trash2 size={14} /></button>}
                </td>
              </tr>
            ))}
            {data && rows.length === 0 && <tr><td colSpan={3} className="p-8 text-center text-zinc-500">Nenhum valor cadastrado.</td></tr>}
          </tbody>
        </table>
      </div>
      {viewing && (
        <Modal title={viewing.value} onClose={() => setViewing(null)}>
          <div className="text-sm text-zinc-400">{viewing.count} {noun(schema.key, viewing.count)}</div>
          <DiscGrid col={schema.key} filter={field} name={viewing.value} caption={`${noun(schema.key, 2).replace(/^./, (c) => c.toUpperCase())} com “${viewing.value}”`} />
          {renaming ? (
            <form className="mt-6 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (renaming.to.trim()) ren.mutate(renaming) }}>
              <input className="input min-w-0 flex-1" autoFocus value={renaming.to} onChange={(e) => setRenaming({ ...renaming, to: e.target.value })} />
              <button className="btn btn-accent" disabled={!renaming.to.trim() || renaming.to.trim() === renaming.from || ren.isPending}>
                {ren.isPending && <Loader2 size={14} className="animate-spin" />} Renomear</button>
              <button type="button" className="btn" onClick={() => setRenaming(null)}>Cancelar</button>
            </form>
          ) : (
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn" onClick={() => setRenaming({ from: viewing.value, to: viewing.value })}><Pencil size={14} /> Renomear</button>
              <button className="btn" onClick={() => setViewing(null)}>Fechar</button>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}

// ---------------- Listas (every pick-list field of a collection) ----------------

export function AllLists({ schema }: { schema: Collection }) {
  // fields that already have a tab of their own are edited there
  const fields = schema.fields.filter((f) => (f.input === 'select' || f.input === 'multiselect') && !optionTabs[schema.key]?.includes(f.key))
  const [field, setField] = useState(fields[0]?.key ?? '')
  if (fields.length === 0) return <p className="meta">Esta coleção não tem listas de valores.</p>
  const current = fields.find((f) => f.key === field) ?? fields[0]
  return (
    <div>
      <div className="mb-8 flex flex-wrap gap-2">
        {fields.map((f) => <button key={f.key} className="chip" data-on={current.key === f.key} onClick={() => setField(f.key)}>{f.label}</button>)}
      </div>
      <Options key={current.key} schema={schema} field={current.key} title={current.label} />
    </div>
  )
}

export function useVinylSchema() {
  return useQuery({ queryKey: ['schema', 'vinyl'], queryFn: () => api.schema('vinyl') })
}
