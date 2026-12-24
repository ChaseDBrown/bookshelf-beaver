# Build the initial prototype as a frontend-only app behind async service boundaries

Although Bookshelf Beaver targets a local self-hosted TypeScript stack (React + Vite frontend, Node/Fastify backend, SQLite database), we are building the first milestone as a frontend-only React + Vite application backed by `localStorage` and simulated external metadata/import adapters. This lets us validate the visual aesthetics, domain model, and import/matching UX rapidly without upfront backend, SQLite, or API-key setup.

## Consequences

- All persistence, metadata matching, and import parsing sit behind clean async service interfaces (`CollectionService`, `MetadataSourceService`, `ImportService`) so a Node + SQLite backend and real API/filesystem adapters can replace the mock implementations without rewriting UI components.
- CSV parsing runs genuinely in-browser, while Calibre library imports, MP3 folder scans, and external Metadata Sources (TMDB, Open Library, Wikidata, MusicBrainz) use rich interactive simulations with one-click sample datasets.
