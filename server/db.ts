import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_SHELVES, SEED_LISTS, SEED_TITLES } from '../src/data/seed';
import type { Holding, HoldingKind, List, MatchStatus, MediaMetadata, MediaType, MetadataSourceName, Title } from '../src/domain/types';

export interface CollectionState {
  titles: Title[];
  lists: List[];
  shelves: string[];
}

interface TitleRow {
  id: string;
  media_type: MediaType;
  title: string;
  year: number | null;
  cover_gradient: string;
  cover_accent: string;
  cover_monogram: string;
  cover_image_url: string | null;
  match_status: MatchStatus;
  match_source: MetadataSourceName | null;
  match_external_id: string | null;
  match_confidence: number | null;
  match_matched_at: string | null;
  metadata_json: string;
  added_at: string;
  user_rating: number | null;
  sort_order: number;
}

interface HoldingRow {
  id: string;
  title_id: string;
  kind: HoldingKind;
  platform_or_format: string;
  notes: string | null;
  shelf: string | null;
  owned_seasons_json: string | null;
  acquired_at: string | null;
  sort_order: number;
}

interface ListRow {
  id: string;
  name: string;
  description: string | null;
  color: string;
  sort_order: number;
}

interface ShelfRow {
  name: string;
  sort_order: number;
}

interface TitleListRow {
  title_id: string;
  list_id: string;
}

