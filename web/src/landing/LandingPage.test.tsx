import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { PublicConfig, User } from '../api/types';
import { AppRoutes } from '../App';
import { AuthContext } from '../auth';
import { I18nProvider, type Lang } from '../i18n';
import { mockFetch } from '../test/fixtures';
import { owner } from '../test/render';
import { LandingPage } from './LandingPage';

const config: PublicConfig = { landing_enabled: true, version: '9.8.7', repo_url: 'https://code.exemplo.test/raizes' };

function renderLanding(lang: Lang, cfg: PublicConfig = config) {
  mockFetch({ 'GET /api/public/config': cfg });
  return render(
    <I18nProvider initial={lang}>
      <MemoryRouter initialEntries={['/sobre']}>
        <Routes>
          <Route path="/sobre" element={<LandingPage />} />
          <Route path="/login" element={<p>página de login</p>} />
        </Routes>
      </MemoryRouter>
    </I18nProvider>,
  );
}

function renderApp(path: string, user: User | null, routes: Parameters<typeof mockFetch>[0]) {
  const calls = mockFetch(routes);
  render(
    <I18nProvider initial="pt">
      <AuthContext.Provider value={{ user, setUser: () => {} }}>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>
    </I18nProvider>,
  );
  return calls;
}

describe('LandingPage', () => {
  it('renders the hero copy in pt-PT', async () => {
    renderLanding('pt');
    expect(screen.getByRole('heading', { level: 1, name: 'Raízes' })).toBeInTheDocument();
    expect(screen.getByText('A árvore da sua família, em sua casa.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Software livre para guardar a história da família: pessoas, fotografias, documentos e parentescos. Instala-se num servidor seu e os dados não saem de lá.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Entrar' }).map((a) => a.getAttribute('href'))).toEqual(['/login', '/login']);
    expect(screen.getByText('Importa do MyHeritage e do FamilySearch')).toBeInTheDocument();
    expect(screen.getByText('Raízes é software livre (AGPL-3.0). Feito em Portugal.')).toBeInTheDocument();
    expect(await screen.findByText('Versão 9.8.7')).toBeInTheDocument();
  });

  it('renders the hero copy in English and switches language', async () => {
    renderLanding('en');
    expect(screen.getByText('Your family tree, on your own server.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View the code on GitHub' })).toBeInTheDocument();
    expect(screen.getByText('Private by default')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Language' }));
    expect(screen.getByText('A árvore da sua família, em sua casa.')).toBeInTheDocument();
  });

  it('points the GitHub links at repo_url and shows the install command', async () => {
    renderLanding('pt');
    const cta = screen.getByRole('link', { name: 'Ver o código no GitHub' });
    expect(await screen.findByText('Versão 9.8.7')).toBeInTheDocument();
    expect(cta).toHaveAttribute('href', 'https://code.exemplo.test/raizes');
    expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', 'https://code.exemplo.test/raizes');
    expect(screen.getByTestId('lp-install')).toHaveTextContent(
      'git clone https://github.com/mcpeixoto/raizes && cd raizes && docker compose up -d',
    );
  });
});

describe('/ routing', () => {
  it('shows the landing page to anonymous visitors when enabled', async () => {
    renderApp('/', null, { 'GET /api/public/config': config });
    expect(await screen.findByText('A árvore da sua família, em sua casa.')).toBeInTheDocument();
  });

  it('redirects anonymous visitors to /login when the landing page is disabled', async () => {
    renderApp('/', null, { 'GET /api/public/config': { ...config, landing_enabled: false } });
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByText('A árvore da sua família, em sua casa.')).toBeNull();
  });

  it('redirects to /login when the config cannot be loaded', async () => {
    renderApp('/', null, {});
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('shows the home page to a logged-in user without asking for the config', async () => {
    const calls = renderApp('/', owner, {
      'GET /api/stats': { people: 0, families: 0, media: 0, sources: 0, living: 0, earliest_year: null },
      'GET /api/audit': [],
      'GET /api/people': { items: [], total: 0 },
      'GET /api/public/config': config,
    });
    expect(await screen.findByRole('heading', { name: 'A árvore da família' })).toBeInTheDocument();
    expect(screen.queryByText('A árvore da sua família, em sua casa.')).toBeNull();
    expect(calls.some((c) => c.url.startsWith('/api/public/config'))).toBe(false);
  });

  it('always renders the landing page at /sobre, even when logged in', async () => {
    renderApp('/sobre', owner, { 'GET /api/public/config': { ...config, landing_enabled: false } });
    expect(await screen.findByText('A árvore da sua família, em sua casa.')).toBeInTheDocument();
  });
});
