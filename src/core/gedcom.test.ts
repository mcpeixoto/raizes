import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openDb } from './db.js';
import { exportGedcom, importGedcom, parseGedcom, type ImportOptions } from './gedcom.js';
import { relationship } from './kinship.js';
import { Repo } from './repo.js';

const SAMPLE = readFileSync(new URL('./__fixtures__/sample.ged', import.meta.url), 'utf8');

const newRepo = () => new Repo(openDb(':memory:'), 'test');

// In-memory media store standing in for the server's file storage.
function mediaStore() {
  const files = new Map<string, Buffer>();
  const opts: Pick<ImportOptions, 'mediaResolver' | 'storeMedia'> = {
    mediaResolver: async (ref) => {
      if (ref.startsWith('https://photos.example.test/')) return { data: Buffer.from(`img:${ref}`), name: ref.split('/').pop()!, mime: 'image/jpeg' };
      if (ref === 'fotos/clotilde.jpg') return { data: Buffer.from('img:clotilde'), name: 'clotilde.jpg', mime: 'image/jpeg' };
      if (ref.startsWith('media/')) {
        const data = files.get(ref.slice('media/'.length));
        return data ? { data, name: ref.split('/').pop()!, mime: 'image/jpeg' } : null;
      }
      return null;
    },
    storeMedia: async (data) => {
      const sha256 = createHash('sha256').update(data).digest('hex');
      const file_name = `${sha256.slice(0, 2)}/${sha256}.jpg`;
      files.set(file_name, data);
      return { sha256, file_name };
    },
  };
  return { files, opts };
}

function counts(repo: Repo) {
  const n = (sql: string) => (repo.db.prepare(sql).get() as { n: number }).n;
  return {
    people: n('SELECT COUNT(*) AS n FROM person WHERE deleted_at IS NULL'),
    families: n('SELECT COUNT(*) AS n FROM family WHERE deleted_at IS NULL'),
    children: n('SELECT COUNT(*) AS n FROM family_child'),
    events: n('SELECT COUNT(*) AS n FROM event'),
    sources: n('SELECT COUNT(*) AS n FROM source'),
    citations: n('SELECT COUNT(*) AS n FROM citation'),
    media: n('SELECT COUNT(*) AS n FROM media'),
    media_links: n('SELECT COUNT(*) AS n FROM media_link'),
  };
}

const byName = (repo: Repo, given: string) => {
  const row = repo.db.prepare('SELECT id FROM person WHERE given_names = ? AND deleted_at IS NULL').get(given) as { id: string };
  return repo.getPerson(row.id)!;
};

describe('parseGedcom', () => {
  it('parses levels, xrefs, BOM and CONC/CONT', () => {
    const doc = parseGedcom(SAMPLE);
    expect(doc.charset).toBe('UTF-8');
    expect(doc.version).toBe('5.5.1');
    expect(doc.records.filter((r) => r.tag === 'INDI')).toHaveLength(12);
    const note = doc.byXref.get('@I1@')!.children.find((c) => c.tag === 'NOTE')!;
    expect(note.value).toBe(
      'Fortunato tinha fama de contar histórias à lareira. Dizia-se que conhecia todos os caminhos da serra.\nPlantou o castanheiro grande do adro.',
    );
    expect(doc.warnings).toEqual([]);
  });

  it('handles CRLF, @@ escapes and warns about ANSEL and bad lines', () => {
    const doc = parseGedcom('0 HEAD\r\n1 CHAR ANSEL\r\n0 @I1@ INDI\r\n1 NOTE mail@@example.test\r\ngarbage\r\n0 TRLR\r\n');
    expect(doc.byXref.get('@I1@')!.children[0]!.value).toBe('mail@example.test\ngarbage');
    expect(doc.warnings.some((w) => w.includes('ANSEL'))).toBe(true);
    expect(doc.warnings.some((w) => w.includes('Linha 5'))).toBe(true);
  });
});

describe('unleveled continuation lines', () => {
  it('keeps raw note lines as part of the previous value instead of dropping them', () => {
    const doc = parseGedcom('0 HEAD\n0 @I1@ INDI\n1 NAME Ana /Teste/\n1 EVEN\n2 TYPE LifeSketch\n2 NOTE Primeira linha \nSegunda linha\nTerceira linha\n1 SEX F\n0 TRLR\n');
    const even = doc.byXref.get('@I1@')!.children.find((c) => c.tag === 'EVEN')!;
    expect(even.children.find((c) => c.tag === 'NOTE')!.value).toBe('Primeira linha \nSegunda linha\nTerceira linha');
    expect(doc.byXref.get('@I1@')!.children.find((c) => c.tag === 'SEX')!.value).toBe('F');
    expect(doc.warnings.filter((w) => w.includes('juntada'))).toHaveLength(2);
  });

  it('imports a MyHeritage HTML note split across raw lines as plain text in the bio', async () => {
    const repo = newRepo();
    await importGedcom(repo, '0 HEAD\n0 @I1@ INDI\n1 NAME Ana /Teste/\n1 NOTE <p>Tamb&eacute;m conhecida como Ana&nbsp;Maria?</p>\n<p>https://example.test/ark:/1</p>\n1 SEX F\n0 TRLR\n', { mode: 'merge' });
    expect(byName(repo, 'Ana').bio).toBe('Também conhecida como Ana Maria?\nhttps://example.test/ark:/1');
  });
});

