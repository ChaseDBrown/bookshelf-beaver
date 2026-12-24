import {
  BookOpen,
  Disc3,
  Film,
  Gamepad2,
  Tv,
} from 'lucide-react';
import type { MediaType, Title } from '../domain/types';

export function MediaTypeIcon({
  mediaType,
  size = 16,
}: {
  mediaType: MediaType;
  size?: number;
}) {
  switch (mediaType) {
    case 'movie':
      return <Film size={size} />;
    case 'tv':
      return <Tv size={size} />;
    case 'book':
      return <BookOpen size={size} />;
    case 'game':
      return <Gamepad2 size={size} />;
    case 'music':
      return <Disc3 size={size} />;
  }
}

export function getTitlePrimaryCreator(title: Title): string {
  const m = title.metadata;
  switch (m.mediaType) {
    case 'movie':
      return m.director;
    case 'tv':
      return m.creator;
    case 'book':
      return m.authors.join(', ');
    case 'game':
      return m.developer;
    case 'music':
      return m.artist;
  }
}

export function PosterArt({
  gradient,
  accent,
  monogram,
  mediaType,
  caption,
  matchStatus,
  size = 'card',
}: {
  gradient: string;
  accent: string;
  monogram: string;
  mediaType: MediaType;
  caption?: string;
  matchStatus?: Title['match']['status'];
  size?: 'card' | 'detail' | 'mini';
}) {
  const isSquare = mediaType === 'music';

  if (size === 'mini') {
    return (
      <div
        className={`mini-cover ${isSquare ? 'square' : ''}`}
        style={{ background: gradient, color: accent }}
      >
        {monogram.slice(0, 3)}
      </div>
    );
  }

  if (size === 'detail') {
    return (
      <div
        className={`detail-poster ${isSquare ? 'square' : ''}`}
        style={{ background: gradient }}
      >
        <div className="poster-glow" />
        <div
          className="poster-monogram"
          style={{ color: accent, fontSize: isSquare ? 34 : 40 }}
        >
          {monogram}
        </div>
        {caption && <div className="poster-caption">{caption}</div>}
      </div>
    );
  }

  return (
    <div
      className={`poster-frame ${isSquare ? 'square' : ''}`}
      style={{ background: gradient }}
    >
      <div className="poster-glow" />
      <div className="poster-top">
        <span className="poster-type-chip">{mediaType === 'music' ? 'Album' : mediaType}</span>
        {matchStatus && matchStatus !== 'matched' && (
          <span
            className={`poster-match-dot ${matchStatus}`}
            title={matchStatus === 'needs_review' ? 'Match needs review' : 'Unmatched'}
          />
        )}
      </div>
      <div className="poster-monogram" style={{ color: accent }}>
        {monogram}
      </div>
      {caption && <div className="poster-caption">{caption}</div>}
    </div>
  );
}
