import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PersonDetail } from '../api/types';
import { PersonPage } from './PersonPage';
import { ana, mockFetch, summary } from '../test/fixtures';
import { renderAt } from '../test/render';

const anaTwin: PersonDetail = {
  ...ana,
  person: { ...ana.person, id: 'p-ana2', nickname: null, birth_date: '1901', birth_place: 'Aldeia Imaginária', occupation: null },
  parents: [],
  families: [],
  siblings: [],
  events: [],
  tasks: [],
};

afterEach(() => vi.restoreAllMocks());

describe('PersonPage editing', () => {
  it('removes a parent link after confirming', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockFetch({ 'GET /api/people/p-ana': ana, 'DELETE /api/relationships': { removed: 1 } });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    const parents = await screen.findByTestId('parents');
    await userEvent.click(within(parents).getByRole('button', { name: 'Remover ligação a Rosa Abrunho' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Rosa Abrunho'));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    const del = calls.find((c) => c.method === 'DELETE')!;
    expect(del.url).toBe('/api/relationships?person_id=p-ana&relative_id=p-rosa');
  });

  it('does nothing when the removal is not confirmed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const calls = mockFetch({ 'GET /api/people/p-ana': ana });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Remover ligação a Bento Carriço' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('edits a marriage through PATCH /api/families/:id', async () => {
    const calls = mockFetch({ 'GET /api/people/p-ana': ana, 'PATCH /api/families/f-1': ana.families[0].family });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Editar casamento' }));
    await userEvent.type(screen.getByLabelText('Local do casamento'), 'Igreja Fictícia');
    await userEvent.selectOptions(screen.getByLabelText('Tipo de união'), 'partners');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({
      kind: 'partners', marriage_date: '1925', marriage_place: 'Igreja Fictícia', divorce_date: null,
    });
  });

  it('compares a possible duplicate side by side and merges it into this person', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockFetch({
      'GET /api/people/p-ana/duplicates': { items: [summary('p-ana2', 'Ana Lúcia Ventoinha', 'F', 1901)] },
      'GET /api/people/p-ana2': anaTwin,
      'GET /api/people/p-ana': ana,
      'POST /api/people/p-ana/merge/p-ana2': ana.person,
    });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    expect(await screen.findByRole('heading', { name: 'Possíveis duplicados' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Comparar com Ana Lúcia Ventoinha' }));

    const dialog = await screen.findByRole('dialog', { name: 'Comparar duas fichas' });
    expect(await within(dialog).findByText('1901, Aldeia Imaginária')).toBeInTheDocument();
    expect(within(dialog).getByText('3 FEB 1901, Vila Inventada')).toBeInTheDocument();
    expect(within(dialog).getByText(/fica com esta ficha/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Juntar' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Juntar Ana Lúcia Ventoinha em Ana Lúcia Ventoinha'));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/people/p-ana/merge/p-ana2')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('adds a citation with a new source', async () => {
    const calls = mockFetch({
      'GET /api/people/p-ana': ana,
      'GET /api/sources': { items: [] },
      'POST /api/sources': { id: 's-new', title: 'Livro de Baptismos Imaginários' },
      'POST /api/citations': { id: 'c-new' },
    });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    await userEvent.click(await screen.findByRole('button', { name: '+ Adicionar fonte' }));
    await userEvent.type(await screen.findByLabelText('Título'), 'Livro de Baptismos Imaginários');
    await userEvent.type(screen.getByLabelText('Arquivo ou repositório'), 'Arquivo Distrital Inventado');
    await userEvent.type(screen.getByLabelText('Página ou referência'), 'fl. 12');
    await userEvent.selectOptions(screen.getByLabelText('Fiabilidade'), '3');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/citations')).toBe(true));
    expect(calls.find((c) => c.url === '/api/sources' && c.method === 'POST')!.body).toEqual({
      title: 'Livro de Baptismos Imaginários', repository: 'Arquivo Distrital Inventado', url: null,
    });
    expect(calls.find((c) => c.url === '/api/citations')!.body).toEqual({
      source_id: 's-new', person_id: 'p-ana', page: 'fl. 12', quality: 3, text: null,
    });
  });

  it('cites an existing source', async () => {
    const calls = mockFetch({
      'GET /api/people/p-ana': ana,
      'GET /api/sources': { items: [{ id: 's-1', title: 'Recenseamento Fictício de 1911', repository: null }] },
      'POST /api/citations': { id: 'c-new' },
    });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    await userEvent.click(await screen.findByRole('button', { name: '+ Adicionar fonte' }));
    await screen.findByRole('option', { name: 'Recenseamento Fictício de 1911' });
    await userEvent.selectOptions(screen.getByLabelText('Fonte'), 's-1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/citations')).toBe(true));
    expect(calls.find((c) => c.url === '/api/citations')!.body).toMatchObject({ source_id: 's-1', person_id: 'p-ana' });
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/sources')).toBe(false);
  });

  it('sets this person as "me"', async () => {
    const calls = mockFetch({
      'GET /api/people/p-ana': ana,
      'GET /api/settings': { home_person_id: null, tree_name: null },
      'PATCH /api/settings': { home_person_id: 'p-ana', tree_name: null },
    });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Definir como eu' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ home_person_id: 'p-ana' }));
    expect(await screen.findByText('Esta ficha é a sua')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Definir como eu' })).toBeNull();
  });

  it('shows the kinship to the home person near the name', async () => {
    const calls = mockFetch({
      'GET /api/people/p-ana': ana,
      'GET /api/settings': { home_person_id: 'p-zeca', tree_name: null },
      'GET /api/kinship': { kind: 'blood', path: ['p-zeca', 'p-ana'], common_ancestors: ['p-ana'], generations: [1, 0], label_pt: 'mãe', label_en: 'mother' },
    });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    expect(await screen.findByTestId('kinship-me')).toHaveTextContent('Parentesco comigo: mãe');
    expect(calls.find((c) => c.url.startsWith('/api/kinship'))!.url).toBe('/api/kinship?a=p-zeca&b=p-ana');
  });

  it('hides the new edit controls from viewers', async () => {
    mockFetch({ 'GET /api/people/p-ana': ana });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />, {
      user: { id: 'u2', email: 'v@exemplo.test', name: null, role: 'viewer', created_at: '' },
    });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: /Remover ligação/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar casamento' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Definir como eu' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ Adicionar fonte' })).toBeNull();
  });
});
