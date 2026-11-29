// Runtime configuration from the environment. src/core never reads process.env; the server does.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  port: number;
  dataDir: string;
  mediaDir: string;
  dbPath: string;
  /** Public base URL without a trailing slash, e.g. https://raizes.example.com. */
  publicUrl: string | null;
  cookieSecure: boolean;
  /** Take the client IP from X-Forwarded-For / X-Real-IP (true behind a reverse proxy). */
  trustProxy: boolean;
  version: string;
  webDist: string;
  /** Show the public landing page (LANDING_ENABLED=1). It never carries tree data. */
  landingEnabled: boolean;
}

const here = dirname(fileURLToPath(import.meta.url));
// src/server or dist/server -> repository root
const repoRoot = resolve(here, '..', '..');

function flag(v: string | undefined, dflt: boolean): boolean {
  if (v === undefined || v === '') return dflt;
  return ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase());
}

function packageVersion(): string {
  try {
    return (JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as { version?: string }).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = resolve(env.DATA_DIR || './data');
  const mediaDir = join(dataDir, 'media');
  mkdirSync(mediaDir, { recursive: true });
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`invalid PORT: ${env.PORT}`);
  return {
    port,
    dataDir,
    mediaDir,
    dbPath: join(dataDir, 'raizes.db'),
    publicUrl: env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/+$/, '') : null,
    cookieSecure: flag(env.COOKIE_SECURE, false),
    trustProxy: flag(env.TRUST_PROXY, true),
    version: env.RAIZES_VERSION || packageVersion(),
    webDist: resolve(env.WEB_DIST || join(repoRoot, 'web', 'dist')),
    landingEnabled: flag(env.LANDING_ENABLED, false),
  };
}
