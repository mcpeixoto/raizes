import type { Sex } from '../api/types';
import { initials } from '../format';

interface Props {
  name: string;
  sex: Sex;
  url?: string | null;
  size?: number;
}

/** Photo when there is one, otherwise initials on a tint that follows sex. */
export function Avatar({ name, sex, url, size = 40 }: Props) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  if (url) return <img className="avatar" src={url} alt={name} style={style} loading="lazy" />;
  return (
    <span className={`avatar avatar-${sex}`} style={style} role="img" aria-label={name}>
      {initials(name)}
    </span>
  );
}