describe('importGedcom', () => {
  it('imports people, families, events, notes, ids, sources and media', async () => {
    const repo = newRepo();
    const { opts } = mediaStore();
    const report = await importGedcom(repo, SAMPLE, { ...opts, actor: 'import:sample.ged' });
    expect(report).toMatchObject({ created: 12, updated: 0, families_created: 4, conflicts: 0, media_imported: 2, media_missing: 0 });

    const fortunato = byName(repo, 'Fortunato');
    expect(fortunato.birth_date).toBe('14 FEV 1880');
    expect(fortunato.birth_date_sort).toBe(18800214);
    expect(fortunato.occupation).toBe('Lavrador');
    expect(fortunato.is_living).toBe(false);
    expect(fortunato.bio).toContain('conhecia todos os caminhos');
    expect(fortunato.bio).toContain('\nPlantou');
    expect(fortunato.external_ids).toMatchObject({ familysearch: 'LZZZ-0A1', myheritage: 'MH:I1', uid: 'A1B2C3D4E5F60001', gedcom_xref: '@I1@' });

    const gertrudes = byName(repo, 'Gertrudes');
    expect(gertrudes.surname).toBe('Valadares');
    expect(gertrudes.birth_surname).toBe('Moreira');
    expect(byName(repo, 'Anacleto').is_living).toBe(false);
    expect(byName(repo, 'Deolinda').bio).toBe('Deolinda bordava toalhas para as festas da aldeia.\nEnsinou as netas a bordar.');

    const evaristo = byName(repo, 'Evaristo');
    const fam = repo.familiesAsChild(evaristo.id)[0]!;
    expect(fam.relation).toBe('adopted');
    expect(repo.listEvents({ person_id: evaristo.id })[0]).toMatchObject({ type: 'RESI', date_sort: 19400000 });
    const firmino = byName(repo, 'Firmino');
    expect(repo.listEvents({ person_id: firmino.id })[0]).toMatchObject({ type: 'EVEN', custom_type: 'Tropa', description: 'Serviço militar' });

    const belmiro = repo.getDetail(byName(repo, 'Belmiro').id)!;
    expect(belmiro.citations[0]).toMatchObject({ page: 'Livro 4, fl. 12', quality: 3 });
    expect(belmiro.citations[0]!.source).toMatchObject({ title: 'Registos paroquiais fictícios de Aldeia de Cimo', repository: 'Arquivo Distrital Imaginário' });
    expect(belmiro.events.map((e) => e.type)).toEqual(['BAPM', 'OCCU']);

    const graciete = byName(repo, 'Graciete');
    expect(graciete.primary_media_id).not.toBeNull();
    expect(repo.getMedia(graciete.primary_media_id!)!.title).toBe('Graciete em 1960');
    expect(repo.summary(byName(repo, 'Clotilde').id)!.photo_url).toMatch(/^\/media\/.+\.jpg$/);

    const f4 = repo.familiesAsPartner(firmino.id)[0]!;
    expect(f4.notes).toBe('Casamento registado\nna conservatória inventada.');
    expect(f4.kind).toBe('married');
    expect(relationship(repo, graciete.id, fortunato.id).label_pt).toBe('avô');
    expect(relationship(repo, firmino.id, evaristo.id).label_pt).toBe('tio');
    expect(repo.audit(1)[0]).toMatchObject({ action: 'import', actor: 'import:sample.ged' });
  });

  it('counts missing media without a resolver', async () => {
    const repo = newRepo();
    const report = await importGedcom(repo, SAMPLE);
    expect(report.media_missing).toBe(2);
    expect(report.media_imported).toBe(0);
    expect(report.warnings.length).toBeGreaterThan(0);
  });

  it('merge import of the same file twice creates nothing new', async () => {
    const repo = newRepo();
    const { opts } = mediaStore();
    await importGedcom(repo, SAMPLE, opts);
    const before = counts(repo);
    const again = await importGedcom(repo, SAMPLE, { ...opts, mode: 'merge' });
    expect(again).toMatchObject({ created: 0, families_created: 0, conflicts: 0, media_imported: 0 });
    expect(counts(repo)).toEqual(before);
  });

  it('merge matches by name, year and relative when ids are missing, and records conflicts', async () => {
    const repo = newRepo();
    const dad = repo.createPerson({ given_names: 'Belmiro', surname: 'Valadares', sex: 'M', birth_date: '1907', occupation: 'Marceneiro' });
    const kid = repo.createPerson({ given_names: 'Horácio', surname: 'Valadares', sex: 'M' });
    repo.addRelationship(kid.id, dad.id, 'parent');
    const stripped = SAMPLE.split('\n').filter((l) => !/_UID|RIN|_FSFTID/.test(l)).join('\n');
    const report = await importGedcom(repo, stripped, { mode: 'merge' });
    expect(report.created).toBe(10);
    expect(report.updated).toBe(2);
    expect(counts(repo).people).toBe(12);
    const merged = repo.getPerson(dad.id)!;
    expect(merged.birth_date).toBe('1907'); // existing value kept
    expect(merged.birth_place).toBe('Aldeia de Cimo, Concelho Inventado'); // empty field filled
    const tasks = repo.listTasks({ person_id: dad.id });
    expect(tasks.map((t) => t.title).sort()).toEqual([
      'Conflito: data de nascimento de Belmiro Valadares',
      'Conflito: profissão de Belmiro Valadares',
    ]);
    expect(report.conflicts).toBe(2);
    // the existing single-parent family was reused for the couple's children
    expect(repo.familiesAsPartner(dad.id)).toHaveLength(1);
    expect(repo.familiesAsPartner(dad.id)[0]!.children).toHaveLength(3);
  });

  it('replace mode soft-deletes the existing tree first', async () => {
    const repo = newRepo();
    const old = repo.createPerson({ given_names: 'Antigo' });
    const report = await importGedcom(repo, SAMPLE, { mode: 'replace' });
    expect(report.created).toBe(12);
    expect(repo.getPerson(old.id)).toBeNull();
    expect(repo.getPerson(old.id, { includeDeleted: true })).not.toBeNull();
  });
});

