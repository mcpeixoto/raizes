// Tiny dictionary i18n. pt-PT is the default and the fallback for any key English lacks.
import { createContext, createElement, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type Lang = 'pt' | 'en';
export const LANGS: Lang[] = ['pt', 'en'];
const STORAGE_KEY = 'raizes.lang';

const pt = {
  'app.name': 'Raízes',
  'nav.home': 'Início',
  'nav.tree': 'Árvore',
  'nav.gallery': 'Galeria',
  'nav.import': 'Importar',
  'nav.settings': 'Definições',
  'nav.logout': 'Sair',
  'nav.menu': 'Menu',
  'nav.language': 'Idioma',

  'common.loading': 'A carregar…',
  'common.save': 'Guardar',
  'common.cancel': 'Cancelar',
  'common.delete': 'Apagar',
  'common.edit': 'Editar',
  'common.close': 'Fechar',
  'common.add': 'Adicionar',
  'common.copy': 'Copiar',
  'common.copied': 'Copiado',
  'common.error': 'Algo correu mal: {msg}',
  'common.none': 'Nada a mostrar.',
  'common.unknown': 'desconhecido',
  'common.yes': 'Sim',
  'common.no': 'Não',

  'login.title': 'Entrar',
  'login.email': 'Email',
  'login.password': 'Palavra-passe',
  'login.submit': 'Entrar',
  'login.failed': 'Email ou palavra-passe errados.',
  'login.tagline': 'A história da família, guardada em casa.',

  'home.title': 'A árvore da família',
  'home.stats.people': 'Pessoas',
  'home.stats.families': 'Famílias',
  'home.stats.media': 'Fotografias e documentos',
  'home.stats.sources': 'Fontes',
  'home.stats.living': 'Vivos',
  'home.stats.earliest': 'Ano mais antigo',
  'home.search': 'Procurar pessoas',
  'home.search.placeholder': 'Nome, apelido, terra…',
  'home.search.empty': 'Ninguém encontrado.',
  'home.recent': 'Alterações recentes',
  'home.toTree': 'Ir para a árvore',
  'home.empty': 'A árvore ainda está vazia. Comece por importar um ficheiro GEDCOM.',

  'audit.create': 'criou',
  'audit.update': 'alterou',
  'audit.delete': 'apagou',
  'audit.merge': 'fundiu',
  'audit.import': 'importou',

  'tree.title': 'Árvore',
  'tree.up': 'Gerações acima',
  'tree.down': 'Gerações abaixo',
  'tree.hint': 'Clique para abrir a pessoa; duplo clique para centrar a árvore nela.',
  'tree.empty': 'Ainda não há ninguém na árvore.',
  'tree.openPerson': 'Abrir ficha',

  'person.born': 'Nascimento',
  'person.died': 'Óbito',
  'person.living': 'Vivo/a',
  'person.occupation': 'Profissão',
  'person.nickname': 'Alcunha',
  'person.birthSurname': 'Apelido de solteira/o',
  'person.facts': 'Dados',
  'person.timeline': 'Cronologia',
  'person.bio': 'Biografia',
  'person.family': 'Família',
  'person.parents': 'Pais',
  'person.partners': 'Cônjuges',
  'person.children': 'Filhos',
  'person.childrenWith': 'Filhos com {name}',
  'person.siblings': 'Irmãos',
  'person.half': 'meio-irmão/ã',
  'person.gallery': 'Fotografias',
  'person.sources': 'Fontes',
  'person.tasks': 'Pesquisa por fazer',
  'person.task.new': 'Nova tarefa de pesquisa',
  'person.uploadPhoto': 'Carregar fotografia',
  'person.uploading': 'A carregar fotografia…',
  'person.viewTree': 'Ver na árvore',
  'person.delete.confirm': 'Apagar esta pessoa? Pode ser recuperada mais tarde.',
  'person.notFound': 'Pessoa não encontrada.',
  'person.marriedOn': 'Casamento: {date}',
  'person.addEvent': 'Adicionar acontecimento',

  'task.open': 'Por fazer',
  'task.doing': 'Em curso',
  'task.done': 'Feita',
  'task.toggle': 'Mudar estado de "{title}"',

  'form.given_names': 'Nomes próprios',
  'form.surname': 'Apelido',
  'form.birth_surname': 'Apelido de solteira/o',
  'form.nickname': 'Alcunha',
  'form.sex': 'Sexo',
  'form.sex.M': 'Masculino',
  'form.sex.F': 'Feminino',
  'form.sex.U': 'Desconhecido',
  'form.birth_date': 'Data de nascimento',
  'form.birth_place': 'Local de nascimento',
  'form.death_date': 'Data de óbito',
  'form.death_place': 'Local de óbito',
  'form.is_living': 'Está vivo/a?',
  'form.occupation': 'Profissão',
  'form.bio': 'Biografia (markdown)',
  'form.dateHint': 'ex.: 12 MAR 1890, ABT 1890',
  'form.editTitle': 'Editar pessoa',

  'event.type': 'Tipo',
  'event.date': 'Data',
  'event.place': 'Local',
  'event.description': 'Descrição',
  'event.BIRT': 'Nascimento',
  'event.DEAT': 'Óbito',
  'event.BAPM': 'Baptismo',
  'event.CHR': 'Baptismo',
  'event.BURI': 'Sepultura',
  'event.MARR': 'Casamento',
  'event.DIV': 'Divórcio',
  'event.RESI': 'Residência',
  'event.OCCU': 'Profissão',
  'event.EDUC': 'Estudos',
  'event.EMIG': 'Emigração',
  'event.IMMI': 'Imigração',
  'event.CENS': 'Recenseamento',
  'event.MILI': 'Serviço militar',
  'event.EVEN': 'Acontecimento',

  'relative.add': 'Adicionar familiar',
  'relative.father': 'Pai',
  'relative.mother': 'Mãe',
  'relative.partner': 'Cônjuge',
  'relative.child': 'Filho/a',
  'relative.title': 'Novo familiar: {kind}',

  'kinship.title': 'Parentesco com…',
  'kinship.pick': 'Escolha outra pessoa',
  'kinship.result': '{b} é {label} de {a}.',
  'kinship.none': 'Não foi encontrado parentesco.',
  'kinship.path': 'Caminho',

  'picker.placeholder': 'Escreva um nome…',

  'gallery.title': 'Galeria',
  'gallery.filter': 'Filtrar por pessoa',
  'gallery.all': 'Todas',
  'gallery.empty': 'Ainda não há fotografias.',

  'import.title': 'Importar e exportar',
  'import.file': 'Ficheiro (.ged ou .zip com fotografias)',
  'import.mode': 'Modo',
  'import.merge': 'Juntar à árvore existente',
  'import.replace': 'Substituir a árvore',
  'import.replaceWarn': 'Substituir apaga a árvore atual antes de importar.',
  'import.submit': 'Importar',
  'import.running': 'A importar…',
  'import.report': 'Resultado da importação',
  'import.created': 'Pessoas criadas',
  'import.updated': 'Pessoas atualizadas',
  'import.families': 'Famílias criadas',
  'import.conflicts': 'Conflitos (ver tarefas de pesquisa)',
  'import.mediaImported': 'Fotografias importadas',
  'import.mediaMissing': 'Fotografias em falta',
  'import.warnings': 'Avisos',
  'export.title': 'Exportar',
  'export.ged': 'Descarregar .ged',
  'export.zip': 'Descarregar .zip (com fotografias)',

  'settings.title': 'Definições',
  'settings.tokens': 'Chaves de API',
  'settings.tokens.help': 'As chaves dão a assistentes de IA acesso à árvore através do servidor MCP.',
  'settings.tokens.name': 'Nome da chave',
  'settings.tokens.create': 'Criar chave',
  'settings.tokens.once': 'Copie a chave agora. Não voltará a ser mostrada.',
  'settings.tokens.mcp': 'Configuração MCP',
  'settings.tokens.revoke': 'Revogar',
  'settings.tokens.revokeConfirm': 'Revogar a chave "{name}"?',
  'settings.tokens.lastUsed': 'Último uso',
  'settings.tokens.never': 'nunca',
  'settings.tokens.created': 'Criada',
  'settings.users': 'Utilizadores',
  'settings.role.owner': 'Dono',
  'settings.role.editor': 'Editor',
  'settings.role.viewer': 'Leitor',
};

export type MsgKey = keyof typeof pt;

const en: Partial<Record<MsgKey, string>> = {
  'nav.home': 'Home',
  'nav.tree': 'Tree',
  'nav.gallery': 'Gallery',
  'nav.import': 'Import',
  'nav.settings': 'Settings',
  'nav.logout': 'Log out',
  'nav.language': 'Language',
  'common.loading': 'Loading…',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
  'common.edit': 'Edit',
  'common.close': 'Close',
  'common.add': 'Add',
  'common.copy': 'Copy',
  'common.copied': 'Copied',
  'common.error': 'Something went wrong: {msg}',
  'common.none': 'Nothing to show.',
  'common.unknown': 'unknown',
  'common.yes': 'Yes',
  'common.no': 'No',
  'login.title': 'Sign in',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.failed': 'Wrong email or password.',
  'login.tagline': "The family's story, kept at home.",
  'home.title': 'The family tree',
  'home.stats.people': 'People',
  'home.stats.families': 'Families',
  'home.stats.media': 'Photos and documents',
  'home.stats.sources': 'Sources',
  'home.stats.living': 'Living',
  'home.stats.earliest': 'Earliest year',
  'home.search': 'Search people',
  'home.search.placeholder': 'Name, surname, place…',
  'home.search.empty': 'Nobody found.',
  'home.recent': 'Recent changes',
  'home.toTree': 'Go to the tree',
  'home.empty': 'The tree is still empty. Start by importing a GEDCOM file.',
  'audit.create': 'created',
  'audit.update': 'updated',
  'audit.delete': 'deleted',
  'audit.merge': 'merged',
  'audit.import': 'imported',
  'tree.title': 'Tree',
  'tree.up': 'Generations up',
  'tree.down': 'Generations down',
  'tree.hint': 'Click to open a person; double-click to centre the tree on them.',
  'tree.empty': 'Nobody in the tree yet.',
  'tree.openPerson': 'Open profile',
  'person.born': 'Born',
  'person.died': 'Died',
  'person.living': 'Living',
  'person.occupation': 'Occupation',
  'person.nickname': 'Nickname',
  'person.birthSurname': 'Birth surname',
  'person.facts': 'Facts',
  'person.timeline': 'Timeline',
  'person.bio': 'Biography',
  'person.family': 'Family',
  'person.parents': 'Parents',
  'person.partners': 'Partners',
  'person.children': 'Children',
  'person.childrenWith': 'Children with {name}',
  'person.siblings': 'Siblings',
  'person.half': 'half-sibling',
  'person.gallery': 'Photos',
  'person.sources': 'Sources',
  'person.tasks': 'Research to do',
  'person.task.new': 'New research task',
  'person.uploadPhoto': 'Upload photo',
  'person.uploading': 'Uploading photo…',
  'person.viewTree': 'View in tree',
  'person.delete.confirm': 'Delete this person? They can be restored later.',
  'person.notFound': 'Person not found.',
  'person.marriedOn': 'Married: {date}',
  'person.addEvent': 'Add event',
  'task.open': 'To do',
  'task.doing': 'Doing',
  'task.done': 'Done',
  'task.toggle': 'Change status of "{title}"',
  'form.given_names': 'Given names',
  'form.surname': 'Surname',
  'form.birth_surname': 'Birth surname',
  'form.nickname': 'Nickname',
  'form.sex': 'Sex',
  'form.sex.M': 'Male',
  'form.sex.F': 'Female',
  'form.sex.U': 'Unknown',
  'form.birth_date': 'Birth date',
  'form.birth_place': 'Birth place',
  'form.death_date': 'Death date',
  'form.death_place': 'Death place',
  'form.is_living': 'Living?',
  'form.occupation': 'Occupation',
  'form.bio': 'Biography (markdown)',
  'form.dateHint': 'e.g. 12 MAR 1890, ABT 1890',
  'form.editTitle': 'Edit person',
  'event.type': 'Type',
  'event.date': 'Date',
  'event.place': 'Place',
  'event.description': 'Description',
  'event.BIRT': 'Birth',
  'event.DEAT': 'Death',
  'event.BAPM': 'Baptism',
  'event.CHR': 'Christening',
  'event.BURI': 'Burial',
  'event.MARR': 'Marriage',
  'event.DIV': 'Divorce',
  'event.RESI': 'Residence',
  'event.OCCU': 'Occupation',
  'event.EDUC': 'Education',
  'event.EMIG': 'Emigration',
  'event.IMMI': 'Immigration',
  'event.CENS': 'Census',
  'event.MILI': 'Military service',
  'event.EVEN': 'Event',
  'relative.add': 'Add relative',
  'relative.father': 'Father',
  'relative.mother': 'Mother',
  'relative.partner': 'Partner',
  'relative.child': 'Child',
  'relative.title': 'New relative: {kind}',
  'kinship.title': 'Relationship to…',
  'kinship.pick': 'Pick another person',
  'kinship.result': '{b} is the {label} of {a}.',
  'kinship.none': 'No relationship found.',
  'kinship.path': 'Path',
  'picker.placeholder': 'Type a name…',
  'gallery.title': 'Gallery',
  'gallery.filter': 'Filter by person',
  'gallery.all': 'All',
  'gallery.empty': 'No photos yet.',
  'import.title': 'Import and export',
  'import.file': 'File (.ged, or .zip with photos)',
  'import.mode': 'Mode',
  'import.merge': 'Merge into the current tree',
  'import.replace': 'Replace the tree',
  'import.replaceWarn': 'Replace clears the current tree before importing.',
  'import.submit': 'Import',
  'import.running': 'Importing…',
  'import.report': 'Import result',
  'import.created': 'People created',
  'import.updated': 'People updated',
  'import.families': 'Families created',
  'import.conflicts': 'Conflicts (see research tasks)',
  'import.mediaImported': 'Photos imported',
  'import.mediaMissing': 'Photos missing',
  'import.warnings': 'Warnings',
  'export.title': 'Export',
  'export.ged': 'Download .ged',
  'export.zip': 'Download .zip (with photos)',
  'settings.title': 'Settings',
  'settings.tokens': 'API keys',
  'settings.tokens.help': 'Keys give AI assistants access to the tree through the MCP server.',
  'settings.tokens.name': 'Key name',
  'settings.tokens.create': 'Create key',
  'settings.tokens.once': 'Copy the key now. It will not be shown again.',
  'settings.tokens.mcp': 'MCP configuration',
  'settings.tokens.revoke': 'Revoke',
  'settings.tokens.revokeConfirm': 'Revoke key "{name}"?',
  'settings.tokens.lastUsed': 'Last used',
  'settings.tokens.never': 'never',
  'settings.tokens.created': 'Created',
  'settings.users': 'Users',
  'settings.role.owner': 'Owner',
  'settings.role.editor': 'Editor',
  'settings.role.viewer': 'Viewer',
};

const dicts: Record<Lang, Partial<Record<MsgKey, string>>> = { pt, en };

/** Looks up a key in `lang`, falling back to pt-PT, then to the key itself. */
export function translate(lang: Lang, key: MsgKey | string, vars?: Record<string, string | number>): string {
  const k = key as MsgKey;
  let s = dicts[lang]?.[k] ?? pt[k] ?? key;
  if (vars) for (const [name, v] of Object.entries(vars)) s = s.split(`{${name}}`).join(String(v));
  return s;
}

export function loadLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'pt' || v === 'en') return v;
  } catch {
    // storage blocked: use the default
  }
  return 'pt';
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
}

export type T = (key: MsgKey, vars?: Record<string, string | number>) => string;

interface I18nValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: T;
}

const I18nContext = createContext<I18nValue>({
  lang: 'pt',
  setLang: () => {},
  t: (k, v) => translate('pt', k, v),
});

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => initial ?? loadLang());
  const setLang = useCallback((l: Lang) => {
    saveLang(l);
    setLangState(l);
    document.documentElement.lang = l === 'pt' ? 'pt-PT' : 'en';
  }, []);
  const value = useMemo<I18nValue>(() => ({ lang, setLang, t: (k, v) => translate(lang, k, v) }), [lang, setLang]);
  return createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

/** Label for a GEDCOM event tag, with the custom type for EVEN. */
export function eventLabel(t: T, type: string, custom?: string | null): string {
  if (custom) return custom;
  const k = `event.${type}` as MsgKey;
  const s = t(k);
  return s === k ? type : s;
}
