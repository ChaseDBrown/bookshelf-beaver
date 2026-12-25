import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { sortNamesAlphabetically } from '../domain/collectionQueries';

export function ShelfSelect({
  value,
  onChange,
  options,
  onUpdateOptions,
  disabled = false,
  compact = false,
}: {
  value: string;
  onChange: (next: string) => void;
  options: string[];
  onUpdateOptions: (next: string[]) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [newOption, setNewOption] = useState('');
  const sortedOptions = sortNamesAlphabetically(options);

  const handleAdd = () => {
    const trimmed = newOption.trim();
    if (!trimmed) return;
    if (!options.includes(trimmed)) {
      onUpdateOptions([...options, trimmed]);
    }
    onChange(trimmed);
    setNewOption('');
  };

  const handleRemove = (target: string) => {
    const next = options.filter((o) => o !== target);
    onUpdateOptions(next);
    if (value === target) onChange('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <select
          className={compact ? 'select-pill' : 'select'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          aria-label="Shelf"
          style={{
            flex: 1,
            minWidth: compact ? 150 : 0,
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <option value="">No shelf</option>
          {sortedOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="icon-btn"
          disabled={disabled}
          onClick={() => setEditing((v) => !v)}
          title={editing ? 'Done editing shelves' : 'Edit shelf options'}
          style={{ opacity: disabled ? 0.45 : 1 }}
        >
          {editing ? <Check size={14} /> : <Pencil size={13} />}
        </button>
      </div>

      {editing && !disabled && (
        <div
          style={{
            padding: 10,
            borderRadius: 'var(--radius-xs)',
            border: '1px solid var(--border-strong)',
            background: 'var(--surface)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Edit Shelves
            </span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 22, height: 22 }}
              onClick={() => setEditing(false)}
              title="Close editor"
            >
              <X size={13} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className="input"
              style={{ padding: '5px 8px', fontSize: 12.5 }}
              value={newOption}
              onChange={(e) => setNewOption(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd();
                }
              }}
              placeholder="New shelf..."
            />
            <button type="button" className="btn btn-primary btn-sm" onClick={handleAdd}>
              <Plus size={13} />
              Add
            </button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {sortedOptions.map((opt) => (
              <span
                key={opt}
                className="badge badge-neutral"
                style={{ paddingRight: 4, gap: 5 }}
              >
                {opt}
                <button
                  type="button"
                  onClick={() => handleRemove(opt)}
                  title={`Remove "${opt}"`}
                  style={{
                    border: 0,
                    background: 'transparent',
                    color: 'var(--text-muted)',
                    padding: 0,
                    display: 'grid',
                    placeItems: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
