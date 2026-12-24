# Coding Standards

Judgement-call standards for code review. Mechanical rules live in `scripts/check-boundaries.mjs`, TypeScript (`npm run typecheck`), and tests (`npm test`, `npm run test:e2e`).

## Shared types and boundaries

- Keep domain DTOs and pure helpers/mappers in `src/domain/`.
- Keep `src/components/` talking to persistence and external APIs through `src/services/` boundaries rather than raw `fetch` or IndexedDB calls.
- Bookshelf Beaver is zero-backend: do not introduce `/api/` calls or server secrets.

## Frontend (`src/`)

- Prefer CSS classes and theme variables from `src/styles/app.css` and `src/styles/themes.css` over repeated inline `style={{ ... }}` objects or raw hex colors.
- Split modals once they combine multiple independent workflows (for example, local I/O, OAuth state, and remote file browsing) into focused subcomponents or hooks.
- Validate untrusted external/file inputs before mutating IndexedDB; capture a Safety Snapshot before destructive Restores.

## Domain vocabulary

- Follow `GLOSSARY.md` terms in UI copy, tests, and new API/function names.

## Documentation

- Update `README.md` whenever a change affects user-facing features, installation instructions, or dev build requirements (scripts, env vars, runtime versions, or optional integrations).
