import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Invite } from '../api/types';
import { SettingsPage, inviteState } from './SettingsPage';
import { mockFetch } from '../test/fixtures';
import { owner, renderAt } from '../test/render';

const future = '2099-01-01T00:00:00.000Z';
const past = '2020-01-01T00:00:00.000Z';

function inv(id: string, over: Partial<Invite> = {}): Invite {
  return {
    id, email: null, name: null, role: 'viewer', created_by: 'u1', created_at: '2026-01-01T00:00:00.000Z',
    expires_at: future, used_at: null, used_by: null, ...over,
  };
}

afterEach(() => vi.restoreAllMocks());

describe('SettingsPage invites', () => {
  it('creates an invite and shows the link and a message to copy, without sending anything', async () => {
    let invites: Invite[] = [];
    const calls = mockFetch({
      'GET /api/tokens': [],
      'GET /api/users': [],
      'GET /api/invites': () => ({ items: invites }),
      'POST /api/invites': () => {
        invites = [inv('i1', { name: 'Filipa Morgado', role: 'editor' })];
        return { invite: invites[0], url: 'https://arvore.exemplo.test/convite/tok_abc' };
      },
    });
    renderAt('/settings', '/settings', <SettingsPage />);
    const card = await screen.findByRole('region', { name: 'Convidar família' });
    expect(await within(card).findByText('Ainda não há convites.')).toBeInTheDocument();

    await userEvent.type(within(card).getByLabelText('Nome'), 'Filipa Morgado');
    await userEvent.selectOptions(within(card).getByLabelText('Papel'), 'editor');
    await userEvent.click(within(card).getByRole('button', { name: 'Criar convite' }));

    expect(await within(card).findByTestId('invite-url')).toHaveTextContent('https://arvore.exemplo.test/convite/tok_abc');
    expect(within(card).getByTestId('invite-message')).toHaveTextContent(
      'Olá! Criei a árvore da família. Abre este link para entrares: https://arvore.exemplo.test/convite/tok_abc',
    );
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({ name: 'Filipa Morgado', email: null, role: 'editor' });
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    const list = within(card).getByRole('list', { name: 'Convites' });
    await waitFor(() => expect(within(list).getByText('Filipa Morgado')).toBeInTheDocument());
    expect(within(list).getByText(/Ver e editar · Válido até/)).toBeInTheDocument();

    await userEvent.click(within(card).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByText(/tok_abc/)).toBeNull();
  });

  it('lists pending, used and expired invites and revokes a pending one after confirming', async () => {
    let invites = [
      inv('i1', { name: 'Filipa Morgado' }),
      inv('i2', { email: 'rui@exemplo.test', used_at: '2026-02-02T10:00:00.000Z', used_by: 'u9' }),
      inv('i3', { name: 'Caetano Brito', expires_at: past }),
    ];
    const calls = mockFetch({
      'GET /api/tokens': [],
      'GET /api/users': [],
      'GET /api/invites': () => ({ items: invites }),
      'DELETE /api/invites/i1': () => {
        invites = invites.filter((i) => i.id !== 'i1');
        return { ok: true };
      },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/settings', '/settings', <SettingsPage />);
    const list = await screen.findByRole('list', { name: 'Convites' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3));
    expect(within(list).getByText(/Aceite a/)).toBeInTheDocument();
    expect(within(list).getByText(/Expirou a/)).toBeInTheDocument();
    expect(within(list).getAllByRole('button', { name: 'Revogar' })).toHaveLength(1);

    await userEvent.click(within(list).getByRole('button', { name: 'Revogar' }));
    expect(window.confirm).toHaveBeenCalledWith('Revogar o convite de Filipa Morgado? O link deixa de funcionar.');
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/invites/i1')).toBe(true);
    await waitFor(() => expect(within(list).queryByText('Filipa Morgado')).toBeNull());
  });

  it('is hidden from editors', async () => {
    const calls = mockFetch({ 'GET /api/tokens': [], 'GET /api/settings': { home_person_id: null, tree_name: null } });
    renderAt('/settings', '/settings', <SettingsPage />, { user: { ...owner, role: 'editor' } });
    expect(await screen.findByRole('heading', { name: 'Definições' })).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.url.startsWith('/api/tokens'))).toBe(true));
    expect(screen.queryByRole('region', { name: 'Convidar família' })).toBeNull();
    expect(calls.some((c) => c.url.startsWith('/api/invites'))).toBe(false);
  });

  it('works out the invite state', () => {
    expect(inviteState({ used_at: null, expires_at: future })).toBe('pending');
    expect(inviteState({ used_at: null, expires_at: past })).toBe('expired');
    expect(inviteState({ used_at: past, expires_at: past })).toBe('used');
  });
});
