// Public landing page. Shows no family data: only what the software is and where its code lives.
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { PublicConfig } from '../api/types';
import { useI18n, type MsgKey } from '../i18n';
import './landing.css';

export const DEFAULT_REPO_URL = 'https://github.com/mcpeixoto/raizes';
export const INSTALL_COMMAND = `git clone ${DEFAULT_REPO_URL} && cd raizes && docker compose up -d`;

type Icon = 'import' | 'tree' | 'kin' | 'photo' | 'chat' | 'lock';

const FEATURES: [Icon, MsgKey, MsgKey][] = [
  ['import', 'landing.f1.title', 'landing.f1.body'],
  ['tree', 'landing.f2.title', 'landing.f2.body'],
  ['kin', 'landing.f3.title', 'landing.f3.body'],
  ['photo', 'landing.f4.title', 'landing.f4.body'],
  ['chat', 'landing.f5.title', 'landing.f5.body'],
  ['lock', 'landing.f6.title', 'landing.f6.body'],
];

const STEPS: [MsgKey, MsgKey][] = [
  ['landing.s1.title', 'landing.s1.body'],
  ['landing.s2.title', 'landing.s2.body'],
  ['landing.s3.title', 'landing.s3.body'],
];

const ICON_PATHS: Record<Icon, ReactNode> = {
  import: (
    <>
      <path d="M12 3v11" />
      <path d="m7.5 9.5 4.5 4.5 4.5-4.5" />
      <path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" />
    </>
  ),
  tree: (
    <>
      <circle cx="12" cy="5" r="2" />
      <circle cx="6" cy="18" r="2" />
      <circle cx="18" cy="18" r="2" />
      <path d="M12 7v4M6 16v-2.5c0-1 .8-1.5 1.5-1.5h9c.8 0 1.5.6 1.5 1.5V16" />
    </>
  ),
  kin: (
    <>
      <circle cx="7" cy="9" r="3" />
      <circle cx="17" cy="9" r="3" />
      <path d="M2.5 20c.6-3 2.3-5 4.5-5s3.9 2 4.5 5M12.5 20c.6-3 2.3-5 4.5-5s3.9 2 4.5 5" />
      <path d="M10 9h4" strokeDasharray="1.5 1.5" />
    </>
  ),
  photo: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <circle cx="8.5" cy="10" r="1.5" />
      <path d="m3.5 17 5-4.5 3.5 3 3-2.5 5.5 4.5" />
    </>
  ),
  chat: (
    <>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z" />
      <path d="M8 9h8M8 12h5" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="1.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      <path d="M12 14.5v2.5" />
    </>
  ),
};

function FeatureIcon({ name }: { name: Icon }) {
  return (
    <svg className="lp-icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
      {ICON_PATHS[name]}
    </svg>
  );
}

/** A small tree above a ground line, its roots spreading below. Decorative line-art. */
function RootsArt() {
  return (
    <svg className="lp-art" viewBox="0 0 320 340" aria-hidden="true" focusable="false">
      <g className="lp-art-crown">
        <path d="M160 180V96" />
        <path d="M160 140c-14-8-26-20-34-38" />
        <path d="M160 124c14-8 26-22 32-42" />
        <path d="M160 156c-22-2-42-10-58-26" />
        <path d="M160 150c22-2 42-12 56-30" />
        <path d="M126 102c-4-10-4-20 0-30" />
        <path d="M192 82c6-8 14-14 24-16" />
        {[
          [160, 88, 0], [126, 70, -20], [118, 96, -50], [192, 78, 25], [218, 64, 60],
          [102, 128, -70], [216, 118, 70], [142, 112, -35], [178, 106, 35], [146, 80, -10],
          [174, 72, 15], [100, 108, -60], [230, 100, 75],
        ].map(([x, y, r]) => (
          <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="5" ry="10" transform={`rotate(${r} ${x} ${y})`} />
        ))}
      </g>
      <path className="lp-art-ground" d="M40 182c40-4 80-2 120-2s80-2 120 2" />
      <g className="lp-art-roots">
        <path d="M160 180c0 30-4 60-2 96 1 16 4 28 8 40" />
        <path d="M160 190c-18 14-40 22-54 44-8 12-10 28-20 40" />
        <path d="M160 190c20 12 44 20 58 40 10 14 12 30 24 44" />
        <path d="M158 214c-14 8-30 10-44 4" />
        <path d="M162 222c16 6 32 4 46-4" />
        <path d="M106 234c-14-4-30 0-44 10" />
        <path d="M218 230c14-4 30-2 42 8" />
        <path d="M159 260c-10 10-14 22-26 30" />
        <path d="M159 270c10 8 18 18 30 22" />
        <path d="M86 274c-6 8-14 14-24 16" />
        <path d="M242 274c4 10 10 16 20 20" />
      </g>
      <g className="lp-art-nodes">
        {[
          [86, 274], [242, 274], [133, 290], [189, 292], [166, 316], [62, 244], [260, 238], [114, 218], [208, 218],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="3.5" />
        ))}
      </g>
    </svg>
  );
}

