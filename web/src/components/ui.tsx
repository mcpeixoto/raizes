import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { Icon, type IconName } from './Icon';

/** Grey shimmering placeholders shown while a request is in flight. */
export function Skeleton({ lines = 3, title = false, avatar = false, label }: { lines?: number; title?: boolean; avatar?: boolean; label?: string }) {
  const { t } = useI18n();
  return (
    <div className="skeleton" aria-busy="true" aria-label={label ?? t('common.loading')}>
      {title && <span className="sk sk-title" />}
      {Array.from({ length: lines }, (_, i) =>
        avatar ? (
          <span key={i} className="sk-row">
            <span className="sk sk-circle" style={{ width: 36, height: 36 }} />
            <span className="sk" style={{ maxWidth: `${70 - ((i * 13) % 30)}%` }} />
          </span>
        ) : (
          <span key={i} className="sk" style={{ width: `${92 - ((i * 17) % 40)}%` }} />
        ),
      )}
    </div>
  );
}

/** A whole-page placeholder: title, a band and a few cards. */
export function PageSkeleton() {
  const { t } = useI18n();
  return (
    <div className="skeleton" aria-busy="true" aria-label={t('common.loading')}>
      <span className="sk sk-title" />
      <span className="sk sk-block" />
      <span className="sk" style={{ width: '80%' }} />
      <span className="sk" style={{ width: '65%' }} />
    </div>
  );
}

export function EmptyState({ icon, title, children, actions, compact }: { icon?: IconName; title?: string; children?: ReactNode; actions?: ReactNode; compact?: boolean }) {
  return (
    <div className={`empty${compact ? ' compact' : ''}`}>
      {icon && !compact && <Icon name={icon} className="empty-icon" />}
      {title && <p className="empty-title">{title}</p>}
      {children && <p>{children}</p>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function PageHeader({ title, lede, eyebrow, children }: { title: ReactNode; lede?: ReactNode; eyebrow?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}

// ---------- Toasts ----------

type ToastKind = 'ok' | 'error';
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
}
type Notify = (text: string, kind?: ToastKind) => void;

const ToastContext = createContext<Notify>(() => {});

/** `notify(text)` shows a short message at the bottom of the screen. A no-op outside a provider. */
export function useToast(): Notify {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const notify = useCallback<Notify>(
    (text, kind = 'ok') => {
      const id = next.current++;
      setItems((xs) => [...xs.slice(-2), { id, kind, text }]);
      setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 3500);
    },
    [dismiss],
  );
  const value = useMemo(() => notify, [notify]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* aria-live without role=status so pages can keep their own status regions. */}
      <div className="toasts" aria-live="polite">
        {items.map((x) => (
          <div key={x.id} className={`toast toast-${x.kind}`}>
            <p>{x.text}</p>
            <button type="button" aria-label={t('common.close')} onClick={() => dismiss(x.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
