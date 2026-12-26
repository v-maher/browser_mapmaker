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
    <header className="h-12 shrink-0 border-b border-white/[0.08] bg-[#0a0d14]/95 backdrop-blur-md px-3.5 flex items-center justify-between gap-3 z-30">
      {/* Brand */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-400 via-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-950/60 ring-1 ring-white/20">
          <Compass className="w-4 h-4 text-zinc-950 stroke-[2.4]" />
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-display font-bold text-[14px] tracking-tight text-zinc-100">
            MapInASnap
          </span>
          <span className="text-[9.5px] font-mono uppercase tracking-widest px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300/90 border border-emerald-500/20 hidden sm:inline">
            Studio
          </span>
        </div>
      </div>

      {/* Mode Switcher */}
      <nav className="flex items-center gap-1 bg-white/[0.03] p-1 rounded-xl border border-white/[0.07] overflow-x-auto">
        {MODES.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              onClick={() => onModeChange(m.id)}
              title={m.hint}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11.5px] font-medium transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-emerald-400' : 'opacity-75'}`} />
              <span>{m.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right Utility Actions: About, Contact, Cache */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={onOpenAbout}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] text-[11.5px] text-zinc-300 transition-colors cursor-pointer"
          title="About MapInASnap & data sources"
        >
          <Info className="w-3.5 h-3.5 text-emerald-400" />
          <span className="hidden lg:inline">About</span>
        </button>
        <button
          onClick={onOpenContact}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] text-[11.5px] text-zinc-300 transition-colors cursor-pointer"
          title="Send feedback or report an issue"
        >
          <Mail className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden lg:inline">Contact</span>
        </button>
        <button
          onClick={onOpenStorage}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] text-[11.5px] text-zinc-300 transition-colors cursor-pointer"
          title="Inspect local browser cache & storage"
        >
          <HardDrive className="w-3.5 h-3.5 text-sky-400" />
          <span className="hidden md:inline text-zinc-400">Cache</span>
          <span className="font-mono font-medium text-zinc-100">{cacheSize}</span>
        </button>
      </div>
    </header>
  );
}
