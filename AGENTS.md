## Agent skills

### Issue tracker

Issues live in GitHub Issues (`ChaseDBrown/bookshelf-beaver`, via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` + `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Project layout

- `src/domain/`: shared TypeScript types, helpers, and metadata scoring used by both client and server.
- `src/services/`: async service boundaries (`CollectionService`, `MetadataSourceService`, `ImportService`).
- `server/`: Fastify + `node:sqlite` API backend, metadata proxies (`.env.example`), and local Calibre/MP3 importers.
- `e2e/`: Playwright end-to-end specs (run against live Fastify with `:memory:` SQLite).
- Git uses **SHA-256** object format: in GitHub Actions workflows, use the direct `git clone` step from `.github/workflows/ci.yml` instead of `actions/checkout@v4`.
- Note: seed List IDs (`shelf-favorites`, etc.) in `src/data/seed.ts` intentionally keep their legacy prefix for `v1`→`v2` migration integrity.
