import { useCallback, useRef, useState } from 'react';
import type { MediaType, MetadataCandidate } from '../domain/types';
import { MetadataSourceService } from '../services/MetadataSourceService';

export function useMetadataSearch(mediaType: MediaType, initialQuery = '') {
  const [query, setQuery] = useState(initialQuery);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<MetadataCandidate[]>([]);
  const [notice, setNotice] = useState<string | undefined>();
  const requestIdRef = useRef(0);

  const runSearch = useCallback(
    async (overrideQuery?: string) => {
      const targetQuery = overrideQuery ?? query;
      const requestId = ++requestIdRef.current;
      setSearching(true);
      setNotice(undefined);
      const response = await MetadataSourceService.searchWithStatus(targetQuery, mediaType);
      if (requestId !== requestIdRef.current) return;
      setResults(response.candidates);
      setNotice(response.notice);
      setSearching(false);
    },
    [mediaType, query],
  );

  const enrichCandidate = useCallback(
    (candidate: MetadataCandidate) => MetadataSourceService.enrichCandidate(candidate),
    [],
  );

  const reset = useCallback(() => {
    requestIdRef.current += 1;
    setSearching(false);
    setResults([]);
    setNotice(undefined);
  }, []);

  return {
    query,
    setQuery,
    searching,
    results,
    notice,
    runSearch,
    enrichCandidate,
    reset,
  };
}
