import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from './db.js';
import { Repo } from './repo.js';
import { searchPeople } from './search.js';

let repo: Repo;
beforeEach(() => {
  repo = new Repo(openDb(':memory:'), 'user:test');
});

const media = (n: number) =>
  repo.createMedia({ sha256: String(n).repeat(64).slice(0, 64), file_name: `ab/${n}.jpg`, mime: 'image/jpeg', size: 10 + n });

describe('people', () => {
  it('creates, reads, updates and computes sort dates', () => {
    const p = repo.createPerson({ given_names: 'Joaquina', surname: 'Arvoredo', sex: 'F', birth_date: '12 MAR 1890' });
    expect(p.birth_date_sort).toBe(18900312);
    expect(repo.getPerson(p.id)?.given_names).toBe('Joaquina');
    const u = repo.updatePerson(p.id, { death_date: 'ABT 1960', birth_place: 'Vila Inventada' });
    expect(u.death_date_sort).toBe(19600000);
    expect(u.given_names).toBe('Joaquina');
    expect(u.birth_place).toBe('Vila Inventada');
  });

  it('writes audit rows with before and after', () => {
    const p = repo.createPerson({ given_names: 'Ana' });
    repo.updatePerson(p.id, { surname: 'Pinhal' });
    repo.deletePerson(p.id);
    const log = repo.audit(10);
    expect(log.map((e) => e.action)).toEqual(['delete', 'update', 'create']);
    expect(log.every((e) => e.actor === 'user:test' && e.entity === 'person' && e.entity_id === p.id)).toBe(true);
    const upd = log[1]!;
    expect((upd.before as { surname: string | null }).surname).toBeNull();
    expect((upd.after as { surname: string }).surname).toBe('Pinhal');
    expect(repo.as('token:abc').createPerson({ given_names: 'X' })).toBeTruthy();
    expect(repo.audit(1)[0]!.actor).toBe('token:abc');
  });

  it('soft delete hides from list, get and search', () => {
    const a = repo.createPerson({ given_names: 'Albertina', surname: 'Corvo' });
    repo.createPerson({ given_names: 'Bernardo', surname: 'Corvo' });
    expect(repo.listPeople().total).toBe(2);
    repo.deletePerson(a.id);
    const list = repo.listPeople();
    expect(list.total).toBe(1);
    expect(list.items[0]!.display_name).toBe('Bernardo Corvo');
    expect(repo.getPerson(a.id)).toBeNull();
    expect(repo.getPerson(a.id, { includeDeleted: true })?.id).toBe(a.id);
    expect(searchPeople(repo.db, 'Albertina', 10)).toHaveLength(0);
  });

  it('lists with search, limit and offset', () => {
    for (const g of ['Ana', 'Bruno', 'Carla', 'Duarte']) repo.createPerson({ given_names: g, surname: 'Fontainhas' });
    repo.createPerson({ given_names: 'José', surname: 'Ribeirinho', birth_place: 'São Brás' });
    const page = repo.listPeople({ limit: 2, offset: 1 });
    expect(page.total).toBe(5);
    expect(page.items.map((s) => s.display_name)).toEqual(['Bruno Fontainhas', 'Carla Fontainhas']);
    expect(repo.listPeople({ q: 'fontain' }).total).toBe(4);
    expect(repo.listPeople({ q: 'jose' }).items[0]!.display_name).toBe('José Ribeirinho');
    expect(repo.listPeople({ q: 'sao bras' }).total).toBe(1);
    expect(repo.listPeople({ q: 'beirinh' }).total).toBe(1); // substring fallback
  });

  it('treats unknown living status by birth year', () => {
    const young = repo.createPerson({ given_names: 'Novo', birth_date: `${new Date().getFullYear() - 30}` });
    const old = repo.createPerson({ given_names: 'Velho', birth_date: '1850' });
    const dead = repo.createPerson({ given_names: 'Morto', birth_date: '1990', death_date: '2000' });
    const flagged = repo.createPerson({ given_names: 'Flag', birth_date: '1900', is_living: true });
    expect(repo.summary(young.id)!.is_living).toBe(true);
    expect(repo.summary(old.id)!.is_living).toBe(false);
    expect(repo.summary(dead.id)!.is_living).toBe(false);
    expect(repo.summary(flagged.id)!.is_living).toBe(true);
    expect(repo.stats().living).toBe(2);
    expect(repo.stats().earliest_year).toBe(1850);
  });
});

