import type {
  HoldingKind,
  ImportDraftRow,
  ImportSourceKind,
  MediaType,
  Title,
  Track,
} from '../domain/types';
import { generateId } from './CollectionService';
import { MetadataSourceService } from './MetadataSourceService';

export interface ImportCandidatePayload {
  mediaType: MediaType;
  title: string;
  subtitle?: string;
  year?: number;
  creators?: string[];
  publisher?: string;
  isbn?: string;
  holdingKind: HoldingKind;
  platformOrFormat: string;
  notes?: string;
  trackCount?: number;
  tracks?: Track[];
}

export interface ImportSourcePreset {
  kind: ImportSourceKind;
  label: string;
  mediaTypeHint: string;
  description: string;
  acceptsCsv: boolean;
  sampleCsvHeader?: string;
}

export const IMPORT_SOURCE_PRESETS: ImportSourcePreset[] = [
  {
    kind: 'movies_tv_csv',
    label: 'Movies & TV CSV',
    mediaTypeHint: 'Movies & TV Shows',
    description: 'Drop a CSV with title, type (movie/tv), format, kind, and optional seasons (e.g. "1-3").',
    acceptsCsv: true,
    sampleCsvHeader: 'title,type,year,kind,format,seasons,notes',
  },
  {
    kind: 'books_csv',
    label: 'Books CSV',
    mediaTypeHint: 'Books',
    description: 'Drop a CSV with title, author, year, kind (physical/digital), and format.',
    acceptsCsv: true,
    sampleCsvHeader: 'title,author,year,kind,format,notes',
  },
  {
    kind: 'calibre_library',
    label: 'Calibre Library',
    mediaTypeHint: 'Books',
    description: 'Scan a local Calibre folder (metadata.db) read-only for ebooks, authors, publishers, and ISBNs.',
    acceptsCsv: false,
  },
  {
    kind: 'games_csv',
    label: 'Video Games CSV',
    mediaTypeHint: 'Video Games',
    description: 'Drop a CSV with title, platform, kind (physical/digital), year, and notes.',
    acceptsCsv: true,
    sampleCsvHeader: 'title,platform,year,kind,notes',
  },
  {
    kind: 'mp3_folder',
    label: 'MP3 Folder Scan',
    mediaTypeHint: 'Music Albums',
    description: 'Read ID3 tags from a local folder of MP3 files and group tracks into Albums.',
    acceptsCsv: false,
  },
];

function parseSeasonsToken(raw: string | undefined): number[] | undefined {
  if (!raw || !raw.trim()) return undefined;
  const set = new Set<number>();
  const parts = raw.split(/[;,]/).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const cleaned = part.replace(/^s/i, '');
    const range = cleaned.match(/^(\d+)\s*[-–]\s*s?(\d+)$/i);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      for (let i = Math.min(start, end); i <= Math.max(start, end); i++) {
        if (i > 0) set.add(i);
      }
    } else if (/^\d+$/.test(cleaned)) {
      const n = Number(cleaned);
      if (n > 0) set.add(n);
    }
  }
  return set.size > 0 ? Array.from(set).sort((a, b) => a - b) : undefined;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeTitleKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function attachDuplicateDetection(
  rows: Omit<ImportDraftRow, 'existingTitleId' | 'existingTitleName' | 'resolution' | 'autoMatchCandidate'>[],
  existingTitles: Title[],
): ImportDraftRow[] {
  return rows.map((row) => {
    const rowKey = normalizeTitleKey(row.title);
    const existing = existingTitles.find(
      (t) => t.mediaType === row.mediaType && normalizeTitleKey(t.title) === rowKey,
    );
    const autoMatchCandidate = existing
      ? undefined
      : MetadataSourceService.findBestMatch(row.title, row.mediaType);

    return {
      ...row,
      existingTitleId: existing?.id,
      existingTitleName: existing?.title,
      resolution: existing ? 'attach_holding' : 'create_new',
      autoMatchCandidate,
    };
  });
}

function candidatesToDraftRows(
  candidates: ImportCandidatePayload[],
  existingTitles: Title[],
): ImportDraftRow[] {
  const rows: Omit<
    ImportDraftRow,
    'existingTitleId' | 'existingTitleName' | 'resolution' | 'autoMatchCandidate'
  >[] = candidates.map((cand) => ({
    id: generateId('imp'),
    mediaType: cand.mediaType,
    title: cand.title,
    year: cand.year,
    holdingKind: cand.holdingKind,
    platformOrFormat: cand.platformOrFormat,
    notes: cand.notes,
    creatorHint: cand.creators?.[0] ?? cand.subtitle,
    publisherHint: cand.publisher,
    isbnHint: cand.isbn,
    trackCountHint: cand.trackCount ?? cand.tracks?.length,
    tracklistHint: cand.tracks,
  }));

  return attachDuplicateDetection(rows, existingTitles);
}

