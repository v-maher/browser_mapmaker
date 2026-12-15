import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Plus,
  Trash2,
  RefreshCw,
  Search,
  Loader2,
  Scale,
  LayoutGrid,
} from 'lucide-react';
import type { DemGrid, DownloadProgress } from '../../types';
import { fetchDemGrid, squareBBoxKm } from '../../lib/demEngine';
import { COLOR_PALETTES, getPaletteCssGradient } from '../../lib/colormaps';
import { renderTerrainToCanvas, type ElevationUnit } from '../../lib/terrainRenderer';
import { searchPlaceNominatim } from '../../lib/boundaries';
import { ProgressBanner } from '../ProgressBanner';

interface CollageItem {
  id: string;
  name: string;
  lon: number;
  lat: number;
}

interface CollagePreset {
  id: string;
  name: string;
  widthKm: number;
  items: CollageItem[];
}

const COLLAGE_PRESETS: CollagePreset[] = [
  {
    id: 'helens-humphreys',
    name: 'St. Helens vs. Humphreys',
    widthKm: 24,
    items: [
      { id: 'humphreys', name: 'Mount Humphreys, AZ', lon: -111.678, lat: 35.346 },
      { id: 'st-helens', name: 'Mount St. Helens, WA', lon: -122.1956, lat: 46.1914 },
    ],
  },
  {
    id: 'iconic-volcanoes',
    name: '6 Iconic Volcanoes',
    widthKm: 28,
    items: [
      { id: 'fuji', name: 'Mount Fuji', lon: 138.7274, lat: 35.3606 },
      { id: 'rainier', name: 'Mount Rainier', lon: -121.7603, lat: 46.8523 },
      { id: 'sthelens', name: 'Mount St. Helens', lon: -122.1956, lat: 46.1914 },
      { id: 'vesuvius', name: 'Mount Vesuvius', lon: 14.426, lat: 40.821 },
      { id: 'etna', name: 'Mount Etna', lon: 14.9934, lat: 37.751 },
      { id: 'kilimanjaro', name: 'Kilimanjaro', lon: 37.3556, lat: -3.0674 },
    ],
  },
  {
    id: 'calderas',
    name: 'Supervolcano Calderas',
    widthKm: 90,
    items: [
      { id: 'yellowstone', name: 'Yellowstone', lon: -110.5885, lat: 44.428 },
      { id: 'crater-lake', name: 'Crater Lake', lon: -122.109, lat: 42.9446 },
      { id: 'long-valley', name: 'Long Valley', lon: -118.88, lat: 37.7 },
      { id: 'santorini', name: 'Santorini', lon: 25.4615, lat: 36.3932 },
      { id: 'taupo', name: 'Lake Taupo', lon: 175.9, lat: -38.8 },
      { id: 'toba', name: 'Lake Toba', lon: 98.83, lat: 2.68 },
    ],
  },
];

interface LoadedPanel {
  item: CollageItem;
  dem: DemGrid;
  reliefDem: DemGrid; // Baseline subtracted so each starts at 0m
}

interface CollageStudioProps {
  onCacheUpdated: () => void;
}

