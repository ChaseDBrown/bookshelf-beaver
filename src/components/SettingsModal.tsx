import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import { useModalDialog } from '../hooks/useModalDialog';
import { SettingsService } from '../services/SettingsService';

interface Props {
  onClose: () => void;
  onNotify: (message: string) => void;
  onStartFresh: () => void;
}

export function SettingsModal({ onClose, onNotify, onStartFresh }: Props) {
  const { titleId, dialogRef } = useModalDialog(onClose);
  const initial = SettingsService.getSettings();
  const buildTimeClientId = SettingsService.getBuildTimeGoogleClientId();

  const [tmdbApiKey, setTmdbApiKey] = useState(initial.tmdbApiKey);
  const [comicVineApiKey, setComicVineApiKey] = useState(initial.comicVineApiKey);
  const [googleClientId, setGoogleClientId] = useState(initial.googleClientId);
  const [simulatedMatchesEnabled, setSimulatedMatchesEnabled] = useState(() =>
    SettingsService.isSimulatedMatchesEnabled(),
  );
  const [showTmdbKey, setShowTmdbKey] = useState(false);
  const [showComicVineKey, setShowComicVineKey] = useState(false);

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    SettingsService.saveSettings({ tmdbApiKey, comicVineApiKey, googleClientId });
    SettingsService.setSimulatedMatchesEnabled(simulatedMatchesEnabled);
    onNotify('Saved browser-local settings');
    onClose();
  };

  const handleClearTmdb = () => {
    setTmdbApiKey('');
  };

  const handleClearComicVine = () => {
    setComicVineApiKey('');
  };

  const handleClearGoogleClientId = () => {
    setGoogleClientId('');
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        className="modal-card narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <KeyRound size={18} />
            <h2 id={titleId} className="modal-title">
              Settings
            </h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close Settings">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-body modal-body-stack">
            <div className="panel info-banner">
              <ShieldCheck size={16} className="info-banner-icon" />
              <p>
                These values stay only in this browser&apos;s local storage and are never included
                in local or Google Drive Backups.
              </p>
            </div>

            <div className="field full">
              <label htmlFor="settings-tmdb-key">TMDB API Key (optional)</label>
              <div className="field-row">
                <input
                  id="settings-tmdb-key"
                  className="input"
                  type={showTmdbKey ? 'text' : 'password'}
                  value={tmdbApiKey}
                  onChange={(event) => setTmdbApiKey(event.target.value)}
                  placeholder="Enter your TMDB API key"
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowTmdbKey((visible) => !visible)}
                  aria-label={showTmdbKey ? 'Hide TMDB API key' : 'Show TMDB API key'}
                >
                  {showTmdbKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleClearTmdb}
                  disabled={!tmdbApiKey}
                  aria-label="Clear TMDB API key"
                >
                  <Trash2 size={14} />
                  Clear
                </button>
              </div>
              <small className="field-hint">
                Used for direct browser lookups against the TMDB Metadata Source for movies and TV
                shows. Leave blank to use the built-in fallback catalog.
              </small>
            </div>

            <div className="field full">
              <label htmlFor="settings-comicvine-key">Comic Vine API Key (optional)</label>
              <div className="field-row">
                <input
                  id="settings-comicvine-key"
                  className="input"
                  type={showComicVineKey ? 'text' : 'password'}
                  value={comicVineApiKey}
                  onChange={(event) => setComicVineApiKey(event.target.value)}
                  placeholder="Enter your Comic Vine API key"
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowComicVineKey((visible) => !visible)}
                  aria-label={showComicVineKey ? 'Hide Comic Vine API key' : 'Show Comic Vine API key'}
                >
                  {showComicVineKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleClearComicVine}
                  disabled={!comicVineApiKey}
                  aria-label="Clear Comic Vine API key"
                >
                  <Trash2 size={14} />
                  Clear
                </button>
              </div>
              <small className="field-hint">
                Used for Comic Vine Metadata Source lookups for Comic Series. Falls back to the
                built-in catalog if blank or blocked by CORS in the browser.
              </small>
            </div>

            <div className="field full">
              <label htmlFor="settings-google-client-id">
                Google OAuth Client ID Override (optional)
              </label>
              <div className="field-row">
                <input
                  id="settings-google-client-id"
                  className="input"
                  type="text"
                  value={googleClientId}
                  onChange={(event) => setGoogleClientId(event.target.value)}
                  placeholder={buildTimeClientId ?? 'your-client-id.apps.googleusercontent.com'}
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleClearGoogleClientId}
                  disabled={!googleClientId}
                  aria-label="Clear Google OAuth Client ID override"
                >
                  <Trash2 size={14} />
                  Clear
                </button>
              </div>
              <small className="field-hint">
                {buildTimeClientId
                  ? 'Overrides the build-time public Client ID for Google Drive Backup & Restore.'
                  : 'No build-time Client ID is configured. Provide a public OAuth Client ID to enable Google Drive Backup & Restore.'}
              </small>
            </div>

            <div className="settings-divider">
              <label className="checkbox-row" htmlFor="settings-simulated-matches">
                <input
                  id="settings-simulated-matches"
                  type="checkbox"
                  checked={simulatedMatchesEnabled}
                  onChange={(event) => setSimulatedMatchesEnabled(event.target.checked)}
                />
                <span className="checkbox-row-label">
                  <span className="checkbox-row-title">
                    Simulated &amp; fallback Metadata Source matches
                  </span>
                  <small className="field-hint">
                    When disabled, unconfigured, unsupported (such as IGDB), or failing Metadata
                    Source lookups return no fallback candidates, and imports leave new Titles
                    unmatched. Changing this does not clear your collection.
                  </small>
                </span>
              </label>

              <div className="settings-action-row">
                <span className="field-hint">
                  Clear all Titles, Lists, and Shelves and turn off simulated/fallback matches.
                </span>
                <button type="button" className="btn btn-danger btn-sm" onClick={onStartFresh}>
                  <Trash2 size={14} />
                  Start Fresh
                </button>
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
