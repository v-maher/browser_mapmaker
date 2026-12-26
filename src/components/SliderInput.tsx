import { useEffect, useState, type CSSProperties } from 'react';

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

function resolveAccentHex(accentClass: string): string {
  if (accentClass.includes('amber')) return '#f59e0b';
  if (accentClass.includes('sky')) return '#38bdf8';
  if (accentClass.includes('violet')) return '#a78bfa';
  return '#10b981';
}

/**
 * Refined studio slider with custom filled progress track and direct numeric input.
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

  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  const accentHex = resolveAccentHex(accentClass);

  const trackStyle: CSSProperties = {
    background: `linear-gradient(to right, ${accentHex} 0%, ${accentHex} ${pct}%, rgba(255,255,255,0.10) ${pct}%, rgba(255,255,255,0.10) 100%)`,
    ['--range-accent' as string]: accentHex,
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11.5px]">
        <span className="text-zinc-400 truncate">{label}</span>
        <div className="flex items-center gap-1 shrink-0">
          {displayText ? (
            <span className="font-mono text-[10.5px] text-zinc-300 mr-0.5">{displayText}</span>
          ) : null}
          <div className="flex items-center rounded-md bg-white/[0.04] border border-white/[0.08] focus-within:border-emerald-500/50 transition-colors px-1.5 py-0.5">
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
              className="w-12 bg-transparent text-right font-mono text-[11px] text-zinc-100 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            {suffix && <span className="font-mono text-[10px] text-zinc-500 ml-0.5">{suffix}</span>}
          </div>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={trackStyle}
        className="w-full studio-range"
      />
    </div>
  );
}
