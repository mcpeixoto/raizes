import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Db, ConflictError, NotFoundError, Repo, checkPassword, openDb } from './index.js';

let db: Db;
let repo: Repo;
let ownerId: string;
beforeEach(() => {
  db = openDb(':memory:');
  repo = new Repo(db, 'test');
  ownerId = repo.createUser({ email: 'dona@example.test', password: 'password-dona', role: 'owner', name: 'Dona Celeste' }).id;
});
afterEach(() => db.close());

const auditJson = () => JSON.stringify(db.prepare('SELECT * FROM audit_log').all());

describe('invites', () => {
  it('stores only the sha256 of the token and never audits either', () => {
    const { invite, token } = repo.createInvite({ name: 'Tomé Valadares', email: 'Tome@Example.test', role: 'editor', createdBy: ownerId });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(invite).toMatchObject({ name: 'Tomé Valadares', email: 'tome@example.test', role: 'editor', created_by: ownerId, used_at: null });
    expect(Date.parse(invite.expires_at) - Date.parse(invite.created_at)).toBe(14 * 86400_000);
    const row = db.prepare('SELECT * FROM invite').get() as Record<string, string>;
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(repo.listInvites()[0]).not.toHaveProperty('token_hash');
    const audit = auditJson();
    expect(audit).toContain('"invite"');
    expect(audit).not.toContain(token);
    expect(audit).not.toContain(row.token_hash);
  });

  it('refuses owner invites and bad input', () => {
    expect(() => repo.createInvite({ role: 'owner', createdBy: ownerId })).toThrow(/viewers and editors/);
    expect(() => repo.createInvite({ role: 'viewer', createdBy: ownerId, days: 0 })).toThrow(/days/);
    expect(() => repo.createInvite({ role: 'viewer', createdBy: ownerId, email: 'nope' })).toThrow(/email/);
    expect(() => db.prepare("INSERT INTO invite (id, token_hash, role, created_at, expires_at) VALUES ('x','y','owner','a','b')").run()).toThrow();
  });

  it('peeks a live invite and hides unknown, expired and revoked ones', () => {
    const { token } = repo.createInvite({ name: 'Aurélia', role: 'viewer', createdBy: ownerId });
    expect(repo.peekInvite(token)).toEqual({ name: 'Aurélia', email: null, role: 'viewer', invited_by: 'Dona Celeste' });
    expect(repo.peekInvite('A'.repeat(43))).toBeNull();
    expect(repo.peekInvite('short')).toBeNull();
    const old = repo.createInvite({ role: 'viewer', createdBy: ownerId });
    db.prepare('UPDATE invite SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), old.invite.id);
    expect(repo.peekInvite(old.token)).toBeNull();
    const gone = repo.createInvite({ role: 'viewer', createdBy: ownerId });
    repo.revokeInvite(gone.invite.id);
    expect(repo.peekInvite(gone.token)).toBeNull();
    expect(repo.listInvites().map((i) => i.id)).not.toContain(gone.invite.id);
    expect(() => repo.revokeInvite(gone.invite.id)).toThrow(NotFoundError);
  });

  it('accepts once: creates the user with the invite role and marks it used', () => {
    const { invite, token } = repo.createInvite({ name: 'Tomé', role: 'editor', createdBy: ownerId });
    expect(() => repo.acceptInvite(token, { email: 'tome@example.test', password: 'curta' })).toThrow(/10 characters/);
    const user = repo.acceptInvite(token, { email: 'Tome@Example.test', password: 'palavra-passe-longa' });
    expect(user).toMatchObject({ email: 'tome@example.test', name: 'Tomé', role: 'editor' });
    expect(repo.verifyPassword('tome@example.test', 'palavra-passe-longa')?.id).toBe(user.id);
    expect(repo.getInvite(invite.id)).toMatchObject({ used_by: user.id });
    expect(repo.peekInvite(token)).toBeNull();
    expect(() => repo.acceptInvite(token, { email: 'outro@example.test', password: 'palavra-passe-longa' })).toThrow(NotFoundError);
    expect(repo.getUserByEmail('outro@example.test')).toBeNull();
    const rows = db.prepare("SELECT actor, entity FROM audit_log WHERE actor LIKE 'invite:%'").all();
    expect(rows).toEqual([
      { actor: `invite:${invite.id}`, entity: 'app_user' },
      { actor: `invite:${invite.id}`, entity: 'invite' },
    ]);
    expect(auditJson()).not.toContain(token);
    const hash = (db.prepare('SELECT password_hash FROM app_user WHERE id = ?').get(user.id) as { password_hash: string }).password_hash;
    expect(checkPassword('palavra-passe-longa', hash)).toBe(true);
  });

  it('refuses an email that already has an account and leaves the invite usable', () => {
    const { token } = repo.createInvite({ role: 'viewer', createdBy: ownerId });
    expect(() => repo.acceptInvite(token, { email: 'DONA@example.test', password: 'palavra-passe-longa' })).toThrow(ConflictError);
    expect(repo.peekInvite(token)).not.toBeNull();
  });
});
