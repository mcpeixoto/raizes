import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useHomePerson } from '../components/HomePerson';
import { Icon } from '../components/Icon';
import { EmptyState, Skeleton } from '../components/ui';
import { useAsync } from '../hooks';
import { useI18n } from '../i18n';
import { cardInnerHtml, toChartData, type ChartDatum } from './treeData';
import { canvasHeight, dimForTransform, readableFit, type TreeDim } from './treeView';
import 'family-chart/styles/family-chart.css';

function clampInt(v: string | null, def: number, min: number, max: number): number {
  const n = v == null ? NaN : parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

/** What the toolbar can ask the chart to do. */
interface ChartControls {
  fit: () => void;
  zoom: (factor: number) => void;
}

export function TreePage() {
  const { t } = useI18n();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [home] = useHomePerson();
  const up = clampInt(params.get('up'), 3, 1, 8);
  const down = clampInt(params.get('down'), 2, 0, 6);
  const siblings = params.get('sib') !== '0';
  const rootParam = id ?? params.get('root');
  const controls = useRef<ChartControls | null>(null);

  // With no root given, centre on the home person, else the first person the API lists.
  const root = useAsync<string | null>(
    async () =>
      rootParam ??
      (await api.getSettings().then((s) => s?.home_person_id ?? null, () => null)) ??
      (await api.listPeople(undefined, 1)).items[0]?.id ??
      null,
    [rootParam],
  );
  const tree = useAsync(async () => (root.data ? api.tree(root.data, up, down) : null), [root.data, up, down]);

  function setParam(key: string, v: string | null) {
    const next = new URLSearchParams(params);
    if (v === null) next.delete(key);
    else next.set(key, v);
    setParams(next, { replace: true });
  }

  const chartData = useMemo(() => (tree.data ? toChartData(tree.data) : []), [tree.data]);
  const rootName = tree.data?.people.find((p) => p.id === tree.data?.root_id)?.display_name;

  return (
    <div className="tree-page">
      <div className="tree-toolbar">
        <h1>{t('tree.title')}</h1>
        {rootName && tree.data && (
          <Link to={`/people/${tree.data.root_id}`} className="badge">
            {rootName}
          </Link>
        )}
        <div className="tree-tools">
          <label>
            {t('tree.up')}
            <select value={up} onChange={(e) => setParam('up', e.target.value)}>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            {t('tree.down')}
            <select value={down} onChange={(e) => setParam('down', e.target.value)}>
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={siblings} onChange={(e) => setParam('sib', e.target.checked ? null : '0')} />
            {t('tree.siblings')}
          </label>
          {home && (
            <button type="button" className="small secondary" disabled={root.data === home} onClick={() => navigate(`/tree/${home}?${params.toString()}`)}>
              <Icon name="target" />
              {t('tree.centreMe')}
            </button>
          )}
          {root.data && (
            <Link className="button small secondary" to={`/leque/${root.data}`}>
              <Icon name="fan" />
              {t('nav.fan')}
            </Link>
          )}
          <button type="button" className="small" onClick={() => controls.current?.fit()}>
            <Icon name="fit" />
            {t('tree.fit')}
          </button>
        </div>
        <p className="muted tree-hint">{t('tree.hint')}</p>
      </div>
      {(root.loading || tree.loading) && !tree.data && <Skeleton lines={4} />}
      {root.data === null && (
        <EmptyState icon="tree" title={t('tree.empty')} actions={<Link className="button primary" to="/import">{t('home.emptyAction')}</Link>}>
          {t('tree.emptyHelp')}
        </EmptyState>
      )}
      {(root.error || tree.error) && <p className="error">{t('common.error', { msg: (root.error ?? tree.error)!.message })}</p>}
      {tree.data && (
        <div className="tree-stage">
          <FamilyChart
            data={chartData}
            up={up}
            down={down}
            siblings={siblings}
            homeId={home}
            meLabel={t('tree.me')}
            controls={controls}
            onOpen={(pid) => navigate(`/people/${pid}`)}
            onCentre={(pid) => navigate(`/tree/${pid}?${params.toString()}`)}
          />
          <div className="tree-zoom">
            <button type="button" aria-label={t('tree.zoomIn')} title={t('tree.zoomIn')} onClick={() => controls.current?.zoom(1.3)}>
              <Icon name="plus" />
            </button>
            <button type="button" aria-label={t('tree.zoomOut')} title={t('tree.zoomOut')} onClick={() => controls.current?.zoom(1 / 1.3)}>
              <Icon name="minus" />
            </button>
            <button type="button" aria-label={t('tree.fit')} title={t('tree.fit')} onClick={() => controls.current?.fit()}>
              <Icon name="fit" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface ChartProps {
  data: ChartDatum[];
  up: number;
  down: number;
  siblings: boolean;
  homeId: string | null;
  meLabel: string;
  controls: React.MutableRefObject<ChartControls | null>;
  onOpen: (id: string) => void;
  onCentre: (id: string) => void;
}

const DBL_MS = 280;

function FamilyChart({ data, up, down, siblings, homeId, meLabel, controls, onOpen, onCentre }: ChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onOpen, onCentre });
  handlers.current = { onOpen, onCentre };
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || data.length === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fitTimer: ReturnType<typeof setTimeout> | undefined;
    let lastId: string | null = null;
    let observer: ResizeObserver | undefined;
    // family-chart pulls in d3; load it on demand so the rest of the app stays light.
    import('family-chart')
      .then((f3) => {
        if (cancelled) return;
        el.innerHTML = '';
        const chart = f3
          .createChart(el, data as unknown as Parameters<typeof f3.createChart>[1])
          .setTransitionTime(400)
          .setCardXSpacing(240)
          .setCardYSpacing(130)
          .setAncestryDepth(up)
          .setProgenyDepth(down)
          .setShowSiblingsOfMain(siblings)
          .setSingleParentEmptyCard(false);
        chart
          .setCardHtml()
          .setCardInnerHtmlCreator((d: { data: unknown }) => cardInnerHtml(d.data as ChartDatum, { homeId, meLabel }))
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
        const fit = (transition_time = 400) => chart.updateTree({ tree_position: 'fit', transition_time });
        // The first view, and the one after a resize: size the canvas to the content, then zoom out
        // only as far as card text stays readable, centred on the root when the tree is wider.
        const autoView = (transition_time = 0) => {
          const laid = chart.store.getTree() as unknown as { dim: TreeDim; data: { x: number; y: number; data: { id: string } }[] } | undefined;
          if (!laid?.dim || !laid.data.length) return;
          el.style.height = `${canvasHeight(el.clientWidth, window.innerHeight, laid.dim)}px`;
          const box = chart.svg.getBoundingClientRect();
          const view = { width: box.width, height: box.height };
          if (!view.width || !view.height) return;
          const main = laid.data.find((d) => d.data.id === data[0]?.id) ?? laid.data[0];
          const t = readableFit(view, laid.dim, main);
          f3.handlers.treeFit({ svg: chart.svg, svg_dim: view as DOMRect, tree_dim: dimForTransform(view, t) as never, transition_time });
        };
        controls.current = {
          fit: () => fit(),
          zoom: (amount) => {
            try {
              f3.handlers.manualZoom({ amount, svg: chart.svg, transition_time: 250 });
            } catch {
              // zoom not ready yet
            }
          },
        };
        // Lay out after the canvas has its size, then frame it.
        requestAnimationFrame(() => {
          if (cancelled) return;
          chart.updateTree({ initial: true, tree_position: 'fit' });
          autoView(0);
        });
        if (typeof ResizeObserver !== 'undefined') {
          // Our own height change also fires the observer; only a new width needs a new view.
          let lastWidth = el.clientWidth;
          observer = new ResizeObserver(() => {
            if (el.clientWidth === lastWidth) return;
            lastWidth = el.clientWidth;
            clearTimeout(fitTimer);
            fitTimer = setTimeout(() => !cancelled && autoView(0), 150);
          });
          observer.observe(el);
        }
      })
      .catch((e: Error) => !cancelled && setFailed(e.message));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(fitTimer);
      observer?.disconnect();
      controls.current = null;
      el.innerHTML = '';
    };
  }, [data, up, down, siblings, homeId, meLabel, controls]);

  if (failed) return <p className="error">{failed}</p>;
  return <div ref={ref} className="f3 tree-canvas" data-testid="tree-canvas" />;
}
