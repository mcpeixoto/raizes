import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api/client';
import type { User } from './api/types';
import { AuthContext, useAuth } from './auth';
import { I18nProvider, useI18n } from './i18n';
import { GalleryPage } from './pages/GalleryPage';
import { HomePage } from './pages/HomePage';
import { ImportPage } from './pages/ImportPage';
import { LoginPage } from './pages/LoginPage';
import { PersonPage } from './pages/PersonPage';
import { SettingsPage } from './pages/SettingsPage';
import { TreePage } from './pages/TreePage';

function Shell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [location.pathname]);

  const links: [string, Parameters<typeof t>[0]][] = [
    ['/', 'nav.home'],
    ['/tree', 'nav.tree'],
    ['/gallery', 'nav.gallery'],
    ['/import', 'nav.import'],
    ['/settings', 'nav.settings'],
  ];
  return (
    <>
      <header className="topbar">
        <NavLink to="/" className="brand">
          {t('app.name')}
        </NavLink>
        <button type="button" className="menu-toggle" aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen(!open)}>
          {t('nav.menu')}
        </button>
        <nav id="main-nav" className={open ? 'open' : ''} aria-label={t('nav.menu')}>
          {links.map(([to, key]) => (
            <NavLink key={to} to={to} end={to === '/'}>
              {t(key)}
            </NavLink>
          ))}
          <button type="button" className="link" onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')} aria-label={t('nav.language')}>
            {lang === 'pt' ? 'EN' : 'PT'}
          </button>
          {user && (
            <button
              type="button"
              className="link"
              onClick={async () => {
                await api.logout().catch(() => undefined);
                setUser(null);
                navigate('/login');
              }}
            >
              {t('nav.logout')}
            </button>
          )}
        </nav>
      </header>
      <main className="page">{children}</main>
    </>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <Shell>{children}</Shell>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><HomePage /></RequireAuth>} />
      <Route path="/tree/:id?" element={<RequireAuth><TreePage /></RequireAuth>} />
      <Route path="/people/:id" element={<RequireAuth><PersonPage /></RequireAuth>} />
      <Route path="/gallery" element={<RequireAuth><GalleryPage /></RequireAuth>} />
      <Route path="/import" element={<RequireAuth><ImportPage /></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    api
      .me()
      .then(setUser, () => setUser(null))
      .finally(() => setReady(true));
  }, []);
  return (
    <I18nProvider>
      <AuthContext.Provider value={{ user, setUser }}>
        {ready ? (
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        ) : (
          <p className="boot">Raízes…</p>
        )}
      </AuthContext.Provider>
    </I18nProvider>
  );
}
