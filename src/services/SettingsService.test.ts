import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsService, getEffectiveGoogleClientId } from './SettingsService';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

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
      googleClientId: '',
    });
    expect(SettingsService.getTmdbApiKey()).toBeUndefined();
    expect(SettingsService.getGoogleClientId()).toBeUndefined();
  });

  it('saves and trims settings across reads', () => {
    const saved = SettingsService.saveSettings({
      tmdbApiKey: '  tmdb-secret-123  ',
      googleClientId: '  12345.apps.googleusercontent.com  ',
    });

    expect(saved).toEqual({
      tmdbApiKey: 'tmdb-secret-123',
      googleClientId: '12345.apps.googleusercontent.com',
    });
    expect(SettingsService.getSettings()).toEqual(saved);
    expect(SettingsService.getTmdbApiKey()).toBe('tmdb-secret-123');
  });

  it('clears individual values when saved as blank or via clear helpers', () => {
    SettingsService.saveSettings({
      tmdbApiKey: 'tmdb-abc',
      googleClientId: 'client-xyz',
    });

    SettingsService.clearTmdbApiKey();
    expect(SettingsService.getTmdbApiKey()).toBeUndefined();
    expect(SettingsService.getSettings().googleClientId).toBe('client-xyz');

    SettingsService.clearGoogleClientId();
    expect(SettingsService.getSettings()).toEqual({
      tmdbApiKey: '',
      googleClientId: '',
    });
  });

  it('clears all settings with clearSettings()', () => {
    SettingsService.saveSettings({
      tmdbApiKey: 'tmdb-abc',
      googleClientId: 'client-xyz',
    });

    SettingsService.clearSettings();
    expect(SettingsService.getSettings()).toEqual({
      tmdbApiKey: '',
      googleClientId: '',
    });
  });

  it('prefers browser override over build-time Google OAuth Client ID', () => {
    expect(getEffectiveGoogleClientId('build-time-id')).toBe('build-time-id');
    expect(getEffectiveGoogleClientId('   ')).toBeUndefined();
    expect(getEffectiveGoogleClientId(undefined)).toBeUndefined();

    SettingsService.saveSettings({
      tmdbApiKey: '',
      googleClientId: 'override-id',
    });
    expect(getEffectiveGoogleClientId('build-time-id')).toBe('override-id');
    expect(SettingsService.getGoogleClientId('build-time-id')).toBe('override-id');
  });

  it('handles corrupted JSON in localStorage gracefully', () => {
    globalThis.localStorage.setItem('bookshelf-beaver:settings', '{not-json');
    expect(SettingsService.getSettings()).toEqual({
      tmdbApiKey: '',
      googleClientId: '',
    });
  });
});
