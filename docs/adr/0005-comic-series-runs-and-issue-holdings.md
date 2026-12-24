# Model Comic Books as a Series Title with Issue Holdings and Creator Runs

Comic book collectors care about both **format ownership** (single issues / floppies, trade paperbacks, omnibuses, digital) and **creator eras** (for example, Scott Snyder & Greg Capullo's run on *Batman*, or Frank Miller's run on *Daredevil*). We add a single `comic` media type (covering floppies, TPBs, omnibuses, and graphic novels) where the **Series / Volume** is the **Title**, each **Holding** optionally records numeric **Issues** (`ownedIssues`), and **ComicMetadata** carries lightweight **Run** entries (`label`, `writers`, `artists`, optional `startIssue`/`endIssue`).

This extends [ADR-0001](0001-title-and-holdings-model.md) (Title and Holdings model) using the same roll-up pattern as TV Show seasons, and stays within [ADR-0004](0004-zero-backend-static-architecture.md) (zero-backend static architecture) by using `'Comic Vine'` as the nominal **Metadata Source** backed by the built-in fallback catalog in v1.

## Considered Options

- **Run as the Title**: Gives each creator era its own poster card, but fragments long-running series and forces duplicating metadata across overlapping collections.
- **Individual Issue or TPB as the Title**: Matches comic-shop inventory spreadsheets, but floods the catalog grid with hundreds of entries for a single series.
- **String issue tokens (`"0"`, `"1.1"`, `"Annual 1"`)**: More faithful to edge-case comic numbering, but complicates range parsing, sorting, and gap detection compared to numeric `ownedIssues` plus `Holding.notes` for specials/annuals.
- **Lists for creator runs**: Reuses existing Lists with zero schema change, but loses structured issue-range completion tracking and creator search on the Series itself.
- **Collector grading fields on Holding**: Adds dedicated CGC/slab/variant fields, but bloats the Holding schema before core browsing and run tracking are validated.

## Consequences

- Overlapping **Holdings** (for example, single issues `#1–#6` and a TPB covering `#1–#6`) deduplicate cleanly when computing unique owned **Issues** for the Series and for each **Run**.
- Standalone graphic novels and one-shots omit `ownedIssues` (empty allowed) without showing broken coverage counts.
- Large runs are entered via range expressions (such as `1-12, 14, 18-20`) rather than individual checkboxes.
- Annuals, point issues, variant covers, and grading/condition details live in `Holding.notes` in v1.
- Live external lookups (Comic Vine / Metron) and comic importers (CSV, CBZ/CBR folder picker) are deferred to follow-up work.
