// GEDCOM import (plain .ged or a .zip with media) and ZIP export (tree.ged + media/).
import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Zip, ZipDeflate, ZipPassThrough, unzipSync } from 'fflate';
import { type ImportReport, type ResolvedMedia, Repo, exportGedcom, importGedcom, mimeFromName } from '../core/index.js';
import { type DownloadOptions, MAX_MEDIA_BYTES, MediaError, downloadUrl, sniffMime, storeMediaFile } from './media.js';

/** Total uncompressed size accepted from an uploaded ZIP. */
export const MAX_ZIP_UNCOMPRESSED = 4 * 1024 * 1024 * 1024;

export interface ImportInput {
  fileName: string;
  data: Uint8Array;
  mode: 'merge' | 'replace';
  downloadRemote: boolean;
  mediaDir: string;
  download?: DownloadOptions;
}

function normRef(ref: string): string {
  return ref.replace(/\\/g, '/').replace(/^[a-z]:\//i, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '').toLowerCase();
}

function baseName(ref: string): string {
  return normRef(ref).split('/').pop() ?? '';
}

const isUrl = (ref: string) => /^https?:\/\//i.test(ref.trim());

function decodeText(data: Uint8Array): string {
  return new TextDecoder('utf-8').decode(data);
}

/** Reads the archive, returning the GEDCOM text and the other entries by lower-cased path. */
function readZip(data: Uint8Array): { ged: string; gedName: string; files: Map<string, Uint8Array> } {
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(data, {
      filter: (f) => {
        if (f.name.endsWith('/') || f.name.startsWith('__MACOSX/')) return false;
        total += f.originalSize;
        if (total > MAX_ZIP_UNCOMPRESSED) throw new MediaError('ZIP too large when uncompressed', 413);
        return /\.(ged|gedcom)$/i.test(f.name) || f.originalSize <= MAX_MEDIA_BYTES;
      },
    });
  } catch (e) {
    if (e instanceof MediaError) throw e;
    throw new MediaError(`invalid ZIP file: ${(e as Error).message}`);
  }
  const names = Object.keys(entries);
  const geds = names.filter((n) => /\.(ged|gedcom)$/i.test(n));
  if (geds.length === 0) throw new MediaError('the ZIP has no .ged file');
  // Prefer tree.ged, then the shallowest .ged.
  geds.sort((a, b) => Number(baseName(b) === 'tree.ged') - Number(baseName(a) === 'tree.ged') || a.split('/').length - b.split('/').length);
  const gedName = geds[0]!;
  const files = new Map<string, Uint8Array>();
  for (const n of names) if (n !== gedName) files.set(n.replace(/\\/g, '/').toLowerCase(), entries[n]!);
  // Paths in the GEDCOM are usually relative to the .ged's folder.
  const prefix = gedName.includes('/') ? gedName.slice(0, gedName.lastIndexOf('/') + 1).toLowerCase() : '';
  if (prefix) for (const [k, v] of [...files]) if (k.startsWith(prefix)) files.set(k.slice(prefix.length), v);
  return { ged: decodeText(entries[gedName]!), gedName, files };
}

function zipResolver(files: Map<string, Uint8Array>): (ref: string) => Uint8Array | null {
  const byBase = new Map<string, Uint8Array | null>();
  for (const [k, v] of files) {
    const b = k.split('/').pop()!;
    byBase.set(b, byBase.has(b) ? null : v); // ambiguous basenames resolve only by path
  }
  return (ref) => {
    const n = normRef(ref);
    if (files.has(n)) return files.get(n)!;
    for (const [k, v] of files) if (n.endsWith(`/${k}`) || k.endsWith(`/${n}`)) return v;
    return byBase.get(baseName(ref)) ?? null;
  };
}

export async function runImport(repo: Repo, input: ImportInput): Promise<ImportReport> {
  const isZip = /\.zip$/i.test(input.fileName) || (input.data[0] === 0x50 && input.data[1] === 0x4b);
  let text: string;
  let gedName = input.fileName;
  let fromZip: ((ref: string) => Uint8Array | null) | null = null;
  if (isZip) {
    const z = readZip(input.data);
    text = z.ged;
    gedName = z.gedName;
    fromZip = zipResolver(z.files);
  } else {
    text = decodeText(input.data);
  }
  if (!/^﻿?\s*0\s+HEAD/.test(text.slice(0, 200))) throw new MediaError('this does not look like a GEDCOM file');

  const mediaResolver = async (ref: string): Promise<ResolvedMedia | null> => {
    let data: Uint8Array | null = null;
    let name = baseName(ref) || 'file';
    let mime: string | null = null;
    if (isUrl(ref)) {
      if (!input.downloadRemote) return null;
      const d = await downloadUrl(ref.trim(), input.download);
      data = d.data;
      name = d.name;
      mime = d.mime;
    } else if (fromZip) {
      data = fromZip(ref);
    }
    if (!data) return null;
    const sniffed = sniffMime(data);
    return { data: Buffer.from(data), name, mime: sniffed ?? (mime && mime !== 'application/octet-stream' ? mime : mimeFromName(name)) };
  };
  const safeName = (gedName.split('/').pop() ?? 'upload.ged').replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 100);
  return importGedcom(repo, text, {
    mode: input.mode,
    actor: `import:${safeName}`,
    mediaResolver,
    storeMedia: (data, name, mime) => storeMediaFile(input.mediaDir, data, name, mime),
  });
}

/** Streams a ZIP with tree.ged and every media file under media/, with back-pressure. */
export function exportZipStream(repo: Repo, mediaDir: string, version: string): ReadableStream<Uint8Array> {
  let wake: (() => void) | null = null;
  const files = (repo.db.prepare('SELECT file_name FROM media ORDER BY created_at, rowid').all() as { file_name: string }[]).map((r) => r.file_name);
  const ged = new TextEncoder().encode(exportGedcom(repo, { version }));
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const zip = new Zip((err, chunk, final) => {
        if (err) return controller.error(err);
        controller.enqueue(chunk);
        if (final) controller.close();
      });
      const waitForDemand = async () => {
        while ((controller.desiredSize ?? 1) <= 0) await new Promise<void>((r) => (wake = r));
      };
      void (async () => {
        try {
          const g = new ZipDeflate('tree.ged', { level: 6 });
          zip.add(g);
          g.push(ged, true);
          for (const f of files) {
            const full = join(mediaDir, f);
            if (!existsSync(full)) continue;
            const entry = new ZipPassThrough(`media/${f}`); // photos are already compressed
            zip.add(entry);
            for await (const chunk of createReadStream(full)) {
              entry.push(chunk as Buffer);
              await waitForDemand();
            }
            entry.push(new Uint8Array(0), true);
          }
          zip.end();
        } catch (e) {
          controller.error(e);
        }
      })();
    },
    pull() {
      const w = wake;
      wake = null;
      w?.();
    },
  }, { highWaterMark: 4 });
}