describe('families and relationships', () => {
  it('addRelationship reuses families with a free slot', () => {
    const child = repo.createPerson({ given_names: 'Filho', sex: 'M' });
    const dad = repo.createPerson({ given_names: 'Pai', sex: 'M' });
    const mum = repo.createPerson({ given_names: 'Mãe', sex: 'F' });
    const f1 = repo.addRelationship(child.id, mum.id, 'parent');
    const f2 = repo.addRelationship(child.id, dad.id, 'parent');
    expect(f2.id).toBe(f1.id);
    expect(f2.partner1_id).toBe(dad.id);
    expect(f2.partner2_id).toBe(mum.id);
    const sib = repo.createPerson({ given_names: 'Irmã', sex: 'F' });
    const f3 = repo.addRelationship(dad.id, sib.id, 'child');
    expect(f3.id).toBe(f1.id);
    expect(repo.listFamilies()).toHaveLength(1);
    const wife2 = repo.createPerson({ given_names: 'Segunda', sex: 'F' });
    const f4 = repo.addRelationship(dad.id, wife2.id, 'partner');
    expect(f4.id).not.toBe(f1.id);

    const d = repo.getDetail(child.id)!;
    expect(d.parents.map((p) => p.id).sort()).toEqual([dad.id, mum.id].sort());
    expect(d.siblings).toEqual([expect.objectContaining({ id: sib.id, half: false })]);
    expect(repo.getDetail(dad.id)!.families).toHaveLength(2);

    expect(repo.removeRelationship(child.id, mum.id)).toBe(1);
    expect(repo.getDetail(child.id)!.parents.map((p) => p.id)).toEqual([dad.id]);
  });

  it('family CRUD, children and soft delete', () => {
    const a = repo.createPerson({ given_names: 'A', sex: 'M' });
    const b = repo.createPerson({ given_names: 'B', sex: 'F' });
    const c = repo.createPerson({ given_names: 'C' });
    const f = repo.createFamily({ partner1_id: a.id, partner2_id: b.id, kind: 'married', marriage_date: 'JUN 1920' });
    expect(f.marriage_date_sort).toBe(19200600);
    repo.addChild(f.id, c.id, 'adopted');
    expect(repo.getFamily(f.id)!.children).toEqual([{ child_id: c.id, relation: 'adopted', sort_order: 0 }]);
    repo.updateFamily(f.id, { marriage_place: 'Aldeia Nova' });
    repo.removeChild(f.id, c.id);
    expect(repo.getFamily(f.id)!.children).toEqual([]);
    repo.deleteFamily(f.id);
    expect(repo.getFamily(f.id)).toBeNull();
    expect(repo.audit(20).filter((e) => e.entity === 'family').map((e) => e.action)).toEqual([
      'delete', 'update', 'update', 'update', 'create',
    ]);
  });

  it('half siblings in detail and tree data', () => {
    const dad = repo.createPerson({ given_names: 'Pai', sex: 'M' });
    const m1 = repo.createPerson({ given_names: 'M1', sex: 'F' });
    const m2 = repo.createPerson({ given_names: 'M2', sex: 'F' });
    const k1 = repo.createPerson({ given_names: 'K1' });
    const k2 = repo.createPerson({ given_names: 'K2' });
    repo.createFamily({ partner1_id: dad.id, partner2_id: m1.id, children: [{ child_id: k1.id }] });
    repo.createFamily({ partner1_id: dad.id, partner2_id: m2.id, children: [{ child_id: k2.id }] });
    expect(repo.getDetail(k1.id)!.siblings).toEqual([expect.objectContaining({ id: k2.id, half: true })]);
    const t = repo.tree(k1.id, 2, 1);
    expect(t.people.map((p) => p.id).sort()).toEqual([dad.id, m1.id, k1.id].sort());
    const t2 = repo.tree(dad.id, 1, 1);
    expect(t2.people).toHaveLength(5);
    expect(t2.families).toHaveLength(2);
  });
});

