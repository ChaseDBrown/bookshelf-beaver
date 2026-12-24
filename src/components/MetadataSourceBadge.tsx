import tmdbShortLogo from '../assets/tmdb-short.svg';

interface SourceLogoAsset {
  src: string;
  alt: string;
  className: string;
}

const SOURCE_LOGOS: Partial<Record<string, SourceLogoAsset>> = {
  TMDB: {
    src: tmdbShortLogo,
    alt: 'TMDB',
    className: 'metadata-source-logo--tmdb',
  },
};

export interface MetadataSourceBadgeProps {
  source?: string;
  className?: string;
}

/**
 * Renders the official logo for Metadata Sources that ship an asset (currently TMDB),
 * falling back to plain text for all other sources. Always non-interactive so it is
 * safe inside buttons, rows, and badges.
 */
export function MetadataSourceBadge({ source, className }: MetadataSourceBadgeProps) {
  if (!source) return null;

  const logo = SOURCE_LOGOS[source];
  if (!logo) {
    return <span className={className}>{source}</span>;
  }

  return (
    <span className={`metadata-source-logo-wrap ${logo.className} ${className ?? ''}`.trim()}>
      <img src={logo.src} alt={logo.alt} className="metadata-source-logo" />
    </span>
  );
}
