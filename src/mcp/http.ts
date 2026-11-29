// MCP over Streamable HTTP, stateless: a fresh server + transport per POST.
// Auth: `Authorization: Bearer <api token>`, or the token as the last path segment
// (`POST /mcp/<token>`) for clients such as Claude.ai custom connectors that cannot set headers.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Context, Hono } from 'hono';
import { type Db, Repo } from '../core/index.js';
import type { DownloadOptions } from '../server/media.js';
import { registerTools } from './tools.js';

export interface McpOptions {
  db: Db;
  mediaDir: string;
  version: string;
  publicUrl: string | null;
  download?: DownloadOptions;
}

const TOKEN_RE = /^rz_[0-9a-f]{64}$/;

const INSTRUCTIONS =
  'Raízes is a private family tree. Names, places and notes are in European Portuguese (pt-PT). ' +
  'Start with search_people to get ids, then get_person / get_tree / find_relationship. ' +
  'Every change you make is recorded in the audit log under this API token.';

function rpcError(status: number, message: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message }, id: null }), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });
}

export function createMcpServer(repo: Repo, role: Parameters<typeof registerTools>[1]['role'], opts: McpOptions, publicUrl: string): McpServer {
  const server = new McpServer({ name: 'raizes', version: opts.version }, { instructions: INSTRUCTIONS });
  registerTools(server, { repo, role, mediaDir: opts.mediaDir, publicUrl, version: opts.version, download: opts.download });
  return server;
}

// biome-ignore lint: Hono generic env differs per caller
export function mountMcp(app: Hono<any>, opts: McpOptions): void {
  const base = new Repo(opts.db, 'system');

  const handle = async (c: Context, pathToken: string | null) => {
    const header = c.req.header('authorization');
    const bearer = header?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
    const token = bearer ?? pathToken;
    const v = token && TOKEN_RE.test(token) ? base.verifyToken(token) : null;
    if (!v) return rpcError(401, 'a valid Raízes API token is required', { 'WWW-Authenticate': 'Bearer realm="raizes"' });

    const repo = new Repo(opts.db, `token:${v.token.id}`);
    const publicUrl = opts.publicUrl ?? new URL(c.req.url).origin;
    const server = createMcpServer(repo, v.user.role, opts, publicUrl);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      // JSON responses are complete once returned, so the per-request server can go.
      void transport.close();
      void server.close();
    }
  };

  const notAllowed = () => rpcError(405, 'method not allowed: this MCP server is stateless, use POST', { Allow: 'POST' });

  app.post('/mcp', (c) => handle(c, null));
  app.post('/mcp/:token', (c) => handle(c, c.req.param('token')));
  for (const path of ['/mcp', '/mcp/:token']) {
    app.get(path, notAllowed);
    app.delete(path, notAllowed);
  }
}
