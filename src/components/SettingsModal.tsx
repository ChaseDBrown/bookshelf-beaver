import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import { useModalDialog } from '../hooks/useModalDialog';
import { SettingsService } from '../services/SettingsService';

interface Props {
  onClose: () => void;
  onNotify: (message: string) => void;
}

export function SettingsModal({ onClose, onNotify }: Props) {
  const { titleId, dialogRef } = useModalDialog(onClose);
  const initial = SettingsService.getSettings();
  const buildTimeClientId = SettingsService.getBuildTimeGoogleClientId();

  const [tmdbApiKey, setTmdbApiKey] = useState(initial.tmdbApiKey);
  const [googleClientId, setGoogleClientId] = useState(initial.googleClientId);
  const [showTmdbKey, setShowTmdbKey] = useState(false);

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    SettingsService.saveSettings({ tmdbApiKey, googleClientId });
    onNotify('Saved browser-local settings');
    onClose();
  };

  const handleClearTmdb = () => {
    SettingsService.clearTmdbApiKey();
    setTmdbApiKey('');
    onNotify('Cleared TMDB API key');
  };

  const handleClearGoogleClientId = () => {
    SettingsService.clearGoogleClientId();
    setGoogleClientId('');
    onNotify('Cleared Google OAuth Client ID override');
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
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
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              className="panel"
              style={{
                display: 'flex',
                gap: 10,
                alignItems: 'flex-start',
                padding: '10px 12px',
              }}
            >
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-muted)' }}>
                These values stay only in this browser&apos;s local storage and are never included
                in local or Google Drive Backups.
              </p>
            </div>

            <div className="field full">
              <label htmlFor="settings-tmdb-key">TMDB API Key (optional)</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  id="settings-tmdb-key"
                  className="input"
                  style={{ flex: 1 }}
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
              <small style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                Used for direct browser lookups against the TMDB Metadata Source for movies and TV
                shows. Leave blank to use the built-in fallback catalog.
              </small>
            </div>

            <div className="field full">
              <label htmlFor="settings-google-client-id">
                Google OAuth Client ID Override (optional)
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  id="settings-google-client-id"
                  className="input"
                  style={{ flex: 1 }}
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
              <small style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                {buildTimeClientId
                  ? 'Overrides the build-time public Client ID for Google Drive Backup & Restore.'
                  : 'No build-time Client ID is configured. Provide a public OAuth Client ID to enable Google Drive Backup & Restore.'}
              </small>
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
