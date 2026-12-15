import { Loader2, XCircle, Zap } from 'lucide-react';
import type { DownloadProgress } from '../types';
import { formatBytes } from '../lib/storage';

interface ProgressBannerProps {
  progress: DownloadProgress | null;
  onCancel?: () => void;
}

export function ProgressBanner({ progress, onCancel }: ProgressBannerProps) {
  if (!progress || !progress.active) return null;
  const pct = progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;

  return (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 w-[min(480px,92%)] rounded-xl bg-slate-900/95 backdrop-blur-md border border-slate-700/80 shadow-2xl p-3.5">
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <Loader2 className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">{progress.label}</span>
        </div>
        {onCancel && (
          <button
            onClick={onCancel}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-rose-300 hover:bg-rose-500/15 transition-colors shrink-0 cursor-pointer"
          >
            <XCircle className="w-3.5 h-3.5" />
            Cancel
          </button>
        )}
      </div>

      <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden mb-2">
        <div
          className="h-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-150"
          style={{ width: `${Math.max(3, pct)}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
        <span>
          {progress.completed} / {progress.total} tiles ({pct}%)
        </span>
        <div className="flex items-center gap-2.5">
          {progress.cachedHits > 0 && (
            <span className="flex items-center gap-0.5 text-sky-300">
              <Zap className="w-3 h-3" />
              {progress.cachedHits} cached
            </span>
          )}
          <span>{formatBytes(progress.bytesDownloaded)}</span>
          {progress.etaSeconds !== null && <span>~{progress.etaSeconds}s left</span>}
        </div>
      </div>
    </div>
  );
}
