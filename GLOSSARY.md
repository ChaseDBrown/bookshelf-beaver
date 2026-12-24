# Bookshelf Beaver

A personal media collection catalog for tracking physical and digital ownership across movies, TV shows, books, comic books, video games, and music.

## Language

**Title**:
A single creative work in the collection — a Movie, TV Show, Book, Comic Series, Video Game, or Music Album — that carries shared metadata and one or more Holdings.
_Avoid_: Item, entry, media record, copy

**Holding**:
A specific owned instance or entitlement of a Title, distinguished by whether it is physical or digital and by its format or platform (for example, a Switch cartridge, a Steam license, a 4K Blu-ray, or a Trade Paperback). For a TV Show, each Holding records the specific Seasons it covers; for a Comic Series, each Holding can record the specific Issues it covers. Those roll up to the Title's unique owned seasons or issues.
_Avoid_: Copy, ownership, edition, version

**Run**:
A named stretch of a Comic Series defined by a creative team (writers and artists) and optional start/end issue numbers, used to track ownership progress across a specific creator era within a longer series.
_Avoid_: Arc, saga, volume, sub-series

**Issue**:
An individual numbered release within a Comic Series, tracked on Holdings (whether owned as a single floppy or inside a collected edition like a Trade Paperback or Omnibus).
_Avoid_: Chapter, episode, installment

**Album**:
The Title-level unit for music in the collection, grouping its individual tracks under one release.
_Avoid_: Record, CD, song list

**Metadata Source**:
An external catalog (such as TMDB, Open Library, Wikidata, MusicBrainz, or Comic Vine) that a Title can be matched against to populate rich details like cast, author, publisher, release year, and artwork.
_Avoid_: Scraper, provider, API feed

**Match**:
The link between a Title and a specific record in a Metadata Source, carrying a confidence status (matched, needs review, or unmatched) that can be confirmed or fixed by the user.
_Avoid_: Sync, link, lookup

**List**:
A user-defined grouping or tag (such as "All-Time Favorites" or "Up Next") that can organize Titles across any combination of media types.
_Avoid_: Folder, playlist, category, shelf

**Shelf**:
A physical storage location (such as "Living Room Bookcase" or "Media Console") where one or more physical Holdings are kept.
_Avoid_: Shelf location, bin, rack, list

**Backup**:
A complete, self-contained snapshot of the user's collection (all Titles, Holdings, Lists, and Shelves) saved locally or to Google Drive so it can be recovered later.
_Avoid_: Export, dump, copy, archive

**Restore**:
Replacing the entire active collection with the contents of a previously saved Backup after validating it and previewing what will change.
_Avoid_: Import, merge, sync, rollback

**Safety Snapshot**:
An automatic local Backup captured immediately before a Restore replaces the active collection, allowing recovery if the wrong Backup was chosen.
_Avoid_: Temp backup, undo file, staging copy
