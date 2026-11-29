import { useEffect } from 'react';
import type { Media } from '../api/types';
import { useI18n } from '../i18n';

interface Props {
  items: Media[];
  index: number;
  onClose: () => void;
  onIndex: (i: number) => void;
}

export function Lightbox({ items, index, onClose, onIndex }: Props) {
  const { t } = useI18n();
  const m = items[index];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onIndex((index + 1) % items.length);
      if (e.key === 'ArrowLeft') onIndex((index - 1 + items.length) % items.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, items.length, onClose, onIndex]);
  if (!m) return null;
  const isImage = m.mime.startsWith('image/');
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={m.title ?? m.original_name ?? ''} onClick={onClose}>
      <figure onClick={(e) => e.stopPropagation()}>
        {isImage ? (
          <img src={m.url} alt={m.title ?? m.original_name ?? ''} />
        ) : (
          <a className="button" href={m.url} target="_blank" rel="noreferrer">
            {m.original_name ?? m.file_name}
          </a>
        )}
        <figcaption>
          <strong>{m.title ?? m.original_name}</strong>
          {m.date && <span> · {m.date}</span>}
          {m.place && <span> · {m.place}</span>}
          {m.description && <p>{m.description}</p>}
        </figcaption>
        <div className="lightbox-nav">
          {items.length > 1 && (
            <button type="button" onClick={() => onIndex((index - 1 + items.length) % items.length)} aria-label="‹">
              ‹
            </button>
          )}
          <button type="button" onClick={onClose}>
            {t('common.close')}
          </button>
          {items.length > 1 && (
            <button type="button" onClick={() => onIndex((index + 1) % items.length)} aria-label="›">
              ›
            </button>
          )}
        </div>
      </figure>
    </div>
  );
}

export function MediaGrid({ items, onOpen }: { items: Media[]; onOpen: (i: number) => void }) {
  return (
    <ul className="media-grid">
      {items.map((m, i) => (
        <li key={m.id}>
          <button type="button" className="media-tile" onClick={() => onOpen(i)} aria-label={m.title ?? m.original_name ?? m.file_name}>
            {m.mime.startsWith('image/') ? (
              <img src={m.url} alt="" loading="lazy" />
            ) : (
              <span className="media-doc">{(m.original_name ?? m.file_name).split('.').pop()?.toUpperCase()}</span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
