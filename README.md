# Raízes

Self-hosted, open-source family tree. Import your GEDCOM from MyHeritage, FamilySearch,
Ancestry or Geni, keep the photos and stories next to each person, find out exactly how any
two relatives are related, and let an AI assistant help you research through the built-in
MCP server.

- **Your data stays yours.** One instance, one family, one SQLite file and a media folder.
  Nothing is public; every page needs a login.
- **GEDCOM in and out**, including photos (ZIP with `tree.ged` + `media/`), with a merge mode
  that matches people already in the tree instead of duplicating them.
- **Kinship calculator** with Portuguese and English labels ("primo em segundo grau, uma vez removido").
- **MCP server** at `/mcp` so Claude and other assistants can search, read and edit the tree,
  with every change in an audit log.

Status: early development. Design: [docs/spec.md](docs/spec.md).

## Run it

```bash
npm ci && npm --prefix web ci
npm run build
npm run user:create -- --email you@example.com --role owner   # prints a generated password
npm start
```

Or with Docker: `docker compose up -d` (see `docker-compose.yml`).

The first account created with `user:create` is an owner; later ones default to viewer.
Configuration is by environment (see `.env.example`): `PORT`, `DATA_DIR`, `PUBLIC_URL`,
`COOKIE_SECURE=1` behind HTTPS, and `TRUST_PROXY=0` if the server is exposed without a reverse proxy.
`LANDING_ENABLED=1` shows a public landing page to logged-out visitors; it carries no tree data.

## Ligar ao Claude (MCP)

Create an API token in Settings (owners only) and give it to the assistant. Every change made
through the token is in the audit log as `token:<id>`; a viewer's token can read but not write.

**Remote (Streamable HTTP)**, for clients that send headers, such as Claude Code or Claude Desktop:

```json
{
  "mcpServers": {
    "raizes": {
      "type": "http",
      "url": "https://raizes.example.com/mcp",
      "headers": { "Authorization": "Bearer rz_your_token" }
    }
  }
}
```

**Claude.ai custom connector**: connectors cannot send an `Authorization` header, so put the
token in the URL path and leave the OAuth fields empty:

```
https://raizes.example.com/mcp/rz_your_token
```

Treat that URL as a password: anyone who has it can read and edit the tree. Delete the token in
Settings to revoke it. The server never logs it.

**Local (stdio)**, which proxies every tool to the remote instance:

```json
{
  "mcpServers": {
    "raizes": {
      "command": "node",
      "args": ["/path/to/Raizes/dist/mcp/stdio.js", "--url", "https://raizes.example.com"],
      "env": { "RAIZES_TOKEN": "rz_your_token" }
    }
  }
}
```

Build it first with `npm run build:server`. The package is not on npm.

## License

AGPL-3.0-only. If you run a modified version for others, share your changes.