export function CollageStudio({ onCacheUpdated }: CollageStudioProps) {
  const [items, setItems] = useState<CollageItem[]>(COLLAGE_PRESETS[0].items);
  const [widthKm, setWidthKm] = useState<number>(COLLAGE_PRESETS[0].widthKm);
  const [scaleMode, setScaleMode] = useState<'relief' | 'absolute'>('relief');
  const [paletteId, setPaletteId] = useState<string>('gist_earth');
  const [unit, setUnit] = useState<ElevationUnit>('ft');
  const [vertExag, setVertExag] = useState<number>(1.2);
  const [seaMask, setSeaMask] = useState<boolean>(true);
  const [posterTitle, setPosterTitle] = useState<string>('EQUAL-SCALE PEAK COMPARISON');

  const [panels, setPanels] = useState<LoadedPanel[]>([]);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [addQuery, setAddQuery] = useState('');
  const [adding, setAdding] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchAllPanels = useCallback(
    async (list: CollageItem[], km: number) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;

      const results: LoadedPanel[] = [];
      let totalBytes = 0;
      let totalCached = 0;

      try {
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          const bbox = squareBBoxKm(item.lon, item.lat, km);
          const dem = await fetchDemGrid({
            bbox,
            preset: 'draft',
            label: `Panel ${i + 1}/${list.length}: ${item.name}`,
            signal: ac.signal,
            onProgress: (p) => {
              setProgress({
                ...p,
                label: `Panel ${i + 1}/${list.length}: ${item.name}`,
                bytesDownloaded: totalBytes + p.bytesDownloaded,
                cachedHits: totalCached + p.cachedHits,
              });
            },
          });

          // Build baseline-subtracted relief grid (local min -> 0)
          const reliefElevs = new Float32Array(dem.elevations.length);
          for (let k = 0; k < dem.elevations.length; k++) {
            const v = dem.elevations[k];
            reliefElevs[k] = Number.isNaN(v) ? NaN : v - dem.minElev;
          }
          const reliefDem: DemGrid = {
            ...dem,
            elevations: reliefElevs,
            minElev: 0,
            maxElev: Math.max(1, dem.maxElev - dem.minElev),
          };
          results.push({ item, dem, reliefDem });
        }
        setPanels(results);
        onCacheUpdated();
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error(err);
        }
      } finally {
        setProgress(null);
      }
    },
    [onCacheUpdated]
  );

  // Initial load
  useEffect(() => {
    void fetchAllPanels(items, widthKm);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Compose full collage onto unified canvas whenever panels or styling change
  useEffect(() => {
    if (panels.length === 0 || !canvasRef.current) return;

    const cols = panels.length <= 2 ? panels.length : panels.length <= 4 ? 2 : 3;
    const rows = Math.ceil(panels.length / cols);
    const panelSize = 340;
    const gap = 18;
    const padX = 32;
    const headerH = 74;
    const footerH = 72;

    const canvas = canvasRef.current;
    canvas.width = padX * 2 + cols * panelSize + (cols - 1) * gap;
    canvas.height = headerH + rows * (panelSize + 28) + (rows - 1) * gap + footerH;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Compute unified vmin / vmax across all panels
    let globalMin = Infinity;
    let globalMax = -Infinity;
    for (const p of panels) {
      const g = scaleMode === 'relief' ? p.reliefDem : p.dem;
      if (g.minElev < globalMin) globalMin = g.minElev;
      if (g.maxElev > globalMax) globalMax = g.maxElev;
    }

    // Header Title
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 22px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(posterTitle, canvas.width / 2, 28);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    const scaleDesc =
      scaleMode === 'relief'
        ? 'UNIFIED NET VERTICAL RELIEF (BASE = 0)'
        : 'UNIFIED ABSOLUTE ELEVATION SCALE';
    ctx.fillText(`EACH PANEL: ${widthKm} KM × ${widthKm} KM  •  ${scaleDesc}`, canvas.width / 2, 50);

    const mult = unit === 'ft' ? 3.28084 : 1;

    // Render each panel onto an offscreen canvas and blit into the grid
    const tempCanvas = document.createElement('canvas');
    panels.forEach((panel, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padX + col * (panelSize + gap);
      const y = headerH + row * (panelSize + 28 + gap);

      const grid = scaleMode === 'relief' ? panel.reliefDem : panel.dem;
      renderTerrainToCanvas(
        tempCanvas,
        grid,
        {
          style: 'hypsometric',
          paletteId,
          steppedBands: 0,
          hillshade: true,
          sunAzimuth: 315,
          sunAltitude: 20,
          vertExag,
          floodEnabled: false,
          floodLevelMeters: 0,
          showBorder: false,
          showCities: false,
          showLegend: false,
          showTitle: false,
          title: '',
          subtitle: '',
          unit,
          bgColor: '#0b1120',
          ridgeLines: 50,
          ridgeAmp: 1,
          contourLevels: 12,
          vmin: globalMin,
          vmax: globalMax,
          seaLevelMask: scaleMode === 'absolute' && seaMask,
        },
        { width: panelSize + 56, height: panelSize + 48 }
      );

      // Draw cropped map interior
      ctx.drawImage(tempCanvas, 28, 24, panelSize, panelSize, x, y, panelSize, panelSize);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, panelSize, panelSize);

      // Panel caption
      const peakVal = Math.round(grid.maxElev * mult).toLocaleString();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 13px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(panel.item.name, x + 2, y + panelSize + 15);

      ctx.fillStyle = '#34d399';
      ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        scaleMode === 'relief' ? `+${peakVal} ${unit} rise` : `${peakVal} ${unit} max`,
        x + panelSize - 2,
        y + panelSize + 15
      );
    });

    // Shared Footer Colorbar
    const barW = Math.min(420, canvas.width - 100);
    const barX = (canvas.width - barW) / 2;
    const barY = canvas.height - 44;
    const pal = COLOR_PALETTES.find((p) => p.id === paletteId) ?? COLOR_PALETTES[0];
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    pal.stops.forEach((c, i) => grad.addColorStop(i / Math.max(1, pal.stops.length - 1), c));
    ctx.fillStyle = grad;
    ctx.fillRect(barX, barY, barW, 12);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
    ctx.strokeRect(barX, barY, barW, 12);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(globalMin * mult).toLocaleString()} ${unit}`, barX, barY + 17);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(globalMax * mult).toLocaleString()} ${unit}`, barX + barW, barY + 17);
  }, [panels, scaleMode, paletteId, unit, vertExag, seaMask, widthKm, posterTitle]);

  const handleLoadPreset = (preset: CollagePreset) => {
    setItems(preset.items);
    setWidthKm(preset.widthKm);
    setPosterTitle(preset.name.toUpperCase());
    void fetchAllPanels(preset.items, preset.widthKm);
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addQuery.trim()) return;
    setAdding(true);
    try {
      const res = await searchPlaceNominatim(addQuery.trim());
      if (res.length > 0) {
        const top = res[0];
        const lon = (top.bbox[0] + top.bbox[2]) / 2;
        const lat = (top.bbox[1] + top.bbox[3]) / 2;
        const next = [...items, { id: `loc-${Date.now()}`, name: top.name, lon, lat }];
        setItems(next);
        setAddQuery('');
        void fetchAllPanels(next, widthKm);
      }
    } finally {
      setAdding(false);
    }
  };

  const handleExportPNG = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `mapnerd_collage_${widthKm}km_${scaleMode}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* LEFT SIDEBAR: Presets & Locations */}
      <aside className="w-80 shrink-0 border-r border-slate-800/90 bg-slate-900/60 overflow-y-auto p-4 space-y-5">
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
            <span>Starter Packs</span>
          </div>
          <div className="space-y-1.5">
            {COLLAGE_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => handleLoadPreset(p)}
                className="w-full text-left px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-slate-200">{p.name}</div>
                <div className="text-[11px] font-mono text-slate-400">
                  {p.items.length} panels • {p.widthKm} km × {p.widthKm} km
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Add Custom Landmark */}
        <div className="space-y-2 pt-4 border-t border-slate-800/80">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Locations ({items.length})
          </div>
          <form onSubmit={handleAddLocation} className="flex gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
              <input
                type="text"
                value={addQuery}
                onChange={(e) => setAddQuery(e.target.value)}
                placeholder="Add peak, island, crater..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <button
              type="submit"
              disabled={adding}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            </button>
          </form>

          <div className="space-y-1 max-h-48 overflow-y-auto">
            {items.map((it) => (
              <div
                key={it.id}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-slate-800/80 text-xs"
              >
                <span className="truncate text-slate-200">{it.name}</span>
                <button
                  onClick={() => {
                    const next = items.filter((x) => x.id !== it.id);
                    setItems(next);
                    if (next.length > 0) void fetchAllPanels(next, widthKm);
                  }}
                  className="text-slate-500 hover:text-rose-400 p-0.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Scale & Normalization Controls */}
        <div className="space-y-3 pt-4 border-t border-slate-800/80 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Scale className="w-3.5 h-3.5 text-sky-400" />
            <span>Scale &amp; Normalization</span>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <span>Shared Box Footprint</span>
              <span className="font-mono text-emerald-300">
                {widthKm} km × {widthKm} km
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={150}
              step={2}
              value={widthKm}
              onChange={(e) => setWidthKm(Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
          </div>

          <button
            onClick={() => void fetchAllPanels(items, widthKm)}
            disabled={Boolean(progress?.active) || items.length === 0}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${progress?.active ? 'animate-spin' : ''}`} />
            Rebuild Collage Grid
          </button>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              onClick={() => setScaleMode('relief')}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border cursor-pointer ${
                scaleMode === 'relief'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-950 text-slate-400 border-slate-800'
              }`}
            >
              Net Local Relief
            </button>
            <button
              onClick={() => setScaleMode('absolute')}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border cursor-pointer ${
                scaleMode === 'absolute'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-950 text-slate-400 border-slate-800'
              }`}
            >
              Absolute Height
            </button>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <span>Vertical Exaggeration</span>
              <span className="font-mono text-slate-200">{vertExag.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={3.0}
              step={0.1}
              value={vertExag}
              onChange={(e) => setVertExag(Number(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-slate-400">Palette</span>
            <div className="grid grid-cols-2 gap-1.5">
              {COLOR_PALETTES.slice(0, 6).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPaletteId(p.id)}
                  className={`p-1.5 rounded-lg border text-left cursor-pointer ${
                    paletteId === p.id ? 'border-emerald-400 bg-slate-800' : 'border-slate-800 bg-slate-950'
                  }`}
                >
                  <div className="text-[10px] text-slate-300 truncate mb-1">{p.name.split(' ')[0]}</div>
                  <div className="h-2 rounded" style={{ background: getPaletteCssGradient(p) }} />
                </button>
              ))}
            </div>
          </div>

          <input
            type="text"
            value={posterTitle}
            onChange={(e) => setPosterTitle(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
            placeholder="Collage Poster Title"
          />

          <div className="flex items-center justify-between text-[11px]">
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={seaMask}
                onChange={(e) => setSeaMask(e.target.checked)}
                className="accent-sky-400"
              />
              Blue Ocean Mask
            </label>
            <div className="flex gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
              {(['ft', 'm'] as ElevationUnit[]).map((u) => (
                <button
                  key={u}
                  onClick={() => setUnit(u)}
                  className={`px-2 py-0.5 rounded font-mono cursor-pointer ${
                    unit === u ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* MAIN COLLAGE VIEWPORT */}
      <main className="flex-1 relative studio-canvas-bg flex items-center justify-center p-6 overflow-auto">
        <ProgressBanner progress={progress} onCancel={() => abortRef.current?.abort()} />

        {panels.length > 0 ? (
          <canvas
            ref={canvasRef}
            className="max-w-full max-h-[calc(100vh-140px)] w-auto h-auto rounded-xl shadow-2xl border border-slate-800"
          />
        ) : (
          <div className="text-slate-400 text-sm">Loading comparison panels...</div>
        )}

        {panels.length > 0 && (
          <button
            onClick={handleExportPNG}
            className="absolute bottom-5 right-6 flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white shadow-xl cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export Collage PNG
          </button>
        )}
      </main>
    </div>
  );
}
