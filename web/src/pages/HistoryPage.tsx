import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { AuditEntry } from '../api/types';
import { canEdit, useAuth } from '../auth';
import { actorText, canUndo, describe } from '../auditText';
import { formatDateTime } from '../format';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import { useAsync } from '../hooks';
import { useI18n } from '../i18n';

export const HISTORY_PAGE_SIZE = 50;

/** /historico: the audit log, newest first, with "Anular" per row. */
export function HistoryPage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const editable = canEdit(user);
  const [page, setPage] = useState(0);
  const res = useAsync(() => api.fetchAudit({ limit: HISTORY_PAGE_SIZE, offset: page * HISTORY_PAGE_SIZE }), [page]);
  const [names, setNames] = useState<{ tokens: Record<string, string>; users: Record<string, string> }>({ tokens: {}, users: {} });
  const [notice, setNotice] = useState<{ id: number; kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  // Token and user names are owner-only; everyone else sees short ids.
  useEffect(() => {
    if (user?.role !== 'owner') return;
    let live = true;
    Promise.all([api.listTokens().catch(() => []), api.listUsers().catch(() => [])]).then(([tokens, users]) => {
      if (!live) return;
      const tk = Array.isArray(tokens) ? tokens : ((tokens as { items?: typeof tokens }).items ?? []);
      setNames({
        tokens: Object.fromEntries(tk.map((x) => [x.id, x.name])),
        users: Object.fromEntries(users.map((u) => [u.id, u.name || u.email])),
      });
    });
    return () => {
      live = false;
    };
  }, [user?.role]);

  async function undo(a: AuditEntry, what: string) {
    if (!window.confirm(t('history.undo.confirm', { what }))) return;
    setBusy(a.id);
    setNotice(null);
    try {
      await api.undoAudit(a.id);
      setNotice({ id: a.id, kind: 'ok', text: t('history.undone') });
      res.reload();
    } catch (e) {
      const text =
        e instanceof ApiError && e.status === 409
          ? t('history.conflict')
          : e instanceof ApiError && e.status === 400
            ? t('history.cannot')
            : t('common.error', { msg: (e as Error).message });
      setNotice({ id: a.id, kind: 'error', text });
    } finally {
      setBusy(null);
    }
  }

  const items = res.data ?? [];
  return (
    <div className="narrow history-page">
      <PageHeader title={t('history.title')} lede={t('history.help')} />
      {notice?.kind === 'ok' && (
        <p className="notice" role="status">
          {notice.text}
        </p>
      )}
      {res.error && <p className="error">{t('common.error', { msg: res.error.message })}</p>}
      {res.loading && !res.data && <Skeleton lines={6} />}
      {res.data && items.length === 0 && <EmptyState icon="history">{t(page === 0 ? 'history.empty' : 'common.none')}</EmptyState>}
      <ul className={`audit history${items.length > 0 ? ' card history-list' : ''}`}>
        {items.map((a) => {
          const what = describe(t, a);
          return (
            <li key={a.id} data-testid="history-row">
              <time dateTime={a.at}>{formatDateTime(a.at, lang)}</time>
              <span className="history-text">
                <span className="muted">{actorText(t, a.actor, user, names)}</span> ·{' '}
                {a.entity === 'person' && a.entity_id && a.action !== 'delete' ? <Link to={`/people/${a.entity_id}`}>{what}</Link> : what}
                {notice?.kind === 'error' && notice.id === a.id && (
                  <span className="error history-error" role="alert">
                    {notice.text}
                  </span>
                )}
              </span>
              {editable && canUndo(a) && (
                <button
                  type="button"
                  className="small"
                  disabled={busy === a.id}
                  aria-label={t('history.undoOf', { what })}
                  onClick={() => undo(a, what)}
                >
                  {t('history.undo')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="actions pager">
        <button type="button" className="small" disabled={page === 0} onClick={() => setPage(page - 1)}>
          ‹ {t('history.newer')}
        </button>
        <span className="muted">{t('history.page', { n: page + 1 })}</span>
        <button type="button" className="small" disabled={items.length < HISTORY_PAGE_SIZE} onClick={() => setPage(page + 1)}>
          {t('history.older')} ›
        </button>
      </div>
    </div>
  );
}
