import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { PersonSummary } from '../api/types';
import { Icon } from '../components/Icon';
import { EmptyState, Skeleton } from '../components/ui';
import { lifeSpan } from '../format';
import { useAsync } from '../hooks';
import { useI18n } from '../i18n';
import {
  DEFAULT_LAYOUT,
  MAX_GENERATIONS,
  MIN_GENERATIONS,
  ahnentafel,
  charsFit,
  fanNumbers,
  fanRadius,
  fitName,
  labelFor,
  segmentFor,
  segmentPath,
} from './fan';

const GEN_CHOICES = Array.from({ length: MAX_GENERATIONS - MIN_GENERATIONS + 1 }, (_, i) => MIN_GENERATIONS + i);
const DBL_MS = 280;
const PAD = 8;

function clampGenerations(v: string | null): number {
  const n = v == null ? NaN : parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(MAX_GENERATIONS, Math.max(MIN_GENERATIONS, n)) : 5;
}

/** `/leque/:id?`: the ancestors of one person as a half-circle fan. */
export function FanPage() {
  const { t } = useI18n();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const generations = clampGenerations(params.get('g'));

  // Same default root as the tree: the home person, else the first person listed.
  const root = useAsync<string | null>(
    async () =>
      id ??
      (await api.getSettings().then((s) => s?.home_person_id ?? null, () => null)) ??
      (await api.listPeople(undefined, 1)).items[0]?.id ??
      null,
    [id],
  );
  const tree = useAsync(async () => (root.data ? api.tree(root.data, generations - 1, 0) : null), [root.data, generations]);
  const slots = useMemo(() => (tree.data ? ahnentafel(tree.data, tree.data.root_id, generations) : null), [tree.data, generations]);
  const rootPerson = slots?.get(1);
  const query = params.toString() ? `?${params.toString()}` : '';

  return (
    <div className="fan-page">
      <div className="tree-toolbar">
        <h1>{t('fan.title')}</h1>
        {rootPerson && (
          <Link to={`/people/${rootPerson.id}`} className="badge">
            {rootPerson.display_name}
          </Link>
        )}
        <div className="tree-tools">
          <label>
            {t('fan.generations')}
            <select
              value={generations}
              onChange={(e) => {
                const next = new URLSearchParams(params);
                next.set('g', e.target.value);
                setParams(next, { replace: true });
              }}
            >
              {GEN_CHOICES.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          {rootPerson && (
            <Link className="button small" to={`/tree/${rootPerson.id}`}>
              <Icon name="tree" />
              {t('fan.openTree')}
            </Link>
          )}
        </div>
        <p className="muted tree-hint">{t('fan.hint')}</p>
      </div>
      {(root.loading || tree.loading) && !tree.data && <Skeleton lines={4} />}
      {root.data === null && (
        <EmptyState icon="fan" title={t('tree.empty')} actions={<Link className="button primary" to="/import">{t('home.emptyAction')}</Link>}>
          {t('tree.emptyHelp')}
        </EmptyState>
      )}
      {(root.error || tree.error) && <p className="error">{t('common.error', { msg: (root.error ?? tree.error)!.message })}</p>}
      {slots && rootPerson && (
        <FanChart
          slots={slots}
          generations={generations}
          onOpen={(pid) => navigate(`/people/${pid}`)}
          onCentre={(pid) => navigate(`/leque/${pid}${query}`)}
        />
      )}
    </div>
  );
}

interface FanChartProps {
  slots: Map<number, PersonSummary>;
  generations: number;
  onOpen: (id: string) => void;
  onCentre: (id: string) => void;
}

/** The SVG fan. Exported for tests. */
export function FanChart({ slots, generations, onOpen, onCentre }: FanChartProps) {
  const { t } = useI18n();
  const radius = fanRadius(generations);
  const cx = radius + PAD;
  const cy = radius + PAD;
  const width = 2 * (radius + PAD);
  const height = radius + 2 * PAD;
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const stage = useRef<HTMLElement>(null);
  // On phones the fan is wider than the screen: start with the root in view.
  useEffect(() => {
    const el = stage.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [generations]);
  const handlers = useRef({ onOpen, onCentre });
  handlers.current = { onOpen, onCentre };

  // One click opens, two re-centre: wait to see whether a second click comes.
  function click(pid: string, detail: number) {
    clearTimeout(timer.current);
    if (detail >= 2) {
      handlers.current.onCentre(pid);
      return;
    }
    timer.current = setTimeout(() => handlers.current.onOpen(pid), DBL_MS);
  }

  function key(e: KeyboardEvent, pid: string) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.shiftKey) handlers.current.onCentre(pid);
    else handlers.current.onOpen(pid);
  }

  const rootName = slots.get(1)?.display_name ?? '';
  return (
    <figure className="fan-stage" ref={stage}>
      <svg className="fan" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={t('fan.chart', { name: rootName })} data-testid="fan">
        {fanNumbers(generations).map((n) => {
          const seg = segmentFor(n, DEFAULT_LAYOUT);
          const d = segmentPath(seg, cx, cy);
          const p = slots.get(n);
          if (!p)
            return (
              <path key={n} d={d} className="fan-seg fan-empty" aria-hidden="true" data-n={n}>
                <title>{t('fan.unknown')}</title>
              </path>
            );
          const label = labelFor(seg, cx, cy);
          const years = lifeSpan(p);
          const chars = charsFit(label.length, label.fontSize);
          const name = fitName(p.display_name, chars);
          const showYears = years && (seg.generation <= 4 || label.length > 60);
          const lines = showYears ? [name, years] : [name];
          const lineH = label.fontSize * 1.15;
          const aria = [p.display_name, years, n > 1 ? (n % 2 === 0 ? t('fan.father') : t('fan.mother')) : null].filter(Boolean).join(', ');
          return (
            <g
              key={n}
              className={`fan-person sex-${p.sex}${n === 1 ? ' fan-root' : ''}`}
              tabIndex={0}
              role="link"
              aria-label={aria}
              data-n={n}
              onClick={(e) => click(p.id, e.detail)}
              onKeyDown={(e) => key(e, p.id)}
            >
              <title>{years ? `${p.display_name} (${years})` : p.display_name}</title>
              <path d={d} className="fan-seg" />
              <text
                transform={`translate(${label.x} ${label.y}) rotate(${label.rotate})`}
                textAnchor="middle"
                fontSize={label.fontSize}
                aria-hidden="true"
              >
                {lines.map((line, i) => (
                  <tspan key={i} x={0} y={(i - (lines.length - 1) / 2) * lineH} dominantBaseline="middle" className={i === 1 ? 'fan-years' : 'fan-name'}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
