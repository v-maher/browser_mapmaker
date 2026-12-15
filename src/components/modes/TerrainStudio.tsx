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
} from 'lucide-react';
import type { DemGrid, DownloadProgress, ResolutionPreset, SelectedArea } from '../../types';
import { AreaPicker } from '../AreaPicker';
import { ProgressBanner } from '../ProgressBanner';
import { COLOR_PALETTES, getPaletteCssGradient } from '../../lib/colormaps';
import { estimateDemDownload, fetchDemGrid } from '../../lib/demEngine';
import {
  exportTerrainSTL,
  exportTerrainSVG,
  renderTerrainToCanvas,
  type ElevationUnit,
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

  // Visual style state (all instant client-side!)
  const [style, setStyle] = useState<TerrainStyle>('hypsometric');
  const [paletteId, setPaletteId] = useState<string>('swiss_imhof');
  const [steppedBands, setSteppedBands] = useState<number>(0);
  const [hillshade, setHillshade] = useState<boolean>(true);
  const [sunAzimuth, setSunAzimuth] = useState<number>(315);
  const [sunAltitude, setSunAltitude] = useState<number>(20);
  const [vertExag, setVertExag] = useState<number>(1.3);
  const [floodEnabled, setFloodEnabled] = useState<boolean>(false);
  const [floodLevelMeters, setFloodLevelMeters] = useState<number>(0);
  const [showBorder, setShowBorder] = useState<boolean>(true);
  const [showCities, setShowCities] = useState<boolean>(true);
  const [showLegend, setShowLegend] = useState<boolean>(true);
  const [showTitle, setShowTitle] = useState<boolean>(true);
  const [unit, setUnit] = useState<ElevationUnit>('ft');
  const [bgColor, setBgColor] = useState<string>('#0b1120');
  const [ridgeLines, setRidgeLines] = useState<number>(60);
  const [ridgeAmp, setRidgeAmp] = useState<number>(1.2);
  const [contourLevels, setContourLevels] = useState<number>(14);
  const [exportScale, setExportScale] = useState<number>(2);
  const [customTitle, setCustomTitle] = useState<string>(selectedArea.name);
  const [customSubtitle, setCustomSubtitle] = useState<string>('TOPOGRAPHIC RELIEF MAP');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const estimate = useMemo(
    () => estimateDemDownload(selectedArea.bbox, preset),
    [selectedArea.bbox, preset]
  );

  // Keep title synced when switching area
  useEffect(() => {
    setCustomTitle(selectedArea.name.toUpperCase());
  }, [selectedArea.id, selectedArea.name]);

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
        setFloodLevelMeters(Math.round(grid.minElev + (grid.maxElev - grid.minElev) * 0.15));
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

  // Auto-load on initial mount or when selected area changes
  useEffect(() => {
    void loadDem(selectedArea, preset);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedArea.id]);

  // Re-render canvas instantaneously whenever DEM or any style control changes
  useEffect(() => {
    if (!dem || !canvasRef.current) return;
    renderTerrainToCanvas(canvasRef.current, dem, {
      style,
      paletteId,
      steppedBands,
      hillshade,
      sunAzimuth,
      sunAltitude,
      vertExag,
      floodEnabled,
      floodLevelMeters,
      showBorder,
      showCities,
      showLegend,
      showTitle,
      title: customTitle,
      subtitle: customSubtitle,
      unit,
      bgColor,
      ridgeLines,
      ridgeAmp,
      contourLevels,
      geometry: selectedArea.geometry,
      cities: selectedArea.cities,
    });
  }, [
    dem,
    style,
    paletteId,
    steppedBands,
    hillshade,
    sunAzimuth,
    sunAltitude,
    vertExag,
    floodEnabled,
    floodLevelMeters,
    showBorder,
    showCities,
    showLegend,
    showTitle,
    customTitle,
    customSubtitle,
    unit,
    bgColor,
    ridgeLines,
    ridgeAmp,
    contourLevels,
    selectedArea.geometry,
    selectedArea.cities,
  ]);

  const currentRenderOpts = {
    style,
    paletteId,
    steppedBands,
    hillshade,
    sunAzimuth,
    sunAltitude,
    vertExag,
    floodEnabled,
    floodLevelMeters,
    showBorder,
    showCities,
    showLegend,
    showTitle,
    title: customTitle,
    subtitle: customSubtitle,
    unit,
    bgColor,
    ridgeLines,
    ridgeAmp,
    contourLevels,
    geometry: selectedArea.geometry,
    cities: selectedArea.cities,
  };

  const handleExportPNG = () => {
    if (!dem) return;
    const off = document.createElement('canvas');
    renderTerrainToCanvas(off, dem, currentRenderOpts, undefined, exportScale);
    const link = document.createElement('a');
    link.download = `${selectedArea.name.toLowerCase().replace(/\s+/g, '_')}_${style}_${exportScale}x.png`;
    link.href = off.toDataURL('image/png');
    link.click();
  };

  const handleExportSVG = () => {
    if (!dem) return;
    const svg = exportTerrainSVG(dem, currentRenderOpts);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${selectedArea.name.toLowerCase().replace(/\s+/g, '_')}_${style}.svg`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSTL = () => {
    if (!dem) return;
    const blob = exportTerrainSTL(dem, vertExag);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${selectedArea.name.toLowerCase().replace(/\s+/g, '_')}_3d.stl`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const mult = unit === 'ft' ? 3.28084 : 1;

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* LEFT SIDEBAR: Area & Resolution */}
      <aside className="w-76 shrink-0 border-r border-slate-800/90 bg-slate-900/60 overflow-y-auto p-4 space-y-5">
        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
            1. Define Region
          </h3>
          <AreaPicker selectedArea={selectedArea} onSelectArea={onSelectArea} />
        </div>

        <div className="pt-4 border-t border-slate-800/80 space-y-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            2. Elevation Resolution
          </h3>

          <div className="grid grid-cols-3 gap-1.5">
            {(['draft', 'standard', 'print'] as ResolutionPreset[]).map((p) => (
              <button
                key={p}
                onClick={() => setPreset(p)}
                className={`py-1.5 px-2 rounded-lg text-xs font-medium capitalize border transition-all cursor-pointer ${
                  preset === p
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 space-y-1">
            <div className="flex justify-between">
              <span>Zoom Level</span>
              <span className="text-slate-200">z{estimate.zoom}</span>
            </div>
            <div className="flex justify-between">
              <span>Tiles to Fetch</span>
              <span className="text-slate-200">{estimate.tileCount} tiles</span>
            </div>
            <div className="flex justify-between">
              <span>Est. Download</span>
              <span className={estimate.estimatedMB > 8 ? 'text-amber-300' : 'text-emerald-300'}>
                ~{estimate.estimatedMB} MB
              </span>
            </div>
            <div className="flex justify-between">
              <span>Output Grid</span>
              <span className="text-slate-200">
                {estimate.gridWidth}×{estimate.gridHeight}px
              </span>
            </div>
          </div>

          <button
            onClick={() => void loadDem(selectedArea, preset)}
            disabled={Boolean(progress?.active)}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${progress?.active ? 'animate-spin' : ''}`} />
            {dem ? 'Reload at Selected Resolution' : 'Download Elevation Data'}
          </button>
        </div>

        {dem && (
          <div className="pt-4 border-t border-slate-800/80 space-y-1.5 text-[11px] font-mono text-slate-400">
            <div className="text-[10px] font-sans font-semibold uppercase tracking-wider text-slate-500">
              Active Grid Stats
            </div>
            <div className="flex justify-between">
              <span>Lowest Point</span>
              <span className="text-slate-200">
                {Math.round(dem.minElev * mult).toLocaleString()} {unit}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Highest Peak</span>
              <span className="text-emerald-300">
                {Math.round(dem.maxElev * mult).toLocaleString()} {unit}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Total Relief</span>
              <span className="text-sky-300">
                {Math.round((dem.maxElev - dem.minElev) * mult).toLocaleString()} {unit}
              </span>
            </div>
          </div>
        )}
      </aside>

      {/* CENTER CANVAS VIEWPORT */}
      <main className="flex-1 relative studio-canvas-bg flex flex-col items-center justify-center p-6 overflow-hidden">
        <ProgressBanner progress={progress} onCancel={() => abortRef.current?.abort()} />

        {error && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 max-w-md text-center">
            {error}
          </div>
        )}

        {dem ? (
          <div className="relative max-w-full max-h-full flex items-center justify-center">
            <canvas
              ref={canvasRef}
              className="max-w-full max-h-[calc(100vh-150px)] w-auto h-auto rounded-xl shadow-2xl shadow-black/70 border border-slate-800/80"
            />
          </div>
        ) : (
          <div className="text-center space-y-2 text-slate-400">
            <Mountain className="w-10 h-10 mx-auto text-slate-600" />
            <p className="text-sm font-medium text-slate-300">
              {progress?.active ? 'Streaming elevation tiles...' : 'Select a region to render terrain'}
            </p>
          </div>
        )}

        {/* Floating Export Bar */}
        {dem && (
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900/95 backdrop-blur border border-slate-700/80 shadow-2xl">
            <select
              value={exportScale}
              onChange={(e) => setExportScale(Number(e.target.value))}
              className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 font-mono"
              title="Output PNG resolution multiplier (combine with Print DEM resolution for maximum detail)"
            >
              <option value={1}>1× Native ({dem.width}px)</option>
              <option value={2}>2× HD ({dem.width * 2}px)</option>
              <option value={4}>4× Print ({dem.width * 4}px)</option>
            </select>
            <button
              onClick={handleExportPNG}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export PNG
            </button>
            <button
              onClick={handleExportSVG}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
              title="Export current map style as SVG"
            >
              <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
              Export SVG
            </button>
            <button
              onClick={handleExportSTL}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
              title="Export 3D-printable STL terrain mesh"
            >
              <Box className="w-3.5 h-3.5 text-amber-400" />
              3D STL
            </button>
          </div>
        )}
      </main>

      {/* RIGHT SIDEBAR: Instant Styling Controls */}
      <aside className="w-80 shrink-0 border-l border-slate-800/90 bg-slate-900/60 overflow-y-auto p-4 space-y-5">
        {/* Render Style */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Layers className="w-3.5 h-3.5 text-emerald-400" />
            <span>Map Style</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { id: 'hypsometric', label: 'Relief' },
              { id: 'ridgeline', label: 'Ridgeline' },
              { id: 'contours', label: 'Contours' },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setStyle(s.id as TerrainStyle)}
                className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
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

        {/* Palette */}
        <div className="space-y-2 pt-3 border-t border-slate-800/80">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Color Palette
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {COLOR_PALETTES.map((pal) => {
              const active = paletteId === pal.id;
              return (
                <button
                  key={pal.id}
                  onClick={() => setPaletteId(pal.id)}
                  className={`w-full text-left p-2 rounded-lg border transition-all cursor-pointer ${
                    active
                      ? 'bg-slate-800/90 border-emerald-500/50'
                      : 'bg-slate-950/70 border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-200">{pal.name}</span>
                    {pal.kind === 'stepped' && (
                      <span className="text-[9px] font-mono uppercase px-1 rounded bg-sky-500/15 text-sky-300">
                        Stepped
                      </span>
                    )}
                  </div>
                  <div
                    className="h-2.5 w-full rounded"
                    style={{ background: getPaletteCssGradient(pal) }}
                  />
                </button>
              );
            })}
          </div>

          {style === 'hypsometric' && (
            <div className="pt-1">
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Custom Stepped Bands</span>
                <span className="font-mono text-slate-200">
                  {steppedBands === 0 ? 'Auto' : `${steppedBands} bands`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={16}
                step={1}
                value={steppedBands}
                onChange={(e) => setSteppedBands(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
          )}
        </div>

        {/* Style-specific controls */}
        {style === 'hypsometric' && (
          <div className="space-y-3 pt-3 border-t border-slate-800/80">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>Shaded Relief</span>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hillshade}
                  onChange={(e) => setHillshade(e.target.checked)}
                  className="accent-emerald-500"
                />
                Enable
              </label>
            </div>

            {hillshade && (
              <div className="space-y-2.5 text-[11px]">
                <div>
                  <div className="flex justify-between text-slate-400 mb-0.5">
                    <span>Sun Azimuth</span>
                    <span className="font-mono text-slate-200">{sunAzimuth}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    value={sunAzimuth}
                    onChange={(e) => setSunAzimuth(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-slate-400 mb-0.5">
                    <span>Sun Altitude</span>
                    <span className="font-mono text-slate-200">{sunAltitude}°</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={85}
                    value={sunAltitude}
                    onChange={(e) => setSunAltitude(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-slate-400 mb-0.5">
                    <span>Vertical Exaggeration</span>
                    <span className="font-mono text-slate-200">{vertExag.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={4.0}
                    step={0.1}
                    value={vertExag}
                    onChange={(e) => setVertExag(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                <button
                  onClick={() => {
                    setSunAzimuth(315);
                    setSunAltitude(20);
                    setVertExag(1.5);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-amber-300 font-medium cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  Golden Hour Preset (315° / 20°)
                </button>
              </div>
            )}

            {/* Sea-Level / Flood Simulator */}
            <div className="pt-3 border-t border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Waves className="w-3.5 h-3.5 text-sky-400" />
                  <span>Flood / Water Level</span>
                </div>
                <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={floodEnabled}
                    onChange={(e) => setFloodEnabled(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Enable
                </label>
              </div>
              {floodEnabled && dem && (
                <div className="text-[11px]">
                  <div className="flex justify-between text-slate-400 mb-0.5">
                    <span>Water Surface</span>
                    <span className="font-mono text-sky-300">
                      {Math.round(floodLevelMeters * mult).toLocaleString()} {unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={Math.floor(dem.minElev)}
                    max={Math.ceil(dem.maxElev)}
                    value={floodLevelMeters}
                    onChange={(e) => setFloodLevelMeters(Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {style === 'ridgeline' && (
          <div className="space-y-2.5 pt-3 border-t border-slate-800/80 text-[11px]">
            <div>
              <div className="flex justify-between text-slate-400 mb-0.5">
                <span>Profile Lines</span>
                <span className="font-mono text-slate-200">{ridgeLines}</span>
              </div>
              <input
                type="range"
                min={25}
                max={110}
                value={ridgeLines}
                onChange={(e) => setRidgeLines(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
            <div>
              <div className="flex justify-between text-slate-400 mb-0.5">
                <span>Peak Amplitude</span>
                <span className="font-mono text-slate-200">{ridgeAmp.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.8}
                step={0.1}
                value={ridgeAmp}
                onChange={(e) => setRidgeAmp(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
          </div>
        )}

        {style === 'contours' && (
          <div className="space-y-2.5 pt-3 border-t border-slate-800/80 text-[11px]">
            <div>
              <div className="flex justify-between text-slate-400 mb-0.5">
                <span>Contour Intervals</span>
                <span className="font-mono text-slate-200">{contourLevels} levels</span>
              </div>
              <input
                type="range"
                min={6}
                max={28}
                value={contourLevels}
                onChange={(e) => setContourLevels(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
          </div>
        )}

        {/* Poster & Labels */}
        <div className="space-y-3 pt-3 border-t border-slate-800/80 text-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Poster &amp; Annotations
          </div>

          <div className="space-y-1.5">
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Map Title"
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
            />
            <input
              type="text"
              value={customSubtitle}
              onChange={(e) => setCustomSubtitle(e.target.value)}
              placeholder="Subtitle"
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showBorder} onChange={(e) => setShowBorder(e.target.checked)} className="accent-emerald-500" />
              Border Outline
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showCities} onChange={(e) => setShowCities(e.target.checked)} className="accent-emerald-500" />
              City Labels
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showLegend} onChange={(e) => setShowLegend(e.target.checked)} className="accent-emerald-500" />
              Colorbar
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showTitle} onChange={(e) => setShowTitle(e.target.checked)} className="accent-emerald-500" />
              Header Title
            </label>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400">Units</span>
            <div className="flex gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              {(['ft', 'm'] as ElevationUnit[]).map((u) => (
                <button
                  key={u}
                  onClick={() => setUnit(u)}
                  className={`px-2.5 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                    unit === u ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400">Backdrop</span>
            <div className="flex gap-1.5">
              {BG_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  onClick={() => setBgColor(sw.hex)}
                  title={sw.label}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                    bgColor === sw.hex ? 'border-emerald-400 scale-110' : 'border-slate-700'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
