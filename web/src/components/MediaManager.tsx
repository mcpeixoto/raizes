import { useId, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { Media } from '../api/types';
import { useI18n } from '../i18n';

type Run = (fn: () => Promise<unknown>) => Promise<void>;

/** Editor controls under a person's gallery: main photo, details, unlink, delete. */
export function MediaManager({
  personId,
  personName,
  media,
  primaryId,
  run,
}: {
  personId: string;
  personName: string;
  media: Media[];
  primaryId: string | null;
  run: Run;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  const label = (m: Media) => m.title || m.original_name || t('media.untitled');
  return (
    <details className="media-manage">
      <summary>{t('media.manage')}</summary>
      <ul>
        {media.map((m) => {
          const title = label(m);
          const isPrimary = m.id === primaryId;
          return (
            <li key={m.id}>
              <div className="media-row">
                {m.mime.startsWith('image/') ? <img src={m.url} alt="" className="media-thumb" /> : <span className="media-thumb media-doc">{m.mime.split('/').pop()}</span>}
                <span className="media-row-title">
                  {title}
                  {m.date && <span className="muted"> · {m.date}</span>}
                  {isPrimary && <span className="badge">{t('media.primary')}</span>}
                </span>
                <span className="row-actions">
                  {!isPrimary && m.mime.startsWith('image/') && (
                    <button type="button" className="small" aria-label={t('media.setPrimaryOf', { title })} onClick={() => run(() => api.setPrimaryMedia(personId, m.id))}>
                      {t('media.setPrimary')}
                    </button>
                  )}
                  <button type="button" className="small" aria-label={t('media.editOf', { title })} onClick={() => setEditing(editing === m.id ? null : m.id)}>
                    {t('common.edit')}
                  </button>
                  <button
                    type="button"
                    className="small"
                    aria-label={t('media.unlinkOf', { title })}
                    onClick={() => {
                      if (!window.confirm(t('media.unlink.confirm', { title, name: personName }))) return;
                      void run(async () => {
                        if (isPrimary) await api.setPrimaryMedia(personId, null);
                        await api.unlinkMedia(m.id, { person_id: personId });
                      });
                    }}
                  >
                    {t('media.unlink')}
                  </button>
                  <button
                    type="button"
                    className="small danger"
                    aria-label={t('media.deleteOf', { title })}
                    onClick={() => {
                      if (!window.confirm(t('media.delete.confirm', { title }))) return;
                      void run(() => api.deleteMedia(m.id));
                    }}
                  >
                    {t('common.delete')}
                  </button>
                </span>
              </div>
              {editing === m.id && (
                <MediaFields
                  media={m}
                  onCancel={() => setEditing(null)}
                  onSubmit={async (patch) => {
                    await run(() => api.updateMedia(m.id, patch));
                    setEditing(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function MediaFields({
  media,
  onSubmit,
  onCancel,
}: {
  media: Media;
  onSubmit: (p: { title: string | null; description: string | null; date: string | null }) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [title, setTitle] = useState(media.title ?? '');
  const [description, setDescription] = useState(media.description ?? '');
  const [date, setDate] = useState(media.date ?? '');
  function submit(e: FormEvent) {
    e.preventDefault();
    void onSubmit({ title: title.trim() || null, description: description.trim() || null, date: date.trim() || null });
  }
  return (
    <form className="form card inset" onSubmit={submit}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`${id}-t`}>{t('media.title')}</label>
          <input id={`${id}-t`} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-d`}>{t('media.date')}</label>
          <input id={`${id}-d`} value={date} onChange={(e) => setDate(e.target.value)} aria-describedby={`${id}-h`} />
          <small id={`${id}-h`} className="hint">
            {t('form.dateHint')}
          </small>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${id}-desc`}>{t('media.description')}</label>
        <textarea id={`${id}-desc`} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="actions">
        <button type="submit" className="primary">
          {t('common.save')}
        </button>
        <button type="button" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
