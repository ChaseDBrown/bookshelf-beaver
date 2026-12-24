import { useState } from 'react';

const OTHER_VALUE = '__other__';

export function GamePlatformSelect({
  options,
  value,
  onChange,
  disabled = false,
  ariaLabel = 'Format / Console',
  placeholder = 'Enter custom console or format...',
}: {
  options: string[];
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const [forceOther, setForceOther] = useState(false);
  const isCustom = forceOther || (value !== '' && !options.includes(value));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <select
        className="select"
        aria-label={ariaLabel}
        disabled={disabled}
        value={isCustom ? OTHER_VALUE : value}
        onChange={(e) => {
          const next = e.target.value;
          if (next === OTHER_VALUE) {
            setForceOther(true);
            if (options.includes(value)) {
              onChange('');
            }
          } else {
            setForceOther(false);
            onChange(next);
          }
        }}
        style={{ opacity: disabled ? 0.5 : 1 }}
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
        <option value={OTHER_VALUE}>Other…</option>
      </select>
      {isCustom && (
        <input
          className="input"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          style={{ opacity: disabled ? 0.5 : 1 }}
        />
      )}
    </div>
  );
}
