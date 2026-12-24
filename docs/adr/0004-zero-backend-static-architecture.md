# Zero-backend static architecture with IndexedDB and client-side integrations

Bookshelf Beaver is shifting from a local Node/Fastify + SQLite backend to a purely static, zero-backend React + Vite application deployable to GitHub Pages. This removes server hosting and setup requirements so anyone can use the catalog directly in a browser.

This ADR supersedes [ADR-0003](0003-sqlite-backups-and-google-drive-oauth.md) (SQLite snapshots and server-side Google Drive OAuth).

## Decisions

1. **Native IndexedDB for client-side persistence**:
   All collection state (**Titles**, **Holdings**, **Lists**, and **Shelves**) and the latest **Safety Snapshot** live in native browser IndexedDB. Empty databases initialize with the built-in seed collection (preserving legacy seed List IDs).

2. **Remove backend server and API proxy**:
   The Fastify server, SQLite database, and `/api` proxy are removed so the app builds as a static bundle suitable for GitHub Pages and offline-capable browser usage.

3. **Versioned JSON Backups with automatic IndexedDB Safety Snapshot**:
   **Backups** use a versioned JSON format (no legacy `.sqlite` support). Before every **Restore** replaces the active collection, the app writes an automatic **Safety Snapshot** to a dedicated IndexedDB object store so users can recover if the wrong Backup was chosen.

4. **Client-side Google Drive OAuth (`drive.file`)**:
   Google Drive **Backup** and **Restore** use Google Identity Services (GIS) in the browser with the least-privilege `drive.file` scope and a public OAuth Client ID (provided via a build-time env var, with an optional browser-local override in Settings). No client secret or server-side token store is used.

5. **Direct browser Metadata Source calls with optional TMDB key**:
   **Metadata Sources** that support CORS without a private key (Open Library, MusicBrainz, and Wikidata) are queried directly from the browser. TMDB lookups use an optional user-supplied API key stored locally in Settings (and excluded from **Backups**). Unconfigured or unreachable sources fall back to the built-in fallback catalog in demo mode.

6. **In-browser folder picker imports**:
   Calibre library (`metadata.opf`) and MP3 folder imports use the browser's directory/file picker APIs instead of server filesystem paths.

## Consequences

- **Trade-off (single-browser storage)**: Collection data and Settings stay in the browser profile where they are created; moving between devices relies on local JSON **Backups** or Google Drive.
- **Trade-off (no legacy `.sqlite` Backups)**: Users migrating from earlier server-backed builds cannot import `.sqlite` files directly; Backups are strictly versioned JSON going forward.
- **Trade-off (API key & OAuth ergonomics)**: Users supply their own TMDB key if they want live movie/TV lookups, and Google Drive only sees files created or opened by the app (`drive.file`).
- **Benefit (zero infrastructure)**: The app deploys as static files (e.g., GitHub Pages) with no backend process, database server, or secret management.

## Later additions

- Subsequent commits extended `src/services/MetadataSourceService.ts` and `src/services/SettingsService.ts` with an optional user-supplied **Comic Vine** API key for live Comic Series lookups, switched Video Game lookups to direct browser **Wikidata** queries (`origin=*`), and extended `src/services/ImportService.ts` with **CBZ / CBR** folder scans (`cbz_folder`). See `src/services/` and `README.md` for current supported integrations.
