## Agent skills

### Issue tracker

Issues live in GitHub Issues (`ChaseDBrown/bookshelf-beaver`, via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` + `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Project layout

- `src/domain/`: shared TypeScript types, helpers, and metadata scoring/mappers.
- `src/services/`: async service boundaries called by UI components (IndexedDB persistence, localStorage Settings, JSON Backup/Safety Snapshot, client-side Google Drive GIS, direct Metadata Sources, browser folder-picker imports).
- `e2e/`: Playwright end-to-end specs (run against the built/previewed static app with IndexedDB).
- `CODING_STANDARDS.md`: review-stage judgement calls.
- Run `npm run verify` before committing (boundary lint, typecheck, unit tests, and build).
- Env vars (build-time public only) are documented in `.env.example`.
- Git uses **SHA-256** object format: in GitHub Actions workflows, use the direct `git clone` step from `.github/workflows/ci.yml` instead of `actions/checkout@v4`. Check `git status` and fetch `origin/main` before exploring (the primary checkout may sit on a feature branch); for feature branches in a shared workspace (and parallel tasks or subagents), create a dedicated `git worktree` branched from `origin/main` (prefer `.worktrees/<slug>` inside the workspace so sandboxed builds can write `dist/`; search inside with `git -C .worktrees/<slug> grep`) and symlink `node_modules` (`Workspace: "share"` is unsupported for this repo).
- Note: seed List IDs (`shelf-favorites`, etc.) in `src/data/seed.ts` intentionally keep their legacy prefix for `v1`→`v2` migration integrity.
- Demo mode (`SettingsService.isDemoMode()`) is the sole gate for simulated/fallback Metadata Source matches and sample import presets; never expose a toggle or allow simulated matches/samples on non-demo datasets.
