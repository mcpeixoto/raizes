import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from './App';
import { AuthContext } from './auth';
import { I18nProvider } from './i18n';
import { mockFetch } from './test/fixtures';
import { owner } from './test/render';

describe('navigation', () => {
  it('links to Tarefas with the open-task count and to Histórico', async () => {
    mockFetch({
      'GET /api/tasks': (url: string) =>
        url.includes('status=open')
          ? { items: [{ id: 't-1', title: 'A', status: 'open', person: null }, { id: 't-2', title: 'B', status: 'open', person: null }] }
          : { items: [] },
      'GET /api/audit': { items: [] },
    });
    render(
      <I18nProvider initial="pt">
        <AuthContext.Provider value={{ user: owner, setUser: () => {} }}>
          <MemoryRouter initialEntries={['/historico']}>
            <AppRoutes />
          </MemoryRouter>
        </AuthContext.Provider>
      </I18nProvider>,
    );
    expect(await screen.findByLabelText('2 por fazer')).toHaveTextContent('2');
    expect(screen.getByRole('link', { name: /Tarefas/ })).toHaveAttribute('href', '/tarefas');
    expect(screen.getByRole('link', { name: 'Histórico' })).toHaveAttribute('href', '/historico');
    expect(await screen.findByRole('heading', { name: 'Histórico de alterações' })).toBeInTheDocument();
  });
});
