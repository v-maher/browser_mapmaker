import { X, HardDrive, Trash2, Database, Cpu, Download } from 'lucide-react';
import type { StorageStats } from '../types';
import { formatBytes } from '../lib/storage';

interface StorageModalProps {
  open: boolean;
  stats: StorageStats | null;
  onClose: () => void;
  onClear: () => Promise<void>;
}

export function StorageModal({ open, stats, onClose, onClear }: StorageModalProps) {
  if (!open) return null;

  const pct =
    stats && stats.quotaBytes > 0
      ? Math.min(100, (stats.usageBytes / stats.quotaBytes) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-4.5 h-4.5 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">Browser Storage &amp; Local Cache</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-300">
          <p className="text-slate-400 leading-relaxed">
            MapInASnap runs <strong className="text-slate-200">100% client-side</strong>. Raw elevation tiles
            and OpenStreetMap slices are never saved to your Downloads folder—they stay inside your
            browser&apos;s sandboxed storage so revisiting a region is instant.
          </p>

          {/* 3 Storage Layers explanation */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80">
              <Cpu className="w-4 h-4 text-emerald-400 mb-1.5" />
              <div className="font-semibold text-slate-200">RAM / GPU</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Active heightmap grid; cleared on tab close.</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80">
              <Database className="w-4 h-4 text-sky-400 mb-1.5" />
              <div className="font-semibold text-slate-200">IndexedDB Cache</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Persists elevation tiles &amp; street slices locally.</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80">
              <Download className="w-4 h-4 text-amber-400 mb-1.5" />
              <div className="font-semibold text-slate-200">Your Downloads</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Only final PNG, SVG, or STL files you export.</div>
            </div>
          </div>

          {/* Live Metrics */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Cached DEM Elevation Tiles</span>
              <span className="font-mono font-semibold text-slate-100">{stats?.tileCount ?? 0} tiles</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Cached OSM Street Slices</span>
              <span className="font-mono font-semibold text-slate-100">{stats?.osmCount ?? 0} areas</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">MapInASnap Cache Size</span>
              <span className="font-mono font-semibold text-sky-300">
                {formatBytes(stats?.approxCacheBytes ?? 0)}
              </span>
            </div>

            {stats && stats.quotaBytes > 0 && (
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Browser Origin Quota</span>
                  <span className="font-mono">
                    {formatBytes(stats.usageBytes)} / {formatBytes(stats.quotaBytes)}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 rounded-full"
                    style={{ width: `${Math.max(1, pct)}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-950/70 border-t border-slate-800">
          <button
            onClick={onClear}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Local Cache
          </button>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