describe('exportGedcom', () => {
  it('round-trips: import, export, re-import into an empty db gives the same counts', async () => {
    const a = newRepo();
    const store = mediaStore();
    await importGedcom(a, SAMPLE, store.opts);
    const ged = exportGedcom(a, { version: '0.1.0' });
    expect(ged.startsWith('0 HEAD\n')).toBe(true);
    expect(ged.trimEnd().endsWith('0 TRLR')).toBe(true);
    expect(ged).toContain('2 VERS 5.5.1');
    expect(ged).toContain('1 CHAR UTF-8');
    expect(ged).toMatch(/1 FILE media\/[0-9a-f]{2}\/[0-9a-f]{64}\.jpg/);
    expect(ged).toContain('2 _PRIM Y');
    expect(ged).toContain('2 _FREL Adopted');
    expect(ged).toContain('1 _FSFTID LZZZ-0A1');
    for (const line of ged.split('\n')) expect(line.length).toBeLessThanOrEqual(255);

    const b = newRepo();
    const report = await importGedcom(b, ged, store.opts);
    expect(report.media_missing).toBe(0);
    expect(counts(b)).toEqual(counts(a));
    const fa = byName(a, 'Fortunato');
    const fb = byName(b, 'Fortunato');
    for (const k of ['given_names', 'surname', 'birth_surname', 'sex', 'birth_date', 'birth_place', 'death_date', 'occupation', 'bio'] as const) {
      expect(fb[k]).toEqual(fa[k]);
    }
    expect(byName(b, 'Gertrudes')).toMatchObject({ surname: 'Valadares', birth_surname: 'Moreira' });
    expect(b.familiesAsChild(byName(b, 'Evaristo').id)[0]!.relation).toBe('adopted');
    expect(byName(b, 'Graciete').primary_media_id).not.toBeNull();
  });

  it('splits long notes with CONC and keeps @ escaped', () => {
    const r = newRepo();
    const long = 'palavra '.repeat(80).trim() + '\nsegunda linha com email exemplo@example.test';
    r.createPerson({ given_names: 'Longa', bio: long });
    const ged = exportGedcom(r);
    expect(ged).toMatch(/\n2 CONC /);
    expect(ged).toContain('exemplo@@example.test');
    const doc = parseGedcom(ged);
    const indi = doc.records.find((x) => x.tag === 'INDI')!;
    expect(indi.children.find((c) => c.tag === 'NOTE')!.value).toBe(long);
  });
});
