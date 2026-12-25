import {
  LIST_COLORS,
  parseIssueRange,
  type Holding,
  type HoldingKind,
  type ImportDraftRow,
  type ImportSourceKind,
  type ImportSourceSnapshot,
  type List,
  type MatchReviewReason,
  type MediaType,
  type Title,
  type Track,
} from '../domain/types';
import { IMPORT_SAMPLE_PRESETS } from '../data/importPresets';
import { MOCK_METADATA_CATALOG } from '../data/seed';
import {
  AUTO_MATCH_REVIEW_THRESHOLD,
  evaluateAutoMatch,
  normalizeForMatch,
  normalizeInvertedArticle,
} from '../domain/metadata';
import { assembleTitle, expandAllSeasonsHoldings } from '../domain/title';
import { generateId } from './id';
import { MetadataSourceService } from './MetadataSourceService';
import { SettingsService } from './SettingsService';

const TMDB_IMPORT_CONCURRENCY = 4;

function getFileSourcePath(file: File): string {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  return rel && rel.trim() ? rel.trim() : file.name;
}

function buildSourceSnapshot(row: ImportDraftRow): ImportSourceSnapshot {
  return {
    title: row.title,
    ...(row.year !== undefined ? { year: row.year } : {}),
    ...(row.creatorHint ? { creatorHint: row.creatorHint } : {}),
    ...(row.publisherHint ? { publisherHint: row.publisherHint } : {}),
    ...(row.isbnHint ? { isbnHint: row.isbnHint } : {}),
    ...(row.platformOrFormat ? { platformOrFormat: row.platformOrFormat } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    ...(row.rawSource ? { rawSource: row.rawSource } : {}),
  };
}

export interface TmdbImportMatchResult {
  completed: number;
  total: number;
  authErrorNotice?: string;
}

export interface TmdbImportMatchOptions {
  signal?: AbortSignal;
  concurrency?: number;
  onGroupResult?: (update: {
    rowIds: string[];
    candidate?: ImportDraftRow['autoMatchCandidate'];
    reviewReasons?: MatchReviewReason[];
    completed: number;
    total: number;
  }) => void;
}

export interface ImportCommitResult {
  titles: Title[];
  lists: List[];
  created: number;
  merged: number;
  skipped: number;
}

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
  ownedIssues?: number[];
  trackCount?: number;
  tracks?: Track[];
  rawSource?: string;
}

export interface ParsedAudioTrack {
  fileName: string;
  sourcePath?: string;
  album?: string;
  albumArtist?: string;
  artist?: string;
  title?: string;
  trackNumber?: number;
  year?: number;
  durationSeconds?: number;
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
    kind: 'movies_csv',
    label: 'Movies CSV',
    mediaTypeHint: 'Movies',
    description: 'Drop a CSV with title, year, kind, format, and digital_source.',
    acceptsCsv: true,
    sampleCsvHeader: 'title,year,kind,format,digital_source,notes',
  },
  {
    kind: 'tv_csv',
    label: 'TV Shows CSV',
    mediaTypeHint: 'TV Shows',
    description: 'Drop a CSV with title, year, kind, format, digital_source, and optional seasons (e.g. "1-3").',
    acceptsCsv: true,
    sampleCsvHeader: 'title,year,kind,format,digital_source,seasons,notes',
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
    description: 'Select a Calibre library folder in the browser to parse metadata.opf files for ebooks, authors, publishers, and ISBNs.',
    acceptsCsv: false,
  },
  {
    kind: 'comics_csv',
    label: 'Comics CSV',
    mediaTypeHint: 'Comic Series',
    description: 'Drop a CSV with title, writer, publisher, year, kind, format, and optional issues (e.g. "1-12, 14").',
    acceptsCsv: true,
    sampleCsvHeader: 'title,writer,publisher,year,kind,format,issues,notes',
  },
  {
    kind: 'cbz_folder',
    label: 'CBZ / CBR Folder Scan',
    mediaTypeHint: 'Comic Series',
    description: 'Select a folder of .cbz or .cbr comic archives to group issues into Comic Series.',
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
    description: 'Select a music folder in the browser to read audio metadata tags and group tracks into Albums.',
    acceptsCsv: false,
  },
];

