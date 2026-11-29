import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAsync } from '../hooks';
import { useI18n } from '../i18n';
import { toChartData, type ChartDatum } from './treeData';
import 'family-chart/styles/family-chart.css';

function clampInt(v: string | null, def: number, min: number, max: number): number {
  const n = v == null ? NaN : parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

export function TreePage() {
  const { t } = useI18n();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const up = clampInt(params.get('up'), 3, 1, 8);
  const down = clampInt(params.get('down'), 2, 0, 6);
  const rootParam = id ?? params.get('root');

  // With no root given, centre on the first person the API lists.
  const root = useAsync<string | null>(
    async () => rootParam ?? (await api.listPeople(undefined, 1)).items[0]?.id ?? null,
    [rootParam],
  );
  const tree = useAsync(async () => (root.data ? api.tree(root.data, up, down) : null), [root.data, up, down]);

  function setDepth(key: 'up' | 'down', v: number) {
    const next = new URLSearchParams(params);
    next.set(key, String(v));
    setParams(next, { replace: true });
  }

  return (
    <div className="tree-page">
      <div className="tree-toolbar">
        <h1>{t('tree.title')}</h1>
        <label>
          {t('tree.up')}
          <select value={up} onChange={(e) => setDepth('up', Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          {t('tree.down')}
          <select value={down} onChange={(e) => setDepth('down', Number(e.target.value))}>
            {[0, 1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <p className="muted tree-hint">{t('tree.hint')}</p>
      </div>
      {(root.loading || tree.loading) && !tree.data && <p className="muted">{t('common.loading')}</p>}
      {root.data === null && <p className="card">{t('tree.empty')}</p>}
      {(root.error || tree.error) && <p className="error">{t('common.error', { msg: (root.error ?? tree.error)!.message })}</p>}
      {tree.data && (
        <FamilyChart
          data={toChartData(tree.data)}
          up={up}
          down={down}
          onOpen={(pid) => navigate(`/people/${pid}`)}
          onCentre={(pid) => navigate(`/tree/${pid}?${params.toString()}`)}
        />
      )}
    </div>
  );
}

interface ChartProps {
  data: ChartDatum[];
  up: number;
  down: number;
  onOpen: (id: string) => void;
  onCentre: (id: string) => void;
}

const DBL_MS = 280;

function FamilyChart({ data, up, down, onOpen, onCentre }: ChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onOpen, onCentre });
  handlers.current = { onOpen, onCentre };
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || data.length === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastId: string | null = null;
    // family-chart pulls in d3; load it on demand so the rest of the app stays light.
    import('family-chart')
      .then((f3) => {
        if (cancelled) return;
        el.innerHTML = '';
        const chart = f3
          .createChart(el, data as unknown as Parameters<typeof f3.createChart>[1])
          .setTransitionTime(400)
          .setCardXSpacing(250)
          .setCardYSpacing(150)
          .setAncestryDepth(up)
          .setProgenyDepth(down)
          .setShowSiblingsOfMain(true)
          .setSingleParentEmptyCard(false);
        chart
          .setCardHtml()
          .setCardDisplay([['name'], ['years']])
          .setCardImageField('avatar')
          .setOnCardClick((_e: MouseEvent, d: { data: { id: string } }) => {
            // One click opens the person, two re-centre: wait to see whether a second click comes.
            const pid = d.data.id;
            if (timer && lastId === pid) {
              clearTimeout(timer);
              timer = undefined;
              handlers.current.onCentre(pid);
              return;
            }
            lastId = pid;
            clearTimeout(timer);
            timer = setTimeout(() => {
              timer = undefined;
              handlers.current.onOpen(pid);
            }, DBL_MS);
          });
        // Fit after layout settles: family-chart measures the canvas when it fits the tree.
        requestAnimationFrame(() => !cancelled && chart.updateTree({ initial: true }));
      })
      .catch((e: Error) => !cancelled && setFailed(e.message));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      el.innerHTML = '';
    };
  }, [data, up, down]);

  if (failed) return <p className="error">{failed}</p>;
  return <div ref={ref} className="f3 tree-canvas" data-testid="tree-canvas" />;
}
