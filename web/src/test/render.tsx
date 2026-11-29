import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { User } from '../api/types';
import { AuthContext } from '../auth';
import { I18nProvider, type Lang } from '../i18n';

export const owner: User = { id: 'u1', email: 'dona@exemplo.test', name: 'Dona Teste', role: 'owner', created_at: '2026-01-01T00:00:00Z' };

export function renderAt(path: string, routePath: string, el: ReactElement, opts: { user?: User | null; lang?: Lang } = {}) {
  return render(
    <I18nProvider initial={opts.lang ?? 'pt'}>
      <AuthContext.Provider value={{ user: opts.user === undefined ? owner : opts.user, setUser: () => {} }}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={routePath} element={el} />
            <Route path="*" element={<p>outra página</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </I18nProvider>,
  );
}
