import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth';
import { useI18n, type MsgKey } from '../i18n';
import { GlobalSearch } from './GlobalSearch';
import { BrandMark, Icon, type IconName } from './Icon';

type Theme = 'auto' | 'light' | 'dark';
const THEME_KEY = 'raizes.theme';
const THEMES: Theme[] = ['auto', 'light', 'dark'];

function loadTheme(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // storage blocked: follow the system
  }
  return 'auto';
}

function applyTheme(theme: Theme) {
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

const PRIMARY: [string, MsgKey, IconName][] = [
  ['/', 'nav.home', 'home'],
  ['/tree', 'nav.tree', 'tree'],
  ['/pessoas', 'nav.people', 'people'],
  ['/gallery', 'nav.gallery', 'image'],
  ['/tarefas', 'nav.tasks', 'tasks'],
];

const MORE: [string, MsgKey, IconName][] = [
  ['/leque', 'nav.fan', 'fan'],
  ['/cronologia', 'nav.timeline', 'calendar'],
  ['/estatisticas', 'nav.stats', 'chart'],
  ['/apelidos', 'nav.surnames', 'letters'],
  ['/historico', 'nav.history', 'history'],
  ['/import', 'nav.importExport', 'upload'],
  ['/settings', 'nav.settings', 'settings'],
  ['/sobre', 'nav.about', 'info'],
];

/** Top bar (wordmark, search, nav, "Mais" menu) around every signed-in page. Below 768 px the nav becomes a drawer. */
export function Shell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [more, setMore] = useState(false);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const moreRef = useRef<HTMLDivElement>(null);
  const openTasks = useOpenTaskCount(location.pathname);

  useEffect(() => {
    setDrawer(false);
    setMore(false);
  }, [location.pathname]);

  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    if (!drawer && !more) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawer(false);
        setMore(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (more && moreRef.current && !moreRef.current.contains(e.target as Node)) setMore(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [drawer, more]);

  function cycleTheme() {
    const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // storage blocked: the choice lasts for this page only
    }
  }

  async function logout() {
    await api.logout().catch(() => undefined);
    setUser(null);
    navigate('/login');
  }

  return (
    <>
      <a className="skip-link" href="#main">
        {t('nav.skip')}
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <BrandMark />
            {t('app.name')}
          </Link>
          <GlobalSearch />
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={drawer}
            aria-controls="main-nav"
            aria-label={t('nav.menu')}
            onClick={() => setDrawer(!drawer)}
          >
            <Icon name="menu" size={22} />
          </button>
          {drawer && <div className="drawer-backdrop" onClick={() => setDrawer(false)} />}
          <nav id="main-nav" className={drawer ? 'open' : ''} aria-label={t('nav.main')}>
            <div className="drawer-head">
              <span className="brand">{t('app.name')}</span>
              <button type="button" className="ghost" aria-label={t('nav.closeMenu')} onClick={() => setDrawer(false)}>
                <Icon name="close" />
              </button>
            </div>
            {PRIMARY.map(([to, key, icon]) => (
              <NavLink key={to} to={to} end={to === '/'}>
                <Icon name={icon} />
                {t(key)}
                {to === '/tarefas' && openTasks > 0 && (
                  <span className="nav-badge" aria-label={t('nav.tasks.open', { n: openTasks })}>
                    {openTasks}
                  </span>
                )}
              </NavLink>
            ))}
            <div className="more" ref={moreRef}>
              <button
                type="button"
                className="more-toggle"
                aria-expanded={more}
                aria-controls="more-menu"
                onClick={() => setMore(!more)}
              >
                {t('nav.more')}
                <Icon name="chevronDown" />
              </button>
              <div id="more-menu" className={`more-panel${more ? ' open' : ''}`}>
                {MORE.map(([to, key, icon]) => (
                  <NavLink key={to} to={to}>
                    <Icon name={icon} />
                    {t(key)}
                  </NavLink>
                ))}
                <hr className="menu-sep" />
                <button type="button" className="menu-item" onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')} aria-label={t('nav.language')}>
                  <Icon name="globe" />
                  {lang === 'pt' ? 'English' : 'Português'}
                </button>
                <button type="button" className="menu-item" onClick={cycleTheme}>
                  <Icon name="sun" />
                  {t('nav.theme', { mode: t(`theme.${theme}` as MsgKey) })}
                </button>
                {user && (
                  <>
                    <hr className="menu-sep" />
                    <div className="menu-user">{user.name || user.email}</div>
                    <button type="button" className="menu-item" onClick={logout}>
                      <Icon name="logout" />
                      {t('nav.logout')}
                    </button>
                  </>
                )}
              </div>
            </div>
          </nav>
        </div>
      </header>
      <main className="page" id="main">
        {children}
      </main>
    </>
  );
}

/** Open research tasks, refreshed on every navigation so the nav badge follows edits. */
function useOpenTaskCount(pathname: string): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    api.fetchTasks({ status: 'open' }).then(
      (items) => live && setN(items.length),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [pathname]);
  return n;
}
