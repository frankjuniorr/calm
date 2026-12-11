import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Book3D, type Face } from './Book3D'
import { PhotoRow, useBlobUrl } from './Photos'
import { STATUSES, type Status } from '../lib/books'
import { IconFrame } from './brand'
import { useNavigate } from 'react-router-dom'
import { parseComic, useRegistry } from '../lib/data'
import { meta, noun } from '../lib/meta'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookSearch, ExternalLink, ImagePlus, Loader2, Trash2, X } from 'lucide-react'
import { flag } from '../lib/flags'
import { parseTracklist } from '../lib/tracks'
import { thumbOf, api, books, discogs, peopleKindOf, registry, type Collection, type Field, type Item, type SyncResult } from '../lib/api'
import { Cover } from '../pages/Items'
import MultiSelect from './MultiSelect'
import Select from './Select'
import { CurrencyInput, DateInput } from './FormatInputs'
import { useDialogs } from './Dialogs'
import DiscogsLookup from './DiscogsLookup'
import { Avatar, Dots, Who, WhoList } from './Who'

type Form = Record<string, string | boolean>

const today = () => new Date().toLocaleDateString('sv') // yyyy-mm-dd in local time

const toForm = (schema: Collection, item?: Item): Form => {
  const f: Form = {}
  for (const fl of schema.fields) {
    const v = item?.data[fl.key]
    f[fl.key] = fl.type === 'bool' ? v === true : Array.isArray(v) ? v.join('; ') : v == null ? '' : String(v)
  }
  if (!item && 'purchase_date' in f) f.purchase_date = today()
  if (!item && 'owned' in f) f.owned = true // a newly registered device is one you have
  return f
}

