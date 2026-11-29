import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { CreatedInvite, CreatedToken, Invite, InviteRole, Role } from '../api/types';
import { canEdit, useAuth } from '../auth';
import { PageHeader, useToast } from '../components/ui';
import { formatDateTime } from '../format';
import { useAsync } from '../hooks';
import { useI18n, type MsgKey } from '../i18n';

export function mcpSnippet(origin: string, token: string): string {
  return JSON.stringify(
    { mcpServers: { raizes: { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${token}` } } } },
    null,
    2,
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="small"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          // clipboard blocked: the text is still selectable on screen
        }
      }}
    >
      {done ? t('common.copied') : t('common.copy')}
    </button>
  );
}

/** The tree's display name (PATCH /api/settings), shown on the home page. */
function TreeNameCard() {
  const { t } = useI18n();
  const notify = useToast();
  const settings = useAsync(() => api.getSettings().catch(() => null), []);
  const [name, setName] = useState<string | null>(null);
  const value = name ?? settings.data?.tree_name ?? '';
  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api.updateSettings({ tree_name: value.trim() || null });
      notify(t('common.saved'));
    } catch (err) {
      notify(t('common.error', { msg: (err as Error).message }), 'error');
    }
  }
  if (settings.data === null) return null;
  return (
    <section className="card" aria-labelledby="tree-h">
      <h2 id="tree-h">{t('settings.tree')}</h2>
      <form className="row" onSubmit={save}>
        <label htmlFor="tree-name" className="visually-hidden">
          {t('settings.treeName')}
        </label>
        <input id="tree-name" value={value} placeholder={t('settings.treeName')} aria-describedby="tree-name-hint" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="primary">
          {t('common.save')}
        </button>
      </form>
      <p id="tree-name-hint" className="hint">
        {t('settings.treeName.hint')}
      </p>
    </section>
  );
}

type InviteState = 'pending' | 'used' | 'expired';

export function inviteState(inv: Pick<Invite, 'used_at' | 'expires_at'>, nowMs = Date.now()): InviteState {
  if (inv.used_at) return 'used';
  return Date.parse(inv.expires_at) <= nowMs ? 'expired' : 'pending';
}

/** Owner only: one-time links for relatives. Nothing is sent from here; the owner copies the link. */
function InvitesCard() {
  const { t, lang } = useI18n();
  const invites = useAsync(() => api.listInvites().catch(() => null), []);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('viewer');
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setCreated(await api.createInvite({ name: name.trim() || null, email: email.trim() || null, role }));
      setName('');
      setEmail('');
      invites.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (invites.data === null) return null;
  const message = created ? t('invites.messageText', { url: created.url }) : '';

  return (
    <section className="card" aria-labelledby="invites-h">
      <h2 id="invites-h">{t('invites.title')}</h2>
      <p className="muted">{t('invites.help')}</p>
      <form className="invite-form" onSubmit={create}>
        <div className="field">
          <label htmlFor="invite-name">{t('invites.name')}</label>
          <input id="invite-name" value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="invite-email">{t('invites.email')}</label>
          <input id="invite-email" type="email" value={email} autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="invite-role">{t('invites.role')}</label>
          <select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as InviteRole)}>
            <option value="viewer">{t('invites.role.viewer')}</option>
            <option value="editor">{t('invites.role.editor')}</option>
          </select>
        </div>
        <button type="submit" className="primary" disabled={busy}>
          {t('invites.create')}
        </button>
      </form>
      {error && <p className="error">{t('common.error', { msg: error })}</p>}

      {created && (
        <div className="token-once" role="status">
          <p className="warn">{t('invites.once')}</p>
          <h3>{t('invites.link')}</h3>
          <div className="row">
            <code className="token" data-testid="invite-url">
              {created.url}
            </code>
            <CopyButton text={created.url} label={t('invites.copyLink')} />
          </div>
          <h3>{t('invites.message')}</h3>
          <pre className="snippet wrap" data-testid="invite-message">
            {message}
          </pre>
          <div className="actions">
            <CopyButton text={message} label={t('invites.copyMessage')} />
            <button type="button" className="small" onClick={() => setCreated(null)}>
              {t('common.close')}
            </button>
          </div>
        </div>
      )}

      <h3>{t('invites.list')}</h3>
      {invites.data && invites.data.length === 0 && <p className="muted">{t('invites.none')}</p>}
      <ul className="token-list" aria-label={t('invites.list')}>
        {invites.data?.map((inv) => {
          const state = inviteState(inv);
          const label = inv.name ?? inv.email ?? t('invites.unnamed');
          const date = formatDateTime(state === 'used' ? inv.used_at! : inv.expires_at, lang);
          return (
            <li key={inv.id}>
              <span>
                <strong>{label}</strong>
                {inv.name && inv.email && <span className="muted"> {inv.email}</span>}
                <span className="muted">
                  {' '}
                  · {t(`invites.role.${inv.role}` as MsgKey)} · {t(`invites.${state}` as MsgKey, { date })}
                </span>
              </span>
              {state === 'pending' && (
                <button
                  type="button"
                  className="small danger"
                  onClick={async () => {
                    if (!window.confirm(t('invites.revokeConfirm', { name: label }))) return;
                    try {
                      await api.revokeInvite(inv.id);
                    } catch (err) {
                      setError((err as Error).message);
                    }
                    invites.reload();
                  }}
                >
                  {t('invites.revoke')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function SettingsPage() {
  const { t, lang, setLang } = useI18n();
  const { user } = useAuth();
  const tokens = useAsync(() => api.listTokens(), []);
  const isOwner = user?.role === 'owner';
  const users = useAsync(() => (isOwner ? api.listUsers().catch(() => null) : Promise.resolve(null)), [isOwner]);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      setCreated(await api.createToken(name.trim()));
      setName('');
      tokens.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const snippet = created ? mcpSnippet(window.location.origin, created.token) : '';

  return (
    <div className="narrow">
      <PageHeader title={t('settings.title')} />

      {canEdit(user) && <TreeNameCard />}

      <section className="card">
        <h2>
          <label htmlFor="lang">{t('nav.language')}</label>
        </h2>
        <select id="lang" value={lang} onChange={(e) => setLang(e.target.value as 'pt' | 'en')}>
          <option value="pt">Português</option>
          <option value="en">English</option>
        </select>
      </section>

      <section className="card" aria-labelledby="tokens-h">
        <h2 id="tokens-h">{t('settings.tokens')}</h2>
        <p className="muted">{t('settings.tokens.help')}</p>
        <form className="row" onSubmit={create}>
          <label htmlFor="token-name" className="visually-hidden">
            {t('settings.tokens.name')}
          </label>
          <input id="token-name" value={name} placeholder={t('settings.tokens.name')} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="primary">
            {t('settings.tokens.create')}
          </button>
        </form>
        {error && <p className="error">{t('common.error', { msg: error })}</p>}

        {created && (
          <div className="token-once" role="status">
            <p className="warn">{t('settings.tokens.once')}</p>
            <div className="row">
              <code className="token" data-testid="new-token">
                {created.token}
              </code>
              <CopyButton text={created.token} label={`${t('common.copy')} token`} />
            </div>
            <h3>{t('settings.tokens.mcp')}</h3>
            <pre className="snippet" data-testid="mcp-snippet">
              {snippet}
            </pre>
            <div className="actions">
              <CopyButton text={snippet} label={`${t('common.copy')} MCP`} />
              <button type="button" className="small" onClick={() => setCreated(null)}>
                {t('common.close')}
              </button>
            </div>
          </div>
        )}

        <ul className="token-list">
          {tokens.data?.map((tok) => (
            <li key={tok.id}>
              <span>
                <strong>{tok.name}</strong>
                <span className="muted">
                  {' '}
                  · {t('settings.tokens.created')} {formatDateTime(tok.created_at, lang)} · {t('settings.tokens.lastUsed')}{' '}
                  {tok.last_used_at ? formatDateTime(tok.last_used_at, lang) : t('settings.tokens.never')}
                </span>
              </span>
              <button
                type="button"
                className="small danger"
                onClick={async () => {
                  if (!window.confirm(t('settings.tokens.revokeConfirm', { name: tok.name }))) return;
                  try {
                    await api.revokeToken(tok.id);
                  } catch (err) {
                    setError((err as Error).message);
                  }
                  tokens.reload();
                }}
              >
                {t('settings.tokens.revoke')}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {isOwner && <InvitesCard />}

      {isOwner && users.data && (
        <section className="card" aria-labelledby="users-h">
          <h2 id="users-h">{t('settings.users')}</h2>
          <ul className="token-list">
            {users.data.map((u) => (
              <li key={u.id}>
                <span>
                  <strong>{u.name ?? u.email}</strong> <span className="muted">{u.email}</span>
                </span>
                <span className="badge">{t(`settings.role.${u.role as Role}` as MsgKey)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
