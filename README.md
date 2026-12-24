# Bookshelf Beaver

A zero-backend, browser-based personal media collection catalog for tracking physical and digital ownership across movies, TV shows, books, comic series, video games, and music albums.

All collection data lives locally in your browser's IndexedDB — no backend server, database setup, or account is required to get started.

**Live app:** https://chasedbrown.github.io/bookshelf-beaver/

## Features

- **Multi-media catalog**: Track **Titles** across Movies, TV Shows, Books, Comic Series, Video Games, and Music **Albums** (including individual tracks).
- **Physical & digital Holdings**: Record one or more **Holdings** per Title by format or platform (for example, 4K Blu-ray, Switch cartridge, Steam license, or Trade Paperback). TV Show Holdings track owned seasons, and Comic Series Holdings track owned **Issues** and creator **Runs**.
- **Lists, Shelves & browsing**: Organize Titles with custom **Lists** and physical **Shelves**. Filter, sort, view a collection dashboard, and switch between three themes (`warm-bookshelf`, `cinema-dark`, and `clean-catalog`).
- **Metadata Source matching**: Link Titles to external **Metadata Sources** to populate details and artwork, with Match confidence statuses (`matched`, `needs review`, `unmatched`):
  - **Open Library** (Books) and **MusicBrainz** (Music) are queried directly from the browser with no key required.
  - **TMDB** (Movies & TV) and **Comic Vine** (Comic Series) support optional live lookups when you add your own API key in **Settings**.
  - Unconfigured, offline, or unsupported lookups fall back to the built-in catalog when simulated/fallback matches are enabled.
- **Import Wizard**: Bring in collections via CSV (`Movies`, `TV`, `Books`, `Comics`, `Video Games`) — including comma- or semicolon-separated `Format`/`Platform` values to import multiple Holdings at once (for example, `"Blu-ray, DVD"` creates two Holdings while preserving slashes like `CBZ / CBR`) — or in-browser folder scans for:
  - **Calibre libraries** (`metadata.opf`)
  - **CBZ / CBR folders** (grouped into Comic Series)
  - **MP3 / audio folders** (reading tags and grouping tracks into Albums)
- **Backup & Restore**: Save self-contained, versioned JSON **Backups** locally or to Google Drive (using client-side Google Identity Services with the `drive.file` scope). Every **Restore** validates the file, shows a preview of changes, and captures an automatic local **Safety Snapshot** in IndexedDB before replacing your collection.
- **Browser-local Settings**: API keys, OAuth overrides, theme, sort preferences, Demo Mode, and simulated/fallback match toggles stay exclusively in this browser's `localStorage` and are never included in Backups.

## Installation & Getting Started

### Using the app (end users)

Bookshelf Beaver builds to a static site that runs entirely in a modern browser (Chromium, Firefox, or Safari):

1. Open the hosted or locally served static build in your browser.
2. On first load, an empty IndexedDB initializes with a built-in seed collection so you can explore right away. Use **Start Fresh** when you are ready to clear the sample data.
3. Optionally open **Settings** to add a TMDB API key, Comic Vine API key, or Google OAuth Client ID for live metadata lookups and Google Drive Backup.

> Static builds default to the `/bookshelf-beaver/` base path for GitHub Pages project sites. Override with `VITE_BASE_PATH=/` when serving from a root path or custom domain.

### Deployment (GitHub Pages)

