import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { PersonDetail, PersonSummary, ResearchTask, TaskStatus } from '../api/types';
import { canEdit, useAuth } from '../auth';
import { AddRelative } from '../components/AddRelative';
import { Avatar } from '../components/Avatar';
import { CitationsEditor } from '../components/CitationsEditor';
import { DuplicatesPanel } from '../components/DuplicatesPanel';
import { EditMarriage } from '../components/FamilyEdit';
import { KinshipToMe, useHomePerson } from '../components/HomePerson';
import { KinshipPicker } from '../components/KinshipPicker';
import { Lightbox, MediaGrid } from '../components/Lightbox';
import { Markdown } from '../components/Markdown';
import { MediaManager } from '../components/MediaManager';
import { PersonChip } from '../components/PersonChip';
import { PersonForm } from '../components/PersonForm';
import { personName, sortEvents } from '../format';
import { useAsync } from '../hooks';
import { eventLabel, useI18n } from '../i18n';

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = { open: 'doing', doing: 'done', done: 'open' };
const EVENT_TYPES = ['BIRT', 'BAPM', 'RESI', 'OCCU', 'EDUC', 'EMIG', 'IMMI', 'CENS', 'MILI', 'MARR', 'DEAT', 'BURI', 'EVEN'];

export function PersonPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const res = useAsync(() => api.getPerson(id), [id]);
  if (res.loading && !res.data) return <p className="muted">{t('common.loading')}</p>;
  if (res.error) return <p className="error">{res.error instanceof ApiError && res.error.status === 404 ? t('person.notFound') : t('common.error', { msg: res.error.message })}</p>;
  if (!res.data) return null;
  return <PersonView detail={res.data} reload={res.reload} />;
}

