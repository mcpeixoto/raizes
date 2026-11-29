import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { InvitePreview } from '../api/types';
import { useAuth } from '../auth';
import { BrandMark } from '../components/Icon';
import { useI18n } from '../i18n';

const MIN_PASSWORD = 10;

/** Public: `/convite/:token`. The invitee picks a password and is signed in; no session needed. */
export function InvitePage() {
  const { t } = useI18n();
  const { token = '' } = useParams();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<InvitePreview | null | undefined>(undefined);
  const [blocked, setBlocked] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api.peekInvite(token).then(
      (p) => {
        if (!alive) return;
        setPreview(p);
        setName(p.name ?? '');
        setEmail(p.email ?? '');
      },
      (err) => {
        if (!alive) return;
        setBlocked(err instanceof ApiError && err.status === 429);
        setPreview(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD) return setError(t('invite.short'));
    if (password !== confirm) return setError(t('invite.mismatch'));
    setBusy(true);
    try {
      const user = await api.acceptInvite(token, { name: name.trim() || null, email: email.trim(), password });
      setUser(user);
      navigate('/', { replace: true });
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 404) setPreview(null);
      else if (status === 409) setError(t('invite.taken'));
      else if (status === 429) setError(t('invite.tooMany'));
      else setError(t('common.error', { msg: (err as Error).message }));
      setBusy(false);
    }
  }

  const head = (
    <h1 className="brand-lg">
      <BrandMark />
      {t('app.name')}
    </h1>
  );

  if (preview === undefined) return <p className="boot">Raízes…</p>;

  if (preview === null) {
    return (
      <main className="login">
        <div className="card login-card">
          {head}
          <p role="alert">{blocked ? t('invite.tooMany') : t('invite.invalid')}</p>
          <p>
            <Link to="/login">{t('invite.toLogin')}</Link>
          </p>
        </div>
      </main>
    );
  }

  const lede = preview.invited_by
    ? preview.tree_name
      ? t('invite.by', { by: preview.invited_by, tree: preview.tree_name })
      : t('invite.byNoTree', { by: preview.invited_by })
    : t('invite.generic');

  return (
    <main className="login">
      <form className="card login-card" onSubmit={submit}>
        {head}
        <p className="invite-lede">{lede}</p>
        <p className="muted">{t(preview.role === 'editor' ? 'invite.role.editor' : 'invite.role.viewer')}</p>
        <div className="field">
          <label htmlFor="invite-name">{t('invite.name')}</label>
          <input id="invite-name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="invite-email">{t('invite.email')}</label>
          <input id="invite-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="invite-password">{t('invite.password')}</label>
          <input
            id="invite-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            aria-describedby="invite-password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p id="invite-password-hint" className="hint">
            {t('invite.passwordHint')}
          </p>
        </div>
        <div className="field">
          <label htmlFor="invite-confirm">{t('invite.confirm')}</label>
          <input id="invite-confirm" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {t('invite.submit')}
        </button>
      </form>
    </main>
  );
}