async function fetchImportCandidates(
  endpoint: string,
  targetPath: string,
  existingTitles: Title[],
): Promise<ImportDraftRow[]> {
  const trimmed = targetPath.trim();
  if (!trimmed) {
    throw new Error('Please enter a local folder or file path.');
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: trimmed }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    candidates?: ImportCandidatePayload[];
    error?: string;
  };

  if (!res.ok) {
    throw new Error(payload.error ?? `Import request failed (HTTP ${res.status}).`);
  }

  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  return candidatesToDraftRows(candidates, existingTitles);
}

export const ImportService = {
  candidatesToDraftRows,

  async importFromCalibrePath(path: string, existingTitles: Title[]): Promise<ImportDraftRow[]> {
    return fetchImportCandidates('/api/import/calibre', path, existingTitles);
  },

  async importFromMp3Folder(path: string, existingTitles: Title[]): Promise<ImportDraftRow[]> {
    return fetchImportCandidates('/api/import/mp3', path, existingTitles);
  },

  parseCsvText(
    sourceKind: ImportSourceKind,
    csvText: string,
    existingTitles: Title[],
  ): ImportDraftRow[] {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];

    const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idx = (names: string[]) => headers.findIndex((h) => names.some((n) => h.includes(n)));

    const titleIdx = idx(['title', 'name', 'album', 'game']);
    const typeIdx = idx(['type', 'media']);
    const yearIdx = idx(['year', 'release']);
    const kindIdx = idx(['kind', 'ownership', 'format_type']);
    const platformIdx = idx(['platform', 'format', 'console', 'store']);
    const seasonsIdx = idx(['season']);
    const creatorIdx = idx(['author', 'director', 'artist', 'creator']);
    const notesIdx = idx(['note', 'comment']);

    const rows: Omit<
      ImportDraftRow,
      'existingTitleId' | 'existingTitleName' | 'resolution' | 'autoMatchCandidate'
    >[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const title = (titleIdx >= 0 ? cols[titleIdx] : cols[0])?.trim();
      if (!title) continue;

      let mediaType: MediaType = 'movie';
      if (sourceKind === 'books_csv' || sourceKind === 'calibre_library') mediaType = 'book';
      else if (sourceKind === 'games_csv') mediaType = 'game';
      else if (sourceKind === 'mp3_folder') mediaType = 'music';
      else if (typeIdx >= 0) {
        const rawType = cols[typeIdx]?.toLowerCase() ?? '';
        if (rawType.includes('tv') || rawType.includes('show') || rawType.includes('series')) {
          mediaType = 'tv';
        }
      }

      const platformOrFormat =
        (platformIdx >= 0 ? cols[platformIdx] : undefined)?.trim() ||
        (mediaType === 'game' ? 'Nintendo Switch' : mediaType === 'book' ? 'Hardcover' : 'Blu-ray');

      let holdingKind: HoldingKind = 'physical';
      const rawKind = kindIdx >= 0 ? cols[kindIdx]?.toLowerCase() ?? '' : '';
      const lowerPlatform = platformOrFormat.toLowerCase();
      if (
        rawKind.includes('dig') ||
        ['steam', 'eshop', 'gog', 'kindle', 'apple tv', 'prime', 'audible', 'mp3', 'epub', 'digital', 'store'].some(
          (k) => lowerPlatform.includes(k),
        )
      ) {
        holdingKind = 'digital';
      }

      const yearVal = yearIdx >= 0 ? Number(cols[yearIdx]) : undefined;
      rows.push({
        id: generateId('imp'),
        mediaType,
        title,
        year: yearVal && Number.isFinite(yearVal) ? yearVal : undefined,
        holdingKind,
        platformOrFormat,
        notes: notesIdx >= 0 && cols[notesIdx] ? cols[notesIdx] : undefined,
        ownedSeasons: mediaType === 'tv' && seasonsIdx >= 0 ? parseSeasonsToken(cols[seasonsIdx]) : undefined,
        creatorHint: creatorIdx >= 0 && cols[creatorIdx] ? cols[creatorIdx] : undefined,
      });
    }

    return attachDuplicateDetection(rows, existingTitles);
  },

  loadSamplePreset(sourceKind: ImportSourceKind, existingTitles: Title[]): ImportDraftRow[] {
    if (sourceKind === 'movies_tv_csv') {
      return attachDuplicateDetection(
        [
          {
            id: generateId('imp'),
            mediaType: 'movie',
            title: 'Arrival',
            year: 2016,
            holdingKind: 'physical',
            platformOrFormat: '4K Blu-ray',
            notes: 'From movie-shelf.csv',
          },
          {
            id: generateId('imp'),
            mediaType: 'movie',
            title: 'Parasite',
            year: 2019,
            holdingKind: 'digital',
            platformOrFormat: 'Apple TV',
            notes: 'Digital-only',
          },
          {
            id: generateId('imp'),
            mediaType: 'tv',
            title: 'The Bear',
            year: 2022,
            holdingKind: 'digital',
            platformOrFormat: 'Apple TV',
            ownedSeasons: [1, 2],
            notes: 'Seasons 1–2 bundle',
          },
          {
            id: generateId('imp'),
            mediaType: 'tv',
            title: 'Better Call Saul',
            year: 2015,
            holdingKind: 'digital',
            platformOrFormat: 'Prime Video',
            ownedSeasons: [6],
            notes: 'Merges S6 onto existing show!',
          },
        ],
        existingTitles,
      );
    }

    if (sourceKind === 'books_csv') {
      return attachDuplicateDetection(
        [
          {
            id: generateId('imp'),
            mediaType: 'book',
            title: 'Circe',
            year: 2018,
            holdingKind: 'physical',
            platformOrFormat: 'Hardcover',
            creatorHint: 'Madeline Miller',
          },
          {
            id: generateId('imp'),
            mediaType: 'book',
            title: 'Piranesi',
            year: 2020,
            holdingKind: 'digital',
            platformOrFormat: 'Kindle',
            creatorHint: 'Susanna Clarke',
            notes: 'Travel copy — merges onto existing Book',
          },
        ],
        existingTitles,
      );
    }

    if (sourceKind === 'calibre_library') {
      return attachDuplicateDetection(
        [
          {
            id: generateId('imp'),
            mediaType: 'book',
            title: 'The Three-Body Problem',
            year: 2008,
            holdingKind: 'digital',
            platformOrFormat: 'Calibre EPUB',
            creatorHint: 'Cixin Liu',
            notes: 'Found in Calibre/Cixin Liu/',
          },
          {
            id: generateId('imp'),
            mediaType: 'book',
            title: 'Circe',
            year: 2018,
            holdingKind: 'digital',
            platformOrFormat: 'Calibre EPUB',
            creatorHint: 'Madeline Miller',
            notes: 'Found in Calibre/Madeline Miller/',
          },
          {
            id: generateId('imp'),
            mediaType: 'book',
            title: 'Project Hail Mary',
            year: 2021,
            holdingKind: 'digital',
            platformOrFormat: 'Calibre EPUB',
            creatorHint: 'Andy Weir',
            notes: 'Backup EPUB — merges onto existing Book',
          },
        ],
        existingTitles,
      );
    }

    if (sourceKind === 'games_csv') {
      return attachDuplicateDetection(
        [
          {
            id: generateId('imp'),
            mediaType: 'game',
            title: 'Elden Ring',
            year: 2022,
            holdingKind: 'physical',
            platformOrFormat: 'PS5',
            notes: 'Launch Edition',
          },
          {
            id: generateId('imp'),
            mediaType: 'game',
            title: 'Hollow Knight',
            year: 2017,
            holdingKind: 'digital',
            platformOrFormat: 'Steam',
          },
          {
            id: generateId('imp'),
            mediaType: 'game',
            title: 'The Witcher 3: Wild Hunt',
            year: 2015,
            holdingKind: 'physical',
            platformOrFormat: 'PS5',
            notes: 'Next-gen disc — merges onto existing Game',
          },
        ],
        existingTitles,
      );
    }

    // mp3_folder
    return attachDuplicateDetection(
      [
        {
          id: generateId('imp'),
          mediaType: 'music',
          title: 'Random Access Memories',
          year: 2013,
          holdingKind: 'digital',
          platformOrFormat: 'Local MP3',
          creatorHint: 'Daft Punk',
          trackCountHint: 13,
          notes: '~/Music/Daft Punk/RAM (320kbps MP3)',
          tracklistHint: [
            { trackNumber: 1, title: 'Give Life Back to Music', duration: '4:34' },
            { trackNumber: 2, title: 'The Game of Love', duration: '5:22' },
            { trackNumber: 3, title: 'Giorgio by Moroder', duration: '9:04' },
            { trackNumber: 4, title: 'Instant Crush', duration: '5:37' },
            { trackNumber: 5, title: 'Get Lucky', duration: '6:09' },
          ],
        },
        {
          id: generateId('imp'),
          mediaType: 'music',
          title: 'In Rainbows',
          year: 2007,
          holdingKind: 'digital',
          platformOrFormat: 'FLAC Library',
          creatorHint: 'Radiohead',
          trackCountHint: 10,
          notes: '~/Music/Radiohead/In Rainbows (FLAC) — merges onto existing Album',
        },
      ],
      existingTitles,
    );
  },
};
