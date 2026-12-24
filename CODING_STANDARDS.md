# Coding Standards

Judgement-call standards for code review. Mechanical rules live in `scripts/check-boundaries.mjs`, TypeScript (`npm run typecheck`), and tests (`npm test`, `npm run test:e2e`).

## Shared types and boundaries

- Keep shared client/server DTOs in `src/domain/` and re-export from `server/` or `src/services/` rather than redefining them.
- Keep `src/components/` talking to the backend through `src/services/` boundaries rather than raw `fetch` calls.

## Backend (`server/`)

- Reuse shared transaction, row-mapping, and error-handling helpers instead of duplicating SQL or `catch` blocks across routes.
- Validate untrusted external/file inputs before mutating the live database; keep destructive replacements atomic in a single transaction.

## Frontend (`src/`)

- Prefer CSS classes and theme variables from `src/styles/app.css` and `src/styles/themes.css` over repeated inline `style={{ ... }}` objects or raw hex colors.
- Split modals once they combine multiple independent workflows (for example, local I/O, OAuth state, and remote file browsing) into focused subcomponents or hooks.
- Check `event.origin` on `window.addEventListener('message', ...)` handlers and pair `postMessage` with an explicit origin.

## Domain vocabulary

- Follow `GLOSSARY.md` terms in UI copy, tests, and new API/function names.
