import tmdbShortLogo from '../assets/tmdb-short.svg';

export const TMDB_URL = 'https://www.themoviedb.org/';
export const TMDB_ATTRIBUTION_TEXT =
  'This product uses the TMDB API but is not endorsed or certified by TMDB.';

interface Props {
  variant: 'sidebar' | 'settings';
}

export function TmdbAttribution({ variant }: Props) {
  return (
    <div className={`tmdb-attribution tmdb-attribution--${variant}`}>
      <a
        href={TMDB_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="tmdb-attribution-link"
        aria-label="The Movie Database (TMDB)"
      >
        <span className="metadata-source-logo-wrap metadata-source-logo--tmdb">
          <img src={tmdbShortLogo} alt="TMDB" className="metadata-source-logo" />
        </span>
      </a>
      <p className="tmdb-attribution-text">{TMDB_ATTRIBUTION_TEXT}</p>
    </div>
  );
}
