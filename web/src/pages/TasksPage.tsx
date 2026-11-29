import { useState } from 'react';
import { api } from '../api/client';
import type { TaskStatus, TaskWithPerson } from '../api/types';
import { canEdit, useAuth } from '../auth';
import { PersonChip } from '../components/PersonChip';
import { EmptyState, PageHeader, Skeleton, useToast } from '../components/ui';
import { useAsync, useDebounced } from '../hooks';
import { useI18n } from '../i18n';

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = { open: 'doing', doing: 'done', done: 'open' };
const FILTERS: ('' | TaskStatus)[] = ['', 'open', 'doing', 'done'];

export function isConflict(task: { title: string }): boolean {
  return task.title.trimStart().startsWith('Conflito');
}

/** /tarefas: every research task in the tree, filterable by status. */
export function TasksPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const editable = canEdit(user);
  const [status, setStatus] = useState<'' | TaskStatus>('open');
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 250);
  const res = useAsync(() => api.fetchTasks({ status: status || undefined, q: dq || undefined }), [status, dq]);
  const [error, setError] = useState<string | null>(null);

  const notify = useToast();
  async function act(fn: () => Promise<unknown>, done?: string) {
    setError(null);
    try {
      await fn();
      res.reload();
      if (done) notify(done);
    } catch (e) {
      setError((e as Error).message);
      notify(t('common.error', { msg: (e as Error).message }), 'error');
    }
  }

  const items: TaskWithPerson[] = res.data ?? [];
  return (
    <div className="narrow tasks-page">
      <PageHeader title={t('tasks.title')} lede={t('tasks.help')} />
      <div className="row task-filters">
        <div className="segmented" role="group" aria-label={t('tasks.filter')}>
          {FILTERS.map((f) => (
            <button key={f || 'all'} type="button" className="small" aria-pressed={status === f} onClick={() => setStatus(f)}>
              {f ? t(`task.${f}`) : t('tasks.all')}
            </button>
          ))}
        </div>
        <label htmlFor="task-q" className="visually-hidden">
          {t('tasks.search')}
        </label>
        <input id="task-q" type="search" value={q} placeholder={t('tasks.search')} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <p className="error">{t('common.error', { msg: error })}</p>}
      {res.error && <p className="error">{t('common.error', { msg: res.error.message })}</p>}
      {res.loading && !res.data && <Skeleton lines={4} />}
      {res.data && items.length === 0 && <EmptyState icon="tasks">{t('tasks.empty')}</EmptyState>}
      {items.length > 0 && <p className="hint">{t('tasks.count', { n: items.length })}</p>}
      <ul className="task-board">
        {items.map((task) => {
          const conflict = isConflict(task);
          return (
            <li key={task.id} className={`card task task-${task.status}${conflict ? ' task-conflict' : ''}`} data-testid="task-row">
              <button
                type="button"
                className={`status status-${task.status}`}
                disabled={!editable}
                aria-label={t('task.toggle', { title: task.title })}
                onClick={() => act(() => api.updateTask(task.id, { status: NEXT_STATUS[task.status] }))}
              >
                {t(`task.${task.status}`)}
              </button>
              <div className="task-body">
                {conflict && <span className="badge badge-conflict">{t('tasks.conflict')}</span>}
                <span className="task-title">{task.title}</span>
                {task.notes && <p className="muted task-notes">{task.notes}</p>}
                {task.person ? <PersonChip p={task.person} /> : <span className="hint">{t('tasks.noPerson')}</span>}
              </div>
              {editable && (
                <button
                  type="button"
                  className="icon"
                  aria-label={t('tasks.delete', { title: task.title })}
                  onClick={() => {
                    if (!window.confirm(t('tasks.delete.confirm', { title: task.title }))) return;
                    void act(() => api.deleteTask(task.id), t('common.deleted'));
                  }}
                >
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