export const DEFAULT_DATABASE_PATH = path.resolve(
  process.cwd(),
  'data',
  'bookshelf-beaver.sqlite',
);

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS lists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    color TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS shelves (
    name TEXT PRIMARY KEY,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS titles (
    id TEXT PRIMARY KEY,
    media_type TEXT NOT NULL,
    title TEXT NOT NULL,
    year INTEGER,
    cover_gradient TEXT NOT NULL,
    cover_accent TEXT NOT NULL,
    cover_monogram TEXT NOT NULL,
    cover_image_url TEXT,
    match_status TEXT NOT NULL,
    match_source TEXT,
    match_external_id TEXT,
    match_confidence REAL,
    match_matched_at TEXT,
    metadata_json TEXT NOT NULL,
    added_at TEXT NOT NULL,
    user_rating REAL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS holdings (
    id TEXT PRIMARY KEY,
    title_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    platform_or_format TEXT NOT NULL,
    notes TEXT,
    shelf TEXT,
    owned_seasons_json TEXT,
    acquired_at TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (title_id) REFERENCES titles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS title_lists (
    title_id TEXT NOT NULL,
    list_id TEXT NOT NULL,
    PRIMARY KEY (title_id, list_id),
    FOREIGN KEY (title_id) REFERENCES titles(id) ON DELETE CASCADE
  );
`;

function rowToHolding(row: HoldingRow): Holding {
  const holding: Holding = {
    id: row.id,
    kind: row.kind,
    platformOrFormat: row.platform_or_format,
  };

  if (row.notes !== null) holding.notes = row.notes;
  if (row.shelf !== null) holding.shelf = row.shelf;
  if (row.owned_seasons_json !== null) {
    holding.ownedSeasons = JSON.parse(row.owned_seasons_json) as number[];
  }
  if (row.acquired_at !== null) holding.acquiredAt = row.acquired_at;
  return holding;
}

function rowToTitle(row: TitleRow, holdings: Holding[], listIds: string[]): Title {
  const title: Title = {
    id: row.id,
    mediaType: row.media_type,
    title: row.title,
    coverGradient: row.cover_gradient,
    coverAccent: row.cover_accent,
    coverMonogram: row.cover_monogram,
    match: {
      status: row.match_status,
      ...(row.match_source !== null ? { source: row.match_source } : {}),
      ...(row.match_external_id !== null ? { externalId: row.match_external_id } : {}),
      ...(row.match_confidence !== null ? { confidence: row.match_confidence } : {}),
      ...(row.match_matched_at !== null ? { matchedAt: row.match_matched_at } : {}),
    },
    holdings,
    listIds,
    metadata: JSON.parse(row.metadata_json) as MediaMetadata,
    addedAt: row.added_at,
  };
  if (row.year !== null) title.year = row.year;
  if (row.cover_image_url !== null) title.coverImageUrl = row.cover_image_url;
  if (row.user_rating !== null) title.userRating = row.user_rating;
  return title;
}

function rowToList(row: ListRow): List {
  const list: List = {
    id: row.id,
    name: row.name,
    color: row.color,
  };
  if (row.description !== null) list.description = row.description;
  return list;
}

export function readCollectionFromDatabase(db: DatabaseSync): CollectionState {
  const titleRows = db
    .prepare('SELECT * FROM titles ORDER BY sort_order ASC, rowid ASC')
    .all() as unknown as TitleRow[];
  const holdingRows = db
    .prepare('SELECT * FROM holdings ORDER BY sort_order ASC, rowid ASC')
    .all() as unknown as HoldingRow[];
  const titleListRows = db
    .prepare('SELECT title_id, list_id FROM title_lists ORDER BY rowid ASC')
    .all() as unknown as TitleListRow[];
  const listRows = db
    .prepare('SELECT * FROM lists ORDER BY sort_order ASC, rowid ASC')
    .all() as unknown as ListRow[];
  const shelfRows = db
    .prepare('SELECT name, sort_order FROM shelves ORDER BY sort_order ASC, rowid ASC')
    .all() as unknown as ShelfRow[];

  const holdingsByTitle = new Map<string, Holding[]>();
  for (const row of holdingRows) {
    const arr = holdingsByTitle.get(row.title_id) ?? [];
    arr.push(rowToHolding(row));
    holdingsByTitle.set(row.title_id, arr);
  }

  const listsByTitle = new Map<string, string[]>();
  for (const row of titleListRows) {
    const arr = listsByTitle.get(row.title_id) ?? [];
    arr.push(row.list_id);
    listsByTitle.set(row.title_id, arr);
  }

  return {
    titles: titleRows.map((row) =>
      rowToTitle(row, holdingsByTitle.get(row.id) ?? [], listsByTitle.get(row.id) ?? []),
    ),
    lists: listRows.map(rowToList),
    shelves: shelfRows.map((r) => r.name),
  };
}

export function createDatabase(databasePath: string = DEFAULT_DATABASE_PATH) {
  if (databasePath !== ':memory:') {
    mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);

  const runInTransaction = <T>(fn: () => T): T => {
    db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      db.exec('COMMIT;');
      return result;
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  };

  const insertHoldingStmt = db.prepare(`
    INSERT INTO holdings (
      id, title_id, kind, platform_or_format, notes, shelf, owned_seasons_json, acquired_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertTitleStmt = db.prepare(`
    INSERT INTO titles (
      id, media_type, title, year, cover_gradient, cover_accent, cover_monogram, cover_image_url,
      match_status, match_source, match_external_id, match_confidence, match_matched_at,
      metadata_json, added_at, user_rating, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertTitleListStmt = db.prepare(`
    INSERT OR IGNORE INTO title_lists (title_id, list_id) VALUES (?, ?)
  `);

  const insertListStmt = db.prepare(`
    INSERT INTO lists (id, name, description, color, sort_order) VALUES (?, ?, ?, ?, ?)
  `);

  const insertShelfStmt = db.prepare(`
    INSERT OR IGNORE INTO shelves (name, sort_order) VALUES (?, ?)
  `);

  const writeTitleInternal = (title: Title, sortOrder: number) => {
    insertTitleStmt.run(
      title.id,
      title.mediaType,
      title.title,
      title.year ?? null,
      title.coverGradient,
      title.coverAccent,
      title.coverMonogram,
      title.coverImageUrl ?? null,
      title.match.status,
      title.match.source ?? null,
      title.match.externalId ?? null,
      title.match.confidence ?? null,
      title.match.matchedAt ?? null,
      JSON.stringify(title.metadata),
      title.addedAt,
      title.userRating ?? null,
      sortOrder,
    );

    title.holdings.forEach((h, hIndex) => {
      insertHoldingStmt.run(
        h.id,
        title.id,
        h.kind,
        h.platformOrFormat,
        h.notes ?? null,
        h.shelf ?? null,
        h.ownedSeasons ? JSON.stringify(h.ownedSeasons) : null,
        h.acquiredAt ?? null,
        hIndex,
      );
    });

    for (const listId of title.listIds) {
      insertTitleListStmt.run(title.id, listId);
    }
  };

  const replaceTitlesInternal = (titles: Title[]) => {
    db.exec('DELETE FROM holdings;');
    db.exec('DELETE FROM title_lists;');
    db.exec('DELETE FROM titles;');
    titles.forEach((title, index) => writeTitleInternal(title, index));
  };

  const replaceListsInternal = (lists: List[]) => {
    db.exec('DELETE FROM lists;');
    lists.forEach((list, index) => {
      insertListStmt.run(list.id, list.name, list.description ?? null, list.color, index);
    });
  };

  const replaceShelvesInternal = (shelves: string[]) => {
    db.exec('DELETE FROM shelves;');
    const seen = new Set<string>();
    let order = 0;
    for (const raw of shelves) {
      const name = raw.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      insertShelfStmt.run(name, order++);
    }
  };

  const listTitles = (): Title[] => {
    const titleRows = db
      .prepare('SELECT * FROM titles ORDER BY sort_order ASC, rowid ASC')
      .all() as unknown as TitleRow[];
    const holdingRows = db
      .prepare('SELECT * FROM holdings ORDER BY sort_order ASC, rowid ASC')
      .all() as unknown as HoldingRow[];
    const titleListRows = db
      .prepare('SELECT title_id, list_id FROM title_lists ORDER BY rowid ASC')
      .all() as unknown as TitleListRow[];

    const holdingsByTitle = new Map<string, Holding[]>();
    for (const row of holdingRows) {
      const arr = holdingsByTitle.get(row.title_id) ?? [];
      arr.push(rowToHolding(row));
      holdingsByTitle.set(row.title_id, arr);
    }

    const listsByTitle = new Map<string, string[]>();
    for (const row of titleListRows) {
      const arr = listsByTitle.get(row.title_id) ?? [];
      arr.push(row.list_id);
      listsByTitle.set(row.title_id, arr);
    }

    return titleRows.map((row) =>
      rowToTitle(row, holdingsByTitle.get(row.id) ?? [], listsByTitle.get(row.id) ?? []),
    );
  };

  const getTitle = (id: string): Title | null => {
    const row = db
      .prepare('SELECT * FROM titles WHERE id = ?')
      .get(id) as unknown as TitleRow | undefined;
    if (!row) return null;

    const holdingRows = db
      .prepare('SELECT * FROM holdings WHERE title_id = ? ORDER BY sort_order ASC, rowid ASC')
      .all(id) as unknown as HoldingRow[];
    const listRows = db
      .prepare('SELECT list_id FROM title_lists WHERE title_id = ? ORDER BY rowid ASC')
      .all(id) as unknown as { list_id: string }[];

    return rowToTitle(
      row,
      holdingRows.map(rowToHolding),
      listRows.map((r) => r.list_id),
    );
  };

  const listLists = (): List[] => {
    const rows = db
      .prepare('SELECT * FROM lists ORDER BY sort_order ASC, rowid ASC')
      .all() as unknown as ListRow[];
    return rows.map(rowToList);
  };

  const listShelves = (): string[] => {
    const rows = db
      .prepare('SELECT name, sort_order FROM shelves ORDER BY sort_order ASC, rowid ASC')
      .all() as unknown as ShelfRow[];
    return rows.map((r) => r.name);
  };

  const getCollection = (): CollectionState => ({
    titles: listTitles(),
    lists: listLists(),
    shelves: listShelves(),
  });

  const resetToSeed = (): CollectionState => {
    return runInTransaction(() => {
      replaceListsInternal(structuredClone(SEED_LISTS));
      replaceShelvesInternal([...DEFAULT_SHELVES]);
      replaceTitlesInternal(structuredClone(SEED_TITLES));
      return getCollection();
    });
  };

  // Auto-seed on first initialization if all tables are empty
  const titleCount = (db.prepare('SELECT COUNT(*) AS count FROM titles').get() as { count: number }).count;
  const listCount = (db.prepare('SELECT COUNT(*) AS count FROM lists').get() as { count: number }).count;
  const shelfCount = (db.prepare('SELECT COUNT(*) AS count FROM shelves').get() as { count: number }).count;
  if (titleCount === 0 && listCount === 0 && shelfCount === 0) {
    resetToSeed();
  }

  return {
    databasePath,
    close: () => db.close(),
    exportSnapshotToFile: (targetPath: string) => {
      const escaped = targetPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escaped}';`);
    },
    exportSnapshotBuffer: (): Buffer => {
      const tempDir = mkdtempSync(path.join(tmpdir(), 'bb-snapshot-'));
      const tempFile = path.join(tempDir, 'snapshot.sqlite');
      try {
        const escaped = tempFile.replace(/'/g, "''");
        db.exec(`VACUUM INTO '${escaped}';`);
        return readFileSync(tempFile);
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
      }
    },
    getCollection,
    listTitles,
    getTitle,
    createTitle: (title: Title): Title => {
      return runInTransaction(() => {
        const minOrderRow = db
          .prepare('SELECT MIN(sort_order) AS min_order FROM titles')
          .get() as { min_order: number | null };
        const sortOrder = minOrderRow.min_order === null ? 0 : minOrderRow.min_order - 1;
        writeTitleInternal(title, sortOrder);
        return getTitle(title.id)!;
      });
    },
    updateTitle: (id: string, title: Title): Title | null => {
      return runInTransaction(() => {
        const existing = db
          .prepare('SELECT sort_order FROM titles WHERE id = ?')
          .get(id) as { sort_order: number } | undefined;
        if (!existing) return null;

        db.prepare('DELETE FROM titles WHERE id = ?').run(id);
        writeTitleInternal({ ...title, id }, existing.sort_order);
        return getTitle(id);
      });
    },
    deleteTitle: (id: string): boolean => {
      const result = db.prepare('DELETE FROM titles WHERE id = ?').run(id);
      return Number(result.changes) > 0;
    },
    replaceTitles: (titles: Title[]): Title[] => {
      return runInTransaction(() => {
        replaceTitlesInternal(titles);
        return listTitles();
      });
    },
    createHolding: (titleId: string, holding: Holding): Holding | null => {
      return runInTransaction(() => {
        const titleExists = db.prepare('SELECT 1 FROM titles WHERE id = ?').get(titleId);
        if (!titleExists) return null;

        const maxOrderRow = db
          .prepare('SELECT MAX(sort_order) AS max_order FROM holdings WHERE title_id = ?')
          .get(titleId) as { max_order: number | null };
        const sortOrder = maxOrderRow.max_order === null ? 0 : maxOrderRow.max_order + 1;

        insertHoldingStmt.run(
          holding.id,
          titleId,
          holding.kind,
          holding.platformOrFormat,
          holding.notes ?? null,
          holding.shelf ?? null,
          holding.ownedSeasons ? JSON.stringify(holding.ownedSeasons) : null,
          holding.acquiredAt ?? null,
          sortOrder,
        );
        const row = db
          .prepare('SELECT * FROM holdings WHERE id = ? AND title_id = ?')
          .get(holding.id, titleId) as unknown as HoldingRow;
        return rowToHolding(row);
      });
    },
    updateHolding: (titleId: string, holdingId: string, holding: Holding): Holding | null => {
      return runInTransaction(() => {
        const existing = db
          .prepare('SELECT sort_order FROM holdings WHERE id = ? AND title_id = ?')
          .get(holdingId, titleId) as { sort_order: number } | undefined;
        if (!existing) return null;

        db.prepare(`
          UPDATE holdings
          SET kind = ?, platform_or_format = ?, notes = ?, shelf = ?, owned_seasons_json = ?, acquired_at = ?, sort_order = ?
          WHERE id = ? AND title_id = ?
        `).run(
          holding.kind,
          holding.platformOrFormat,
          holding.notes ?? null,
          holding.shelf ?? null,
          holding.ownedSeasons ? JSON.stringify(holding.ownedSeasons) : null,
          holding.acquiredAt ?? null,
          existing.sort_order,
          holdingId,
          titleId,
        );

        const row = db
          .prepare('SELECT * FROM holdings WHERE id = ? AND title_id = ?')
          .get(holdingId, titleId) as unknown as HoldingRow;
        return rowToHolding(row);
      });
    },
    deleteHolding: (titleId: string, holdingId: string): boolean => {
      const result = db
        .prepare('DELETE FROM holdings WHERE id = ? AND title_id = ?')
        .run(holdingId, titleId);
      return Number(result.changes) > 0;
    },
    listLists,
    createList: (list: List): List => {
      return runInTransaction(() => {
        const maxOrderRow = db
          .prepare('SELECT MAX(sort_order) AS max_order FROM lists')
          .get() as { max_order: number | null };
        const sortOrder = maxOrderRow.max_order === null ? 0 : maxOrderRow.max_order + 1;
        insertListStmt.run(list.id, list.name, list.description ?? null, list.color, sortOrder);
        return list;
      });
    },
    replaceLists: (lists: List[]): List[] => {
      return runInTransaction(() => {
        replaceListsInternal(lists);
        return listLists();
      });
    },
    deleteList: (id: string): boolean => {
      return runInTransaction(() => {
        db.prepare('DELETE FROM title_lists WHERE list_id = ?').run(id);
        const result = db.prepare('DELETE FROM lists WHERE id = ?').run(id);
        return Number(result.changes) > 0;
      });
    },
    listShelves,
    createShelf: (name: string): string => {
      const trimmed = name.trim();
      return runInTransaction(() => {
        const maxOrderRow = db
          .prepare('SELECT MAX(sort_order) AS max_order FROM shelves')
          .get() as { max_order: number | null };
        const sortOrder = maxOrderRow.max_order === null ? 0 : maxOrderRow.max_order + 1;
        insertShelfStmt.run(trimmed, sortOrder);
        return trimmed;
      });
    },
    replaceShelves: (shelves: string[]): string[] => {
      return runInTransaction(() => {
        replaceShelvesInternal(shelves);
        return listShelves();
      });
    },
    deleteShelf: (name: string): boolean => {
      const result = db.prepare('DELETE FROM shelves WHERE name = ?').run(name);
      return Number(result.changes) > 0;
    },
    replaceCollection: (state: CollectionState): CollectionState => {
      return runInTransaction(() => {
        replaceListsInternal(state.lists);
        replaceShelvesInternal(state.shelves);
        replaceTitlesInternal(state.titles);
        return getCollection();
      });
    },
    resetToSeed,
  };
}
