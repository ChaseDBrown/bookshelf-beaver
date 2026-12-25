# Coding Standards

Judgement-call standards for code review. Mechanical rules live in `scripts/check-boundaries.mjs`, TypeScript (`npm run typecheck`), and tests (`npm test`, `npm run test:e2e`).

## Shared types and boundaries

- Keep domain DTOs and pure helpers/mappers in `src/domain/`.
- Reuse `normalizeInvertedArticle` and `normalizeForMatch` from `src/domain/metadata.ts` instead of defining local article or punctuation normalization regexes.
- Keep `src/components/` talking to persistence and external APIs through `src/services/` boundaries.
- Bookshelf Beaver is zero-backend; keep all runtime state and integrations client-side.

## Frontend (`src/`)

- Prefer CSS classes and theme variables from `src/styles/app.css` and `src/styles/themes.css` over repeated inline `style={{ ... }}` objects.
- Split modals once they combine multiple independent workflows (for example, local I/O, OAuth state, and remote file browsing) into focused subcomponents or hooks.
- Validate untrusted external/file inputs before mutating IndexedDB; capture a Safety Snapshot before destructive Restores.

## Domain vocabulary

- Follow `GLOSSARY.md` terms in UI copy, tests, and new API/function names.

## Documentation

- Update `README.md` whenever a change affects user-facing features, installation instructions, or dev build requirements (scripts, env vars, runtime versions, or optional integrations).
