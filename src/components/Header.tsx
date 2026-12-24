import {
  Mountain,
  Globe2,
  Map as MapIcon,
  Table2,
  HardDrive,
  Compass,
  Info,
  Mail,
} from 'lucide-react';
import type { StorageStats, StudioMode } from '../types';
import { formatBytes } from '../lib/storage';

interface HeaderProps {
  mode: StudioMode;
  onModeChange: (m: StudioMode) => void;
  storageStats: StorageStats | null;
  onOpenStorage: () => void;
  onOpenAbout: () => void;
  onOpenContact: () => void;
}

const MODES: Array<{ id: StudioMode; label: string; icon: typeof Mountain; hint: string }> = [
  { id: 'terrain', label: 'Terrain Studio', icon: Mountain, hint: 'Elevation, hillshade, bands, ridgelines & contours' },
  { id: 'datamap', label: 'Data Map', icon: Table2, hint: 'Upload CSV/TSV/JSON to plot data on a world map' },
  { id: 'topology', label: 'Geo & Topology', icon: Globe2, hint: 'Degrees of separation, true-size comparator & custom maps' },
  { id: 'urban', label: 'Urban & Waterways', icon: MapIcon, hint: 'Minimalist road posters & street orientation compasses' },
];

export function Header({
  mode,
  onModeChange,
  storageStats,
  onOpenStorage,
  onOpenAbout,
  onOpenContact,
}: HeaderProps) {
  const cacheSize = storageStats ? formatBytes(storageStats.approxCacheBytes) : '0 B';

  return (
    <header className="h-11 shrink-0 border-b border-slate-800/90 bg-slate-950/95 px-3 flex items-center justify-between gap-3 z-30">
      {/* Brand */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="w-6.5 h-6.5 rounded-md bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow shadow-emerald-900/40">
          <Compass className="w-3.5 h-3.5 text-slate-950 stroke-[2.5]" />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-bold text-xs tracking-tight text-slate-100">MapInASnap</span>
          <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 hidden sm:inline">
            Client-Side
          </span>
        </div>
      </div>

      {/* Mode Switcher */}
      <nav className="flex items-center gap-0.5 bg-slate-900/90 p-0.5 rounded-lg border border-slate-800 overflow-x-auto">
        {MODES.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              onClick={() => onModeChange(m.id)}
              title={m.hint}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{m.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right Utility Actions: About, Contact, Cache */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={onOpenAbout}
          className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 transition-colors cursor-pointer"
          title="About MapInASnap & data sources"
        >
          <Info className="w-3 h-3 text-emerald-400" />
          <span className="hidden lg:inline">About</span>
        </button>
        <button
          onClick={onOpenContact}
          className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 transition-colors cursor-pointer"
          title="Send feedback or report an issue"
        >
          <Mail className="w-3 h-3 text-amber-400" />
          <span className="hidden lg:inline">Contact</span>
        </button>
        <button
          onClick={onOpenStorage}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 transition-colors cursor-pointer"
          title="Inspect local browser cache & storage"
        >
          <HardDrive className="w-3 h-3 text-sky-400" />
          <span className="hidden md:inline text-slate-400">Cache:</span>
          <span className="font-mono font-medium text-slate-200">{cacheSize}</span>
        </button>
      </div>
    </header>
  );
}
