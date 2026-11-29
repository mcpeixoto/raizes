import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { ImportReport } from '../api/types';
import { canEdit, useAuth } from '../auth';
import { Icon } from '../components/Icon';
import { PageHeader, useToast } from '../components/ui';
import { useI18n, type MsgKey } from '../i18n';

export function ImportPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const notify = useToast();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      setReport(await api.importFile(file, mode));
      notify(t('import.report'));
    } catch (err) {
      setError((err as Error).message);
      notify(t('common.error', { msg: (err as Error).message }), 'error');
    } finally {
      setBusy(false);
    }
  }

  const rows: [MsgKey, number][] = report
    ? [
        ['import.created', report.created],
        ['import.updated', report.updated],
        ['import.families', report.families_created],
        ['import.conflicts', report.conflicts],
        ['import.mediaImported', report.media_imported],
        ['import.mediaMissing', report.media_missing],
      ]
    : [];

  return (
    <div className="narrow">
      <PageHeader title={t('import.title')} />
      {canEdit(user) && (
        <form className="card form" onSubmit={submit}>
          <div className="field">
            <label htmlFor="import-file">{t('import.file')}</label>
            <input id="import-file" type="file" accept=".ged,.gedcom,.zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <fieldset>
            <legend>{t('import.mode')}</legend>
            <label className="radio">
              <input type="radio" name="mode" value="merge" checked={mode === 'merge'} onChange={() => setMode('merge')} /> {t('import.merge')}
            </label>
            <label className="radio">
              <input type="radio" name="mode" value="replace" checked={mode === 'replace'} onChange={() => setMode('replace')} /> {t('import.replace')}
            </label>
            {mode === 'replace' && <p className="warn">{t('import.replaceWarn')}</p>}
          </fieldset>
          <button type="submit" className="primary" disabled={!file || busy}>
            {busy ? t('import.running') : t('import.submit')}
          </button>
          {error && <p className="error">{t('common.error', { msg: error })}</p>}
        </form>
      )}
      {report && (
        <section className="card" aria-labelledby="report-h">
          <h2 id="report-h">{t('import.report')}</h2>
          <dl className="report">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{t(k)}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {report.warnings.length > 0 && (
            <>
              <h3>{t('import.warnings')}</h3>
              <ul className="warnings">
                {report.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      <section className="card">
        <h2>{t('export.title')}</h2>
        <div className="actions">
          <a className="button" href={api.exportGedUrl} download>
            <Icon name="download" />
            {t('export.ged')}
          </a>
          <a className="button" href={api.exportZipUrl} download>
            <Icon name="download" />
            {t('export.zip')}
          </a>
        </div>
      </section>
    </div>
  );
}