Pushes to `main` (or manual runs via `workflow_dispatch`) build, verify (`npm run verify`), and deploy `dist/` to GitHub Pages via [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

- Set **Settings → Pages → Source** to **GitHub Actions**.
- *(Optional)* Set `VITE_GOOGLE_CLIENT_ID` under **Settings → Secrets and variables → Actions → Variables** to enable a default Google OAuth Client ID for the hosted build (users can still override it in in-app **Settings**).

### Local development setup

1. **Clone the repository**:
   ```bash
   git clone https://github.com/ChaseDBrown/bookshelf-beaver.git
   cd bookshelf-beaver
   ```
2. **Install dependencies**:
   ```bash
   npm ci
   ```
3. *(Optional)* **Configure build-time environment variables**:
   Copy [`.env.example`](.env.example) to `.env` if you want to set defaults for `VITE_BASE_PATH` or `VITE_GOOGLE_CLIENT_ID`.
4. **Start the dev server** (served at `http://localhost:5173`):
   ```bash
   VITE_BASE_PATH=/ npm run dev
   ```
5. **Build and preview the production bundle**:
   ```bash
   VITE_BASE_PATH=/ npm run build
   npm run preview
   ```

## Configuration & Optional Integrations

No server secrets are used. Build-time variables are documented in [`.env.example`](.env.example), and user-supplied keys are stored locally in browser `localStorage` via the in-app **Settings** dialog.

| Setting / Variable | Where configured | Required | Purpose |
| --- | --- | --- | --- |
| `VITE_BASE_PATH` | `.env` / build env | No | Base URL path for static hosting (defaults to `/bookshelf-beaver/`). Set to `/` for root hosting or custom domains. |
| `VITE_GOOGLE_CLIENT_ID` | `.env` / build env | No | Public Google OAuth 2.0 Web Client ID for client-side Google Drive Backup & Restore (`drive.file` scope). |
| Google Client ID override | In-app **Settings** | No | Browser-local override for `VITE_GOOGLE_CLIENT_ID`. |
| TMDB API key | In-app **Settings** | No | Enables live Movie & TV lookups from TMDB (otherwise uses the fallback catalog). |
| Comic Vine API key | In-app **Settings** | No | Enables live Comic Series lookups from Comic Vine (otherwise uses the fallback catalog). |

## Development Requirements & Scripts

### Requirements

| Requirement | Version / Details |
| --- | --- |
| Node.js | **24+** (matches CI in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)) |
| npm | Bundled with Node.js (use `npm ci` for reproducible installs) |
| Playwright Chromium | Run `npx playwright install chromium` once before running E2E tests |

### Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server on port `5173`. |
| `npm run lint` | Run architectural boundary checks (`scripts/check-boundaries.mjs`). |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`). |
| `npm run build` | Typecheck and build the static production bundle to `dist/`. |
| `npm run preview` | Preview the built static app locally via Vite. |
| `npm test` | Run unit and service tests with Vitest. |
| `npm run test:smoke:metadata` | Manual live check for browser-direct Metadata Source CORS headers and payloads (Wikidata, Open Library, MusicBrainz). Not run in CI. |
| `npm run verify` | Run `lint`, `typecheck`, `test`, and `build` in sequence. |
| `npm run test:e2e` | Build, serve on `127.0.0.1:4173` (`VITE_BASE_PATH=/`), and run Playwright end-to-end tests. |

To enable the optional pre-push hook (`lint` + `typecheck`), run `git config core.hooksPath .githooks`.

## Notes & Limitations

- **Single-browser storage**: Collection data and Settings live in the browser profile where they are created. To move your collection to another browser or device, save a local JSON **Backup** or use Google Drive **Backup & Restore**.
- **Video game lookups (Wikidata)**: Video Game searches query Wikidata directly from the browser (`origin=*`, no API key required). Cover art uses Wikimedia Commons when available, and falls back to generated covers otherwise.
- **Google Drive scope**: Using `drive.file`, the app can only see and restore Backup files created or opened with Bookshelf Beaver.

## Documentation

- [`GLOSSARY.md`](GLOSSARY.md) — Canonical domain vocabulary (`Title`, `Holding`, `Run`, `Issue`, `Album`, `List`, `Shelf`, `Backup`, `Restore`, `Safety Snapshot`, etc.)
- [`CODING_STANDARDS.md`](CODING_STANDARDS.md) — Code review and boundary guidelines
- [`docs/adr/`](docs/adr/) — Architecture Decision Records

## License

Copyright (C) 2026 Chase D. Brown

Bookshelf Beaver is licensed under the **GNU Affero General Public License v3.0 or later** (`AGPL-3.0-or-later`). See [`LICENSE`](LICENSE) for the full license text.
