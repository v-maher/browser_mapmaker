import type { LucideIcon } from 'lucide-react';

interface ToggleChipProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  icon?: LucideIcon;
  tone?: 'emerald' | 'amber' | 'sky';
  title?: string;
}

const TONE_CLASSES: Record<NonNullable<ToggleChipProps['tone']>, string> = {
  emerald: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
  amber: 'bg-amber-500/15 border-amber-500/40 text-amber-200',
  sky: 'bg-sky-500/15 border-sky-500/40 text-sky-200',
};

const DOT_CLASSES: Record<NonNullable<ToggleChipProps['tone']>, string> = {
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-400',
  sky: 'bg-sky-400',
};

/**
 * Compact pill toggle replacing raw browser checkboxes inside studio sidebars.
 */
export function ToggleChip({
  label,
  checked,
  onChange,
  icon: Icon,
  tone = 'emerald',
  title,
}: ToggleChipProps) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      title={title}
      className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-all cursor-pointer text-left ${
        checked
          ? TONE_CLASSES[tone]
          : 'bg-white/[0.025] border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.05]'
      }`}
    >
      {Icon ? (
        <Icon className="w-3 h-3 shrink-0 opacity-90" />
      ) : (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
            checked ? DOT_CLASSES[tone] : 'bg-zinc-600'
          }`}
        />
      )}
      <span className="truncate">{label}</span>
    </button>
  );
}
