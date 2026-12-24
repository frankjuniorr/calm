import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BrandMark, ColIcon } from '../components/brand'
import { SectionHead } from '../components/ui'
import { api } from '../lib/api'
import { num } from '../lib/data'
import { meta, noun } from '../lib/meta'

const ROOMS = [
  { key: 'vinyl', room: 'I', name: 'Discos de Vinil', color: 'var(--spot-vinyl)', text: 'A sala dos caixotes. Luz ocre de abajur, capas folheadas uma a uma, como numa loja de discos usados depois que a porta fecha. É também o tom do saguão, por onde se entra no arquivo.' },
  { key: 'book', room: 'II', name: 'Livros', color: 'var(--spot-book)', text: 'Uma biblioteca de madeira escura e lombadas cor de oliva. Aqui o livro é objeto: tem capa, lombada e espessura, e os boxes ocupam a prateleira como na estante de casa.' },
  { key: 'comic', room: 'III', name: 'Quadrinhos', color: 'var(--spot-comic)', text: 'Uma banca de revistas fechada para o público. Papel jornal, retícula de impressão, cores levemente fora de registro e o vermelho das capas baratas. As séries mostram o que falta na coleção.' },
  { key: 'electronic', room: 'IV', name: 'Eletrônicos', color: 'var(--spot-electronic)', text: 'O almoxarifado técnico. Luz fria, aço azulado, etiquetas de patrimônio, garantias e manutenções anotadas. É a parte do arquivo que lembra um inventário industrial.' },
]
const PRINCIPLES = [
  ['Devagar', 'Sem feed, sem notificação, sem ranking. O CALM não pede atenção: espera você voltar a ele, como uma estante espera.'],
  ['Registro', 'Cada item ganha um número, uma ficha e um lugar. O sistema trata a coleção como um arquivo trata um acervo: com cuidado e método.'],
  ['O objeto primeiro', 'A interface fica no escuro para que capas, lombadas e fotos sejam a única coisa acesa na sala. Os números contam a história, mas quem aparece é o objeto.'],
  ['Papel impresso', 'Seções numeradas como o sumário de uma revista, fios finos no lugar de caixas, metadados em máquina de escrever. Tudo lembra algo que foi impresso, não algo que foi renderizado.'],
]
const TYPE = [
  ['Cormorant Garamond', 'serif text-[clamp(30px,4vw,40px)]', 'Títulos', 'A voz de livro. Nomes de coleções, títulos de obras, cabeçalhos de seção.'],
  ['DM Sans', 'text-[32px] font-medium', 'Interface', 'Discreta, para não competir com o acervo. Botões, textos e formulários.'],
  ['IBM Plex Mono', 'mono text-[26px]', 'Metadados', 'A máquina de escrever do arquivista. Números de registro, datas, selos, contagens.'],
  ['Anton · Barlow Condensed', 'anton text-[30px] uppercase', 'Só nos Quadrinhos', 'O grito da capa pulp, reservado à sala III.'],
]

