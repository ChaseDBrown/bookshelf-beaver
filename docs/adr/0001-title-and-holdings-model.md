# Model collection items as a single Title with multiple Holdings

A user often owns the same work across multiple formats or platforms (such as a physical Switch cartridge and a digital Steam copy, or TV Seasons 1–3 on Blu-ray and Season 4 on Apple TV). We model each creative work as one **Title** that owns shared metadata and holds one or more **Holdings** (each capturing physical vs. digital, format/platform, and—for TV shows—the specific seasons covered by that Holding).

## Considered Options

- **Separate entry per copy**: Simpler flat rows, but clutters the catalog with duplicate posters and splits metadata matching across copies.
- **TV seasons on the Title directly**: Simpler checklist, but loses which seasons are owned physically versus digitally.

## Consequences

- Importing a Title that already exists in the collection must support merging a new Holding onto the existing Title rather than duplicating the Title.
- TV Show views aggregate owned seasons across all attached Holdings to show overall coverage while still letting the user inspect or edit seasons per Holding.
