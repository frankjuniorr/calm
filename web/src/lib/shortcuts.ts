/** Every keyboard shortcut of the app: the help dialog is built from this list. */
export const SHORTCUTS: { title: string; items: [keys: string[], what: string][] }[] = [
  { title: 'Geral', items: [
    [['?'], 'Mostrar esta ajuda'],
    [['/'], 'Buscar em tudo (também ⌘K ou Ctrl+K)'],
    [['Esc'], 'Fechar janela ou menu; sair de um campo'],
  ] },
  { title: 'Ir para', items: [
    [['g', 'i'], 'Início'],
    [['g', 'd'], 'Discos'],
    [['g', 'l'], 'Livros'],
    [['g', 'q'], 'Quadrinhos'],
    [['g', 'e'], 'Eletrônicos'],
    [['g', 'a'], 'Configurações'],
  ] },
  { title: 'Na coleção', items: [
    [['n'], 'Cadastrar disco, livro, quadrinho ou eletrônico'],
    [['a'], 'Adicionar na aba aberta (loja, selo, artista, autor, lista)'],
    [['['], 'Aba anterior'],
    [[']'], 'Próxima aba'],
    [['f'], 'Filtrar a lista da tela'],
    [['j'], 'Selecionar o próximo item'],
    [['k'], 'Selecionar o item anterior'],
    [['Enter'], 'Abrir o item selecionado'],
  ] },
  { title: 'Na ficha de um item', items: [
    [['e'], 'Editar'],
    [['u'], 'Voltar para a coleção'],
  ] },
  { title: 'Caixotes', items: [
    [['←', '→'], 'Folhear os discos'],
  ] },
]

export const COLLECTION_KEYS: Record<string, string> = { d: 'vinyl', l: 'book', q: 'comic', e: 'electronic' }
