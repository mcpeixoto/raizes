import { Link } from 'react-router-dom';
import type { PersonSummary } from '../api/types';
import { lifeSpan } from '../format';
import { Avatar } from './Avatar';

export function PersonChip({ p, note }: { p: PersonSummary; note?: string }) {
  const span = lifeSpan(p);
  return (
    <Link to={`/people/${p.id}`} className="chip">
      <Avatar name={p.display_name} sex={p.sex} url={p.photo_url} size={36} />
      <span className="chip-text">
        <span className="chip-name">{p.display_name}</span>
        {(span || note) && (
          <span className="chip-meta">
            {span}
            {span && note ? ' · ' : ''}
            {note}
          </span>
        )}
      </span>
    </Link>
  );
}
