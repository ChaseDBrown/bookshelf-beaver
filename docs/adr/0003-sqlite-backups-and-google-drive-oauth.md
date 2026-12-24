# Use lossless SQLite snapshots and server-side Google Drive OAuth

> **Superseded by [ADR-0004](0004-zero-backend-static-architecture.md).** Retained for historical context.

Bookshelf Beaver needs a reliable way to back up and restore the entire collection (all Titles, Holdings, Lists, and Shelves) both locally and via Google Drive.

## Decisions

1. **Lossless `.sqlite` snapshots over JSON/CSV exports**:
   Backups are exported using SQLite's online snapshot mechanism (`VACUUM INTO`) into a single `.sqlite` file. This preserves schema, ordering, metadata JSON, relationships, and TV season arrays losslessly without stopping or locking the running server.

2. **Full-replace Restore with preview and automatic Safety Snapshot**:
   Restoring from a Backup validates the file (size limit, SQLite header, integrity check, required tables), presents summary counts to the user before mutating live data, writes an automatic local **Safety Snapshot** (`pre-restore-YYYY-MM-DD-HHMMSS.sqlite`) next to the live database when file-backed, and replaces the entire collection atomically inside a single transaction.

3. **Server-side Google Drive OAuth 2.0 Authorization Code flow**:
   Google Drive integration uses a server-side OAuth flow with offline access and CSRF `state` verification. Tokens are persisted locally on disk (excluded from git) and refreshed automatically when expired, so users connect once and stay connected across sessions.

4. **`https://www.googleapis.com/auth/drive` scope for in-app folder browsing**:
   We request the `drive` scope rather than `drive.file` or `drive.appdata` so users can browse, navigate, and select any existing folder (or create a new one) inside the Backup & Restore modal without requiring a separate Google Picker API key.

## Consequences

- Local Backup & Restore works with zero external configuration.
- When `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is omitted, the Google Drive section remains visible with a setup hint and Drive endpoints return `503`.
- Restores never partially mutate the live database on validation or transaction errors.
