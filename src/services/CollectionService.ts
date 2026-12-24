import { DEFAULT_SHELVES } from '../data/seed';
import type { Holding, List, Title } from '../domain/types';

export { DEFAULT_SHELVES };

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export interface CollectionState {
  titles: Title[];
  lists: List[];
  shelves: string[];
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) {
    throw new Error(`API request failed (${res.status}) for ${init?.method ?? 'GET'} ${url}`);
  }
  return (await res.json()) as T;
}

/**
 * Async service boundary for collection persistence backed by the local Fastify + SQLite API.
 */
export const CollectionService = {
  async loadAll(): Promise<CollectionState> {
    return requestJson<CollectionState>('/api/collection');
  },

  async saveTitles(titles: Title[]): Promise<Title[]> {
    return requestJson<Title[]>('/api/titles', {
      method: 'PUT',
      body: JSON.stringify(titles),
    });
  },

  async saveLists(lists: List[]): Promise<List[]> {
    return requestJson<List[]>('/api/lists', {
      method: 'PUT',
      body: JSON.stringify(lists),
    });
  },

  async saveShelves(shelves: string[]): Promise<string[]> {
    return requestJson<string[]>('/api/shelves', {
      method: 'PUT',
      body: JSON.stringify(shelves),
    });
  },

  async resetToSeed(): Promise<CollectionState> {
    return requestJson<CollectionState>('/api/reset', {
      method: 'POST',
    });
  },

  createHolding(input: Omit<Holding, 'id'>): Holding {
    return {
      ...input,
      id: generateId('h'),
      acquiredAt: input.acquiredAt ?? new Date().toISOString().slice(0, 10),
    };
  },

  createList(name: string, color: string, description?: string): List {
    return {
      id: generateId('list'),
      name: name.trim(),
      color,
      description: description?.trim() || undefined,
    };
  },
};
