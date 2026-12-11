
export interface Tab { key: string; label: string }

export interface Meta {
  accent: string
  /** editorial kicker shown above the collection title */
  eyebrow: string
  theme: string
  tagline: string
  noun: [string, string]
  /** "Novo disco", "Nova edição"… */
  newLabel: string
  /** default landing tab */
  home: string
  tabs: Tab[]
}

export const meta: Record<string, Meta> = {
  vinyl: {
    accent: '#C18A4B', eyebrow: 'Record store / Music archive', theme: 'Midnight Archive',
    tagline: 'Galeria de capas, caixotes para garimpar e um catálogo técnico com selo, prensagem e procedência.',
    noun: ['disco', 'discos'], newLabel: 'Novo disco', home: 'home',
    tabs: [
      { key: 'home', label: 'Início' }, { key: 'dashboard', label: 'Dashboard' }, { key: 'gallery', label: 'Galeria' },
      { key: 'crate', label: 'Caixotes' }, { key: 'catalog', label: 'Catálogo' }, { key: 'wishlist', label: 'Lista de desejos' },
      { key: 'stores', label: 'Lojas' }, { key: 'labels', label: 'Selos' }, { key: 'artists', label: 'Artistas' }, { key: 'genres', label: 'Gêneros' }, { key: 'lists', label: 'Outras listas' },
    ],
  },
  book: {
    accent: '#A3AE86', eyebrow: 'Private library', theme: 'Midnight Library',
    tagline: 'A estante por lombadas, agrupada por autor, gênero ou tag, com o estado de leitura de cada volume.',
    noun: ['livro', 'livros'], newLabel: 'Novo livro', home: 'shelf',
    tabs: [
      { key: 'shelf', label: 'Estante' }, { key: 'dashboard', label: 'Dashboard' }, { key: 'gallery', label: 'Galeria' },
      { key: 'catalog', label: 'Catálogo' }, { key: 'authors', label: 'Autores' }, { key: 'tags', label: 'Tags' },
      { key: 'types', label: 'Tipos' }, { key: 'publisher', label: 'Editoras' }, { key: 'boxes', label: 'Boxes' }, { key: 'lists', label: 'Outras listas' },
    ],
  },
  comic: {
    accent: '#E0604F', eyebrow: 'Pulp magazine · Comic shop', theme: 'Pulp Night',
    tagline: 'Capas como galeria de arte, séries em sequência e as edições que ainda faltam.',
    noun: ['edição', 'edições'], newLabel: 'Nova edição', home: 'gallery',
    tabs: [
      { key: 'gallery', label: 'Capas' }, { key: 'dashboard', label: 'Dashboard' }, { key: 'series', label: 'Séries' },
      { key: 'catalog', label: 'Catálogo' }, { key: 'tags', label: 'Tags' }, { key: 'universe', label: 'Universos' },
      { key: 'publisher', label: 'Editoras' }, { key: 'lists', label: 'Outras listas' },
    ],
  },
  electronic: {
    accent: '#8FA9C4', eyebrow: 'Technical inventory / Device registry', theme: 'Graphite',
    tagline: 'Registro de equipamentos com fabricante, garantia, especificações e procedência.',
    noun: ['item', 'itens'], newLabel: 'Registrar equipamento', home: 'catalog',
    tabs: [
      { key: 'catalog', label: 'Registro' }, { key: 'dashboard', label: 'Dashboard' }, { key: 'gallery', label: 'Fotos' },
      { key: 'brand', label: 'Marcas' }, { key: 'type', label: 'Tipos' }, { key: 'category', label: 'Categorias' }, { key: 'lists', label: 'Outras listas' },
    ],
  },
}

/** Option-list tabs (the tab key is the field key). */
export const optionTabs: Record<string, string[]> = {
  vinyl: ['genres'],
  book: ['tags', 'types', 'publisher'],
  comic: ['tags', 'universe', 'publisher'],
  electronic: ['brand', 'type', 'category'],
}

/** Singular or plural noun of a collection's items ("disco"/"discos", "livro"/"livros"…). */
export const noun = (col: string, n: number) => (meta[col]?.noun ?? ['item', 'itens'])[n === 1 ? 0 : 1]

/** Short name used in the top bar. */
export const shortName: Record<string, string> = { vinyl: 'Discos', book: 'Livros', comic: 'Quadrinhos', electronic: 'Eletrônicos' }
