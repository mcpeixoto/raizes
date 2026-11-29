#!/usr/bin/env node
// `raizes-mcp --url https://raizes.example.com --token rz_…`: stdio MCP server for local clients
// (Claude Desktop, Claude Code) that proxies every tool to the remote Raízes instance.
// The token can also come from RAIZES_TOKEN (keeps it out of the process list).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { connectRemote, createProxyServer } from './proxy.js';

function packageVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const VERSION = packageVersion();

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { url: { type: 'string' }, token: { type: 'string' }, help: { type: 'boolean' } } });
  const url = values.url ?? process.env.RAIZES_URL;
  const token = values.token ?? process.env.RAIZES_TOKEN;
  if (values.help || !url || !token) {
    // stdout is the MCP channel: messages go to stderr.
    console.error('Usage: raizes-mcp --url <https://your-raizes> --token <api token>   (or RAIZES_URL / RAIZES_TOKEN)');
    process.exit(values.help ? 0 : 1);
  }
  const remote = await connectRemote(url, token, VERSION);
  const server = createProxyServer(remote, VERSION);
  await server.connect(new StdioServerTransport());
  const stop = async () => {
    await server.close().catch(() => undefined);
    await remote.close().catch(() => undefined);
    process.exit(0);
  };
  process.stdin.on('end', stop);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e: Error) => {
  console.error(`raizes-mcp: ${e.message}`);
  process.exit(1);
});