describe('events, media, sources, tasks', () => {
  it('records events, media links, primary photo and citations in the detail', () => {
    const p = repo.createPerson({ given_names: 'Lúcia' });
    const e = repo.createEvent({ person_id: p.id, type: 'resi', date: 'BET 1920 AND 1930', place: 'Lugar do Monte' });
    expect(e.type).toBe('RESI');
    expect(e.date_sort).toBe(19200000);
    repo.updateEvent(e.id, { place: 'Lugar do Vale' });
    const m1 = media(1);
    const m2 = media(2);
    expect(repo.createMedia({ sha256: m1.sha256, file_name: 'x', mime: 'image/png', size: 1 }).id).toBe(m1.id);
    repo.linkMedia(m1.id, { person_id: p.id });
    repo.linkMedia(m2.id, { person_id: p.id }, { is_primary: true });
    expect(repo.getPerson(p.id)!.primary_media_id).toBe(m2.id);
    expect(repo.summary(p.id)!.photo_url).toBe('/media/ab/2.jpg');
    repo.setPrimaryMedia(p.id, m1.id);
    expect(repo.mediaLinks(m1.id)[0]!.is_primary).toBe(true);
    expect(repo.mediaLinks(m2.id)[0]!.is_primary).toBe(false);
    const s = repo.createSource({ title: 'Registo paroquial inventado' });
    repo.createCitation({ source_id: s.id, person_id: p.id, page: 'fl. 3', quality: 2 });
    repo.createTask({ person_id: p.id, title: 'Procurar batismo' });
    const d = repo.getDetail(p.id)!;
    expect(d.events.map((x) => x.place)).toEqual(['Lugar do Vale']);
    expect(d.media).toHaveLength(2);
    expect(d.citations[0]!.source.title).toBe('Registo paroquial inventado');
    expect(d.tasks[0]!.status).toBe('open');
    repo.unlinkMedia(m1.id, { person_id: p.id });
    expect(repo.getPerson(p.id)!.primary_media_id).toBeNull();
    repo.deleteMedia(m2.id);
    expect(repo.listMedia({ person_id: p.id })).toHaveLength(0);
    repo.deleteEvent(e.id);
    expect(repo.listEvents({ person_id: p.id })).toHaveLength(0);
    expect(repo.stats()).toMatchObject({ people: 1, media: 1, sources: 1 });
  });
});

describe('merge and duplicates', () => {
  it('finds duplicates by normalised name and birth year within 2', () => {
    const a = repo.createPerson({ given_names: 'José', surname: 'Galvão', birth_date: '1900' });
    const b = repo.createPerson({ given_names: 'jose', surname: 'GALVAO', birth_date: 'ABT 1902' });
    const c = repo.createPerson({ given_names: 'José', surname: 'Galvão' });
    repo.createPerson({ given_names: 'José', surname: 'Galvão', birth_date: '1910' });
    repo.createPerson({ given_names: 'José', surname: 'Galvoa', birth_date: '1900' });
    expect(repo.findDuplicates(a.id).map((s) => s.id).sort()).toEqual([b.id, c.id].sort());
  });

  it('merge moves every link, fills empty fields and soft-deletes the other', () => {
    const keep = repo.createPerson({ given_names: 'Zacarias', surname: 'Moinho', sex: 'M', external_ids: { familysearch: 'AAAA-111' } });
    const other = repo.createPerson({
      given_names: 'Zacarias', surname: 'Moinho', birth_date: '3 MAI 1899', occupation: 'moleiro', external_ids: { myheritage: 'MH1' },
    });
    const wife = repo.createPerson({ given_names: 'Rita', sex: 'F' });
    const kid = repo.createPerson({ given_names: 'Kiko' });
    const dad = repo.createPerson({ given_names: 'Velho', sex: 'M' });
    // both records married the same woman: the two families must fold into one
    repo.createFamily({ partner1_id: keep.id, partner2_id: wife.id });
    repo.createFamily({ partner1_id: other.id, partner2_id: wife.id, marriage_date: '1925', children: [{ child_id: kid.id }] });
    repo.addRelationship(other.id, dad.id, 'parent');
    repo.createEvent({ person_id: other.id, type: 'OCCU', description: 'moleiro' });
    const m = media(3);
    repo.linkMedia(m.id, { person_id: other.id }, { is_primary: true });
    const s = repo.createSource({ title: 'Fonte' });
    repo.createCitation({ source_id: s.id, person_id: other.id });
    repo.createTask({ person_id: other.id, title: 'Verificar' });

    const merged = repo.mergePeople(keep.id, other.id);
    expect(merged.birth_date).toBe('3 MAI 1899');
    expect(merged.birth_date_sort).toBe(18990503);
    expect(merged.occupation).toBe('moleiro');
    expect(merged.sex).toBe('M');
    expect(merged.external_ids).toEqual({ familysearch: 'AAAA-111', myheritage: 'MH1' });
    expect(merged.primary_media_id).toBe(m.id);
    expect(repo.getPerson(other.id)).toBeNull();

    const d = repo.getDetail(keep.id)!;
    expect(d.families).toHaveLength(1);
    expect(d.families[0]!.family.marriage_date).toBe('1925');
    expect(d.families[0]!.children.map((c) => c.id)).toEqual([kid.id]);
    expect(d.parents.map((p) => p.id)).toEqual([dad.id]);
    expect(d.events).toHaveLength(1);
    expect(d.media).toHaveLength(1);
    expect(d.citations).toHaveLength(1);
    expect(d.tasks).toHaveLength(1);
    expect(repo.audit(5).some((e) => e.action === 'merge' && e.entity === 'person' && e.entity_id === keep.id)).toBe(true);
  });
});