export function PersonView({ detail, reload }: { detail: PersonDetail; reload: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const editable = canEdit(user);
  const { person } = detail;
  const name = personName(person);
  const [editing, setEditing] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [home, setHome] = useHomePerson();

  const primary = detail.media.find((m) => m.id === person.primary_media_id) ?? null;
  const events = useMemo(() => sortEvents(detail.events), [detail.events]);
  const known = useMemo(() => {
    const m: Record<string, string> = { [person.id]: name };
    for (const p of detail.parents) m[p.id] = p.display_name;
    for (const s of detail.siblings) m[s.id] = s.display_name;
    for (const f of detail.families) {
      if (f.partner) m[f.partner.id] = f.partner.display_name;
      for (const c of f.children) m[c.id] = c.display_name;
    }
    return m;
  }, [detail, person.id, name]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function upload(file: File) {
    setUploading(true);
    await run(() => api.uploadMedia(file, { person_id: person.id, is_primary: true, title: name }));
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
  }

  function unlink(other: PersonSummary) {
    if (!window.confirm(t('family.remove.confirm', { a: name, b: other.display_name }))) return;
    void run(() => api.removeRelationship(person.id, other.id));
  }
  const removeFn = editable ? unlink : undefined;

  return (
    <article className="person">
      <header className="person-head">
        <div className="person-photo">
          {primary ? (
            <button type="button" className="plain" onClick={() => setLightbox(detail.media.indexOf(primary))} aria-label={name}>
              <img src={primary.url} alt={name} />
            </button>
          ) : (
            <Avatar name={name} sex={person.sex} size={128} />
          )}
          {editable && (
            <label className="button small">
              {uploading ? t('person.uploading') : t('person.uploadPhoto')}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="visually-hidden"
                onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
              />
            </label>
          )}
        </div>
        <div className="person-title">
          <h1>{name}</h1>
          {person.nickname && <p className="muted">“{person.nickname}”</p>}
          <KinshipToMe home={home} personId={person.id} />
          <dl className="facts">
            {(person.birth_date || person.birth_place) && (
              <>
                <dt>{t('person.born')}</dt>
                <dd>{[person.birth_date, person.birth_place].filter(Boolean).join(', ')}</dd>
              </>
            )}
            {(person.death_date || person.death_place) && (
              <>
                <dt>{t('person.died')}</dt>
                <dd>{[person.death_date, person.death_place].filter(Boolean).join(', ')}</dd>
              </>
            )}
            {person.birth_surname && (
              <>
                <dt>{t('person.birthSurname')}</dt>
                <dd>{person.birth_surname}</dd>
              </>
            )}
            {person.occupation && (
              <>
                <dt>{t('person.occupation')}</dt>
                <dd>{person.occupation}</dd>
              </>
            )}
            {person.is_living && (
              <>
                <dt>{t('person.living')}</dt>
                <dd>{t('common.yes')}</dd>
              </>
            )}
          </dl>
          <div className="actions">
            <Link className="button" to={`/tree/${person.id}`}>
              {t('person.viewTree')}
            </Link>
            {editable && (
              <>
                <button type="button" onClick={() => setEditing(true)}>
                  {t('common.edit')}
                </button>
                {home !== person.id && (
                  <button type="button" onClick={() => run(() => setHome(person.id))}>
                    {t('me.set')}
                  </button>
                )}
                <button
                  type="button"
                  className="danger"
                  onClick={async () => {
                    if (!window.confirm(t('person.delete.confirm'))) return;
                    await api.deletePerson(person.id);
                    navigate('/');
                  }}
                >
                  {t('common.delete')}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {error && <p className="error">{t('common.error', { msg: error })}</p>}

      {editing && (
        <section className="card">
          <h2>{t('form.editTitle')}</h2>
          <PersonForm
            initial={person}
            onCancel={() => setEditing(false)}
            onSubmit={async (input) => {
              await api.updatePerson(person.id, input);
              setEditing(false);
              reload();
            }}
          />
        </section>
      )}

      <div className="person-grid">
        <div className="person-main">
          <DuplicatesPanel detail={detail} editable={editable} onMerged={reload} />

          {person.bio && (
            <section className="card">
              <h2>{t('person.bio')}</h2>
              <Markdown source={person.bio} />
            </section>
          )}

          <section className="card" aria-labelledby="timeline-h">
            <h2 id="timeline-h">{t('person.timeline')}</h2>
            {events.length === 0 ? (
              <p className="muted">{t('common.none')}</p>
            ) : (
              <ol className="timeline" data-testid="timeline">
                {events.map((e) => (
                  <li key={e.id}>
                    <span className="tl-date">{e.date ?? '—'}</span>
                    <span className="tl-body">
                      <strong>{eventLabel(t, e.type, e.custom_type)}</strong>
                      {e.place && <span> · {e.place}</span>}
                      {e.description && <span className="muted"> — {e.description}</span>}
                    </span>
                    {editable && (
                      <button type="button" className="icon" aria-label={`${t('common.delete')} ${eventLabel(t, e.type, e.custom_type)}`} onClick={() => run(() => api.deleteEvent(e.id))}>
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {editable && <AddEvent personId={person.id} onDone={(fn) => run(fn)} />}
          </section>

          {detail.media.length > 0 && (
            <section className="card">
              <h2>{t('person.gallery')}</h2>
              <MediaGrid items={detail.media} onOpen={setLightbox} />
              {editable && <MediaManager personId={person.id} personName={name} media={detail.media} primaryId={person.primary_media_id} run={run} />}
            </section>
          )}

          <CitationsEditor personId={person.id} citations={detail.citations} editable={editable} run={run} />
        </div>

        <aside className="person-side">
          <section className="card" aria-labelledby="family-h">
            <h2 id="family-h">{t('person.family')}</h2>
            <FamilyList title={t('person.parents')} people={detail.parents} testid="parents" onRemove={removeFn} />
            {detail.families.map((f) => (
              <div key={f.family.id} className="family-block">
                {f.partner && (
                  <>
                    <h3>{t('person.partners')}</h3>
                    <div className="chip-row">
                      <PersonChip p={f.partner} note={familyNote(t, f.family)} />
                      {removeFn && <RemoveLink p={f.partner} onRemove={removeFn} />}
                    </div>
                  </>
                )}
                {editable && <EditMarriage key={f.family.updated_at} family={f.family} partnerName={f.partner?.display_name ?? null} run={run} />}
                <FamilyList
                  title={f.partner ? t('person.childrenWith', { name: f.partner.display_name }) : t('person.children')}
                  people={f.children}
                  testid="children"
                  onRemove={removeFn}
                />
              </div>
            ))}
            <FamilyList
              title={t('person.siblings')}
              people={detail.siblings}
              note={(p) => ((p as { half?: boolean }).half ? t('person.half') : undefined)}
            />
            {editable && <AddRelative personId={person.id} surname={person.surname} onAdded={reload} />}
          </section>

          <KinshipPicker personId={person.id} personName={name} known={known} />

          <TaskList tasks={detail.tasks} personId={person.id} editable={editable} run={run} />
        </aside>
      </div>

      {lightbox !== null && <Lightbox items={detail.media} index={lightbox} onIndex={setLightbox} onClose={() => setLightbox(null)} />}
    </article>
  );
}

function familyNote(t: ReturnType<typeof useI18n>['t'], f: PersonDetail['families'][number]['family']): string | undefined {
  const parts = [
    f.marriage_date ? t('person.marriedOn', { date: f.marriage_date }) : null,
    f.divorce_date ? t('family.divorcedOn', { date: f.divorce_date }) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

function RemoveLink({ p, onRemove }: { p: PersonSummary; onRemove: (p: PersonSummary) => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="icon" aria-label={t('family.remove', { name: p.display_name })} title={t('family.remove', { name: p.display_name })} onClick={() => onRemove(p)}>
      ×
    </button>
  );
}

function FamilyList({
  title,
  people,
  note,
  testid,
  onRemove,
}: {
  title: string;
  people: PersonDetail['parents'];
  note?: (p: PersonDetail['parents'][number]) => string | undefined;
  testid?: string;
  onRemove?: (p: PersonSummary) => void;
}) {
  if (people.length === 0) return null;
  return (
    <div className="family-list" data-testid={testid}>
      <h3>{title}</h3>
      <ul>
        {people.map((p) => (
          <li key={p.id} className="chip-row">
            <PersonChip p={p} note={note?.(p)} />
            {onRemove && <RemoveLink p={p} onRemove={onRemove} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AddEvent({ personId, onDone }: { personId: string; onDone: (fn: () => Promise<unknown>) => Promise<void> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('RESI');
  const [date, setDate] = useState('');
  const [place, setPlace] = useState('');
  const [description, setDescription] = useState('');
  if (!open)
    return (
      <button type="button" className="small" onClick={() => setOpen(true)}>
        + {t('person.addEvent')}
      </button>
    );
  async function submit(e: FormEvent) {
    e.preventDefault();
    await onDone(() =>
      api.createEvent({ person_id: personId, type, date: date || null, place: place || null, description: description || null }),
    );
    setOpen(false);
    setDate('');
    setPlace('');
    setDescription('');
  }
  return (
    <form className="form inline-form" onSubmit={submit}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="ev-type">{t('event.type')}</label>
          <select id="ev-type" value={type} onChange={(e) => setType(e.target.value)}>
            {EVENT_TYPES.map((ty) => (
              <option key={ty} value={ty}>
                {eventLabel(t, ty)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ev-date">{t('event.date')}</label>
          <input id="ev-date" value={date} onChange={(e) => setDate(e.target.value)} aria-describedby="ev-date-hint" />
          <small id="ev-date-hint" className="hint">
            {t('form.dateHint')}
          </small>
        </div>
        <div className="field">
          <label htmlFor="ev-place">{t('event.place')}</label>
          <input id="ev-place" value={place} onChange={(e) => setPlace(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ev-desc">{t('event.description')}</label>
          <input id="ev-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>
      <div className="actions">
        <button type="submit" className="primary">
          {t('common.save')}
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}

function TaskList({
  tasks,
  personId,
  editable,
  run,
}: {
  tasks: ResearchTask[];
  personId: string;
  editable: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  if (!editable && tasks.length === 0) return null;
  return (
    <section className="card" aria-labelledby="tasks-h">
      <h2 id="tasks-h">{t('person.tasks')}</h2>
      <ul className="tasks">
        {tasks.map((task) => (
          <li key={task.id} className={`task task-${task.status}`}>
            <button
              type="button"
              className={`status status-${task.status}`}
              disabled={!editable}
              aria-label={t('task.toggle', { title: task.title })}
              onClick={() => run(() => api.updateTask(task.id, { status: NEXT_STATUS[task.status] }))}
            >
              {t(`task.${task.status}`)}
            </button>
            <span>{task.title}</span>
          </li>
        ))}
      </ul>
      {editable && (
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim()) return;
            await run(() => api.createTask({ person_id: personId, title: title.trim(), status: 'open' }));
            setTitle('');
          }}
        >
          <label htmlFor="new-task" className="visually-hidden">
            {t('person.task.new')}
          </label>
          <input id="new-task" value={title} placeholder={t('person.task.new')} onChange={(e) => setTitle(e.target.value)} />
          <button type="submit" className="small">
            {t('common.add')}
          </button>
        </form>
      )}
    </section>
  );
}