const ALL_SEASONS_TOKENS = new Set([
  'all',
  'complete',
  'complete series',
  'full',
  'full series',
]);

function parseSeasonsToken(raw: string | undefined): {
  ownedSeasons?: number[];
  allSeasons?: boolean;
} {
  if (!raw || !raw.trim()) return {};
  const set = new Set<number>();
  let allSeasons = false;
  const parts = raw.split(/[;,]/).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const normalized = part.toLowerCase().replace(/\s+/g, ' ');
    if (ALL_SEASONS_TOKENS.has(normalized)) {
      allSeasons = true;
      continue;
    }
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
  return {
    ...(set.size > 0 ? { ownedSeasons: Array.from(set).sort((a, b) => a - b) } : {}),
    ...(allSeasons ? { allSeasons: true } : {}),
  };
}

const LIST_COLUMN_NAMES = new Set(['tag', 'tags', 'label', 'labels', 'list', 'lists']);

function splitUniqueTokens(values: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    if (!raw) continue;
    for (const part of raw.split(/[,;]/)) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

function parseListNames(values: Array<string | undefined>): string[] | undefined {
  const result = splitUniqueTokens(values);
  return result.length > 0 ? result : undefined;
}

function unionListIds(existing: string[], incoming: string[]): string[] {
  if (incoming.length === 0) return existing;
  const next = [...existing];
  for (const id of incoming) {
    if (!next.includes(id)) next.push(id);
  }
  return next;
}

const DIGITAL_PLATFORM_KEYWORDS = [
  'steam',
  'eshop',
  'gog',
  'kindle',
  'apple tv',
  'prime',
  'audible',
  'mp3',
  'epub',
  'cbz',
  'cbr',
  'comixology',
  'unlimited',
  'hoopla',
  'digital',
  'store',
];

function parseFormats(raw: string | undefined): string[] {
  return splitUniqueTokens([raw]);
}

function parseDigitalSources(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[;/,]/)
    .map((part) => part.trim())
    .filter(Boolean);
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
  return normalizeForMatch(value);
}

function attachDuplicateDetection(
  rows: Omit<
    ImportDraftRow,
    | 'existingTitleId'
    | 'existingTitleName'
    | 'resolution'
    | 'autoMatchCandidate'
    | 'autoMatchReviewReasons'
  >[],
  existingTitles: Title[],
): ImportDraftRow[] {
  const allowFallbackMatches = SettingsService.isDemoMode();
  return rows.map((row) => {
    const title = normalizeInvertedArticle(row.title);
    const rowKey = normalizeTitleKey(title);
    const existing = existingTitles.find(
      (t) => t.mediaType === row.mediaType && normalizeTitleKey(t.title) === rowKey,
    );
    const evaluation =
      existing || !allowFallbackMatches
        ? undefined
        : evaluateAutoMatch(title, MOCK_METADATA_CATALOG, {
            mediaType: row.mediaType,
            year: row.year,
            rescore: true,
          });

    return {
      ...row,
      title,
      existingTitleId: existing?.id,
      existingTitleName: existing?.title,
      resolution: existing ? 'attach_holding' : 'create_new',
      autoMatchCandidate: evaluation?.candidate,
      ...(evaluation && evaluation.reviewReasons.length > 0
        ? { autoMatchReviewReasons: evaluation.reviewReasons }
        : {}),
    };
  });
}

