import { AlertCircle } from 'lucide-react';
import { MATCH_REVIEW_REASON_LABELS, type Title } from '../domain/types';
import { MetadataSourceBadge } from './MetadataSourceBadge';

interface MatchReviewBannerProps {
  title: Title;
}

export function MatchReviewBanner({ title }: MatchReviewBannerProps) {
  const { status, reviewReasons, sourceRow, source, confidence } = title.match;
  if (status === 'matched') return null;

  const hasReasons = Boolean(reviewReasons && reviewReasons.length > 0);
  if (!hasReasons && !sourceRow) return null;

  const isUnmatched = status === 'unmatched';
  const details = sourceRow
    ? [
        sourceRow.creatorHint,
        sourceRow.publisherHint,
        sourceRow.isbnHint ? `ISBN ${sourceRow.isbnHint}` : undefined,
        sourceRow.platformOrFormat,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div
      className={`panel match-review-panel ${
        isUnmatched ? 'match-review-panel--unmatched' : 'match-review-panel--warn'
      }`}
      role="region"
      aria-label="Match review details"
    >
      <div className="panel-header match-review-header">
        <h3 className="panel-title match-review-title">
          <AlertCircle
            size={14}
            className={
              isUnmatched ? 'match-review-icon--unmatched' : 'match-review-icon--warn'
            }
          />
          {isUnmatched ? 'Unmatched Import Source' : 'Match Needs Review'}
        </h3>
        {hasReasons && (
          <div className="match-review-reasons">
            {reviewReasons!.map((reason) => (
              <span key={reason} className="badge badge-warn">
                {MATCH_REVIEW_REASON_LABELS[reason]}
              </span>
            ))}
          </div>
        )}
      </div>

      {sourceRow && (
        <div
          className={`match-review-grid ${
            status === 'needs_review' ? 'match-review-grid--split' : ''
          }`}
        >
          <div className="match-review-card">
            <div className="match-review-card-label">Imported Source Row</div>
            <div className="match-review-card-title">
              {sourceRow.title}
              {sourceRow.year !== undefined ? ` (${sourceRow.year})` : ''}
            </div>
            {details && <div className="match-review-card-meta">{details}</div>}
            {sourceRow.notes && (
              <div className="match-review-card-notes">{sourceRow.notes}</div>
            )}
            {sourceRow.rawSource && (
              <code className="match-review-raw">{sourceRow.rawSource}</code>
            )}
          </div>

          {status === 'needs_review' && (
            <div className="match-review-card">
              <div className="match-review-card-label">Matched Candidate</div>
              <div className="match-review-card-title">
                {title.title}
                {title.year !== undefined ? ` (${title.year})` : ''}
              </div>
              <div className="match-review-card-meta">
                {source && <MetadataSourceBadge source={source} />}
                {confidence !== undefined
                  ? ` · ${Math.round(confidence * 100)}% confidence`
                  : ''}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
