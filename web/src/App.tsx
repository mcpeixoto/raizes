import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api/client';
import type { PublicConfig, User } from './api/types';
import { AuthContext, useAuth } from './auth';
import { Shell } from './components/Shell';
import { ToastProvider } from './components/ui';
import { I18nProvider } from './i18n';
import { LandingPage } from './landing/LandingPage';
import { GalleryPage } from './pages/GalleryPage';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { ImportPage } from './pages/ImportPage';
import { InvitePage } from './pages/InvitePage';
import { LoginPage } from './pages/LoginPage';
import { PeoplePage } from './pages/PeoplePage';
import { FanPage } from './pages/FanPage';
import { PersonPage } from './pages/PersonPage';
import { PrintPersonPage } from './pages/PrintPersonPage';
import { SettingsPage } from './pages/SettingsPage';
import { StatsPage } from './pages/StatsPage';
import { SurnamesPage } from './pages/SurnamesPage';
import { TasksPage } from './pages/TasksPage';
import { TimelinePage } from './pages/TimelinePage';
import { TreePage } from './pages/TreePage';

/** `bare` skips the app shell (print layouts). */
function RequireAuth({ children, bare }: { children: ReactNode; bare?: boolean }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return bare ? <>{children}</> : <Shell>{children}</Shell>;
}

/** `/`: home when logged in; otherwise the landing page if the server enables it, else login. */
function RootRoute() {
  const { user } = useAuth();
  const [config, setConfig] = useState<PublicConfig | null | undefined>(undefined);
  useEffect(() => {
    if (user) return;
    let alive = true;
    api.getPublicConfig().then(
      (c) => alive && setConfig(c),
      () => alive && setConfig(null),
    );
    return () => {
      alive = false;
    };
  }, [user]);
  if (user) return <RequireAuth><HomePage /></RequireAuth>;
  if (config === undefined) return <p className="boot">Raízes…</p>;
  if (config?.landing_enabled) return <LandingPage config={config} />;
  return <RequireAuth><HomePage /></RequireAuth>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/convite/:token" element={<InvitePage />} />
      <Route path="/" element={<RootRoute />} />
      <Route path="/sobre" element={<LandingPage />} />
      <Route path="/tree/:id?" element={<RequireAuth><TreePage /></RequireAuth>} />
      <Route path="/people/:id" element={<RequireAuth><PersonPage /></RequireAuth>} />
      <Route path="/gallery" element={<RequireAuth><GalleryPage /></RequireAuth>} />
      <Route path="/import" element={<RequireAuth><ImportPage /></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
      <Route path="/tarefas" element={<RequireAuth><TasksPage /></RequireAuth>} />
      <Route path="/historico" element={<RequireAuth><HistoryPage /></RequireAuth>} />
      <Route path="/pessoas" element={<RequireAuth><PeoplePage /></RequireAuth>} />
      <Route path="/apelidos" element={<RequireAuth><SurnamesPage /></RequireAuth>} />
      <Route path="/estatisticas" element={<RequireAuth><StatsPage /></RequireAuth>} />
      <Route path="/leque/:id?" element={<RequireAuth><FanPage /></RequireAuth>} />
      <Route path="/cronologia" element={<RequireAuth><TimelinePage /></RequireAuth>} />
      <Route path="/people/:id/imprimir" element={<RequireAuth bare><PrintPersonPage /></RequireAuth>} />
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
        <ToastProvider>
          {ready ? (
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          ) : (
            <p className="boot">Raízes…</p>
          )}
        </ToastProvider>
      </AuthContext.Provider>
    </I18nProvider>
  );
}