function candidatesToDraftRows(
  candidates: ImportCandidatePayload[],
  existingTitles: Title[],
): ImportDraftRow[] {
  const rows: Omit<
    ImportDraftRow,
    | 'existingTitleId'
    | 'existingTitleName'
    | 'resolution'
    | 'autoMatchCandidate'
    | 'autoMatchReviewReasons'
  >[] = candidates.map((cand) => ({
    id: generateId('imp'),
    mediaType: cand.mediaType,
    title: cand.title,
    year: cand.year,
    holdingKind: cand.holdingKind,
    platformOrFormat: cand.platformOrFormat,
    notes: cand.notes,
    ownedIssues: cand.ownedIssues,
    creatorHint: cand.creators?.[0] ?? cand.subtitle,
    publisherHint: cand.publisher,
    isbnHint: cand.isbn,
    trackCountHint: cand.trackCount ?? cand.tracks?.length,
    tracklistHint: cand.tracks,
    ...(cand.rawSource ? { rawSource: cand.rawSource } : {}),
  }));

  return attachDuplicateDetection(rows, existingTitles);
}

const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.flac', '.ogg', '.wav'];
const COMIC_ARCHIVE_EXTENSIONS = ['.cbz', '.cbr'];

function parseComicArchiveFileName(fileName: string): { series: string; issue?: number } | null {
  const base = stripExtension(fileName).trim();
  if (!base) return null;
  // Match trailing issue number like "Saga #12", "Batman 001", "Daredevil - 168", "X-Men Vol. 2 04"
  const match = base.match(/^(.*?)\s*(?:[-–]\s*)?(?:#|issue\s*)?(\d+)(?:\s*\(.*\))?$/i);
  if (match && match[1].trim()) {
    const issue = Number(match[2]);
    return {
      series: match[1].trim().replace(/[-–:\s]+$/, ''),
      issue: Number.isInteger(issue) && issue > 0 ? issue : undefined,
    };
  }
  return { series: base };
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .trim();
}

function parseOpfYear(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const match = raw.match(/\b(\d{4})\b/);
  if (!match) return undefined;
  const year = Number(match[1]);
  // Calibre uses 0101-01-01 as its "no publication date" sentinel.
  if (!Number.isFinite(year) || year < 1000) return undefined;
  return year;
}

function formatDuration(seconds: number | undefined): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined;
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

function parseCalibreOpfXml(xmlText: string): ImportCandidatePayload | null {
  const titleMatch = xmlText.match(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i);
  const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
  if (!title) return null;

  const creators: string[] = [];
  const creatorRe = /<dc:creator\b[^>]*>([\s\S]*?)<\/dc:creator>/gi;
  let match: RegExpExecArray | null;
  while ((match = creatorRe.exec(xmlText)) !== null) {
    const value = decodeXmlEntities(match[1]);
    if (value) creators.push(value);
  }

  const publisherMatch = xmlText.match(/<dc:publisher\b[^>]*>([\s\S]*?)<\/dc:publisher>/i);
  const publisher = publisherMatch ? decodeXmlEntities(publisherMatch[1]) || undefined : undefined;

  let isbn: string | undefined;
  const idRe = /<dc:identifier\b([^>]*)>([\s\S]*?)<\/dc:identifier>/gi;
  while ((match = idRe.exec(xmlText)) !== null) {
    const attrs = match[1];
    if (/scheme\s*=\s*["']isbn["']/i.test(attrs)) {
      const value = decodeXmlEntities(match[2]);
      if (value) {
        isbn = value;
        break;
      }
    }
  }

  const dateMatch = xmlText.match(/<dc:date\b[^>]*>([\s\S]*?)<\/dc:date>/i);
  const year = dateMatch ? parseOpfYear(decodeXmlEntities(dateMatch[1])) : undefined;

  return {
    mediaType: 'book',
    title,
    year,
    creators: creators.length > 0 ? creators : undefined,
    publisher,
    isbn,
    holdingKind: 'digital',
    platformOrFormat: 'Calibre EPUB',
  };
}

function groupTracksToAlbumCandidates(tracks: ParsedAudioTrack[]): ImportCandidatePayload[] {
  const groups = new Map<
    string,
    {
      title: string;
      artist: string;
      year?: number;
      sourcePath?: string;
      tracks: Array<{ trackNumber?: number; title: string; duration?: string }>;
    }
  >();

  for (const track of tracks) {
    const albumTitle = track.album?.trim() || 'Unknown Album';
    const artist = track.albumArtist?.trim() || track.artist?.trim() || 'Unknown Artist';
    const key = `${normalizeTitleKey(albumTitle)}::${normalizeTitleKey(artist)}`;

    let group = groups.get(key);
    if (!group) {
      const rawPath = track.sourcePath ?? track.fileName;
      const slashIdx = rawPath.lastIndexOf('/');
      const folderPath = slashIdx > 0 ? rawPath.slice(0, slashIdx) : rawPath;
      group = {
        title: albumTitle,
        artist,
        year: track.year,
        sourcePath: folderPath,
        tracks: [],
      };
      groups.set(key, group);
    } else if (!group.year && track.year) {
      group.year = track.year;
    }

    group.tracks.push({
      trackNumber: track.trackNumber,
      title: track.title?.trim() || stripExtension(track.fileName),
      duration: formatDuration(track.durationSeconds),
    });
  }

  return Array.from(groups.values())
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((group) => {
      const sortedTracks: Track[] = group.tracks
        .sort((a, b) => (a.trackNumber ?? 9999) - (b.trackNumber ?? 9999))
        .map((t, index) => ({
          trackNumber: t.trackNumber ?? index + 1,
          title: t.title,
          duration: t.duration ?? '',
        }));

      return {
        mediaType: 'music' as const,
        title: group.title,
        year: group.year,
        creators: [group.artist],
        holdingKind: 'digital' as const,
        platformOrFormat: 'Local MP3',
        trackCount: sortedTracks.length,
        tracks: sortedTracks,
        ...(group.sourcePath ? { rawSource: group.sourcePath } : {}),
      };
    });
}

async function parseBrowserAudioFile(file: File): Promise<ParsedAudioTrack | null> {
  try {
    const { parseBlob } = await import('music-metadata');
    const parsed = await parseBlob(file);
    return {
      fileName: file.name,
      album: parsed.common.album,
      albumArtist: parsed.common.albumArtist,
      artist: parsed.common.artist,
      title: parsed.common.title,
      trackNumber: parsed.common.trackNumber ?? undefined,
      year: parsed.common.year,
      durationSeconds: parsed.format.duration,
    };
  } catch {
    return {
      fileName: file.name,
      title: stripExtension(file.name),
    };
  }
}

export const ImportService = {
  async importCalibreFiles(files: File[], existingTitles: Title[]): Promise<ImportDraftRow[]> {
    const opfFiles = files.filter((file) => {
      const name = file.name.toLowerCase();
      return name === 'metadata.opf' || name.endsWith('/metadata.opf');
    });

    if (opfFiles.length === 0) {
      throw new Error(
        'No metadata.opf files found in the selected folder. Choose a Calibre library folder.',
      );
    }

    const candidates: ImportCandidatePayload[] = [];
    for (const file of opfFiles) {
      const xml = await file.text();
      const parsed = parseCalibreOpfXml(xml);
      if (parsed) candidates.push({ ...parsed, rawSource: getFileSourcePath(file) });
    }

    if (candidates.length === 0) {
      throw new Error('Found metadata.opf files, but none contained valid book metadata.');
    }

    candidates.sort((a, b) => a.title.localeCompare(b.title));
    return candidatesToDraftRows(candidates, existingTitles);
  },

  async importMp3Files(
    files: File[],
    existingTitles: Title[],
    parseAudio: (file: File) => Promise<ParsedAudioTrack | null> = parseBrowserAudioFile,
  ): Promise<ImportDraftRow[]> {
    const audioFiles = files.filter((file) => {
      const lower = file.name.toLowerCase();
      return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
    });

    if (audioFiles.length === 0) {
      throw new Error(
        'No supported audio files (.mp3, .m4a, .flac, .ogg, .wav) found in the selected folder.',
      );
    }

    const parsedTracks: ParsedAudioTrack[] = [];
    for (const file of audioFiles) {
      const track = await parseAudio(file);
      if (track) {
        parsedTracks.push({
          ...track,
          sourcePath: track.sourcePath ?? getFileSourcePath(file),
        });
      }
    }

    const candidates = groupTracksToAlbumCandidates(parsedTracks);
    return candidatesToDraftRows(candidates, existingTitles);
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
    const idx = (names: string[], excludeIdx = -1) =>
      headers.findIndex((h, i) => i !== excludeIdx && names.some((n) => h.includes(n)));

    const titleIdx = idx(['title', 'name', 'album', 'game']);
    const typeIdx = idx(['type', 'media']);
    const yearIdx = idx(['year', 'release']);
    const kindIdx = idx(['kind', 'ownership', 'format_type']);
    const isMoviesOrTv = sourceKind === 'movies_csv' || sourceKind === 'tv_csv';
    const digitalSourceIdx = isMoviesOrTv
      ? idx([
          'digital_source',
          'digital source',
          'digital_platform',
          'digital platform',
          'source',
          'streaming',
          'store',
        ])
      : -1;
    const platformIdx = isMoviesOrTv
      ? idx(['platform', 'format', 'console'], digitalSourceIdx)
      : idx(['platform', 'format', 'console', 'store']);
    const seasonsIdx = idx(['season']);
    const issuesIdx = idx(['issue']);
    const creatorIdx = idx(['author', 'writer', 'director', 'artist', 'creator']);
    const publisherIdx = idx(['publisher', 'imprint']);
    const NOTE_HEADER_NAMES = new Set([
      'note',
      'notes',
      'additional notes',
      'comment',
      'comments',
    ]);
    const notesIndices = headers.reduce<number[]>((acc, h, i) => {
      if (NOTE_HEADER_NAMES.has(h.trim())) acc.push(i);
      return acc;
    }, []);
    const listIdxs = headers
      .map((h, i) => (LIST_COLUMN_NAMES.has(h) ? i : -1))
      .filter((i) => i >= 0);

    const rows: Omit<
      ImportDraftRow,
      'existingTitleId' | 'existingTitleName' | 'resolution' | 'autoMatchCandidate'
    >[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const title = (titleIdx >= 0 ? cols[titleIdx] : cols[0])?.trim();
      if (!title) continue;

      let mediaType: MediaType = sourceKind === 'tv_csv' ? 'tv' : 'movie';
      if (sourceKind === 'books_csv' || sourceKind === 'calibre_library') mediaType = 'book';
      else if (sourceKind === 'comics_csv' || sourceKind === 'cbz_folder') mediaType = 'comic';
      else if (sourceKind === 'games_csv') mediaType = 'game';
      else if (sourceKind === 'mp3_folder') mediaType = 'music';
      else if (typeIdx >= 0) {
        const rawType = cols[typeIdx]?.toLowerCase() ?? '';
        if (rawType.includes('tv') || rawType.includes('show') || rawType.includes('series')) {
          mediaType = 'tv';
        } else if (rawType.includes('movie') || rawType.includes('film')) {
          mediaType = 'movie';
        } else if (rawType.includes('comic')) {
          mediaType = 'comic';
        }
      }

      const formats = platformIdx >= 0 ? parseFormats(cols[platformIdx]) : [];
      const digitalSources =
        digitalSourceIdx >= 0 ? parseDigitalSources(cols[digitalSourceIdx]) : [];

      const parsedSeasons =
        mediaType === 'tv' && seasonsIdx >= 0 ? parseSeasonsToken(cols[seasonsIdx]) : {};
      const parsedIssues =
        mediaType === 'comic' && issuesIdx >= 0 ? parseIssueRange(cols[issuesIdx] ?? '') : [];
      const listNames =
        listIdxs.length > 0 ? parseListNames(listIdxs.map((idx) => cols[idx])) : undefined;
      const yearVal = yearIdx >= 0 ? Number(cols[yearIdx]) : undefined;
      const noteParts = notesIndices
        .map((nIdx) => cols[nIdx]?.trim())
        .filter((val): val is string => Boolean(val));
      const notes = noteParts.length > 0 ? noteParts.join(' | ') : undefined;
      const sharedFields = {
        mediaType,
        title,
        year: yearVal && Number.isFinite(yearVal) ? yearVal : undefined,
        notes,
        ownedSeasons: parsedSeasons.ownedSeasons,
        ...(parsedSeasons.allSeasons ? { allSeasons: true } : {}),
        ownedIssues: parsedIssues.length > 0 ? parsedIssues : undefined,
        listNames,
        creatorHint: creatorIdx >= 0 && cols[creatorIdx] ? cols[creatorIdx] : undefined,
        publisherHint: publisherIdx >= 0 && cols[publisherIdx] ? cols[publisherIdx] : undefined,
        rawSource: lines[i],
      };

      const pushDigitalRows = () => {
        for (const source of digitalSources) {
          rows.push({
            id: generateId('imp'),
            ...sharedFields,
            holdingKind: 'digital',
            platformOrFormat: source,
          });
        }
      };

      if (isMoviesOrTv && formats.length === 0 && digitalSources.length > 0) {
        pushDigitalRows();
        continue;
      }

      const defaultFormat =
        mediaType === 'game'
          ? 'Nintendo Switch'
          : mediaType === 'book'
            ? 'Hardcover'
            : mediaType === 'comic'
              ? 'Trade Paperback (TPB)'
              : 'Blu-ray';
      const resolvedFormats = formats.length > 0 ? formats : [defaultFormat];
      const rawKind = kindIdx >= 0 ? cols[kindIdx]?.toLowerCase() ?? '' : '';

      for (const platformOrFormat of resolvedFormats) {
        const lowerPlatform = platformOrFormat.toLowerCase();
        const holdingKind: HoldingKind =
          rawKind.includes('dig') ||
          DIGITAL_PLATFORM_KEYWORDS.some((k) => lowerPlatform.includes(k))
            ? 'digital'
            : 'physical';

        rows.push({
          id: generateId('imp'),
          ...sharedFields,
          holdingKind,
          platformOrFormat,
        });
      }

      if (isMoviesOrTv && digitalSources.length > 0) {
        pushDigitalRows();
      }
    }

    return attachDuplicateDetection(rows, existingTitles);
  },

  async importComicFiles(files: File[], existingTitles: Title[]): Promise<ImportDraftRow[]> {
    const comicFiles = files.filter((file) => {
      const lower = file.name.toLowerCase();
      return COMIC_ARCHIVE_EXTENSIONS.some((ext) => lower.endsWith(ext));
    });

    const groups = new Map<
      string,
      { title: string; issues: Set<number>; fileCount: number; filePaths: string[] }
    >();
    for (const file of comicFiles) {
      const parsed = parseComicArchiveFileName(file.name);
      if (!parsed) continue;
      const key = normalizeTitleKey(parsed.series);
      let group = groups.get(key);
      if (!group) {
        group = {
          title: parsed.series,
          issues: new Set<number>(),
          fileCount: 0,
          filePaths: [],
        };
        groups.set(key, group);
      }
      group.fileCount++;
      group.filePaths.push(getFileSourcePath(file));
      if (parsed.issue !== undefined) group.issues.add(parsed.issue);
    }

    const candidates: ImportCandidatePayload[] = Array.from(groups.values())
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((group) => {
        const ownedIssues = Array.from(group.issues).sort((a, b) => a - b);
        const previewPaths = group.filePaths.slice(0, 3).join(', ');
        const extraCount = group.filePaths.length - 3;
        const rawSource =
          extraCount > 0 ? `${previewPaths} (+${extraCount} more)` : previewPaths;
        return {
          mediaType: 'comic',
          title: group.title,
          holdingKind: 'digital',
          platformOrFormat: 'CBZ / CBR',
          ownedIssues: ownedIssues.length > 0 ? ownedIssues : undefined,
          notes: `${group.fileCount} archive ${group.fileCount === 1 ? 'file' : 'files'} found`,
          rawSource,
        };
      });

    return candidatesToDraftRows(candidates, existingTitles);
  },

  loadSamplePreset(sourceKind: ImportSourceKind, existingTitles: Title[]): ImportDraftRow[] {
    if (!SettingsService.isDemoMode()) {
      return [];
    }
    const rows = IMPORT_SAMPLE_PRESETS[sourceKind].map((row) => ({
      ...row,
      ownedSeasons: row.ownedSeasons ? [...row.ownedSeasons] : undefined,
      ownedIssues: row.ownedIssues ? [...row.ownedIssues] : undefined,
      tracklistHint: row.tracklistHint ? row.tracklistHint.map((t) => ({ ...t })) : undefined,
      id: generateId('imp'),
    }));
    return attachDuplicateDetection(rows, existingTitles);
  },

  async matchImportedRowsWithTmdb(
    rows: ImportDraftRow[],
    options: TmdbImportMatchOptions = {},
  ): Promise<TmdbImportMatchResult> {
    if (!SettingsService.getTmdbApiKey()) {
      return { completed: 0, total: 0 };
    }

    const groups = new Map<
      string,
      { mediaType: 'movie' | 'tv'; title: string; year?: number; rowIds: string[] }
    >();

    for (const row of rows) {
      if ((row.mediaType !== 'movie' && row.mediaType !== 'tv') || row.existingTitleId) {
        continue;
      }
      const key = `${row.mediaType}::${normalizeTitleKey(row.title)}::${row.year ?? ''}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          mediaType: row.mediaType,
          title: row.title,
          year: row.year,
          rowIds: [],
        };
        groups.set(key, group);
      }
      group.rowIds.push(row.id);
    }

    const groupList = Array.from(groups.values());
    const total = groupList.length;
    if (total === 0) {
      return { completed: 0, total: 0 };
    }

    const concurrency = Math.max(1, options.concurrency ?? TMDB_IMPORT_CONCURRENCY);
    let nextIndex = 0;
    let completed = 0;
    let authErrorNotice: string | undefined;

    const runWorker = async () => {
      while (!options.signal?.aborted && !authErrorNotice) {
        const index = nextIndex++;
        if (index >= total) break;
        const group = groupList[index];

        const response = await MetadataSourceService.searchWithStatus(
          group.title,
          group.mediaType,
          group.year !== undefined ? { year: group.year } : undefined,
        );

        if (options.signal?.aborted) break;

        if (response.errorStatus === 401 || response.errorStatus === 403) {
          authErrorNotice =
            response.notice ??
            `TMDB API key was rejected (HTTP ${response.errorStatus}). Check your key in Settings.`;
          break;
        }

        const evaluation =
          response.mode === 'live'
            ? evaluateAutoMatch(group.title, response.candidates, {
                year: group.year,
              })
            : { candidate: undefined, reviewReasons: [] };

        let candidate = evaluation.candidate;
        if (candidate) {
          const { candidate: enrichedCandidate } =
            await MetadataSourceService.enrichCandidate(candidate);
          if (options.signal?.aborted) break;
          candidate = enrichedCandidate;
        }

        completed++;
        options.onGroupResult?.({
          rowIds: group.rowIds,
          candidate,
          ...(evaluation.reviewReasons.length > 0
            ? { reviewReasons: evaluation.reviewReasons }
            : {}),
          completed,
          total,
        });
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, total) }, () => runWorker()),
    );

    return {
      completed,
      total,
      ...(authErrorNotice ? { authErrorNotice } : {}),
    };
  },

  commitImport(
    existingTitles: Title[],
    rows: ImportDraftRow[],
    existingLists: List[] = [],
  ): ImportCommitResult {
    const nextTitles = [...existingTitles];
    const nextLists = [...existingLists];
    const listIdByLowerName = new Map<string, string>();
    for (const list of nextLists) {
      listIdByLowerName.set(list.name.trim().toLowerCase(), list.id);
    }

    const resolveListIds = (names: string[] | undefined): string[] => {
      if (!names || names.length === 0) return [];
      const resolved: string[] = [];
      for (const raw of names) {
        const name = raw.trim();
        if (!name) continue;
        const key = name.toLowerCase();
        let id = listIdByLowerName.get(key);
        if (!id) {
          const color = LIST_COLORS[nextLists.length % LIST_COLORS.length];
          const createdList: List = {
            id: generateId('list'),
            name,
            color,
          };
          nextLists.push(createdList);
          listIdByLowerName.set(key, createdList.id);
          id = createdList.id;
        }
        if (!resolved.includes(id)) resolved.push(id);
      }
      return resolved;
    };

    const createdByKey = new Map<string, string>();
    let created = 0;
    let merged = 0;
    let skipped = 0;

    for (const row of rows) {
      if (row.resolution === 'skip') {
        skipped++;
        continue;
      }

      const importedListIds = resolveListIds(row.listNames);

      const holding: Holding = {
        id: generateId('h'),
        kind: row.holdingKind,
        platformOrFormat: row.platformOrFormat,
        notes: row.notes,
        ownedSeasons: row.ownedSeasons ? [...row.ownedSeasons] : undefined,
        ...(row.allSeasons ? { allSeasons: true } : {}),
        ownedIssues: row.ownedIssues ? [...row.ownedIssues] : undefined,
        acquiredAt: new Date().toISOString().slice(0, 10),
      };

      if (row.resolution === 'attach_holding' && row.existingTitleId) {
        const idx = nextTitles.findIndex((t) => t.id === row.existingTitleId);
        if (idx >= 0) {
          const existing = nextTitles[idx];
          const [expandedHolding] =
            existing.match.status !== 'unmatched' &&
            existing.metadata.mediaType === 'tv' &&
            existing.metadata.totalSeasons > 0
              ? expandAllSeasonsHoldings([holding], existing.metadata.totalSeasons)
              : [holding];
          nextTitles[idx] = {
            ...existing,
            holdings: [...existing.holdings, expandedHolding],
            listIds: unionListIds(existing.listIds, importedListIds),
          };
          merged++;
          continue;
        }
      }

      const batchKey = `${row.mediaType}::${normalizeTitleKey(row.title)}`;
      const batchTitleId = createdByKey.get(batchKey);
      if (batchTitleId) {
        const idx = nextTitles.findIndex((t) => t.id === batchTitleId);
        if (idx >= 0) {
          const existing = nextTitles[idx];
          const [expandedHolding] =
            existing.match.status !== 'unmatched' &&
            existing.metadata.mediaType === 'tv' &&
            existing.metadata.totalSeasons > 0
              ? expandAllSeasonsHoldings([holding], existing.metadata.totalSeasons)
              : [holding];
          nextTitles[idx] = {
            ...existing,
            holdings: [...existing.holdings, expandedHolding],
            listIds: unionListIds(existing.listIds, importedListIds),
          };
          merged++;
          continue;
        }
      }

      const newHoldings =
        row.autoMatchCandidate?.metadata.mediaType === 'tv' &&
        row.autoMatchCandidate.metadata.totalSeasons > 0
          ? expandAllSeasonsHoldings([holding], row.autoMatchCandidate.metadata.totalSeasons)
          : [holding];

      const newTitle = assembleTitle({
        id: generateId('title'),
        mediaType: row.mediaType,
        title: row.title,
        year: row.year,
        holdings: newHoldings,
        listIds: importedListIds,
        candidate: row.autoMatchCandidate,
        confidenceThreshold: AUTO_MATCH_REVIEW_THRESHOLD,
        reviewReasons: row.autoMatchReviewReasons,
        sourceRow: buildSourceSnapshot(row),
        metadataHints: {
          creator: row.creatorHint,
          publisher: row.publisherHint,
          isbn: row.isbnHint,
          platforms: [row.platformOrFormat],
          ownedSeasons: row.ownedSeasons,
          tracklist: row.tracklistHint,
        },
      });

      nextTitles.unshift(newTitle);
      createdByKey.set(batchKey, newTitle.id);
      created++;
    }

    return {
      titles: nextTitles,
      lists: nextLists,
      created,
      merged,
      skipped,
    };
  },
};
