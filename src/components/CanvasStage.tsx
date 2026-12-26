import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Frame, Maximize2, Minimize2 } from 'lucide-react';

interface CanvasStageProps {
  children: ReactNode;
  /** Disable drag-panning when the inner canvas needs pointer events (e.g. profile slicing). */
  disablePan?: boolean;
  /** Optional Zen/Focus mode toggle to collapse sidebars. */
  zenMode?: boolean;
  onToggleZen?: () => void;
  /** Whether to show the Gallery Print Frame toggle. */
  allowGalleryFrame?: boolean;
  /** Reset zoom/pan when this key changes (e.g., region or mode switch). */
  resetKey?: string | number;
}

export function CanvasStage({
  children,
  disablePan = false,
  zenMode = false,
  onToggleZen,
  allowGalleryFrame = true,
  resetKey,
}: CanvasStageProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const [framed, setFramed] = useState(false);
  const dragStartRef = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [resetKey]);

  const clampZoom = (z: number) => Math.max(0.5, Math.min(4, Number(z.toFixed(2))));

  const handleWheel = (e: React.WheelEvent) => {
    if (disablePan) return;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => {
      const next = clampZoom(z * factor);
      if (next <= 1.02) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (disablePan || zoom <= 1.01) return;
    if (e.button !== 0) return;
    setPanning(true);
    dragStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!panning || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.mx;
    const dy = e.clientY - dragStartRef.current.my;
    setPan({ x: dragStartRef.current.px + dx, y: dragStartRef.current.py + dy });
  };

  const endPan = () => {
    setPanning(false);
    dragStartRef.current = null;
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div
      className={`relative w-full h-full flex items-center justify-center overflow-hidden select-none ${
        !disablePan && zoom > 1.01 ? (panning ? 'cursor-grabbing' : 'cursor-grab') : ''
      }`}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={endPan}
      onMouseLeave={endPan}
    >
      {/* Top-right floating viewport controls */}
      <div
        className="absolute top-3 right-3 z-20 flex items-center gap-1 studio-dock rounded-xl p-1"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setZoom((z) => clampZoom(z - 0.25))}
          title="Zoom out"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={resetView}
          title="Reset zoom & position"
          className="px-1.5 py-1 rounded-lg font-mono text-[10.5px] text-zinc-300 hover:text-white hover:bg-white/[0.07] transition-colors min-w-[44px] text-center cursor-pointer"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => clampZoom(z + 0.25))}
          title="Zoom in (or scroll wheel)"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
          <button
            type="button"
            onClick={resetView}
            title="Fit to screen"
            className="p-1.5 rounded-lg text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}

        {allowGalleryFrame && (
          <>
            <div className="w-px h-4 bg-white/10 mx-0.5" />
            <button
              type="button"
              onClick={() => setFramed((f) => !f)}
              title="Toggle Gallery Print Frame preview (preview only)"
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                framed
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-500/35'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'
              }`}
            >
              <Frame className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Frame</span>
            </button>
          </>
        )}

        {onToggleZen && (
          <button
            type="button"
            onClick={onToggleZen}
            title={zenMode ? 'Exit Focus Mode' : 'Focus Mode (hide sidebars)'}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              zenMode
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'
            }`}
          >
            {zenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {/* Transformed Artwork Container */}
      <div
        className="flex flex-col items-center justify-center max-w-full max-h-full transition-transform duration-75 ease-out"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }}
      >
        <div className={framed ? 'gallery-frame transition-all duration-300' : 'transition-all duration-300'}>
          {children}
        </div>
      </div>
    </div>
  );
}
