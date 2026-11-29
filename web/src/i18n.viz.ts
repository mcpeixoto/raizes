// Strings for the ancestor fan (/leque), the family timeline (/cronologia) and the printable
// person sheet (/people/:id/imprimir). i18n.ts spreads these into its dictionaries.

export const ptViz = {
  'nav.fan': 'Leque',
  'nav.timeline': 'Cronologia',

  'fan.title': 'Leque de antepassados',
  'fan.generations': 'Gerações',
  'fan.hint': 'Clique para abrir a pessoa; duplo clique para a pôr no centro. Com o teclado: Enter abre, Shift+Enter centra.',
  'fan.chart': 'Leque de antepassados de {name}',
  'fan.unknown': 'Antepassado por descobrir',
  'fan.openTree': 'Ver na árvore',
  'fan.father': 'pai',
  'fan.mother': 'mãe',

  'timeline.title': 'Cronologia da família',
  'timeline.lede': 'Nascimentos, óbitos e outros acontecimentos de toda a família, década a década.',
  'timeline.order': 'Ordem',
  'timeline.newest': 'Mais recentes primeiro',
  'timeline.oldest': 'Mais antigos primeiro',
  'timeline.type': 'Tipo',
  'timeline.allTypes': 'Todos os tipos',
  'timeline.surname': 'Apelido',
  'timeline.allSurnames': 'Todos os apelidos',
  'timeline.mine': 'Só os meus antepassados diretos',
  'timeline.mineHelp': 'Para usar este filtro, abra a sua ficha e escolha «Definir como eu».',
  'timeline.decade': 'Década de {decade}',
  'timeline.undated': 'Sem data',
  'timeline.count': '{n} registos',
  'timeline.page': 'Página {n} de {m}',
  'timeline.empty': 'Nada para mostrar com estes filtros.',
  'timeline.emptyTree': 'Ainda não há datas na árvore.',

  'print.action': 'Imprimir ficha',
  'print.print': 'Imprimir',
  'print.back': 'Voltar à ficha',
  'print.generated': 'Ficha impressa a {date} · Raízes',
  'print.partner': 'Cônjuge',
};

export type VizKey = keyof typeof ptViz;

export const enViz: Partial<Record<VizKey, string>> = {
  'nav.fan': 'Fan chart',
  'nav.timeline': 'Timeline',

  'fan.title': 'Ancestor fan',
  'fan.generations': 'Generations',
  'fan.hint': 'Click to open a person; double-click to put them in the centre. With the keyboard: Enter opens, Shift+Enter centres.',
  'fan.chart': 'Ancestor fan of {name}',
  'fan.unknown': 'Ancestor not yet found',
  'fan.openTree': 'View in tree',
  'fan.father': 'father',
  'fan.mother': 'mother',

  'timeline.title': 'Family timeline',
  'timeline.lede': 'Births, deaths and other events across the whole family, decade by decade.',
  'timeline.order': 'Order',
  'timeline.newest': 'Newest first',
  'timeline.oldest': 'Oldest first',
  'timeline.type': 'Type',
  'timeline.allTypes': 'All types',
  'timeline.surname': 'Surname',
  'timeline.allSurnames': 'All surnames',
  'timeline.mine': 'Only my direct ancestors',
  'timeline.mineHelp': 'To use this filter, open your own profile and choose “This is me”.',
  'timeline.decade': 'The {decade}s',
  'timeline.undated': 'Undated',
  'timeline.count': '{n} entries',
  'timeline.page': 'Page {n} of {m}',
  'timeline.empty': 'Nothing matches these filters.',
  'timeline.emptyTree': 'No dates in the tree yet.',

  'print.action': 'Print profile',
  'print.print': 'Print',
  'print.back': 'Back to profile',
  'print.generated': 'Printed on {date} · Raízes',
  'print.partner': 'Partner',
};
