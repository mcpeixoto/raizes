import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { PersonSummary } from '../api/types';
import { Lightbox, MediaGrid } from '../components/Lightbox';
import { PersonPicker } from '../components/PersonPicker';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import { useAsync } from '../hooks';
import { useI18n } from '../i18n';

export function GalleryPage() {
  const { t } = useI18n();
  const [person, setPerson] = useState<PersonSummary | null>(null);
  const media = useAsync(() => api.listMedia(person?.id), [person?.id]);
  const [open, setOpen] = useState<number | null>(null);
  const items = media.data ?? [];
  return (
    <div>
      <PageHeader title={t('gallery.title')} />
      <div className="row gallery-filter">
        <PersonPicker label={t('gallery.filter')} onPick={setPerson} />
        {person && (
          <p>
            <Link to={`/people/${person.id}`}>{person.display_name}</Link>{' '}
            <button type="button" className="small" onClick={() => setPerson(null)}>
              {t('gallery.all')}
            </button>
          </p>
        )}
      </div>
      {media.loading && !media.data && <Skeleton lines={3} />}
      {media.error && <p className="error">{t('common.error', { msg: media.error.message })}</p>}
      {media.data && items.length === 0 && <EmptyState icon="image">{t('gallery.empty')}</EmptyState>}
      <MediaGrid items={items} onOpen={setOpen} />
      {open !== null && <Lightbox items={items} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}
