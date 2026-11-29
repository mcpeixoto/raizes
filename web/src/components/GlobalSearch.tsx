import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { PersonSummary } from '../api/types';
import { lifeSpan } from '../format';
import { useDebounced } from '../hooks';
import { useI18n } from '../i18n';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

const LIMIT = 8;

/**
 * The top-bar people search: a combobox with a live list. Arrow keys move through the results,
 * Enter opens the highlighted person (or the first one), Escape closes the list. "/" focuses it.
 */
export function GlobalSearch() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 180);
  const [results, setResults] = useState<PersonSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!dq) {
      setResults(null);
      return;
    }
    let live = true;
    api.listPeople(dq, LIMIT).then(
      (r) => {
        if (!live) return;
        setResults(r.items);
        setTotal(r.total ?? r.items.length);
        setActive(-1);
      },
      () => live && setResults([]),
    );
    return () => {
      live = false;
    };
  }, [dq]);

  // Leaving the page closes and clears the box.
  useEffect(() => {
    setOpen(false);
    setQ('');
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, []);

  function go(p: PersonSummary) {
    setOpen(false);
    setQ('');
    inputRef.current?.blur();
    navigate(`/people/${p.id}`);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const list = results ?? [];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      if (list.length) setActive((i) => (i + 1) % list.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (list.length) setActive((i) => (i <= 0 ? list.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = list[active] ?? list[0];
      if (pick) go(pick);
      else if (q.trim()) navigate(`/pessoas?q=${encodeURIComponent(q.trim())}`);
    } else if (e.key === 'Escape') {
      if (open) setOpen(false);
      else setQ('');
    }
  }

  const listId = `${id}-list`;
  const showList = open && dq !== '' && results !== null;
  return (
    <div className="gsearch" ref={boxRef}>
      <label htmlFor={`${id}-input`} className="visually-hidden">
        {t('search.label')}
      </label>
      <div className="gsearch-field">
        <Icon name="search" />
        <input
          ref={inputRef}
          id={`${id}-input`}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('search.placeholder')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {!q && <kbd aria-hidden="true">/</kbd>}
      </div>
      {showList && (
        <ul className="gsearch-results" id={listId} role="listbox" aria-label={t('search.label')}>
          {results.length === 0 && (
            <li className="gsearch-empty" role="presentation">
              {t('search.empty')}
            </li>
          )}
          {results.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              className="gsearch-option"
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(p)}
            >
              <Avatar name={p.display_name} sex={p.sex} url={p.photo_url} size={34} />
              <span className="chip-text">
                <span className="chip-name">{p.display_name}</span>
                <span className="chip-meta">{[lifeSpan(p), p.birth_place].filter(Boolean).join(' · ')}</span>
              </span>
            </li>
          ))}
          {total > results.length && (
            <li role="presentation">
              <Link className="gsearch-all" to={`/pessoas?q=${encodeURIComponent(dq)}`}>
                {t('search.all', { n: total })}
              </Link>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
