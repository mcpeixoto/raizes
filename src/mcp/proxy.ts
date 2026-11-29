// A local MCP server that forwards tools/list and tools/call to a remote Raízes /mcp endpoint.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

export async function connectRemote(baseUrl: string, token: string, version: string): Promise<Client> {
  const url = new URL(baseUrl.replace(/\/+$/, '') + '/mcp');
  const client = new Client({ name: 'raizes-mcp-stdio', version });
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
  await client.connect(transport);
  return client;
}

export function createProxyServer(remote: Client, version: string): Server {
  const server = new Server(
    { name: 'raizes', version },
    { capabilities: { tools: {} }, instructions: remote.getInstructions() },
  );
  server.setRequestHandler(ListToolsRequestSchema, (req) => remote.listTools(req.params));
  server.setRequestHandler(CallToolRequestSchema, (req) => remote.callTool(req.params) as never);
  return server;
}
