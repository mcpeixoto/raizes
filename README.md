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

## License

AGPL-3.0-only. If you run a modified version for others, share your changes.
