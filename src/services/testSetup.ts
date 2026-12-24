import { afterEach, beforeEach, vi } from 'vitest';

const unmockedFetch: typeof fetch = (input) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return Promise.reject(
    new Error(`Unexpected unmocked fetch(${url}). Stub fetch explicitly in unit tests.`),
  );
};

beforeEach(() => {
  vi.stubGlobal('fetch', unmockedFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});
