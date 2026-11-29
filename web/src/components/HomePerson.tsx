import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Kinship } from '../api/types';
import { useI18n } from '../i18n';

/** The tree's "me" person from /api/settings; null when unset or unreachable. */
export function useHomePerson(): [string | null, (id: string) => Promise<void>] {
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.getSettings().then(
      (s) => live && setHome(s?.home_person_id ?? null),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  async function set(id: string) {
    const s = await api.updateSettings({ home_person_id: id });
    setHome(s?.home_person_id ?? id);
  }
  return [home, set];
}

/** "Parentesco comigo: …" under the name, when a home person is set and this is someone else. */
export function KinshipToMe({ home, personId }: { home: string | null; personId: string }) {
  const { t, lang } = useI18n();
  const [k, setK] = useState<Kinship | null>(null);
  useEffect(() => {
    setK(null);
    if (!home || home === personId) return;
    let live = true;
    api.kinship(home, personId).then(
      (r) => live && setK(r),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [home, personId]);
  if (!home) return null;
  if (home === personId) return <p className="kinship-me">{t('me.isMe')}</p>;
  if (!k) return null;
  const label = k.kind === 'none' ? t('me.none') : lang === 'en' ? k.label_en : k.label_pt;
  return (
    <p className="kinship-me" data-testid="kinship-me">
      {t('me.kinship', { label })}
    </p>
  );
}
