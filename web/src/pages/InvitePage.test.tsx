import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import type { User } from '../api/types';
import { AuthContext } from '../auth';
import { I18nProvider } from '../i18n';
import { mockFetch } from '../test/fixtures';

const TOKEN = 'Abc_def-123';
const newUser: User = { id: 'u7', email: 'filipa@exemplo.test', name: 'Filipa Morgado', role: 'editor', created_at: '2026-01-01T00:00:00Z' };

function renderInvite(setUser = vi.fn()) {
  render(
    <I18nProvider initial="pt">
      <AuthContext.Provider value={{ user: null, setUser }}>
        <MemoryRouter initialEntries={[`/convite/${TOKEN}`]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>
    </I18nProvider>,
  );
  return setUser;
}

const preview = { name: 'Filipa Morgado', email: null, role: 'editor', invited_by: 'Dona Teste', tree_name: 'Família Morgado' };

describe('InvitePage', () => {
  it('shows who invited, checks the passwords, creates the account and goes home', async () => {
    const calls = mockFetch({
      [`GET /api/public/invites/${TOKEN}`]: preview,
      [`POST /api/public/invites/${TOKEN}/accept`]: { user: newUser },
      'GET /api/public/config': { landing_enabled: false, version: 't', repo_url: '' },
      'GET /api/stats': { people: 0, families: 0, media: 0, sources: 0, living: 0, earliest_year: null },
    });
    const setUser = renderInvite();
    expect(await screen.findByText('Foste convidado por Dona Teste para a árvore «Família Morgado».')).toBeInTheDocument();
    expect(screen.getByText('Vais poder ver e editar a árvore.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toHaveValue('Filipa Morgado');

    await userEvent.type(screen.getByLabelText('Email'), 'filipa@exemplo.test');
    await userEvent.type(screen.getByLabelText('Palavra-passe'), 'oliveira-velha');
    await userEvent.type(screen.getByLabelText('Repetir palavra-passe'), 'oliveira-nova');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta e entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('As palavras-passe não são iguais.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await userEvent.clear(screen.getByLabelText('Repetir palavra-passe'));
    await userEvent.type(screen.getByLabelText('Repetir palavra-passe'), 'oliveira-velha');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta e entrar' }));
    await vi.waitFor(() => expect(setUser).toHaveBeenCalledWith(newUser));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.url).toBe(`/api/public/invites/${TOKEN}/accept`);
    expect(post?.body).toEqual({ name: 'Filipa Morgado', email: 'filipa@exemplo.test', password: 'oliveira-velha' });
    expect(screen.queryByRole('button', { name: 'Criar conta e entrar' })).toBeNull();
  });

  it('uses a generic line when the inviter is unknown and explains a taken email', async () => {
    mockFetch({
      [`GET /api/public/invites/${TOKEN}`]: { ...preview, invited_by: null, role: 'viewer' },
      [`POST /api/public/invites/${TOKEN}/accept`]: () => new Response(JSON.stringify({ error: 'exists' }), { status: 409 }),
    });
    renderInvite();
    expect(await screen.findByText('Foste convidado para a árvore da família.')).toBeInTheDocument();
    expect(screen.getByText('Vais poder ver a árvore.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'dona@exemplo.test');
    await userEvent.type(screen.getByLabelText('Palavra-passe'), 'oliveira-velha');
    await userEvent.type(screen.getByLabelText('Repetir palavra-passe'), 'oliveira-velha');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta e entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Já existe uma conta com este email.');
  });

  it('says clearly when the link is used, expired or unknown, and links to login', async () => {
    mockFetch({}); // every call 404s
    renderInvite();
    expect(await screen.findByRole('alert')).toHaveTextContent('Este convite não é válido');
    expect(screen.getByRole('link', { name: 'Ir para o início de sessão' })).toHaveAttribute('href', '/login');
    expect(screen.queryByLabelText('Palavra-passe')).toBeNull();
  });
});
