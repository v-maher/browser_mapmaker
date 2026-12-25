import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Sun,
  Waves,
  Layers,
  Box,
  FileCode2,
  RefreshCw,
  Sparkles,
  Mountain,
  ChevronDown,
  ChevronRight,
  Plus,
  X,
  Loader2,
  Activity,
  Copy,
  Check,
  Compass,
} from 'lucide-react';
import type { CityMarker, DemGrid, DownloadProgress, ResolutionPreset, SelectedArea } from '../../types';
import { AreaPicker } from '../AreaPicker';
import { ProgressBanner } from '../ProgressBanner';
import { SliderInput } from '../SliderInput';
import { COLOR_PALETTES, getPaletteCssGradient } from '../../lib/colormaps';
import { estimateDemDownload, fetchDemGrid } from '../../lib/demEngine';
import { searchPlaceNominatim } from '../../lib/boundaries';
import {
  demHasOcean,
  exportTerrainSTL,
  exportTerrainSVG,
  renderTerrainToCanvas,
  sampleElevationProfile,
  type ElevationUnit,
  type LegendStyle,
  type ProfileLine,
  type TerrainStyle,
} from '../../lib/terrainRenderer';

interface TerrainStudioProps {
  selectedArea: SelectedArea;
  onSelectArea: (area: SelectedArea) => void;
  onCacheUpdated: () => void;
}

const BG_SWATCHES = [
  { label: 'Obsidian', hex: '#0b1120' },
  { label: 'Pure Black', hex: '#000000' },
  { label: 'Parchment', hex: '#f4efe6' },
  { label: 'Pure White', hex: '#ffffff' },
  { label: 'Transparent', hex: 'transparent' },
];