export default function About() {
  const { data: cols } = useQuery({ queryKey: ['collections'], queryFn: api.collections })
  const { data: ver } = useQuery({ queryKey: ['version'], queryFn: api.version })
  const version = !ver ? '…' : /^\d/.test(ver.version) ? `v${ver.version}` : ver.version
  const count = (k: string) => cols?.find((c) => c.key === k)?.count ?? 0
  const sheet: [string, React.ReactNode][] = [
    ['Nome', 'CALM · Collection Archive & Library Manager'],
    ['Versão', <span key="v" className="mono text-accent">{version}</span>],
    ['Acervo', `${num(count('vinyl'))} ${noun('vinyl', count('vinyl'))} · ${num(count('book'))} ${noun('book', count('book'))} · ${num(count('comic'))} quadrinhos · ${num(count('electronic'))} eletrônicos`],
    ['Endereço', 'Self-hosted, no homelab'],
    ['Usuários', 'Um. O arquivo é particular.'],
    ['Substitui', 'Planilhas do Google Sheets e um banco no Notion'],
    ['Integrações', 'Discogs · Open Library · BrasilAPI · Wikidata · Apify · Spotify'],
  ]
  return (
    <div className="rise">
      <div className="label text-[11px]"><Link to="/settings" className="text-muted hover:text-ink">Configurações</Link> <span aria-hidden>/</span> Sobre</div>

      <section className="mt-7 grid items-start gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="lg:col-span-5">
          <div className="flex flex-col items-center gap-7 border border-line bg-surface px-6 pb-12 pt-16 text-center">
            <BrandMark size={200} />
            <div className="flex flex-col items-center gap-3">
              <span className="serif -mr-[.16em] text-[clamp(52px,8vw,76px)] font-semibold leading-[.9] tracking-[.16em]">CALM</span>
              <span className="mono text-[12px] uppercase tracking-[.1em] text-ink/80">
                <b className="font-normal text-accent">C</b>ollection <b className="font-normal text-accent">A</b>rchive &amp; <b className="font-normal text-accent">L</b>ibrary <b className="font-normal text-accent">M</b>anager
              </span>
            </div>
            <span className="mono inline-flex min-h-7 items-center gap-2 border border-accent px-3 text-[12px] tracking-[.08em] text-accent"><span className="size-1.5 rounded-full bg-accent" />{version}</span>
            <div className="w-16 border-t border-line" />
            <div className="meta leading-[1.8]">Arquivo particular · aberto desde 2026<br />Quatro salas · um usuário</div>
          </div>
          <div className="mt-px grid grid-cols-4">
            {ROOMS.map((r) => <span key={r.key} className="h-1.5" style={{ background: r.color }} />)}
          </div>
        </div>
        <div className="pt-2 lg:col-span-7">
          <div className="eyebrow">00 · Sobre o CALM</div>
          <h1 className="serif mb-8 mt-4 text-[clamp(38px,6vw,64px)] font-normal leading-[1.02]">Um arquivo particular que abre <em className="text-accent">depois do expediente</em>.</h1>
          <div className="space-y-[18px] text-[17px] leading-[1.7] text-zinc-300">
            <p>O CALM nasceu para aposentar algumas planilhas e um banco de dados no Notion. No caminho virou outra coisa: um lugar para guardar com calma aquilo que foi juntado devagar, ao longo de anos, em lojas, sebos, bancas e presentes.</p>
            <p>O universo do CALM é um <strong className="font-medium text-ink">arquivo noturno</strong>. Imagine um prédio antigo, de luz baixa, onde cada coleção ocupa uma sala própria com o seu clima. Os discos ficam entre caixotes, sob uma luz ocre de abajur. Os livros moram numa biblioteca de madeira escura. Os quadrinhos dormem numa banca de revistas fechada. Os eletrônicos ficam num almoxarifado de aço, com etiquetas de patrimônio.</p>
            <p>Ninguém tem pressa aqui. Cada objeto recebe um número de registro, uma ficha e um lugar na prateleira, como num arquivo de verdade. E as luzes ficam baixas de propósito: na sala, o que brilha são as capas.</p>
          </div>
          <p className="serif mt-7 border-t border-line pt-5 text-[26px] italic leading-[1.3]">“Colecionar é arquivar a própria memória em objetos.”<span className="meta mt-2.5 block not-italic tracking-[.08em]">O LEMA DO ARQUIVO</span></p>
        </div>
      </section>

      <SectionHead n="01" title="As quatro salas" aside="cada coleção, um tema próprio" className="mt-24" />
      <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
        {ROOMS.map((r) => (
          <Link key={r.key} to={`/c/${r.key}`} className="flex flex-col gap-4 border-t-2 pt-6" style={{ borderColor: r.color }}>
            <div className="flex items-center justify-between gap-3">
              <span className="grid size-14 place-items-center border border-line" style={{ color: r.color }}><ColIcon col={r.key} size={28} /></span>
              <span className="label text-[11px]">Sala {r.room}</span>
            </div>
            <div>
              <h3 className="serif text-[32px] font-medium leading-[1.05]">{r.name}</h3>
              <div className="mono mt-1.5 text-[12px]" style={{ color: r.color }}>{meta[r.key].theme}</div>
            </div>
            <p className="leading-[1.6] text-muted">{r.text}</p>
            <div className="meta mt-auto border-t border-line pt-2">{num(count(r.key))} {r.key === 'comic' ? 'quadrinhos' : noun(r.key, count(r.key))} →</div>
          </Link>
        ))}
      </div>

      <SectionHead n="02" title="O que rege o arquivo" aside="quatro princípios" className="mt-24" />
      <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
        {PRINCIPLES.map(([t, d], i) => (
          <div key={t}>
            <div className="mono text-[11px] text-accent">{String(i + 1).padStart(2, '0')}</div>
            <h3 className="serif mt-2 text-[28px] font-medium italic leading-[1.1]">{t}</h3>
            <p className="mt-2.5 leading-[1.6] text-muted">{d}</p>
          </div>
        ))}
      </div>

      <div className="mt-24 grid gap-14 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <SectionHead n="03" title="A tipografia" aside="papel impresso" />
          {TYPE.map(([name, cls, use, text]) => (
            <div key={name} className="grid items-baseline gap-x-6 gap-y-2 border-b border-line py-5 sm:grid-cols-[5fr_7fr]">
              <div className={`min-w-0 leading-[1.1] ${cls}`}>{name}</div>
              <div><div className="label text-[11px]">{use}</div><div className="mt-1 text-[14px] text-muted">{text}</div></div>
            </div>
          ))}
        </div>
        <div className="min-w-0 lg:col-span-5">
          <SectionHead n="04" title="Ficha técnica" aside="registro nº 000" />
          <dl>
            {sheet.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)] gap-4 border-b border-line py-[11px] sm:grid-cols-[140px_minmax(0,1fr)]">
                <dt className="label text-[11px]">{k}</dt>
                <dd className="m-0 text-[14px]">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-10 flex items-center gap-4">
            <BrandMark size={40} />
            <p className="serif text-[20px] italic leading-[1.35] text-muted">Feito à mão, para uma coleção só, num servidor de casa.</p>
          </div>
        </div>
      </div>
    </div>
  )
}
