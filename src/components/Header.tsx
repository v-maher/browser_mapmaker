import {
  Mountain,
  LayoutGrid,
  Globe2,
  Map as MapIcon,
  HardDrive,
  Compass,
} from 'lucide-react';
import type { StorageStats, StudioMode } from '../types';
import { formatBytes } from '../lib/storage';

interface HeaderProps {
  mode: StudioMode;
  onModeChange: (m: StudioMode) => void;
  storageStats: StorageStats | null;
  onOpenStorage: () => void;
}

const MODES: Array<{ id: StudioMode; label: string; icon: typeof Mountain; hint: string }> = [
  { id: 'terrain', label: 'Terrain Studio', icon: Mountain, hint: 'Elevation, hillshade, bands, ridgelines & contours' },
  { id: 'collage', label: 'Comparison Collage', icon: LayoutGrid, hint: 'Equal-scale small multiples (volcanoes, peaks, islands)' },
  { id: 'topology', label: 'Geo & Topology', icon: Globe2, hint: 'Borders, degrees of separation, true-size & antipodes' },
  { id: 'urban', label: 'Urban & Waterways', icon: MapIcon, hint: 'Minimalist road posters & street orientation compasses' },
];

export function Header({ mode, onModeChange, storageStats, onOpenStorage }: HeaderProps) {
  const cacheSize = storageStats ? formatBytes(storageStats.approxCacheBytes) : '0 B';

  return (
    <header className="h-14 shrink-0 border-b border-slate-800/90 bg-slate-950/95 px-4 flex items-center justify-between gap-4 z-30">
      {/* Brand */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-900/40">
          <Compass className="w-4.5 h-4.5 text-slate-950 stroke-[2.4]" />
        </div>
        <div className="leading-tight">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm tracking-tight text-slate-100">MapNerd</span>
            <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
              Client-Side
            </span>
          </div>
          <p className="text-[11px] text-slate-400 hidden sm:block">Browser Cartography Studio</p>
        </div>
      </div>

      {/* Mode Switcher */}
      <nav className="flex items-center gap-1 bg-slate-900/90 p-1 rounded-xl border border-slate-800 overflow-x-auto">
        {MODES.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              onClick={() => onModeChange(m.id)}
              title={m.hint}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{m.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Local Browser Cache Button */}
      <button
        onClick={onOpenStorage}
        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 transition-colors shrink-0 cursor-pointer"
        title="Inspect local browser cache & storage"
      >
        <HardDrive className="w-3.5 h-3.5 text-sky-400" />
        <span className="hidden md:inline text-slate-400">Browser Cache:</span>
        <span className="font-mono font-medium text-slate-200">{cacheSize}</span>
      </button>
    </header>
  );
}
