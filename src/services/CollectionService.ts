import { SEED_SHELVES, SEED_TITLES } from '../data/seed';
import type { Holding, Shelf, Title } from '../domain/types';

const TITLES_KEY = 'bookshelf-beaver:titles:v1';
const SHELVES_KEY = 'bookshelf-beaver:shelves:v1';
const SHELF_LOCATIONS_KEY = 'bookshelf-beaver:shelf-locations:v1';

export const DEFAULT_SHELF_LOCATIONS = [
  'Living Room Bookcase',
  'Media Console',
  'Office Shelf',
  'Bedroom Nightstand',
  'Storage Bin A',
];

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in prototype mode
  }
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export interface CollectionState {
  titles: Title[];
  shelves: Shelf[];
  shelfLocations: string[];
}

/**
 * Async service boundary for collection persistence.
 * Replace this localStorage implementation with HTTP calls to the Node/SQLite backend later.
 */
export const CollectionService = {
  async loadAll(): Promise<CollectionState> {
    const titles = safeRead<Title[]>(TITLES_KEY, SEED_TITLES);
    const shelves = safeRead<Shelf[]>(SHELVES_KEY, SEED_SHELVES);
    const shelfLocations = safeRead<string[]>(SHELF_LOCATIONS_KEY, DEFAULT_SHELF_LOCATIONS);
    if (!window.localStorage.getItem(TITLES_KEY)) {
      safeWrite(TITLES_KEY, SEED_TITLES);
    }
    if (!window.localStorage.getItem(SHELVES_KEY)) {
      safeWrite(SHELVES_KEY, SEED_SHELVES);
    }
    if (!window.localStorage.getItem(SHELF_LOCATIONS_KEY)) {
      safeWrite(SHELF_LOCATIONS_KEY, DEFAULT_SHELF_LOCATIONS);
    }
    return { titles, shelves, shelfLocations };
  },

  async saveTitles(titles: Title[]): Promise<Title[]> {
    safeWrite(TITLES_KEY, titles);
    return titles;
  },

  async saveShelves(shelves: Shelf[]): Promise<Shelf[]> {
    safeWrite(SHELVES_KEY, shelves);
    return shelves;
  },

  async saveShelfLocations(locations: string[]): Promise<string[]> {
    safeWrite(SHELF_LOCATIONS_KEY, locations);
    return locations;
  },

  async resetToSeed(): Promise<CollectionState> {
    const titles = structuredClone(SEED_TITLES);
    const shelves = structuredClone(SEED_SHELVES);
    const shelfLocations = [...DEFAULT_SHELF_LOCATIONS];
    safeWrite(TITLES_KEY, titles);
    safeWrite(SHELVES_KEY, shelves);
    safeWrite(SHELF_LOCATIONS_KEY, shelfLocations);
    return { titles, shelves, shelfLocations };
  },

  createHolding(input: Omit<Holding, 'id'>): Holding {
    return {
      ...input,
      id: generateId('h'),
      acquiredAt: input.acquiredAt ?? new Date().toISOString().slice(0, 10),
    };
  },

  createShelf(name: string, color: string, description?: string): Shelf {
    return {
      id: generateId('shelf'),
      name: name.trim(),
      color,
      description: description?.trim() || undefined,
    };
  },
};
