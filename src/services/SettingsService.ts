import {
  DEFAULT_SORT,
  type SortDirection,
  type SortField,
  type SortPreference,
} from '../domain/collectionQueries';
import type { ThemeId } from '../domain/types';

export const SETTINGS_STORAGE_KEY = 'bookshelf-beaver:settings';
export const THEME_STORAGE_KEY = 'bookshelf-beaver:theme';
export const DEMO_MODE_STORAGE_KEY = 'bookshelf-beaver:demo-mode';
export const SIMULATED_MATCHES_STORAGE_KEY = 'bookshelf-beaver:simulated-matches';
export const SORT_STORAGE_KEY = 'bookshelf-beaver:sort';
export const DEFAULT_THEME: ThemeId = 'warm-bookshelf';

const VALID_THEMES: readonly ThemeId[] = ['cinema-dark', 'warm-bookshelf', 'clean-catalog'];
const VALID_SORT_FIELDS: readonly SortField[] = [
  'default',
  'title',
  'year',
  'creator',
  'type',
  'match',
];
const VALID_SORT_DIRECTIONS: readonly SortDirection[] = ['asc', 'desc'];

export interface AppSettings {
  tmdbApiKey: string;
  comicVineApiKey: string;
  googleClientId: string;
}

const EMPTY_SETTINGS: AppSettings = {
  tmdbApiKey: '',
  comicVineApiKey: '',
  googleClientId: '',
};

function getStorage(): Storage | undefined {
  return typeof globalThis.localStorage === 'undefined' ? undefined : globalThis.localStorage;
}

function getBuildTimeGoogleClientId(): string | undefined {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_GOOGLE_CLIENT_ID;
}

function normalize(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readSettings(): AppSettings {
  const storage = getStorage();
  if (!storage) return { ...EMPTY_SETTINGS };

  const raw = storage.getItem(SETTINGS_STORAGE_KEY);
  if (!raw) return { ...EMPTY_SETTINGS };

  try {
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      tmdbApiKey: normalize(parsed.tmdbApiKey),
      comicVineApiKey: normalize(parsed.comicVineApiKey),
      googleClientId: normalize(parsed.googleClientId),
    };
  } catch {
    return { ...EMPTY_SETTINGS };
  }
}

function writeSettings(next: AppSettings): AppSettings {
  const normalized: AppSettings = {
    tmdbApiKey: normalize(next.tmdbApiKey),
    comicVineApiKey: normalize(next.comicVineApiKey),
    googleClientId: normalize(next.googleClientId),
  };
  const storage = getStorage();
  if (storage) {
    if (
      !normalized.tmdbApiKey &&
      !normalized.comicVineApiKey &&
      !normalized.googleClientId
    ) {
      storage.removeItem(SETTINGS_STORAGE_KEY);
    } else {
      storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    }
  }
  return normalized;
}

function readBooleanFlag(key: string, defaultValue: boolean): boolean {
  const storage = getStorage();
  const saved = storage?.getItem(key);
  if (saved === 'true') return true;
  if (saved === 'false') return false;
  return defaultValue;
}

function writeBooleanFlag(key: string, value: boolean): boolean {
  const storage = getStorage();
  storage?.setItem(key, String(value));
  return value;
}

function getEffectiveGoogleClientId(
  buildTimeClientId: string | undefined = getBuildTimeGoogleClientId(),
): string | undefined {
  const override = readSettings().googleClientId;
  if (override) return override;
  const fallback = normalize(buildTimeClientId);
  return fallback || undefined;
}

/**
 * Browser-local settings for optional API keys and OAuth overrides.
 * Values remain exclusively in this browser's localStorage and are never included in Backups.
 */
export const SettingsService = {
  getSettings(): AppSettings {
    return readSettings();
  },

  saveSettings(next: AppSettings): AppSettings {
    return writeSettings(next);
  },

  clearSettings(): void {
    const storage = getStorage();
    storage?.removeItem(SETTINGS_STORAGE_KEY);
  },

  getTmdbApiKey(): string | undefined {
    return readSettings().tmdbApiKey || undefined;
  },

  getComicVineApiKey(): string | undefined {
    return readSettings().comicVineApiKey || undefined;
  },

  getGoogleClientId(buildTimeClientId?: string): string | undefined {
    return getEffectiveGoogleClientId(buildTimeClientId);
  },

  getBuildTimeGoogleClientId(): string | undefined {
    const fallback = normalize(getBuildTimeGoogleClientId());
    return fallback || undefined;
  },

  getTheme(): ThemeId {
    const storage = getStorage();
    const saved = storage?.getItem(THEME_STORAGE_KEY);
    return saved && VALID_THEMES.includes(saved as ThemeId)
      ? (saved as ThemeId)
      : DEFAULT_THEME;
  },

  saveTheme(theme: ThemeId): ThemeId {
    const storage = getStorage();
    storage?.setItem(THEME_STORAGE_KEY, theme);
    return theme;
  },

  isDemoMode(): boolean {
    return readBooleanFlag(DEMO_MODE_STORAGE_KEY, true);
  },

  setDemoMode(enabled: boolean): boolean {
    return writeBooleanFlag(DEMO_MODE_STORAGE_KEY, enabled);
  },

  isSimulatedMatchesEnabled(): boolean {
    return readBooleanFlag(SIMULATED_MATCHES_STORAGE_KEY, true);
  },

  setSimulatedMatchesEnabled(enabled: boolean): boolean {
    return writeBooleanFlag(SIMULATED_MATCHES_STORAGE_KEY, enabled);
  },

  getSortPreference(): SortPreference {
    const storage = getStorage();
    const raw = storage?.getItem(SORT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SORT };
    try {
      const parsed = JSON.parse(raw) as Partial<SortPreference>;
      const validField =
        typeof parsed.field === 'string' && VALID_SORT_FIELDS.includes(parsed.field as SortField);
      const validDirection =
        typeof parsed.direction === 'string' &&
        VALID_SORT_DIRECTIONS.includes(parsed.direction as SortDirection);
      if (validField && validDirection) {
        return { field: parsed.field as SortField, direction: parsed.direction as SortDirection };
      }
      return { ...DEFAULT_SORT };
    } catch {
      return { ...DEFAULT_SORT };
    }
  },

  saveSortPreference(sort: SortPreference): SortPreference {
    const storage = getStorage();
    storage?.setItem(SORT_STORAGE_KEY, JSON.stringify(sort));
    return sort;
  },
};
