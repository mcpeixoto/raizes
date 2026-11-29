// Serves the built web UI (web/dist) with an SPA fallback to index.html.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import type { Hono } from 'hono';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
};

const RESERVED = /^\/(api|media|mcp)(\/|$)|^\/healthz$/;

function fileResponse(full: string, cache: string): Response {
  return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, {
    headers: {
      'Content-Type': TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(statSync(full).size),
      'Cache-Control': cache,
    },
  });
}

// biome-ignore lint: any Hono env
export function serveWeb(app: Hono<any>, distDir: string): void {
  const root = resolve(distDir);
  const index = join(root, 'index.html');
  if (!existsSync(index)) {
    app.get('*', (c) => {
      if (RESERVED.test(c.req.path)) return c.json({ error: 'not found' }, 404);
      return c.text('Raízes: the web UI is not built. Run `npm --prefix web run build` (the API is available under /api).', 503);
    });
    return;
  }
  app.get('*', (c) => {
    const path = c.req.path;
    if (RESERVED.test(path)) return c.json({ error: 'not found' }, 404);
    let rel: string;
    try {
      rel = decodeURIComponent(path);
    } catch {
      return c.json({ error: 'bad path' }, 400);
    }
    const full = resolve(root, `.${rel}`);
    if ((full === root || full.startsWith(root + sep)) && existsSync(full) && statSync(full).isFile()) {
      // Vite puts content-hashed files under assets/.
      return fileResponse(full, rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    }
    if (extname(rel)) return c.json({ error: 'not found' }, 404);
    return fileResponse(index, 'no-cache');
  });
}