export function LandingPage({ config: given }: { config?: PublicConfig | null }) {
  const { t, lang, setLang } = useI18n();
  const [fetched, setFetched] = useState<PublicConfig | null>(null);
  useEffect(() => {
    if (given) return;
    let alive = true;
    api.getPublicConfig().then(
      (c) => alive && setFetched(c),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [given]);
  const config = given ?? fetched;
  const repoUrl = config?.repo_url || DEFAULT_REPO_URL;

  return (
    <div className="lp">
      <header className="lp-top">
        <span className="lp-brand">{t('landing.title')}</span>
        <nav className="lp-top-nav" aria-label={t('nav.menu')}>
          <button type="button" className="lp-lang" onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')} aria-label={t('nav.language')}>
            {lang === 'pt' ? 'EN' : 'PT'}
          </button>
          <Link className="lp-top-login" to="/login">
            {t('landing.cta.login')}
          </Link>
        </nav>
      </header>

      <main id="lp-main">
        <section className="lp-hero" aria-labelledby="lp-title">
          <div className="lp-hero-text">
            <h1 id="lp-title" className="lp-title">
              {t('landing.title')}
            </h1>
            <p className="lp-subtitle">{t('landing.subtitle')}</p>
            <p className="lp-body">{t('landing.body')}</p>
            <div className="lp-actions">
              <a className="lp-btn lp-btn-primary" href={repoUrl} rel="noopener noreferrer">
                {t('landing.cta.github')}
              </a>
              <Link className="lp-btn lp-btn-ghost" to="/login">
                {t('landing.cta.login')}
              </Link>
            </div>
          </div>
          <RootsArt />
        </section>

        <section className="lp-section" aria-labelledby="lp-features">
          <h2 id="lp-features" className="lp-h2">
            {t('landing.features.title')}
          </h2>
          <ul className="lp-features">
            {FEATURES.map(([icon, title, body]) => (
              <li key={title} className="lp-card">
                <FeatureIcon name={icon} />
                <h3 className="lp-h3">{t(title)}</h3>
                <p>{t(body)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="lp-section" aria-labelledby="lp-how">
          <h2 id="lp-how" className="lp-h2">
            {t('landing.how.title')}
          </h2>
          <ol className="lp-steps">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="lp-step">
                <span className="lp-step-n" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <h3 className="lp-h3">{t(title)}</h3>
                  <p>{t(body)}</p>
                </div>
              </li>
            ))}
          </ol>
          <figure className="lp-code">
            <figcaption className="lp-code-label">{t('landing.install.label')}</figcaption>
            <pre tabIndex={0}>
              <code data-testid="lp-install">{INSTALL_COMMAND}</code>
            </pre>
          </figure>
        </section>
      </main>

      <footer className="lp-footer">
        <p>{t('landing.footer')}</p>
        <p className="lp-footer-links">
          <a href={repoUrl} rel="noopener noreferrer">
            {t('landing.footer.github')}
          </a>
          {config?.version && <span>{t('landing.footer.version', { version: config.version })}</span>}
        </p>
      </footer>
    </div>
  );
}
