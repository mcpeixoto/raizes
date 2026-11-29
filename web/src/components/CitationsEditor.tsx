import { useEffect, useId, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { PersonDetail, Source } from '../api/types';
import { useI18n, type MsgKey } from '../i18n';

type Cite = PersonDetail['citations'][number];
type Run = (fn: () => Promise<unknown>) => Promise<void>;

const QUALITIES = [0, 1, 2, 3];

/** The "Fontes" card: citations of this person, with add / edit / delete for editors. */
export function CitationsEditor({ personId, citations, editable, run }: { personId: string; citations: Cite[]; editable: boolean; run: Run }) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  if (!editable && citations.length === 0) return null;
  return (
    <section className="card" aria-labelledby="sources-h">
      <h2 id="sources-h">{t('person.sources')}</h2>
      {citations.length > 0 && (
        <ul className="sources">
          {citations.map((c) => (
            <li key={c.id}>
              <strong>{c.source.url ? <a href={c.source.url} target="_blank" rel="noreferrer">{c.source.title}</a> : c.source.title}</strong>
              {c.source.author && <span> — {c.source.author}</span>}
              {c.source.repository && <span className="muted"> · {c.source.repository}</span>}
              {c.page && <span className="muted">, {c.page}</span>}
              {c.quality != null && <span className="badge quality">{t(`cite.quality.${c.quality}` as MsgKey)}</span>}
              {c.text && <blockquote>{c.text}</blockquote>}
              {editable && editing !== c.id && (
                <span className="row-actions">
                  <button type="button" className="small" aria-label={t('cite.edit', { title: c.source.title })} onClick={() => setEditing(c.id)}>
                    {t('common.edit')}
                  </button>
                  <button
                    type="button"
                    className="small danger"
                    aria-label={t('cite.delete', { title: c.source.title })}
                    onClick={() => {
                      if (!window.confirm(t('cite.delete.confirm', { title: c.source.title }))) return;
                      void run(() => api.deleteCitation(c.id));
                    }}
                  >
                    {t('common.delete')}
                  </button>
                </span>
              )}
              {editing === c.id && (
                <CitationFields
                  initial={c}
                  onCancel={() => setEditing(null)}
                  onSubmit={async (fields) => {
                    // The API has no citation PATCH: write the new one first, then drop the old one.
                    await run(async () => {
                      await api.createCitation({ source_id: c.source_id, person_id: personId, ...fields });
                      await api.deleteCitation(c.id);
                    });
                    setEditing(null);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {editable &&
        (adding ? (
          <AddCitation
            personId={personId}
            run={run}
            onDone={() => setAdding(false)}
          />
        ) : (
          <button type="button" className="small" onClick={() => setAdding(true)}>
            + {t('cite.add')}
          </button>
        ))}
    </section>
  );
}

interface Fields {
  page: string | null;
  quality: number | null;
  text: string | null;
}

function useFields(initial?: Partial<Fields>) {
  const [page, setPage] = useState(initial?.page ?? '');
  const [quality, setQuality] = useState(initial?.quality == null ? '' : String(initial.quality));
  const [text, setText] = useState(initial?.text ?? '');
  const value: Fields = { page: page.trim() || null, quality: quality === '' ? null : Number(quality), text: text.trim() || null };
  return { page, setPage, quality, setQuality, text, setText, value };
}

function FieldInputs({ f }: { f: ReturnType<typeof useFields> }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`${id}-page`}>{t('cite.page')}</label>
          <input id={`${id}-page`} value={f.page} onChange={(e) => f.setPage(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-q`}>{t('cite.quality')}</label>
          <select id={`${id}-q`} value={f.quality} onChange={(e) => f.setQuality(e.target.value)}>
            <option value="">{t('cite.quality.none')}</option>
            {QUALITIES.map((q) => (
              <option key={q} value={String(q)}>
                {t(`cite.quality.${q}` as MsgKey)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${id}-text`}>{t('cite.text')}</label>
        <textarea id={`${id}-text`} rows={3} value={f.text} onChange={(e) => f.setText(e.target.value)} />
      </div>
    </>
  );
}

function CitationFields({ initial, onSubmit, onCancel }: { initial: Partial<Fields>; onSubmit: (f: Fields) => Promise<void>; onCancel: () => void }) {
  const { t } = useI18n();
  const f = useFields(initial);
  return (
    <form
      className="form card inset"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(f.value);
      }}
    >
      <FieldInputs f={f} />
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

function AddCitation({ personId, run, onDone }: { personId: string; run: Run; onDone: () => void }) {
  const { t } = useI18n();
  const id = useId();
  const [sources, setSources] = useState<Source[] | null>(null);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [sourceId, setSourceId] = useState('');
  const [title, setTitle] = useState('');
  const [repository, setRepository] = useState('');
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const f = useFields();

  useEffect(() => {
    let live = true;
    api.fetchSources().then(
      (s) => {
        if (!live) return;
        setSources(s);
        if (s.length === 0) setMode('new');
      },
      () => live && (setSources([]), setMode('new')),
    );
    return () => {
      live = false;
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'existing' ? !sourceId : !title.trim()) {
      setProblem(t('cite.needSource'));
      return;
    }
    setProblem(null);
    await run(async () => {
      const sid =
        mode === 'existing'
          ? sourceId
          : (await api.createSource({ title: title.trim(), repository: repository.trim() || null, url: url.trim() || null })).id;
      await api.createCitation({ source_id: sid, person_id: personId, ...f.value });
    });
    onDone();
  }

  return (
    <form className="form card inset" onSubmit={submit} aria-label={t('cite.add')}>
      <fieldset>
        <legend>{t('cite.source')}</legend>
        <label className="radio">
          <input type="radio" name={`${id}-mode`} checked={mode === 'existing'} disabled={sources?.length === 0} onChange={() => setMode('existing')} />{' '}
          {t('cite.existing')}
        </label>
        <label className="radio">
          <input type="radio" name={`${id}-mode`} checked={mode === 'new'} onChange={() => setMode('new')} /> {t('cite.new')}
        </label>
        {mode === 'existing' ? (
          <div className="field">
            <label htmlFor={`${id}-src`}>{t('cite.source')}</label>
            <select id={`${id}-src`} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
              <option value="">{sources ? t('cite.pick') : t('common.loading')}</option>
              {sources?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                  {s.repository ? ` — ${s.repository}` : ''}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="form-grid">
            {sources?.length === 0 && <p className="hint">{t('cite.noSources')}</p>}
            <div className="field">
              <label htmlFor={`${id}-title`}>{t('cite.title')}</label>
              <input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor={`${id}-repo`}>{t('cite.repository')}</label>
              <input id={`${id}-repo`} value={repository} onChange={(e) => setRepository(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor={`${id}-url`}>{t('cite.url')}</label>
              <input id={`${id}-url`} type="url" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
          </div>
        )}
      </fieldset>
      <FieldInputs f={f} />
      {problem && <p className="error">{problem}</p>}
      <div className="actions">
        <button type="submit" className="primary">
          {t('common.save')}
        </button>
        <button type="button" onClick={onDone}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
