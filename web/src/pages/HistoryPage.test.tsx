import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '../api/types';
import { HistoryPage } from './HistoryPage';
import { mockFetch } from '../test/fixtures';
import { owner, renderAt } from '../test/render';

const at = '2026-03-04T10:00:00.000Z';
const person = { id: 'p-carlos', given_names: 'Carlos', surname: 'Inventado', birth_date: 'ABT 1890', birth_date_sort: 18900000, updated_at: at };

const entries: AuditEntry[] = [
  {
    id: 12, at, actor: `user:${owner.id}`, action: 'update', entity: 'person', entity_id: 'p-carlos',
    before: person, after: { ...person, birth_date: 'ABT 1893', birth_date_sort: 18930000, updated_at: '2026-03-04T10:01:00.000Z' },
  },
  { id: 11, at, actor: 'token:k1', action: 'create', entity: 'research_task', entity_id: 't-9', before: null, after: { id: 't-9', title: 'Procurar óbito' } },
  { id: 10, at, actor: 'import:familia.ged', action: 'import', entity: 'gedcom', entity_id: null, before: null, after: { created: 4 } },
];

afterEach(() => vi.restoreAllMocks());

describe('HistoryPage', () => {
  it('shows readable rows with the actor', async () => {
    mockFetch({ 'GET /api/audit': { items: entries }, 'GET /api/tokens': { items: [{ id: 'k1', name: 'Claude', created_at: at, last_used_at: null }] }, 'GET /api/users': { items: [] } });
    renderAt('/historico', '/historico', <HistoryPage />);
    const rows = await screen.findAllByTestId('history-row');
    expect(rows[0]).toHaveTextContent('você · Editou Carlos Inventado: data de nascimento ABT 1893');
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/people/p-carlos');
    await waitFor(() => expect(rows[1]).toHaveTextContent('token Claude · Criou «Procurar óbito»'));
    expect(rows[2]).toHaveTextContent('importação · Importou a árvore (4)');
    // Imports cannot be undone, so no button there.
    expect(within(rows[2]).queryByRole('button')).toBeNull();
  });

  it('undoes an entry and reloads', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let undone = false;
    const calls = mockFetch({
      'GET /api/audit': () => ({ items: undone ? entries.slice(1) : entries }),
      'POST /api/audit/12/undo': () => {
        undone = true;
        return { ok: true, entity: 'person', entity_id: 'p-carlos' };
      },
    });
    renderAt('/historico', '/historico', <HistoryPage />);
    await userEvent.click(await screen.findByRole('button', { name: /^Anular: Editou Carlos Inventado/ }));
    expect(await screen.findByRole('status')).toHaveTextContent('Alteração anulada.');
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/audit/12/undo')).toBe(true);
    await waitFor(() => expect(screen.getAllByTestId('history-row')).toHaveLength(2));
  });

  it('explains a 409 instead of showing the raw error', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockFetch({
      'GET /api/audit': { items: entries },
      'POST /api/audit/12/undo': () => new Response(JSON.stringify({ error: 'person p-carlos changed after audit entry 12' }), { status: 409 }),
    });
    renderAt('/historico', '/historico', <HistoryPage />);
    await userEvent.click(await screen.findByRole('button', { name: /^Anular: Editou Carlos Inventado/ }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível anular: este registo foi alterado depois desta entrada.');
    expect(within(screen.getAllByTestId('history-row')[0]).getByRole('alert')).toBe(alert);
    expect(screen.queryByText(/changed after audit entry/)).toBeNull();
  });

  it('pages through older entries', async () => {
    const page = Array.from({ length: 50 }, (_, i): AuditEntry => ({
      id: 100 - i, at, actor: 'user:outra', action: 'delete', entity: 'event', entity_id: `e-${i}`, before: { type: 'RESI' }, after: null,
    }));
    const calls = mockFetch({ 'GET /api/audit': (url: string) => ({ items: url.includes('offset=50') ? entries : page }) });
    renderAt('/historico', '/historico', <HistoryPage />);
    expect((await screen.findAllByTestId('history-row'))[0]).toHaveTextContent('utilizador outra · Apagou Residência');
    expect(calls[0].url).toBe('/api/audit?limit=50&offset=0');
    await userEvent.click(screen.getByRole('button', { name: /Mais antigas/ }));
    await waitFor(() => expect(screen.getAllByTestId('history-row')).toHaveLength(3));
    expect(calls.at(-1)!.url).toBe('/api/audit?limit=50&offset=50');
    expect(screen.getByRole('button', { name: /Mais antigas/ })).toBeDisabled();
  });
});
