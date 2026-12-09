import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react'
import { api, registry, type ImportResult, type ListsImportResult } from '../lib/api'

export default function Transfer() {
  const qc = useQueryClient()
  const { data: cols } = useQuery({ queryKey: ['collections'], queryFn: api.collections })
  const [col, setCol] = useState('vinyl')
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const run = useMutation({
    mutationFn: (dry: boolean) => api.importFile(col, file!, dry),
    onSuccess: (r) => {
      setResult(r); setError('')
      if (!r.dry_run) qc.invalidateQueries()
    },
    onError: (e: Error) => { setError(e.message); setResult(null) },
  })

  const label = cols?.find((c) => c.key === col)?.label ?? ''
  return (
    <div id="transfer" className="scroll-mt-8">
      <div className="flex flex-wrap gap-2">
        {cols?.map((c) => (
          <button key={c.key} onClick={() => { setCol(c.key); setResult(null) }} className="chip" data-on={col === c.key}>{c.label}</button>
        ))}
      </div>

      <input ref={input} type="file" accept=".xlsx,.csv,.json" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null) }} />
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) { setFile(f); setResult(null) } }}
        className="mt-5 block w-full border border-dashed border-line px-6 py-10 text-center transition hover:border-muted">
        <div className="serif text-[28px] leading-none">{file ? file.name : 'Solte uma planilha aqui'}</div>
        <p className="mx-auto mt-3 max-w-[520px] text-[12px] text-muted">
          .xlsx, .csv ou .json. O cabeçalho é detectado sozinho, inclusive as colunas repetidas do Google Sheets.
          Itens com mesmo título e {col === 'vinyl' ? 'artista' : col === 'electronic' ? 'marca' : 'autor'} são ignorados.
        </p>
      </button>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className="btn" disabled={!file || run.isPending} onClick={() => run.mutate(true)}>
          {run.isPending && run.variables === true && <Loader2 size={14} className="animate-spin" />} Pré-visualizar
        </button>
        <button className="btn btn-accent" disabled={!file || run.isPending || !result?.dry_run || result.created === 0} onClick={() => run.mutate(false)}>
          {run.isPending && run.variables === false && <Loader2 size={14} className="animate-spin" />} Importar {result?.dry_run ? result.created : ''}
        </button>
      </div>
      {error && <p className="mt-4 flex items-center gap-2 text-[13px] text-[#e8907f]"><AlertTriangle size={14} /> {error}</p>}
      {result && (
        <div className="mt-5 space-y-3 border border-line p-4 text-[13px]">
          <p className="flex items-center gap-2">
            <CheckCircle2 size={14} className="text-accent" />
            {result.dry_run ? 'Pré-visualização' : 'Importado'}: {result.created} {result.dry_run ? 'serão criados' : 'criados'} de {result.total} linhas
            {result.sheet && <span className="text-muted"> (aba “{result.sheet}”)</span>}
            {result.duplicates > 0 && <span className="text-muted"> · {result.duplicates} duplicados ignorados</span>}
          </p>
          <p className="meta">Colunas reconhecidas: {result.mapped_columns.join(', ')}</p>
          {result.errors.length > 0 && (
            <ul className="border border-[#e8907f]/40 p-3 text-[#e8907f]">
              {result.errors.slice(0, 10).map((e) => <li key={e.line}>Linha {e.line} {e.title && `“${e.title}”`}: {e.error}</li>)}
              {result.errors.length > 10 && <li>… e mais {result.errors.length - 10}</li>}
            </ul>
          )}
          {result.preview.length > 0 && (
            <pre className="mono max-h-64 overflow-auto border border-line bg-bg p-3 text-[11px] text-muted">{JSON.stringify(result.preview.slice(0, 3), null, 2)}</pre>
          )}
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <span className="label mr-2 text-[10px]">Exportar {label.toLowerCase()}</span>
        {['xlsx', 'csv', 'json'].map((f) => <a key={f} className="btn mono text-[11px]" href={api.exportUrl(col, f)} download>{f.toUpperCase()}</a>)}
      </div>
    </div>
  )
}

/** Pick lists + registries (genres, tags, countries, publishers, stores, labels, people) as one JSON file. */
export function ListsTransfer() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<ListsImportResult | null>(null)
  const [error, setError] = useState('')
  const run = useMutation({
    mutationFn: async (f: File) => registry.importLists(await f.text()),
    onSuccess: (r) => { setResult(r); setError(''); qc.invalidateQueries() },
    onError: (e: Error) => { setError(e.message); setResult(null) },
  })
  const rows: [string, keyof Omit<ListsImportResult, 'warnings'>][] = [
    ['Valores de listas', 'options'], ['Lojas', 'stores'], ['Selos', 'labels'], ['Autores', 'authors'], ['Artistas', 'artists'],
  ]
  return (
    <div className="mt-10 border-t border-line pt-6">
      <span className="label text-[10px]">Listas e cadastros</span>
      <p className="mt-2 max-w-[560px] text-[12px] text-muted">
        Gêneros, tags, países, editoras, formatos, lojas, selos, autores e artistas num único JSON.
        A importação só adiciona o que ainda não existe (pode repetir sem duplicar).
      </p>
      <input ref={input} type="file" accept=".json,application/json" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) run.mutate(f); e.target.value = '' }} />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className="btn" disabled={run.isPending} onClick={() => input.current?.click()}>
          {run.isPending && <Loader2 size={14} className="animate-spin" />} Importar listas (JSON)
        </button>
        <a className="btn mono text-[11px]" href={registry.exportListsUrl} download="calm-lists.json">Exportar listas</a>
      </div>
      {error && <p className="mt-4 flex items-center gap-2 text-[13px] text-[#e8907f]"><AlertTriangle size={14} /> {error}</p>}
      {result && (
        <ul className="mt-4 space-y-1 border border-line p-4 text-[13px]">
          {rows.map(([label, k]) => <li key={k}>{label}: {result[k].added} adicionados · <span className="text-muted">{result[k].skipped} já existiam</span></li>)}
          {result.warnings.map((w) => <li key={w} className="text-[#e8907f]">{w}</li>)}
        </ul>
      )}
    </div>
  )
}