describe('users, sessions and tokens', () => {
  it('hashes passwords with scrypt and verifies them', () => {
    const u = repo.createUser({ email: 'Dono@Example.test', password: 'correct horse', name: 'Dono', role: 'owner' });
    expect(u.email).toBe('dono@example.test');
    const raw = repo.db.prepare('SELECT password_hash FROM app_user WHERE id = ?').get(u.id) as { password_hash: string };
    expect(raw.password_hash.startsWith('scrypt$')).toBe(true);
    expect(raw.password_hash).not.toContain('correct horse');
    expect(repo.verifyPassword('dono@example.test', 'correct horse')?.id).toBe(u.id);
    expect(repo.verifyPassword('dono@example.test', 'wrong password')).toBeNull();
    expect(repo.verifyPassword('nobody@example.test', 'correct horse')).toBeNull();
    expect(repo.listUsers()).toHaveLength(1);
    expect(JSON.stringify(repo.audit(5))).not.toContain('scrypt$');
  });

  it('sessions expire after 30 days', () => {
    const u = repo.createUser({ email: 'a@example.test', password: '12345678' });
    const s = repo.createSession(u.id);
    expect(s.id).toMatch(/^[0-9a-f]{64}$/);
    const days = (Date.parse(s.expires_at) - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    expect(repo.getSession(s.id)?.user.id).toBe(u.id);
    repo.db.prepare('UPDATE session SET expires_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', s.id);
    expect(repo.getSession(s.id)).toBeNull();
    const s2 = repo.createSession(u.id);
    repo.deleteSession(s2.id);
    expect(repo.getSession(s2.id)).toBeNull();
  });

  it('api tokens are shown once, stored hashed and track last use', () => {
    const u = repo.createUser({ email: 'b@example.test', password: '12345678', role: 'editor' });
    const { token, record } = repo.createToken(u.id, 'assistente');
    expect(token).toMatch(/^rz_[0-9a-f]{64}$/);
    const raw = repo.db.prepare('SELECT token_hash FROM api_token WHERE id = ?').get(record.id) as { token_hash: string };
    expect(raw.token_hash).not.toBe(token);
    expect(record.last_used_at).toBeNull();
    const v = repo.verifyToken(token)!;
    expect(v.user.id).toBe(u.id);
    expect(v.token.last_used_at).not.toBeNull();
    expect(repo.verifyToken(token + 'x')).toBeNull();
    repo.deleteToken(record.id);
    expect(repo.verifyToken(token)).toBeNull();
    expect(repo.listTokens(u.id)).toHaveLength(0);
  });
});
