// Admin CLI: `node dist/server/cli.js user:create --email X [--name N] [--role owner|editor|viewer] [--password P]`.
// The first user defaults to owner.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Repo, type Role, openDb } from '../core/index.js';
import { loadConfig } from './config.js';
import { generatePassword } from './passwords.js';

const USAGE = `Usage:
  raizes user:create --email <email> [--name <name>] [--role owner|editor|viewer] [--password <password>]
    Creates a login. Without --password a random 20-character password is generated and printed once.`;

export function runCli(argv: string[], env: NodeJS.ProcessEnv = process.env): number {
  const [command, ...rest] = argv;
  if (command !== 'user:create') {
    console.error(USAGE);
    return command === undefined || command === '--help' || command === '-h' ? 0 : 1;
  }
  const { values } = parseArgs({
    args: rest,
    options: { email: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' }, password: { type: 'string' } },
    strict: true,
  });
  if (!values.email) {
    console.error(`--email is required\n\n${USAGE}`);
    return 1;
  }
  if (values.role && !['owner', 'editor', 'viewer'].includes(values.role)) {
    console.error(`--role must be owner, editor or viewer`);
    return 1;
  }
  const config = loadConfig(env);
  const db = openDb(config.dbPath);
  try {
    const repo = new Repo(db, 'cli');
    // The first account defaults to owner; later ones to viewer.
    const role = (values.role ?? (repo.listUsers().length === 0 ? 'owner' : 'viewer')) as Role;
    if (repo.getUserByEmail(values.email)) {
      console.error(`a user with email ${values.email} already exists`);
      return 1;
    }
    const password = values.password ?? generatePassword(20);
    const user = repo.createUser({ email: values.email, name: values.name ?? null, role, password });
    console.log(`Created ${user.role} ${user.email} (id ${user.id}) in ${config.dbPath}`);
    if (!values.password) console.log(`Password (shown once): ${password}`);
    return 0;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  } finally {
    db.close();
  }
}

const invoked = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invoked === fileURLToPath(import.meta.url)) process.exitCode = runCli(process.argv.slice(2));
