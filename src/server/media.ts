// Media files on disk (content-addressed by sha256) and safe remote downloads.
import { createHash, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { type Media, type MediaInput, type MediaTarget, Repo, mimeFromName } from '../core/index.js';

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
export const DOWNLOAD_TIMEOUT_MS = 15_000;

/** Types accepted from uploads and MCP attachments. GEDCOM imports may bring other types. */
export const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'application/pdf']);

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic',
  'image/bmp': 'bmp', 'image/tiff': 'tif', 'application/pdf': 'pdf', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3',
};

/** Types a browser may render inline; anything else is served as a download. */
export const INLINE_MIME = new Set([...ALLOWED_MIME, 'image/bmp', 'video/mp4', 'audio/mpeg']);

/** Detects the type from magic bytes; null when it is none of the known ones. */
export function sniffMime(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => Buffer.from(b.subarray(from, to)).toString('latin1');
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(4, 8) === 'ftyp' && ['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1', 'heif'].includes(ascii(8, 12))) return 'image/heic';
  if (ascii(0, 2) === 'BM') return 'image/bmp';
  if (ascii(0, 4) === 'II*\0' || ascii(0, 4) === 'MM\0*') return 'image/tiff';
  return null;
}

export function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function extFor(mime: string, name: string): string {
  const known = EXT_BY_MIME[mime];
  if (known) return known;
  const ext = (name.split(/[?#]/)[0]!.split('.').pop() ?? '').toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(ext) && ext !== name.toLowerCase() ? ext : 'bin';
}

/** `<sha[0:2]>/<sha>.<ext>` — the only shape GET /media/* serves. */
export const MEDIA_FILE_RE = /^([0-9a-f]{2})\/([0-9a-f]{64})\.[a-z0-9]{1,8}$/;

/** Writes the bytes under mediaDir (once per content) and returns the hash and relative path. */
export async function storeMediaFile(mediaDir: string, data: Uint8Array, name: string, mime: string): Promise<{ sha256: string; file_name: string }> {
  const sha = sha256(data);
  const file_name = `${sha.slice(0, 2)}/${sha}.${extFor(mime, name)}`;
  const full = join(mediaDir, file_name);
  if (!existsSync(full)) {
    await mkdir(join(mediaDir, sha.slice(0, 2)), { recursive: true });
    const tmp = `${full}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, full);
  }
  return { sha256: sha, file_name };
}

export class MediaError extends Error {
  constructor(message: string, readonly status: 400 | 413 | 415 | 502 = 400) {
    super(message);
    this.name = 'MediaError';
  }
}

export interface IngestOptions {
  originalName?: string | null;
  title?: string | null;
  description?: string | null;
  date?: string | null;
  place?: string | null;
  target?: MediaTarget;
  isPrimary?: boolean;
  /** Only accept ALLOWED_MIME (true for uploads and MCP). */
  strict?: boolean;
}

/** Stores the file, creates (or reuses, by sha256) the media row and links it. */
export async function ingestMedia(repo: Repo, mediaDir: string, data: Uint8Array, opts: IngestOptions = {}): Promise<Media> {
  if (data.length === 0) throw new MediaError('empty file');
  if (data.length > MAX_MEDIA_BYTES) throw new MediaError('file larger than 50 MB', 413);
  const name = opts.originalName ?? 'file';
  // Strict callers trust the bytes only, never the file name.
  const sniffed = sniffMime(data);
  const mime = opts.strict ? (sniffed ?? 'application/octet-stream') : (sniffed ?? mimeFromName(name));
  if (opts.strict && !ALLOWED_MIME.has(mime)) {
    throw new MediaError('unsupported file type (allowed: JPEG, PNG, GIF, WebP, HEIC, PDF)', 415);
  }
  const stored = await storeMediaFile(mediaDir, data, name, mime);
  return repo.tx(() => {
    const input: MediaInput = {
      ...stored, mime, size: data.length, original_name: opts.originalName ?? null,
      title: opts.title ?? null, description: opts.description ?? null, date: opts.date ?? null, place: opts.place ?? null,
    };
    let media = repo.createMedia(input);
    const patch = Object.fromEntries(
      (['title', 'description', 'date', 'place'] as const).filter((k) => opts[k] && !media[k]).map((k) => [k, opts[k]]),
    );
    if (Object.keys(patch).length) media = repo.updateMedia(media.id, patch);
    const t = opts.target ?? {};
    if (t.person_id || t.family_id || t.event_id) repo.linkMedia(media.id, t, { is_primary: !!opts.isPrimary });
    return repo.getMedia(media.id)!;
  });
}

// ---------------------------------------------------------------- remote downloads

function privateV4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number) as [number, number];
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

/** Loopback, private, link-local, CGNAT, multicast and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return privateV4(ip);
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return privateV4(mapped[1]!);
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') ||
    v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb') || v6.startsWith('ff') || v6.startsWith('64:ff9b:');
}

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addrs.length === 0 || addrs.some(isPrivateAddress)) throw new MediaError(`refusing to download from a private address: ${url.hostname}`);
}

export interface DownloadOptions {
  /** Allow loopback/private hosts (tests only). */
  allowPrivate?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
}

/** GETs an http(s) URL with a timeout, a size cap and no access to private networks. */
export async function downloadUrl(raw: string, opts: DownloadOptions = {}): Promise<{ data: Buffer; name: string; mime: string | null }> {
  const maxBytes = opts.maxBytes ?? MAX_MEDIA_BYTES;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? DOWNLOAD_TIMEOUT_MS);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new MediaError('invalid URL');
  }
  for (let hop = 0; ; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new MediaError('only http(s) URLs can be downloaded');
    if (!opts.allowPrivate) await assertPublicHost(url);
    let res: Response;
    try {
      res = await fetch(url, { redirect: 'manual', signal, headers: { 'user-agent': 'Raizes/1 (+self-hosted family tree)' } });
    } catch (e) {
      throw new MediaError(`download failed: ${(e as Error).name === 'TimeoutError' ? 'timed out' : (e as Error).message}`, 502);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      if (hop >= 5) throw new MediaError('too many redirects', 502);
      url = new URL(res.headers.get('location')!, url);
      await res.body?.cancel();
      continue;
    }
    if (!res.ok || !res.body) throw new MediaError(`download failed: HTTP ${res.status}`, 502);
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > maxBytes) {
      await res.body.cancel();
      throw new MediaError('remote file larger than 50 MB', 413);
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > maxBytes) {
          await reader.cancel();
          throw new MediaError('remote file larger than 50 MB', 413);
        }
        chunks.push(value);
      }
    } catch (e) {
      if (e instanceof MediaError) throw e;
      throw new MediaError(`download failed: ${(e as Error).name === 'TimeoutError' ? 'timed out' : (e as Error).message}`, 502);
    }
    const name = decodeURIComponent(url.pathname.split('/').pop() || 'download');
    const ct = res.headers.get('content-type')?.split(';')[0]?.trim() || null;
    return { data: Buffer.concat(chunks), name, mime: ct };
  }
}
