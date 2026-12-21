import { useEffect, useState } from 'react';

interface SliderInputProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  accentClass?: string;
  displayText?: string;
  onChange: (value: number) => void;
}

/**
 * Compact studio slider paired with a direct numeric input field.
 */
export function SliderInput({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  accentClass = 'accent-emerald-500',
  displayText,
  onChange,
}: SliderInputProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    const snapped = step < 1 ? Number(clamped.toFixed(2)) : Math.round(clamped / step) * step;
    onChange(snapped);
    setDraft(String(snapped));
  };

  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-400 truncate">{label}</span>
        <div className="flex items-center gap-1 shrink-0">
          {displayText ? (
            <span className="font-mono text-[10px] text-slate-300 mr-0.5">{displayText}</span>
          ) : null}
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= min && n <= max) {
                onChange(n);
              }
            }}
            onBlur={() => commit(draft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit(draft);
            }}
            className="w-14 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-right font-mono text-[11px] text-slate-100 focus:outline-none focus:border-emerald-500/60"
          />
          {suffix && <span className="font-mono text-[10px] text-slate-400">{suffix}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`w-full h-1.5 cursor-pointer ${accentClass}`}
      />
    </div>
  );
}