export function TerrainStudio({
  selectedArea,
  onSelectArea,
  onCacheUpdated,
}: TerrainStudioProps) {
  const [preset, setPreset] = useState<ResolutionPreset>('draft');
  const [dem, setDem] = useState<DemGrid | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Visual style state
  const [style, setStyle] = useState<TerrainStyle>('hypsometric');
  const [paletteId, setPaletteId] = useState<string>('swiss_imhof');
  const [steppedBands, setSteppedBands] = useState<number>(0); // 0 = continuous, 2..16 = bands
  const [maskOcean, setMaskOcean] = useState<boolean>(true);
  const [hillshade, setHillshade] = useState<boolean>(true);
  const [sunAzimuth, setSunAzimuth] = useState<number>(315);
  const [sunAltitude, setSunAltitude] = useState<number>(20);
  const [vertExag, setVertExag] = useState<number>(1.3);
  const [floodEnabled, setFloodEnabled] = useState<boolean>(false);
  const [floodLevelMeters, setFloodLevelMeters] = useState<number>(0);
  const [showBorder, setShowBorder] = useState<boolean>(true);
  const [showCities, setShowCities] = useState<boolean>(true);
  const [showHighestPoint, setShowHighestPoint] = useState<boolean>(false);
  const [showLowestPoint, setShowLowestPoint] = useState<boolean>(false);
  const [showCompassRose, setShowCompassRose] = useState<boolean>(false);
  const [showGraticule, setShowGraticule] = useState<boolean>(false);
  const [showDoubleFrame, setShowDoubleFrame] = useState<boolean>(false);
  const [sliceMode, setSliceMode] = useState<boolean>(false);
  const [profileLine, setProfileLine] = useState<ProfileLine | null>(null);
  const sliceDragRef = useRef<{ x0: number; y0: number } | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [labelSize, setLabelSize] = useState<number>(11);
  const [cities, setCities] = useState<CityMarker[]>(selectedArea.cities ?? []);
  const [cityQuery, setCityQuery] = useState<string>('');
  const [addingCity, setAddingCity] = useState<boolean>(false);
  const [showLegend, setShowLegend] = useState<boolean>(true);
  const [legendStyle, setLegendStyle] = useState<LegendStyle>('round');
  const [showTitle, setShowTitle] = useState<boolean>(true);
  const [unit, setUnit] = useState<ElevationUnit>('ft');
  const [bgColor, setBgColor] = useState<string>('#0b1120');
  const [ridgeLines, setRidgeLines] = useState<number>(60);
  const [ridgeAmp, setRidgeAmp] = useState<number>(1.2);
  const [contourLevels, setContourLevels] = useState<number>(14);
  const [exportScale, setExportScale] = useState<number>(2);
  const [customTitle, setCustomTitle] = useState<string>(selectedArea.name);
  const [customSubtitle, setCustomSubtitle] = useState<string>('TOPOGRAPHIC RELIEF MAP');

  // Compact collapsible sections: Poster & Labels open by default, Lighting & Water minimized below
  const [openLighting, setOpenLighting] = useState<boolean>(false);
  const [openPoster, setOpenPoster] = useState<boolean>(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const estimate = useMemo(
    () => estimateDemDownload(selectedArea.bbox, preset),
    [selectedArea.bbox, preset]
  );

  useEffect(() => {
    setCustomTitle(selectedArea.name.toUpperCase());
    setCities(selectedArea.cities ?? []);
    setProfileLine(null);
  }, [selectedArea.id, selectedArea.name, selectedArea.cities]);

  const handleAddCity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityQuery.trim()) return;
    setAddingCity(true);
    try {
      const results = await searchPlaceNominatim(`${cityQuery.trim()}, ${selectedArea.name}`);
      const fallback = results.length > 0 ? results : await searchPlaceNominatim(cityQuery.trim());
      if (fallback.length > 0) {
        const top = fallback[0];
        const lon = top.center ? top.center[0] : (top.bbox[0] + top.bbox[2]) / 2;
        const lat = top.center ? top.center[1] : (top.bbox[1] + top.bbox[3]) / 2;
        setCities((prev) => [...prev, { name: top.name, lon, lat }]);
        setShowCities(true);
        setCityQuery('');
      }
    } finally {
      setAddingCity(false);
    }
  };

  const loadDem = useCallback(
    async (area: SelectedArea, resPreset: ResolutionPreset) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setError(null);

      try {
        const grid = await fetchDemGrid({
          bbox: area.bbox,
          preset: resPreset,
          geometry: area.geometry,
          label: `Fetching ${area.name} elevation (${resPreset})`,
          signal: ac.signal,
          onProgress: (p) => setProgress(p),
        });
        setDem(grid);
        setFloodLevelMeters(Math.max(0, Math.round(grid.maxElev * 0.12)));
        onCacheUpdated();
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'Failed to fetch elevation tiles');
        }
      } finally {
        setProgress(null);
      }
    },
    [onCacheUpdated]
  );

  useEffect(() => {
    void loadDem(selectedArea, preset);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedArea.id]);

  const currentRenderOpts = useMemo(
    () => ({
      style,
      paletteId,
      steppedBands,
      maskOcean,
      hillshade,
      sunAzimuth,
      sunAltitude,
      vertExag,
      floodEnabled,
      floodLevelMeters,
      showBorder,
      showCities,
      showHighestPoint,
      showLowestPoint,
      showCompassRose,
      showGraticule,
      showDoubleFrame,
      profileLine,
      labelSize,
      showLegend,
      legendStyle,
      showTitle,
      title: customTitle,
      subtitle: customSubtitle,
      unit,
      bgColor,
      ridgeLines,
      ridgeAmp,
      contourLevels,
      geometry: selectedArea.geometry,
      cities,
    }),
    [
      style,
      paletteId,
      steppedBands,
      maskOcean,
      hillshade,
      sunAzimuth,
      sunAltitude,
      vertExag,
      floodEnabled,
      floodLevelMeters,
      showBorder,
      showCities,
      showHighestPoint,
      showLowestPoint,
      showCompassRose,
      showGraticule,
      showDoubleFrame,
      profileLine,
      labelSize,
      showLegend,
      legendStyle,
      showTitle,
      customTitle,
      customSubtitle,
      unit,
      bgColor,
      ridgeLines,
      ridgeAmp,
      contourLevels,
      selectedArea.geometry,
      cities,
    ]
  );

  const profileData = useMemo(() => {
    if (!dem || !profileLine) return null;
    return sampleElevationProfile(dem, profileLine, maskOcean);
  }, [dem, profileLine, maskOcean]);

  const canvasCoordsToMapNorm = (e: React.MouseEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas || !dem) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const uiScale = Math.max(1, dem.width / 720);
    const padSide = Math.round(28 * uiScale);
    const ridgeExtra = style === 'ridgeline' ? Math.round(28 * uiScale) : 0;
    const padTop = Math.round((showTitle ? 64 : 24) * uiScale) + ridgeExtra;
    const legendExtra = showLegend && legendStyle === 'percentiles' ? Math.round(22 * uiScale) : 0;
    const padBottom = Math.round((showLegend ? 72 : 24) * uiScale) + legendExtra;
    const mapW = Math.max(1, canvas.width - padSide * 2);
    const mapH = Math.max(1, canvas.height - padTop - padBottom);
    const nx = Math.max(0, Math.min(1, (cx - padSide) / mapW));
    const ny = Math.max(0, Math.min(1, (cy - padTop) / mapH));
    return { x: nx, y: ny };
  };

  const handleCopyPNG = async () => {
    if (!dem) return;
    try {
      const off = document.createElement('canvas');
      renderTerrainToCanvas(off, dem, currentRenderOpts, undefined, exportScale);
      const blob = await new Promise<Blob | null>((res) => off.toBlob(res, 'image/png'));
      if (blob && navigator.clipboard && 'ClipboardItem' in window) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // ignore clipboard errors gracefully
    }
  };

  useEffect(() => {
    if (!dem || !canvasRef.current) return;
    renderTerrainToCanvas(canvasRef.current, dem, currentRenderOpts);
  }, [dem, currentRenderOpts]);

  const handleExportPNG = () => {
    if (!dem) return;
    const off = document.createElement('canvas');
    renderTerrainToCanvas(off, dem, currentRenderOpts, undefined, exportScale);
    const link = document.createElement('a');
    link.download = `mapinasnap_${selectedArea.name.toLowerCase().replace(/\s+/g, '_')}_${style}_${exportScale}x.png`;
    link.href = off.toDataURL('image/png');
    link.click();
  };

  const handleExportSVG = () => {
    if (!dem) return;
    const svg = exportTerrainSVG(dem, currentRenderOpts);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `mapinasnap_${selectedArea.name.toLowerCase().replace(/\s+/g, '_')}_${style}.svg`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSTL = () => {
    if (!dem) return;
    const blob = exportTerrainSTL(dem, vertExag);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `mapinasnap_${selectedArea.name.toLowerCase().replace(/\s+/g, '_')}_3d.stl`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Compute displayed min/max respecting ocean masking only when ocean is genuinely present
  const stats = useMemo(() => {
    if (!dem) return null;
    if (!maskOcean || !demHasOcean(dem)) return { min: dem.minElev, max: dem.maxElev };
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < dem.elevations.length; i++) {
      const v = dem.elevations[i];
      if (!Number.isNaN(v) && v > 0) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    return Number.isFinite(lo) ? { min: lo, max: hi } : { min: dem.minElev, max: dem.maxElev };
  }, [dem, maskOcean]);

  const mult = unit === 'ft' ? 3.28084 : 1;

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* LEFT SIDEBAR: Compact Area & Resolution */}
      <aside className="w-68 shrink-0 border-r border-slate-800/90 bg-slate-900/60 overflow-y-auto p-3 space-y-3">
        <div>
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            1. Define Region
          </h3>
          <AreaPicker selectedArea={selectedArea} onSelectArea={onSelectArea} />
        </div>

        <div className="pt-2.5 border-t border-slate-800/80 space-y-2">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            2. Elevation Resolution
          </h3>

          <div className="grid grid-cols-3 gap-1">
            {(['draft', 'standard', 'print'] as ResolutionPreset[]).map((p) => (
              <button
                key={p}
                onClick={() => setPreset(p)}
                className={`py-1 px-1.5 rounded-md text-[11px] font-medium capitalize border transition-all cursor-pointer ${
                  preset === p
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="px-2 py-1.5 rounded-md bg-slate-950 border border-slate-800 text-[10px] font-mono text-slate-400 grid grid-cols-2 gap-x-2 gap-y-0.5">
            <span>z{estimate.zoom} • {estimate.tileCount} tiles</span>
            <span className={`text-right ${estimate.estimatedMB > 8 ? 'text-amber-300' : 'text-emerald-300'}`}>
              ~{estimate.estimatedMB} MB
            </span>
            <span className="text-slate-500">
              {estimate.gridWidth}×{estimate.gridHeight}px
            </span>
            <span className="text-right text-slate-500" title="Ground cell size: smaller m/px preserves sharper mountain peaks">
              ~{estimate.metersPerPixel >= 1000
                ? `${(estimate.metersPerPixel / 1000).toFixed(1)} km/px`
                : `${estimate.metersPerPixel} m/px`}
            </span>
          </div>

          <button
            onClick={() => void loadDem(selectedArea, preset)}
            disabled={Boolean(progress?.active)}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-[11px] font-semibold text-white transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${progress?.active ? 'animate-spin' : ''}`} />
            {dem ? 'Reload Resolution' : 'Download Elevation'}
          </button>
        </div>

        {stats && (
          <div className="pt-2 border-t border-slate-800/80 grid grid-cols-3 gap-1 text-center font-mono">
            <div className="p-1.5 rounded bg-slate-950 border border-slate-800/80">
              <div className="text-[9px] font-sans text-slate-500">Min</div>
              <div className="text-[10px] text-slate-200">{Math.round(stats.min * mult).toLocaleString()}</div>
            </div>
            <div className="p-1.5 rounded bg-slate-950 border border-slate-800/80">
              <div className="text-[9px] font-sans text-slate-500">Max</div>
              <div className="text-[10px] text-emerald-300">{Math.round(stats.max * mult).toLocaleString()}</div>
            </div>
            <div className="p-1.5 rounded bg-slate-950 border border-slate-800/80">
              <div className="text-[9px] font-sans text-slate-500">Unit</div>
              <div className="text-[10px] text-sky-300">{unit}</div>
            </div>
          </div>
        )}
      </aside>

      {/* CENTER CANVAS VIEWPORT */}
      <main className="flex-1 relative studio-canvas-bg flex flex-col items-center justify-center p-4 overflow-hidden">
        <ProgressBanner progress={progress} onCancel={() => abortRef.current?.abort()} />

        {error && (
          <div className="mb-3 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 max-w-md text-center">
            {error}
          </div>
        )}

        {dem ? (
          <div className="relative max-w-full max-h-full flex flex-col items-center justify-center pb-10 gap-2">
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                if (!sliceMode) return;
                const pt = canvasCoordsToMapNorm(e);
                if (!pt) return;
                sliceDragRef.current = { x0: pt.x, y0: pt.y };
                setProfileLine({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
              }}
              onMouseMove={(e) => {
                if (!sliceMode || !sliceDragRef.current) return;
                const pt = canvasCoordsToMapNorm(e);
                if (!pt) return;
                setProfileLine({
                  x0: sliceDragRef.current.x0,
                  y0: sliceDragRef.current.y0,
                  x1: pt.x,
                  y1: pt.y,
                });
              }}
              onMouseUp={() => {
                sliceDragRef.current = null;
              }}
              className={`max-w-full w-auto h-auto rounded-xl shadow-2xl shadow-black/70 border border-slate-800/80 ${
                profileData ? 'max-h-[calc(100vh-235px)]' : 'max-h-[calc(100vh-125px)]'
              } ${sliceMode ? 'cursor-crosshair' : ''}`}
              style={
                bgColor === 'transparent'
                  ? {
                      backgroundImage:
                        'linear-gradient(45deg, #1e293b 25%, transparent 25%), linear-gradient(-45deg, #1e293b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1e293b 75%), linear-gradient(-45deg, transparent 75%, #1e293b 75%)',
                      backgroundSize: '16px 16px',
                      backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                      backgroundColor: '#0f172a',
                    }
                  : undefined
              }
            />

            {/* Live Elevation Cross-Section Chart */}
            {profileData && (
              <div className="w-[min(560px,92%)] rounded-xl bg-slate-900/95 backdrop-blur border border-slate-700/80 px-3 py-2 shadow-xl">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-300 mb-1">
                  <div className="flex items-center gap-3">
                    <span className="text-amber-300 font-semibold">A → B Profile</span>
                    <span>
                      Dist:{' '}
                      {unit === 'ft'
                        ? `${(profileData.distanceKm * 0.621371).toFixed(1)} mi`
                        : `${profileData.distanceKm.toFixed(1)} km`}
                    </span>
                    <span className="text-emerald-300">
                      +{Math.round(profileData.gainMeters * mult).toLocaleString()} {unit}
                    </span>
                    <span className="text-sky-300">
                      −{Math.round(profileData.lossMeters * mult).toLocaleString()} {unit}
                    </span>
                    <span className="text-slate-400">
                      ({Math.round(profileData.minMeters * mult).toLocaleString()}–
                      {Math.round(profileData.maxMeters * mult).toLocaleString()} {unit})
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      setProfileLine(null);
                      setSliceMode(false);
                    }}
                    className="text-slate-400 hover:text-white cursor-pointer"
                    title="Clear profile slice"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <svg viewBox="0 0 500 64" className="w-full h-14 overflow-visible">
                  {(() => {
                    const span = Math.max(1, profileData.maxMeters - profileData.minMeters);
                    const valid = profileData.points.filter((p) => p.elevMeters !== null);
                    if (valid.length < 2) return null;
                    const lineD = valid
                      .map((p, i) => {
                        const x = (p.t * 500).toFixed(1);
                        const y = (58 - ((p.elevMeters! - profileData.minMeters) / span) * 50).toFixed(1);
                        return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
                      })
                      .join(' ');
                    const areaD = `${lineD} L ${(valid[valid.length - 1].t * 500).toFixed(1)} 62 L ${(valid[0].t * 500).toFixed(1)} 62 Z`;
                    return (
                      <>
                        <path d={areaD} fill="rgba(251, 191, 36, 0.18)" />
                        <path d={lineD} fill="none" stroke="#fbbf24" strokeWidth="1.8" strokeLinejoin="round" />
                      </>
                    );
                  })()}
                </svg>
              </div>
            )}
          </div>
        ) : (
          <div className="text-center space-y-2 text-slate-400">
            <Mountain className="w-9 h-9 mx-auto text-slate-600" />
            <p className="text-xs font-medium text-slate-300">
              {progress?.active ? 'Streaming elevation tiles...' : 'Select a region to render terrain'}
            </p>
          </div>
        )}

        {/* Compact Floating Export & Profile Bar */}
        {dem && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/95 backdrop-blur border border-slate-700/80 shadow-2xl whitespace-nowrap max-w-[96%]">
            <button
              onClick={() => setSliceMode((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border whitespace-nowrap shrink-0 cursor-pointer ${
                sliceMode
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
              title="Click & drag a line across the map to measure an elevation cross-section"
            >
              <Activity className="w-3 h-3 shrink-0" />
              <span>{sliceMode ? 'Drag Line...' : 'Slice Profile'}</span>
            </button>
            <div className="w-px h-4 bg-slate-800 mx-0.5 shrink-0" />
            <select
              value={exportScale}
              onChange={(e) => setExportScale(Number(e.target.value))}
              className="px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] text-slate-200 font-mono shrink-0"
            >
              <option value={1}>1× ({dem.width}px)</option>
              <option value={2}>2× HD ({dem.width * 2}px)</option>
              <option value={4}>4× Print ({dem.width * 4}px)</option>
            </select>
            <button
              onClick={handleExportPNG}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3 h-3 shrink-0" />
              <span>PNG</span>
            </button>
            <button
              onClick={() => void handleCopyPNG()}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              title="Copy PNG directly to clipboard"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400 shrink-0" /> : <Copy className="w-3 h-3 text-slate-300 shrink-0" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              onClick={handleExportSVG}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileCode2 className="w-3 h-3 text-sky-400 shrink-0" />
              <span>SVG</span>
            </button>
            <button
              onClick={handleExportSTL}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Box className="w-3 h-3 text-amber-400 shrink-0" />
              <span>STL</span>
            </button>
          </div>
        )}
      </main>

      {/* RIGHT SIDEBAR: Compact Single-Screen Styling */}
      <aside className="w-72 shrink-0 border-l border-slate-800/90 bg-slate-900/60 overflow-y-auto p-3 space-y-3">
        {/* Render Style */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Layers className="w-3 h-3 text-emerald-400" />
              <span>Map Style</span>
            </div>
            <label
              className="flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer"
              title="Mask oceans, harbors, bays, and Great Lakes (e.g. Lake Erie, NY Harbor) using OpenStreetMap coastlines"
            >
              <input
                type="checkbox"
                checked={maskOcean}
                onChange={(e) => setMaskOcean(e.target.checked)}
                className="accent-sky-400"
              />
              Mask Water
            </label>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[
              { id: 'hypsometric', label: 'Relief' },
              { id: 'ridgeline', label: 'Ridgeline' },
              { id: 'contours', label: 'Contours' },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setStyle(s.id as TerrainStyle)}
                className={`py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                  style === s.id
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Compact 2-Column Palette Grid */}
        <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Color Palette ({COLOR_PALETTES.length})</span>
          </div>
          <div className="grid grid-cols-2 gap-1 max-h-36 overflow-y-auto pr-0.5">
            {COLOR_PALETTES.map((pal) => {
              const active = paletteId === pal.id;
              return (
                <button
                  key={pal.id}
                  onClick={() => setPaletteId(pal.id)}
                  title={pal.description}
                  className={`text-left p-1.5 rounded-md border transition-all cursor-pointer ${
                    active
                      ? 'bg-slate-800 border-emerald-500/60'
                      : 'bg-slate-950/70 border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="text-[10px] font-medium text-slate-200 truncate mb-0.5">
                    {pal.name}
                  </div>
                  <div
                    className="h-2 w-full rounded-sm"
                    style={{ background: getPaletteCssGradient(pal) }}
                  />
                </button>
              );
            })}
          </div>

          {style === 'hypsometric' && (
            <div className="pt-1">
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <span className="text-slate-400">Stepped Bands</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setSteppedBands(0)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                      steppedBands === 0
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-950 text-slate-400 border border-slate-800'
                    }`}
                  >
                    Auto
                  </button>
                  <input
                    type="number"
                    min={2}
                    max={16}
                    value={steppedBands === 0 ? '' : steppedBands}
                    placeholder="2-16"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (!e.target.value) setSteppedBands(0);
                      else if (v >= 2 && v <= 16) setSteppedBands(Math.round(v));
                    }}
                    className="w-12 px-1 py-0.5 rounded bg-slate-950 border border-slate-800 text-right font-mono text-[10px] text-slate-100"
                  />
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                step={1}
                value={steppedBands === 0 ? 0 : steppedBands - 1}
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  setSteppedBands(raw === 0 ? 0 : raw + 1);
                }}
                className="w-full h-1.5 accent-emerald-500 cursor-pointer"
              />
            </div>
          )}
        </div>

        {style === 'ridgeline' && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <SliderInput
              label="Profile Lines"
              value={ridgeLines}
              min={25}
              max={110}
              onChange={setRidgeLines}
            />
            <SliderInput
              label="Peak Amplitude"
              value={ridgeAmp}
              min={0.4}
              max={2.8}
              step={0.1}
              suffix="×"
              onChange={setRidgeAmp}
            />
          </div>
        )}

        {style === 'contours' && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <SliderInput
              label="Contour Levels"
              value={contourLevels}
              min={6}
              max={28}
              onChange={setContourLevels}
            />
          </div>
        )}

        {/* Poster & Labels (Open by default, above Lighting & Water) */}
        <div className="space-y-2 pt-2 border-t border-slate-800/80">
          <button
            onClick={() => setOpenPoster((v) => !v)}
            className="w-full flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400 cursor-pointer"
          >
            <span className="flex items-center gap-1">
              {openPoster ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              Poster &amp; Labels
            </span>
            <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
              {BG_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  onClick={() => setBgColor(sw.hex)}
                  title={sw.label}
                  className={`w-3.5 h-3.5 rounded-full border cursor-pointer ${
                    bgColor === sw.hex ? 'border-emerald-400 scale-110' : 'border-slate-600'
                  }`}
                  style={
                    sw.hex === 'transparent'
                      ? {
                          backgroundImage:
                            'linear-gradient(45deg, #94a3b8 25%, transparent 25%), linear-gradient(-45deg, #94a3b8 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #94a3b8 75%), linear-gradient(-45deg, transparent 75%, #94a3b8 75%)',
                          backgroundSize: '6px 6px',
                          backgroundPosition: '0 0, 0 3px, 3px -3px, -3px 0px',
                          backgroundColor: '#1e293b',
                        }
                      : { backgroundColor: sw.hex }
                  }
                />
              ))}
            </div>
          </button>

          {openPoster && (
            <div className="space-y-2">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Map Title"
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
              />
              <input
                type="text"
                value={customSubtitle}
                onChange={(e) => setCustomSubtitle(e.target.value)}
                placeholder="Subtitle"
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-300"
              />
              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showBorder} onChange={(e) => setShowBorder(e.target.checked)} className="accent-emerald-500" />
                  Border
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showCities} onChange={(e) => setShowCities(e.target.checked)} className="accent-emerald-500" />
                  Cities
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showHighestPoint} onChange={(e) => setShowHighestPoint(e.target.checked)} className="accent-amber-400" />
                  Highest Pt
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showLowestPoint} onChange={(e) => setShowLowestPoint(e.target.checked)} className="accent-sky-400" />
                  Lowest Pt
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showLegend} onChange={(e) => setShowLegend(e.target.checked)} className="accent-emerald-500" />
                  Colorbar
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showTitle} onChange={(e) => setShowTitle(e.target.checked)} className="accent-emerald-500" />
                  Title
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showCompassRose} onChange={(e) => setShowCompassRose(e.target.checked)} className="accent-amber-400" />
                  Compass
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showGraticule} onChange={(e) => setShowGraticule(e.target.checked)} className="accent-amber-400" />
                  Lat/Lon Grid
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer col-span-2">
                  <input type="checkbox" checked={showDoubleFrame} onChange={(e) => setShowDoubleFrame(e.target.checked)} className="accent-amber-400" />
                  Vintage Double Frame
                  <button
                    type="button"
                    onClick={() => {
                      setBgColor('#f4efe6');
                      setPaletteId('vintage_atlas');
                      setShowCompassRose(true);
                      setShowGraticule(true);
                      setShowDoubleFrame(true);
                    }}
                    className="ml-auto flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[9.5px] font-medium text-amber-300 cursor-pointer"
                  >
                    <Compass className="w-2.5 h-2.5" />
                    Vintage Look
                  </button>
                </label>
              </div>

              <SliderInput
                label="Label Size"
                value={labelSize}
                min={7}
                max={24}
                suffix="px"
                onChange={setLabelSize}
              />

              {/* Add Custom City / Place Labels */}
              <div className="space-y-1.5 pt-1 border-t border-slate-800/60">
                <form onSubmit={handleAddCity} className="flex gap-1">
                  <input
                    type="text"
                    value={cityQuery}
                    onChange={(e) => setCityQuery(e.target.value)}
                    placeholder="Add city or landmark..."
                    className="flex-1 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={addingCity}
                    className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] cursor-pointer disabled:opacity-50"
                    title="Add city label to map"
                  >
                    {addingCity ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                  </button>
                </form>
                {cities.length > 0 && (
                  <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                    {cities.map((c, i) => (
                      <span
                        key={`${c.name}-${i}`}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-300"
                      >
                        {c.name}
                        <button
                          type="button"
                          onClick={() => setCities((prev) => prev.filter((_, idx) => idx !== i))}
                          className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {showLegend && (
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Colorbar</span>
                  <div className="flex gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
                    {[
                      { id: 'round', label: 'Round Ticks' },
                      { id: 'percentiles', label: '10/50/90% + Hist' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => setLegendStyle(opt.id as LegendStyle)}
                        className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                          legendStyle === opt.id ? 'bg-slate-800 text-emerald-300 font-medium' : 'text-slate-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Units</span>
                <div className="flex gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
                  {(['ft', 'm'] as ElevationUnit[]).map((u) => (
                    <button
                      key={u}
                      onClick={() => setUnit(u)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                        unit === u ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Lighting & Water (Minimized by default, below Poster & Labels) */}
        {style === 'hypsometric' && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <button
              onClick={() => setOpenLighting((v) => !v)}
              className="w-full flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400 cursor-pointer"
            >
              <span className="flex items-center gap-1">
                {openLighting ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                <Sun className="w-3 h-3 text-amber-400" />
                Lighting &amp; Water
              </span>
              <span className="font-mono text-[9px] text-slate-500">
                {hillshade ? `${sunAzimuth}°/${sunAltitude}°` : 'Flat'}
              </span>
            </button>

            {openLighting && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hillshade}
                      onChange={(e) => setHillshade(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    Shaded Relief
                  </label>
                  <button
                    onClick={() => {
                      setHillshade(true);
                      setSunAzimuth(315);
                      setSunAltitude(20);
                      setVertExag(1.5);
                    }}
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-[10px] text-amber-300 cursor-pointer"
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    Golden Hr
                  </button>
                </div>

                {hillshade && (
                  <div className="space-y-1.5">
                    <SliderInput
                      label="Sun Azimuth"
                      value={sunAzimuth}
                      min={0}
                      max={360}
                      suffix="°"
                      accentClass="accent-amber-400"
                      onChange={setSunAzimuth}
                    />
                    <SliderInput
                      label="Sun Altitude"
                      value={sunAltitude}
                      min={5}
                      max={85}
                      suffix="°"
                      accentClass="accent-amber-400"
                      onChange={setSunAltitude}
                    />
                    <SliderInput
                      label="Vert. Exag"
                      value={vertExag}
                      min={0.2}
                      max={4.0}
                      step={0.1}
                      suffix="×"
                      accentClass="accent-amber-400"
                      onChange={setVertExag}
                    />
                  </div>
                )}

                <div className="pt-1.5 border-t border-slate-800/60 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={floodEnabled}
                      onChange={(e) => setFloodEnabled(e.target.checked)}
                      className="accent-sky-400"
                    />
                    <Waves className="w-3 h-3 text-sky-400" />
                    Flood / Water Level
                  </label>
                  {floodEnabled && dem && (
                    <SliderInput
                      label="Water Level"
                      value={Math.round(floodLevelMeters * mult)}
                      min={Math.floor(Math.max(0, dem.minElev) * mult)}
                      max={Math.ceil(dem.maxElev * mult)}
                      suffix={unit}
                      accentClass="accent-sky-400"
                      onChange={(val) => setFloodLevelMeters(val / mult)}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
