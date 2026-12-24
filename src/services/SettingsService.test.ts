import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsService } from './SettingsService';
import { createMemoryStorage } from './testStorage';

describe('SettingsService', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns empty settings when nothing is stored', () => {
    expect(SettingsService.getSettings()).toEqual({
      tmdbApiKey: '',
      comicVineApiKey: '',
      googleClientId: '',
    });
    expect(SettingsService.getTmdbApiKey()).toBeUndefined();
    expect(SettingsService.getComicVineApiKey()).toBeUndefined();
    expect(SettingsService.getGoogleClientId()).toBeUndefined();
  });

  it('saves and trims settings across reads', () => {
    const saved = SettingsService.saveSettings({
      tmdbApiKey: '  tmdb-secret-123  ',
      comicVineApiKey: '  cv-secret-456  ',
      googleClientId: '  12345.apps.googleusercontent.com  ',
    });

    expect(saved).toEqual({
      tmdbApiKey: 'tmdb-secret-123',
      comicVineApiKey: 'cv-secret-456',
      googleClientId: '12345.apps.googleusercontent.com',
    });
    expect(SettingsService.getSettings()).toEqual(saved);
    expect(SettingsService.getTmdbApiKey()).toBe('tmdb-secret-123');
    expect(SettingsService.getComicVineApiKey()).toBe('cv-secret-456');
  });

  it('clears individual values when saved as blank', () => {
    SettingsService.saveSettings({
      tmdbApiKey: 'tmdb-abc',
      comicVineApiKey: 'cv-abc',
      googleClientId: 'client-xyz',
    });

    SettingsService.saveSettings({
      tmdbApiKey: '   ',
      comicVineApiKey: '   ',
      googleClientId: 'client-xyz',
    });
    expect(SettingsService.getTmdbApiKey()).toBeUndefined();
    expect(SettingsService.getComicVineApiKey()).toBeUndefined();
    expect(SettingsService.getSettings().googleClientId).toBe('client-xyz');

    SettingsService.saveSettings({
      tmdbApiKey: '',
      comicVineApiKey: '',
      googleClientId: '',
    });
    expect(SettingsService.getSettings()).toEqual({
      tmdbApiKey: '',
      comicVineApiKey: '',
      googleClientId: '',
    });
  });

  it('clears all settings with clearSettings()', () => {
    SettingsService.saveSettings({
      tmdbApiKey: 'tmdb-abc',
      comicVineApiKey: 'cv-abc',
      googleClientId: 'client-xyz',
    });

    SettingsService.clearSettings();
    expect(SettingsService.getSettings()).toEqual({
      tmdbApiKey: '',
      comicVineApiKey: '',
      googleClientId: '',
    });
  });

  it('prefers browser override over build-time Google OAuth Client ID', () => {
    expect(SettingsService.getGoogleClientId('build-time-id')).toBe('build-time-id');
    expect(SettingsService.getGoogleClientId('   ')).toBeUndefined();
    expect(SettingsService.getGoogleClientId(undefined)).toBeUndefined();

    SettingsService.saveSettings({
      tmdbApiKey: '',
      comicVineApiKey: '',
      googleClientId: 'override-id',
    });
    expect(SettingsService.getGoogleClientId('build-time-id')).toBe('override-id');
  });

  it('handles corrupted JSON in localStorage gracefully', () => {
    globalThis.localStorage.setItem('bookshelf-beaver:settings', '{not-json');
    expect(SettingsService.getSettings()).toEqual({
      tmdbApiKey: '',
      comicVineApiKey: '',
      googleClientId: '',
    });
  });

  it('defaults theme to warm-bookshelf and persists valid themes', () => {
    expect(SettingsService.getTheme()).toBe('warm-bookshelf');

    expect(SettingsService.saveTheme('cinema-dark')).toBe('cinema-dark');
    expect(SettingsService.getTheme()).toBe('cinema-dark');
    expect(globalThis.localStorage.getItem('bookshelf-beaver:theme')).toBe('cinema-dark');

    expect(SettingsService.saveTheme('clean-catalog')).toBe('clean-catalog');
    expect(SettingsService.getTheme()).toBe('clean-catalog');
  });

  it('falls back to warm-bookshelf when stored theme is invalid', () => {
    globalThis.localStorage.setItem('bookshelf-beaver:theme', 'unknown-theme');
    expect(SettingsService.getTheme()).toBe('warm-bookshelf');
  });

  it('defaults demo mode and simulated matches to true and persists changes', () => {
    expect(SettingsService.isDemoMode()).toBe(true);
    expect(SettingsService.isSimulatedMatchesEnabled()).toBe(true);

    expect(SettingsService.setDemoMode(false)).toBe(false);
    expect(SettingsService.isDemoMode()).toBe(false);
    expect(SettingsService.isSimulatedMatchesEnabled()).toBe(true);

    expect(SettingsService.setSimulatedMatchesEnabled(false)).toBe(false);
    expect(SettingsService.isSimulatedMatchesEnabled()).toBe(false);

    // Clearing API key settings should not reset demo mode or simulated matches
    SettingsService.clearSettings();
    expect(SettingsService.isDemoMode()).toBe(false);
    expect(SettingsService.isSimulatedMatchesEnabled()).toBe(false);

    expect(SettingsService.setDemoMode(true)).toBe(true);
    expect(SettingsService.setSimulatedMatchesEnabled(true)).toBe(true);
    expect(SettingsService.isDemoMode()).toBe(true);
    expect(SettingsService.isSimulatedMatchesEnabled()).toBe(true);
  });

  it('falls back to true when stored demo mode or simulated matches flag is invalid', () => {
    globalThis.localStorage.setItem('bookshelf-beaver:demo-mode', 'maybe');
    globalThis.localStorage.setItem('bookshelf-beaver:simulated-matches', '1');
    expect(SettingsService.isDemoMode()).toBe(true);
    expect(SettingsService.isSimulatedMatchesEnabled()).toBe(true);
  });

  it('defaults sort preference to title ascending and persists valid sort preferences', () => {
    expect(SettingsService.getSortPreference()).toEqual({ field: 'title', direction: 'asc' });

    const saved = SettingsService.saveSortPreference({ field: 'year', direction: 'desc' });
    expect(saved).toEqual({ field: 'year', direction: 'desc' });
    expect(SettingsService.getSortPreference()).toEqual({ field: 'year', direction: 'desc' });
    expect(
      JSON.parse(globalThis.localStorage.getItem('bookshelf-beaver:sort:v2') ?? '{}'),
    ).toEqual({
      field: 'year',
      direction: 'desc',
    });

    SettingsService.saveSortPreference({ field: 'default', direction: 'asc' });
    expect(SettingsService.getSortPreference()).toEqual({ field: 'default', direction: 'asc' });
  });

  it('ignores legacy sort storage key so returning users reset once to title ascending', () => {
    globalThis.localStorage.setItem(
      'bookshelf-beaver:sort',
      JSON.stringify({ field: 'default', direction: 'asc' }),
    );
    expect(SettingsService.getSortPreference()).toEqual({ field: 'title', direction: 'asc' });
  });

  it('falls back to title ascending when stored sort preference is invalid or corrupted', () => {
    globalThis.localStorage.setItem('bookshelf-beaver:sort:v2', '{not-json');
    expect(SettingsService.getSortPreference()).toEqual({ field: 'title', direction: 'asc' });

    globalThis.localStorage.setItem(
      'bookshelf-beaver:sort:v2',
      JSON.stringify({ field: 'unknown', direction: 'desc' }),
    );
    expect(SettingsService.getSortPreference()).toEqual({ field: 'title', direction: 'asc' });

    globalThis.localStorage.setItem(
      'bookshelf-beaver:sort:v2',
      JSON.stringify({ field: 'title', direction: 'sideways' }),
    );
    expect(SettingsService.getSortPreference()).toEqual({ field: 'title', direction: 'asc' });
  });
});
