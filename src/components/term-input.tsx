'use client';

interface Props {
  label: string;
  hint?: string;
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
}

/** Comma-separated list of terms. */
export function TermInput({ label, hint, value, onChange, placeholder }: Props) {
  return (
    <label>
      {label}
      <input
        type="text"
        defaultValue={value.join(', ')}
        placeholder={placeholder}
        onBlur={(e) =>
          onChange(
            e.target.value
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
          )
        }
      />
      {hint && <span className="small muted">{hint}</span>}
    </label>
  );
}