function Tracklist({ text }: { text: string }) {
  const sides = parseTracklist(text)
  if (sides.length === 0) return null
  return (
    <div className="sm:col-span-6">
      <div className="label mb-2 text-[10px]">Faixas (do Discogs)</div>
      <div className="grid gap-6 border border-line p-4 sm:grid-cols-2">
        {sides.map((s) => (
          <div key={s.side}>
            <div className="eyebrow mb-1.5 text-[10px]">{s.side ? `Lado ${s.side}` : 'Faixas'}</div>
            <ol className="space-y-1 text-sm">
              {s.tracks.map((t, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mono w-7 shrink-0 text-right text-[10px] leading-5 text-faint">{t.pos}</span>
                  <span className="min-w-0 flex-1 text-zinc-200">{t.title}</span>
                  {t.dur && <span className="mono shrink-0 text-[10px] leading-5 text-muted">{t.dur}</span>}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </div>
  )
}

function Pic({ src, name }: { src?: string; name: string }) {
  return src ? <img src={src} alt="" className="size-6 shrink-0 rounded-full object-cover" />
    : <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[10px] font-semibold text-muted">{name.slice(0, 1).toUpperCase()}</span>
}

/** Photo of an author or artist in the form pickers (initial for names not registered yet). */
function PersonPic({ kind, name }: { kind: 'authors' | 'artists'; name: string }) {
  const { data } = useQuery({ queryKey: [kind], queryFn: () => registry.people(kind), staleTime: 60_000 })
  return <Avatar path={data?.find((p) => p.name.toLowerCase() === name.toLowerCase())?.image} name={name} size={20} />
}

const BOOL_LABELS: Record<string, [string, string]> = { read: ['Quero ler', 'Lido'], owned: ['Não tenho mais', 'Tenho'] }

/** Segmented buttons (few fixed options). */
function Seg({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex border border-line">
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)} className={`min-h-10 flex-1 border-r border-line px-2 text-[13px] transition last:border-r-0 ${
          value === v ? 'bg-accent font-medium text-on-accent' : 'text-ink hover:bg-surface-2'}`}>{l}</button>
      ))}
    </div>
  )
}

function Input({ fl, value, onChange, pics, col }: { fl: Field; value: string | boolean; onChange: (v: string | boolean) => void; pics: Record<string, string>; col: string }) {
  const str = value as string
  const opts = fl.options ?? []
  if (fl.type === 'bool') {
    const [no, yes] = col === 'comic' && fl.key === 'read' ? ['Na pilha', 'Lido'] : BOOL_LABELS[fl.key] ?? ['Não', 'Sim']
    return <Seg options={[['0', no], ['1', yes]]} value={value === true ? '1' : '0'} onChange={(v) => onChange(v === '1')} />
  }
  if (fl.input === 'select' && fl.strict && opts.length > 0 && opts.length <= 5) {
    return <Seg options={opts.map((o) => [o, o] as [string, string])} value={str} onChange={(v) => onChange(v === str ? '' : v)} />
  }
  switch (fl.input) {
    case 'person': // registered authors/artists; a new name can be typed and is confirmed on save
      return <MultiSelect creatable options={opts} render={(o) => <PersonPic kind={fl.key === 'authors' ? 'authors' : 'artists'} name={o} />} value={str.split(';').map((x) => x.trim()).filter(Boolean)} onChange={(v) => onChange(v.join('; '))} />
    case 'box':
      return <Select options={opts} value={str} creatable onChange={onChange} placeholder="Nenhum · escolher ou criar um box" />
    case 'multiselect':
      return <MultiSelect options={opts} max={fl.max || undefined} value={str.split(';').map((x) => x.trim()).filter(Boolean)} onChange={(v) => onChange(v.join('; '))} />
    case 'select':
      return <Select options={opts} value={str} creatable={!fl.strict} onChange={onChange}
        render={fl.key === 'country' || fl.key === 'label_country' ? (o) => <span className="w-6 text-center text-lg leading-none">{flag(o) || '🏳️'}</span> : undefined} />
    case 'store':
    case 'label':
      return <Select options={str && !opts.includes(str) ? [...opts, str] : opts} value={str} onChange={onChange}
        render={(o) => <Pic src={pics[o]} name={o} />}
        placeholder={opts.length ? 'Selecionar…' : 'Cadastre primeiro na aba ao lado'} />
  }
  switch (fl.type) {
    case 'longtext':
      return <textarea className="input min-h-24 text-[13px]" value={str} onChange={(e) => onChange(e.target.value)}
        placeholder={fl.key === 'notes' ? (col === 'vinyl' ? 'Estado da capa, encarte, autógrafo, história da compra… (Markdown)' : 'Observações do exemplar… (Markdown)') : fl.key === 'specs' ? 'Uma especificação por linha — “Portas: 18 em 1”' : undefined} />
    case 'date':
      return <DateInput value={str} onChange={onChange} />
    case 'number':
      if (fl.key === 'price') return <CurrencyInput value={str} onChange={onChange} />
      return <input type="number" step="any" className="input" value={str} onChange={(e) => onChange(e.target.value)} />
    default:
      return <input id={`field-${fl.key}`} className="input" placeholder={fl.type === 'multi' ? 'separe com ;' : fl.type === 'url' ? 'https://…' : undefined} value={str} onChange={(e) => onChange(e.target.value)} />
  }
}

export function syncMessage(d?: SyncResult): string | undefined {
  if (!d) return undefined
  const parts: string[] = []
  if (d.collection === 'added') parts.push('adicionado à sua coleção no Discogs')
  if (d.collection === 'already') parts.push('já estava na sua coleção do Discogs')
  if (d.wishlist === 'removed') parts.push('removido da sua wishlist')
  if (d.error) parts.push(`aviso do Discogs: ${d.error}`)
  return parts.length ? parts.join(' · ') : undefined
}

export default function ItemDialog({ schema, id, discogsId, preset, onClose, onDeleted }: {
  schema: Collection; id?: string; discogsId?: number; onClose: (message?: string) => void
  /** initial values for a new item (e.g. the next volume of a series) */
  preset?: Record<string, string>
  /** where to go after deleting (item pages) */
  onDeleted?: string
}) {
  const nav = useNavigate()
  const reg = useRegistry(schema.key)
  const [again, setAgain] = useState(false)
  const qc = useQueryClient()
  const { confirm } = useDialogs()
  const { data: item } = useQuery({ queryKey: ['item', schema.key, id], queryFn: () => api.get(schema.key, id!), enabled: !!id })
  const hasLabel = schema.fields.some((f) => f.input === 'label')
  const { data: labels } = useQuery({ queryKey: ['labels'], queryFn: registry.labels, enabled: hasLabel })
  const hasStore = schema.fields.some((f) => f.input === 'store')
  // people registry (book authors / vinyl artists) behind the 'person' field, if this collection has one
  const personField = schema.fields.find((f) => f.input === 'person')
  const kind = personField && peopleKindOf(schema.key, personField.key)
  const { data: people } = useQuery({ queryKey: [kind], queryFn: () => registry.people(kind!), enabled: !!kind })
  const personNoun = kind === 'artists' ? ['artista', 'artistas', 'Artistas'] : ['autor', 'autores', 'Autores']
  const known = (name: string) => people?.find((p) => p.name.toLowerCase() === name.trim().toLowerCase())
  const names = (v: string | boolean) => (typeof v === 'string' ? v.split(';').map((x) => x.trim()).filter(Boolean) : [])

  // choosing a registered person as the first one fills the country with theirs
  const setField = (key: string, v: string | boolean) => setForm((f) => {
    const n = { ...f, [key]: v }
    if (key === 'box') n.box_position = '' // a position belongs to the previous box
    if (key === personField?.key && 'country' in n) {
      const first = names(v)[0], before = names(f[key])[0]
      const c = first && first !== before ? known(first)?.country : undefined
      if (c) n.country = c
    }
    return n
  })

  // on save, names that are not registered are offered to be added (then searched on the internet)
  const submit = async () => {
    setErr('')
    if (kind && personField) {
      const fresh = names(form[personField.key]).filter((n) => !known(n))
      if (fresh.length) {
        const country = typeof form.country === 'string' ? form.country.trim() : ''
        const list = fresh.map((n) => `“${n}”`).join(', ')
        const ok = await confirm({
          title: fresh.length === 1 ? `${personNoun[0].replace(/^./, (c) => c.toUpperCase())} não cadastrado` : `${personNoun[2]} não cadastrados`,
          message: `${list} ${fresh.length === 1 ? 'ainda não existe' : 'ainda não existem'} em ${personNoun[2]}. Cadastrar ${country ? `com o país “${country}”` : 'sem país'} e buscar ${fresh.length === 1 ? 'a foto' : 'as fotos'} na internet?`,
          confirmLabel: 'Cadastrar e salvar',
        })
        if (!ok) return // only registered names are accepted: back to the form
        try {
          for (const name of fresh) await registry.savePerson(kind, { name, country, lookup: true })
        } catch (e) {
          setErr((e as Error).message)
          return
        }
        qc.invalidateQueries({ queryKey: [kind] })
      }
    }
    save.mutate()
  }
  const { data: shops } = useQuery({ queryKey: ['stores'], queryFn: registry.stores, enabled: hasStore })
  const pics: Record<string, string> = {}
  for (const x of [...(shops ?? []), ...(labels ?? [])]) if (x.image) pics[x.name] = thumbOf(x.image)
  const [form, setForm] = useState<Form>(() => ({ ...toForm(schema), ...preset }))
  const [pending, setPending] = useState<File | null>(null)
  const [err, setErr] = useState('')
  const [loadingRelease, setLoadingRelease] = useState(!!discogsId)
  const [isbnMsg, setIsbnMsg] = useState<{ text: string; google?: string } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  // books: photos of spine and back cover chosen before the book exists, and the face shown in the preview
  const [sides, setSides] = useState<{ spine?: Blob; back?: Blob }>({})
  const [face, setFace] = useState<Face>('3d')
  const spineUrl = useBlobUrl(sides.spine)
  const backUrl = useBlobUrl(sides.back)
  const coverUrl = useBlobUrl(pending ?? undefined)

  useEffect(() => { if (item) setForm(toForm(schema, item)) }, [item, schema])
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const applyDiscogs = (d: Record<string, any>) => {
    setForm((f) => {
      const n = { ...f }
      for (const fl of schema.fields) {
        const v = d[fl.key]
        if (v === undefined || v === null) continue
        n[fl.key] = fl.type === 'bool' ? v === true : Array.isArray(v) ? v.join('; ') : String(v)
      }
      return n
    })
  }
  useEffect(() => {
    if (!discogsId) return
    discogs.release(discogsId).then((r) => applyDiscogs(r.data)).catch((e: Error) => setErr(e.message)).finally(() => setLoadingRelease(false))
  }, [discogsId]) // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    for (const k of ['items', 'stats', 'collections', 'overview', 'labels', 'schema', 'stores', 'authors', 'artists', 'boxes']) qc.invalidateQueries({ queryKey: [k] })
    if (id) qc.invalidateQueries({ queryKey: ['item', schema.key, id] })
  }
  const save = useMutation({
    mutationFn: async () => {
      const data: Record<string, unknown> = {}
      for (const fl of schema.fields) data[fl.key] = form[fl.key]
      const saved = id ? await api.update(schema.key, id, data) : await api.create(schema.key, data)
      if (!id && pending) await api.uploadImage(schema.key, saved.id, pending) // an uploaded file wins over the URL
      if (!id && sides.spine) await api.uploadSide(saved.id, 'spine', sides.spine)
      if (!id && sides.back) await api.uploadSide(saved.id, 'back', sides.back)
      return saved
    },
    onSuccess: (saved) => {
      refresh()
      const msg = syncMessage((saved as { discogs?: SyncResult }).discogs)
      if (again && !id) { setForm({ ...toForm(schema), ...preset }); setPending(null); setSides({}); setAgain(false); setErr(''); return }
      onClose(msg ?? (id ? undefined : `“${String(saved.data.title ?? '')}” cadastrado no arquivo.`))
    },
    onError: (e: Error) => setErr(e.message),
  })
  const del = useMutation({
    mutationFn: () => api.remove(schema.key, id!),
    onSuccess: () => { refresh(); onClose(); if (onDeleted) nav(onDeleted) },
    onError: (e: Error) => setErr(e.message),
  })
  const img = useMutation({
    mutationFn: async (op: { upload?: File; remove?: boolean }) => {
      if (op.upload) return api.uploadImage(schema.key, id!, op.upload)
      return api.removeImage(schema.key, id!)
    },
    onSuccess: refresh,
    onError: (e: Error) => setErr(e.message),
  })

  // "Buscar na internet": ISBN lookup first (fills only the empty fields; a cover found always replaces the
  // image, like the label camera button). Without a cover, opens Google Images for title + authors + publisher + "capa".
  const hasIsbn = schema.fields.some((f) => f.key === 'isbn')
  const isbnValue = typeof form.isbn === 'string' ? form.isbn.trim() : ''
  const str = (v: string | boolean | undefined) => (typeof v === 'string' ? v.trim() : '')
  const googleImages = (extra: Record<string, string> = {}) => {
    const pick = (k: string) => str(form[k]) || extra[k] || ''
    const publisher = /^editora do autor$/i.test(pick('publisher')) ? '' : pick('publisher') // generic value only adds noise
    const q = [pick('title'), pick('authors').replace(/;/g, ' '), publisher, 'capa'].filter(Boolean).join(' ')
    return `https://www.google.com/search?${new URLSearchParams({ udm: '2', q })}` // udm=2: image results
  }
  // the browser may block a tab opened after a wait: the message always carries the link too
  const openGoogle = (url: string) => { window.open(url, '_blank', 'noopener') }
  const hint = 'Escolha uma imagem, copie o endereço dela e cole no campo Capa (ou baixe e use “Atualizar foto”).'
  const lookup = useMutation({
    mutationFn: async () => {
      const { provider, book } = await books.isbn(isbnValue, typeof form.country === 'string' ? form.country : '')
      const cached = id && book.cover_url ? await api.cacheImage(schema.key, id, book.cover_url).then(() => true) : false
      return { provider, book, cached }
    },
    onSuccess: ({ provider, book, cached }) => {
      const found: Record<string, string> = {}
      const split = 'subtitle' in form
      const title = split ? book.title : [book.title, book.subtitle].filter(Boolean).join(' - ')
      if (title) found.title = title
      if (split && book.subtitle) found.subtitle = book.subtitle
      if (book.authors?.length) found.authors = book.authors.join('; ')
      if (book.publisher) found.publisher = book.publisher
      if (book.year) found.year = String(book.year)
      if (book.pages) found.pages = String(book.pages)
      const empty = Object.keys(found).filter((k) => form[k] === '')
      const filled = empty.map((k) => schema.fields.find((x) => x.key === k)?.label ?? k)
      setForm((f) => {
        const n = { ...f }
        for (const k of empty) if (n[k] === '') n[k] = found[k]
        if (book.cover_url) n.image_url = book.cover_url
        return n
      })
      if (cached) refresh()
      const parts = [`Encontrado no ${provider}.`]
      parts.push(filled.length ? `Preenchido: ${filled.join(', ')}.` : 'Nenhum campo vazio para preencher.')
      const via = book.cover_source ? ` (via ${book.cover_source})` : ''
      if (book.cover_url) {
        parts.push(id ? `Capa atualizada${via}.` : `Capa encontrada${via}, salva ao gravar.`)
        setIsbnMsg({ text: parts.join(' ') })
        return
      }
      const url = googleImages(found) // use what the ISBN just revealed for a better query
      parts.push(`Sem capa pelo ISBN: abri o Google Imagens. ${hint}`)
      setIsbnMsg({ text: parts.join(' '), google: url })
      openGoogle(url)
    },
    onError: (e: Error) => {
      const url = googleImages()
      setIsbnMsg({ text: `${e.message}. Abri o Google Imagens. ${hint}`, google: url })
      openGoogle(url)
    },
  })

  const onFile = (f?: File) => {
    if (!f) return
    if (id) img.mutate({ upload: f })
    else setPending(f)
  }
  const side = async (which: 'spine' | 'back', blob?: Blob) => {
    if (!id) return setSides((s) => ({ ...s, [which]: blob }))
    await (blob ? api.uploadSide(id, which, blob) : api.removeSide(id, which))
    refresh()
  }
  // three photos dropped together: the narrow one is the spine, then cover and back
  const dropped = async (files: FileList) => {
    let hasCover = false
    for (const f of [...files].filter((x) => x.type.startsWith('image/'))) {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' })
      if (bmp.width / bmp.height < 0.35) await side('spine', f)
      else if (!hasCover) { hasCover = true; onFile(f) } else await side('back', f)
      bmp.close()
    }
  }
  const remoteUrl = typeof form.image_url === 'string' ? form.image_url : ''
  const preview: Item | undefined = item?.image ? item
    : pending ? ({ image: { url: URL.createObjectURL(pending), thumb: URL.createObjectURL(pending), cached: false } } as Item)
    : remoteUrl ? ({ image: { url: remoteUrl, thumb: remoteUrl, cached: false } } as Item) : undefined

  // business rules shown live (the server enforces them)
  const isVinyl = schema.key === 'vinyl'
  const labelName = typeof form.label === 'string' ? form.label : ''
  const labelCountry = labels?.find((l) => l.name.toLowerCase() === labelName.toLowerCase())?.country || (typeof form.label_country === 'string' ? form.label_country : '')
  const ry = Number(form.release_year), py = Number(form.pressing_year)
  const first = form.release_year && form.pressing_year ? ry === py : undefined

  const m = meta[schema.key]
  const isComic = schema.key === 'comic'
  const isBook = schema.key === 'book'
  const bookPreview: Item = {
    id: 'preview', collection: 'book', created_at: '',
    data: { ...form, authors: names(form.authors), pages: Number(form.pages) || 0 },
    image: pending ? { url: coverUrl, thumb: coverUrl, cached: false } : preview?.image ?? null,
    spine: sides.spine ? spineUrl : item?.spine, back: sides.back ? backUrl : item?.back,
  }
  const visible = schema.fields.filter((fl) => !fl.hidden)
  const groups = groupFields(schema.key, visible)
  const nextNo = (reg.size || 0) + 1
  const decade = form.release_year ? `${String(form.release_year).slice(0, 3)}0` : ''
  const auto: string[] = isVinyl ? [
    `1ª prensagem: ${first === undefined ? '—' : first ? 'sim' : 'não'}`,
    `País do selo: ${labelCountry || '—'}`,
    `Edição: ${labelCountry ? (labelCountry.toLowerCase() === 'brasil' ? 'nacional' : 'importado') : '—'}`,
    decade ? `Década: ${decade}` : '',
    !form.purchase_date ? 'A caminho (sem data)' : '',
    form.price === '0' ? 'Presente (valor 0)' : '',
  ].filter(Boolean) : isComic ? [parseComicTitle(form.title)].filter(Boolean)
    : isBook ? [`Espessura da lombada: ${form.pages ? `${form.pages} páginas` : '—'}`, 'Contracapa: opcional'] : []

  return createPortal(
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal data-collection={schema.key} className="rise relative mx-auto my-8 w-full max-w-[1100px] border border-line bg-surface text-ink shadow-[0_40px_80px_-20px_rgba(0,0,0,.9)]">
        {/* header */}
        <div className="flex items-start justify-between gap-6 border-b border-line px-6 pb-5 pt-6 md:px-8">
          <div className="flex min-w-0 items-center gap-[18px]">
          <span className="hidden sm:inline-flex"><IconFrame col={schema.key} box={60} icon={34} /></span>
          <div className="min-w-0">
            <div className="eyebrow">{schema.label} · {id ? 'Editar registro' : isComic ? 'Nova edição' : 'Novo registro'}</div>
            <h2 className={`mt-2 truncate ${isComic ? 'anton text-[42px] uppercase leading-none' : 'serif text-[40px] leading-none'}`}>
              {id ? (item?.data.title ?? '…') : m?.newLabel ?? `Novo ${schema.singular.toLowerCase()}`}</h2>
          </div>
          </div>
          <div className="flex shrink-0 items-start gap-4">
            <div className="hidden text-right sm:block">
              <div className="label text-[9px]">Registro</div>
              <div className="mono mt-1 text-[20px]">{schema.key === 'electronic' ? `E-${String(id ? reg.get(id) ?? 0 : nextNo).padStart(3, '0')}` : `Nº ${id ? reg.get(id) ?? '—' : nextNo}`}</div>
            </div>
            <button aria-label="Fechar" className="grid size-11 place-items-center border border-line text-muted transition hover:border-ink hover:text-ink" onClick={() => onClose()}><X size={16} /></button>
          </div>
        </div>

        {!id && isVinyl && !discogsId && <DiscogsLookup onPick={applyDiscogs} />}
        {loadingRelease && <p className="mono flex items-center gap-2 border-b border-line px-8 py-4 text-[12px] text-muted"><Loader2 size={14} className="animate-spin" /> Carregando dados do Discogs…</p>}

        <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <div className="grid md:grid-cols-[300px_minmax(0,1fr)]">
            {/* cover column */}
            <div className="border-b border-line p-6 md:border-b-0 md:border-r md:p-8"
              onDragOver={isBook ? (e) => e.preventDefault() : undefined}
              onDrop={isBook ? (e) => { e.preventDefault(); void dropped(e.dataTransfer.files).catch((x: Error) => setErr(x.message)) } : undefined}>
              {isBook ? (
                <>
                  <div className="label mb-2 text-[9px]">Prévia ao vivo</div>
                  <div className="bg-surface-2 py-4"><Book3D item={bookPreview} height={250} face={face} drag /></div>
                  <div className="seg mt-3 w-full">
                    {([['3d', '3D'], ['front', 'Capa'], ['spine', 'Lombada'], ['back', 'Contracapa']] as [Face, string][]).map(([f, l]) => <button key={f} type="button" className="flex-1 justify-center !px-1" data-on={face === f} onClick={() => setFace(f)}>{l}</button>)}
                  </div>
                  <div className="label mb-1 mt-6 text-[10px]">Imagens do livro</div>
                  <PhotoRow label="Capa" empty="gerada pelo CALM" url={bookPreview.image?.url} busy={img.isPending} onPick={(b) => onFile(new File([b], 'capa.jpg', { type: b.type }))}
                    onRemove={pending ? () => setPending(null) : item?.image?.cached ? () => img.mutate({ remove: true }) : undefined} />
                  <PhotoRow label="Lombada" empty="desenhada pelo CALM" url={bookPreview.spine} onPick={(b) => side('spine', b)}
                    onRemove={() => void side('spine').catch((x: Error) => setErr(x.message))} />
                  <PhotoRow label="Contracapa · opcional" url={bookPreview.back} onPick={(b) => side('back', b)}
                    onRemove={() => void side('back').catch((x: Error) => setErr(x.message))} />
                  <p className="meta mt-3 leading-relaxed">Envie cada foto no seu espaço ou solte as três juntas aqui: o CALM separa a lombada pela proporção. O que faltar é gerado com a cor da prateleira.</p>
                  <button type="button" className="btn mt-3 w-full" onClick={() => document.getElementById('field-image_url')?.focus()}>Colar URL da capa</button>
                </>
              ) : preview ? <div className="relative"><Cover item={preview} schema={schema} className={isComic || schema.key === 'book' ? 'w-full' : 'aspect-square w-full'} />
                  {isVinyl && !form.purchase_date && <span className="mono absolute left-2 top-2 bg-accent px-1.5 py-0.5 text-[9px] uppercase tracking-[.1em] text-on-accent">◷ A caminho</span>}
                  {(remoteUrl && !pending && !item?.image?.cached) && <span className="mono absolute bottom-2 left-2 bg-black/75 px-1.5 py-0.5 text-[9px] text-white">{typeof form.image_source === 'string' && form.image_source ? `capa do ${form.image_source}` : 'link remoto'}</span>}
                </div>
                : (isComic || schema.key === 'book')
                  ? <Cover item={{ id: 'new', collection: schema.key, data: { ...form }, image: null, created_at: '' } as Item} schema={schema} className="w-full" />
                  : <div className="hatch grid aspect-square place-items-center border border-dashed border-line"><span className="meta">sem imagem</span></div>}
              <input ref={file} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
              {!isBook && <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" className="btn" onClick={() => file.current?.click()} disabled={img.isPending}>
                  {img.isPending ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} {pending ? pending.name.slice(0, 10) + '…' : 'Enviar foto'}
                </button>
                <button type="button" className="btn" onClick={() => document.getElementById('field-image_url')?.focus()}>Colar URL</button>
              </div>}
              {!isBook && item?.image?.cached && <button type="button" className="btn btn-danger mt-2 w-full" onClick={() => img.mutate({ remove: true })}><Trash2 size={14} /> Remover imagem</button>}
              {hasIsbn && (
                <button type="button" className="btn mt-2 w-full" disabled={(!isbnValue && !str(form.title)) || lookup.isPending}
                  onClick={() => {
                    setIsbnMsg(null)
                    if (isbnValue) { lookup.mutate(); return }
                    const url = googleImages() // no ISBN: straight to Google Images (still inside the click, never blocked)
                    setIsbnMsg({ text: `Sem ISBN: abri o Google Imagens. ${hint}`, google: url })
                    openGoogle(url)
                  }}
                  title="Com ISBN: busca dados e capa (Brasil: BrasilAPI · outros países: Open Library). Sem capa ou sem ISBN: abre o Google Imagens com título, autores e editora">
                  {lookup.isPending ? <Loader2 size={14} className="animate-spin" /> : <BookSearch size={14} />} Buscar pelo ISBN
                </button>
              )}
              {isbnMsg && (
                <p className="mt-3 text-[11px] text-muted">{isbnMsg.text}{' '}
                  {isbnMsg.google && <a className="inline-flex items-center gap-1 text-accent hover:underline" href={isbnMsg.google} target="_blank" rel="noreferrer">abrir no Google Imagens <ExternalLink size={10} /></a>}
                </p>
              )}
              {(pending || item?.image?.cached) && remoteUrl && <p className="meta mt-3">A imagem enviada tem prioridade; o link fica como reserva.</p>}
              {isVinyl && preview && (
                <div className="mt-8">
                  <div className="label mb-2 text-[9px]">Como vai aparecer na galeria</div>
                  <div className="flex gap-3 border border-line p-3">
                    <Cover item={preview} schema={schema} className="size-16 shrink-0" />
                    <div className="min-w-0">
                      <div className="serif line-clamp-2 text-[18px] leading-tight">{String(form.title || 'Sem título')}</div>
                      <div className="truncate text-[11px] text-muted"><WhoList kind="artists" names={String(form.artists ?? '').split(';').map((x) => x.trim()).filter(Boolean)} size={16} /></div>
                      <div className="meta"><Dots parts={[form.release_year as string, form.label && <Who kind="labels" name={String(form.label)} size={14} />]} /></div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* fields */}
            <div className="space-y-9 p-6 md:p-8">
              {groups.map((g, gi) => (
                <fieldset key={g.title} className="min-w-0">
                  <legend className="mb-5 flex w-full items-center gap-3">
                    <span className="mono text-[11px] text-accent">{String(gi + 1).padStart(2, '0')}</span>
                    <span className={isComic ? 'cond text-[22px] font-extrabold uppercase leading-none' : 'serif text-[24px] leading-none'}>{g.title}</span>
                    <span className="h-px flex-1 bg-line" />
                  </legend>
                  <div className="grid gap-x-6 gap-y-5 sm:grid-cols-6">
                    {g.fields.filter((fl) => fl.key !== 'box_position' || !!form.box).map((fl) => {
                      // dropdowns hold buttons: inside a <label>, clicking the field name would trigger the first one
                      const Wrap = fl.input || fl.type === 'bool' ? 'div' : 'label'
                      return (
                        <Wrap key={fl.key} className={span(fl)}>
                          <span className="label mb-1.5 block text-[10px]">{isBook && fl.key === 'read' ? 'Estado' : fl.label}</span>
                          {isBook && fl.key === 'read'
                            ? <Seg options={STATUSES} value={form.read ? 'read' : form.reading ? 'reading' : 'want'}
                                onChange={(v) => setForm((f) => ({ ...f, read: (v as Status) === 'read', reading: v === 'reading' }))} />
                            : <Input fl={fl} pics={pics} value={form[fl.key]} onChange={(v) => setField(fl.key, v)} col={schema.key} />}
                        </Wrap>
                      )
                    })}
                    {isVinyl && g.fields.some((f) => f.key === 'notes') && typeof form.tracklist === 'string' && <Tracklist text={form.tracklist} />}
                  </div>
                </fieldset>
              ))}
              {err && <p className="border border-[#e8907f]/40 px-4 py-3 text-[13px] text-[#e8907f]">{err}</p>}
            </div>
          </div>

          {/* footer */}
          <div className="flex flex-wrap items-center gap-4 border-t border-line px-6 py-5 md:px-8">
            {auto.length > 0 && <div className="mono flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted"><span className="text-faint">AUTOMÁTICO</span>{auto.map((a) => <span key={a}>{a}</span>)}</div>}
            {id && (
              <button type="button" className="btn btn-danger" onClick={async () => (await confirm({ title: 'Excluir item?', message: `“${item?.data.title ?? 'Este item'}” será excluído do CALM. Não dá para desfazer.`, confirmLabel: 'Excluir', danger: true })) && del.mutate()}>
                <Trash2 size={14} /> Excluir</button>
            )}
            <div className="ml-auto flex flex-wrap gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => onClose()}>Cancelar</button>
              {!id && <button type="submit" className="btn btn-outline" disabled={save.isPending} onClick={() => setAgain(true)}>Salvar e adicionar outro</button>}
              <button type="submit" className="btn btn-accent px-6" disabled={save.isPending} onClick={() => setAgain(false)}>
                {save.isPending && <Loader2 size={14} className="animate-spin" />} {id ? 'Salvar alterações' : `Salvar ${noun(schema.key, 1)}`}</button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

const GROUPS: Record<string, [string, string[]][]> = {
  vinyl: [['Identificação', ['title', 'artists', 'country']], ['Edição', ['format', 'label', 'release_year', 'pressing_year', 'genres']], ['Aquisição', ['store', 'price', 'purchase_date']], ['Notas', ['notes', 'image_url']]],
  book: [['Obra', ['title', 'subtitle', 'authors', 'country', 'types', 'tags', 'box', 'box_position']], ['Edição', ['publisher', 'isbn', 'year', 'pages', 'format']], ['Leitura', ['read', 'purchase_date', 'notes', 'image_url']]],
  comic: [['Edição', ['title', 'authors', 'publisher', 'universe', 'country', 'tags', 'year', 'pages']], ['Exemplar', ['read', 'purchase_date']], ['Notas', ['notes', 'image_url']]],
  electronic: [['Identificação', ['title', 'brand', 'type', 'category', 'serial']], ['Aquisição', ['store', 'price', 'purchase_date', 'warranty_until', 'owned', 'status']], ['Técnico', ['specs', 'reference_link', 'image_url']], ['Notas', ['notes']]],
}

function groupFields(col: string, fields: Field[]): { title: string; fields: Field[] }[] {
  const spec = GROUPS[col]
  if (!spec) return [{ title: 'Dados', fields }]
  const used = new Set<string>()
  const out = spec.map(([title, keys]) => ({ title, fields: keys.map((k) => fields.find((f) => f.key === k)).filter((f): f is Field => !!f && !used.has(f.key) && !!used.add(f.key)) }))
  const rest = fields.filter((f) => !used.has(f.key))
  if (rest.length) out[Math.max(0, out.length - 2)].fields.push(...rest)
  return out.filter((g) => g.fields.length)
}

const span = (fl: Field) =>
  fl.type === 'longtext' || fl.type === 'url' || fl.key === 'title' || fl.key === 'subtitle' ? 'sm:col-span-6'
    : fl.key === 'box' || fl.key === 'box_position' || fl.key === 'read' ? 'sm:col-span-3'
    : fl.input === 'multiselect' || fl.input === 'person' || fl.type === 'multi' ? 'sm:col-span-3'
    : fl.type === 'bool' ? 'sm:col-span-3'
    : fl.input === 'select' && (fl.options?.length ?? 0) > 0 && (fl.options?.length ?? 0) <= 5 && fl.strict ? 'sm:col-span-3'
    : 'sm:col-span-2'

function parseComicTitle(t: unknown): string {
  if (typeof t !== 'string' || !t.trim()) return ''
  const r = parseComic(t)
  return r.volume != null ? `Série: ${r.series} · Vol. ${r.volume}` : ''
}
