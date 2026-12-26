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
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Grid3X3,
  Frame,
  MapPin,
  Triangle,
  Type,
  Palette,
  Wand2,
  RotateCcw,
} from 'lucide-react';
import type { CityMarker, DemGrid, DownloadProgress, ResolutionPreset, SelectedArea } from '../../types';
import { AreaPicker } from '../AreaPicker';
import { ProgressBanner } from '../ProgressBanner';
import { SliderInput } from '../SliderInput';
import { ToggleChip } from '../ToggleChip';
import { CanvasStage } from '../CanvasStage';
import { useToast } from '../Toast';
import { COLOR_PALETTES, getPaletteCssGradient } from '../../lib/colormaps';
import { estimateDemDownload, fetchDemGrid } from '../../lib/demEngine';
import { searchPlaceNominatim } from '../../lib/boundaries';
import {
  computeTerrainCanvasLayout,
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

interface TerrainLookPreset {
  id: string;
  label: string;
  dot: string;
  apply: () => void;
}

export function TerrainStudio({
  selectedArea,
  onSelectArea,
  onCacheUpdated,
}: TerrainStudioProps) {
  const { showToast } = useToast();

  const [preset, setPreset] = useState<ResolutionPreset>('draft');
  const [dem, setDem] = useState<DemGrid | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Panel visibility
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const zenMode = !leftOpen && !rightOpen;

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
  const [showSubtitle, setShowSubtitle] = useState<boolean>(true);
  const [unit, setUnit] = useState<ElevationUnit>('ft');
  const [bgColor, setBgColor] = useState<string>('#0b1120');
  const [ridgeLines, setRidgeLines] = useState<number>(60);
  const [ridgeAmp, setRidgeAmp] = useState<number>(1.2);
  const [contourLevels, setContourLevels] = useState<number>(14);
  const [exportScale, setExportScale] = useState<number>(2);
  const [customTitle, setCustomTitle] = useState<string>(selectedArea.name);
  const [customSubtitle, setCustomSubtitle] = useState<string>('TOPOGRAPHIC RELIEF MAP');
  const [activeLook, setActiveLook] = useState<string>('');

  // Compact collapsible sections
  const [openLighting, setOpenLighting] = useState<boolean>(false);
  const [openPoster, setOpenPoster] = useState<boolean>(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const resetToDefaultLook = () => {
    setActiveLook('');
    setStyle('hypsometric');
    setPaletteId('swiss_imhof');
    setSteppedBands(0);
    setBgColor('#0b1120');
    setHillshade(true);
    setSunAzimuth(315);
    setSunAltitude(20);
    setVertExag(1.3);
    setFloodEnabled(false);
    setShowCompassRose(false);
    setShowGraticule(false);
    setShowDoubleFrame(false);
    setRidgeLines(60);
    setRidgeAmp(1.2);
    setContourLevels(14);
  };

  const lookPresets: TerrainLookPreset[] = [
    {
      id: 'swiss',
      label: 'Swiss Relief',
      dot: '#34d399',
      apply: () => {
        setActiveLook('swiss');
        setStyle('hypsometric');
        setPaletteId('swiss_imhof');
        setBgColor('#0b1120');
        setHillshade(true);
        setSunAzimuth(315);
        setSunAltitude(24);
        setVertExag(1.3);
        setShowCompassRose(false);
        setShowGraticule(false);
        setShowDoubleFrame(false);
        setSteppedBands(0);
      },
    },
    {
      id: 'vintage',
      label: 'Vintage Atlas',
      dot: '#d97706',
      apply: () => {
        setActiveLook('vintage');
        setStyle('hypsometric');
        setPaletteId('vintage_atlas');
        setBgColor('#f4efe6');
        setHillshade(true);
        setSunAzimuth(315);
        setSunAltitude(18);
        setVertExag(1.6);
        setShowCompassRose(true);
        setShowGraticule(true);
        setShowDoubleFrame(true);
        setSteppedBands(0);
      },
    },
    {
      id: 'golden',
      label: 'Golden Hour',
      dot: '#fbbf24',
      apply: () => {
        setActiveLook('golden');
        setStyle('hypsometric');
        setPaletteId('desert_canyon');
        setBgColor('#0b1120');
        setHillshade(true);
        setSunAzimuth(315);
        setSunAltitude(14);
        setVertExag(1.8);
        setShowCompassRose(false);
        setShowGraticule(false);
        setShowDoubleFrame(false);
      },
    },
    {
      id: 'ridge',
      label: 'Noir Ridge',
      dot: '#a1a1aa',
      apply: () => {
        setActiveLook('ridge');
        setStyle('ridgeline');
        setBgColor('#000000');
        setRidgeLines(65);
        setRidgeAmp(1.3);
        setShowCompassRose(false);
        setShowGraticule(false);
        setShowDoubleFrame(false);
      },
    },
    {
      id: 'topo',
      label: 'Topo Lines',
      dot: '#38bdf8',
      apply: () => {
        setActiveLook('topo');
        setStyle('contours');
        setBgColor('#0b1120');
        setContourLevels(16);
        setShowCompassRose(false);
        setShowGraticule(true);
        setShowDoubleFrame(false);
      },
    },
  ];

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
        showToast(`Added "${top.name}" label`);
      } else {
        showToast('Place not found', 'warn');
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
      showSubtitle,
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
      showSubtitle,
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
    const layout = computeTerrainCanvasLayout(dem.width, dem.height, currentRenderOpts);
    const nx = Math.max(0, Math.min(1, (cx - layout.mapX) / Math.max(1, layout.mapW)));
    const ny = Math.max(0, Math.min(1, (cy - layout.mapY) / Math.max(1, layout.mapH)));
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
        showToast('Copied PNG to clipboard');
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      showToast('Clipboard copy failed', 'warn');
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
    showToast(`Exported ${exportScale}× PNG`);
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
    showToast('Exported Vector SVG');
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
    showToast('Exported 3D STL model');
  };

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
    <div className="flex-1 flex min-h-0 overflow-hidden relative">
      {/* LEFT SIDEBAR: Area & Resolution */}
      {leftOpen && (
        <aside className="w-70 shrink-0 border-r studio-panel overflow-y-auto p-3.5 space-y-3.5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                1. Define Region
              </h3>
              <button
                onClick={() => setLeftOpen(false)}
                title="Collapse region panel"
                className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            </div>
            <AreaPicker selectedArea={selectedArea} onSelectArea={onSelectArea} />
          </div>

          <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
            <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
              2. Elevation Resolution
            </h3>

            <div className="grid grid-cols-3 gap-1 bg-white/[0.03] p-1 rounded-xl border border-white/[0.07]">
              {(['draft', 'standard', 'print'] as ResolutionPreset[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setPreset(p)}
                  className={`py-1 px-1.5 rounded-lg text-[11.5px] font-medium capitalize transition-all cursor-pointer ${
                    preset === p
                      ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/35'
                      : 'text-zinc-400 border border-transparent hover:text-zinc-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="px-2.5 py-2 rounded-xl bg-white/[0.025] border border-white/[0.07] text-[10.5px] font-mono text-zinc-400 grid grid-cols-2 gap-x-2 gap-y-1">
              <span>z{estimate.zoom} • {estimate.tileCount} tiles</span>
              <span className={`text-right ${estimate.estimatedMB > 8 ? 'text-amber-300' : 'text-emerald-300'}`}>
                ~{estimate.estimatedMB} MB
              </span>
              <span className="text-zinc-500">
                {estimate.gridWidth}×{estimate.gridHeight}px
              </span>
              <span className="text-right text-zinc-500" title="Ground cell size: smaller m/px preserves sharper mountain peaks">
                ~{estimate.metersPerPixel >= 1000
                  ? `${(estimate.metersPerPixel / 1000).toFixed(1)} km/px`
                  : `${estimate.metersPerPixel} m/px`}
              </span>
            </div>

            <button
              onClick={() => void loadDem(selectedArea, preset)}
              disabled={Boolean(progress?.active)}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${progress?.active ? 'animate-spin' : ''}`} />
              {dem ? 'Reload Resolution' : 'Download Elevation'}
            </button>
          </div>

          {stats && (
            <div className="pt-3 border-t border-white/[0.07] grid grid-cols-3 gap-1.5 text-center font-mono">
              <div className="p-2 rounded-xl bg-white/[0.025] border border-white/[0.07]">
                <div className="text-[9.5px] font-sans text-zinc-500 mb-0.5">Min</div>
                <div className="text-[11px] text-zinc-200">{Math.round(stats.min * mult).toLocaleString()}</div>
              </div>
              <div className="p-2 rounded-xl bg-white/[0.025] border border-white/[0.07]">
                <div className="text-[9.5px] font-sans text-zinc-500 mb-0.5">Max</div>
                <div className="text-[11px] text-emerald-300">{Math.round(stats.max * mult).toLocaleString()}</div>
              </div>
              <div className="p-2 rounded-xl bg-white/[0.025] border border-white/[0.07]">
                <div className="text-[9.5px] font-sans text-zinc-500 mb-0.5">Unit</div>
                <div className="text-[11px] text-sky-300">{unit}</div>
              </div>
            </div>
          )}
        </aside>
      )}

      {/* CENTER CANVAS VIEWPORT */}
      <main className="flex-1 relative studio-canvas-bg flex flex-col items-center justify-center p-4 overflow-hidden">
        {/* Collapsed Sidebar Re-open Pills */}
        {!leftOpen && (
          <button
            onClick={() => setLeftOpen(true)}
            title="Show Region Panel"
            className="absolute top-3 left-3 z-20 studio-dock px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <PanelLeftOpen className="w-3.5 h-3.5 text-emerald-400" />
            <span>Region</span>
          </button>
        )}
        {!rightOpen && (
          <button
            onClick={() => setRightOpen(true)}
            title="Show Style Panel"
            className="absolute top-14 right-3 z-20 studio-dock px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <PanelRightOpen className="w-3.5 h-3.5 text-emerald-400" />
            <span>Style</span>
          </button>
        )}

        <ProgressBanner progress={progress} onCancel={() => abortRef.current?.abort()} />

        {error && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 max-w-md text-center backdrop-blur">
            {error}
          </div>
        )}

        {dem ? (
          <CanvasStage
            disablePan={sliceMode}
            zenMode={zenMode}
            onToggleZen={() => {
              if (zenMode) {
                setLeftOpen(true);
                setRightOpen(true);
              } else {
                setLeftOpen(false);
                setRightOpen(false);
              }
            }}
            resetKey={selectedArea.id}
          >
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
                className={`max-w-full w-auto h-auto rounded-lg shadow-[0_24px_60px_-15px_rgba(0,0,0,0.85)] ring-1 ring-white/10 ${
                  profileData ? 'max-h-[calc(100vh-245px)]' : 'max-h-[calc(100vh-140px)]'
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
                <div className="w-[min(560px,92%)] rounded-xl studio-dock px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-zinc-300 mb-1">
                    <div className="flex items-center gap-3 flex-wrap">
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
                      <span className="text-zinc-400">
                        ({Math.round(profileData.minMeters * mult).toLocaleString()}–
                        {Math.round(profileData.maxMeters * mult).toLocaleString()} {unit})
                      </span>
                    </div>
                    <button
                      onClick={() => {
                        setProfileLine(null);
                        setSliceMode(false);
                      }}
                      className="text-zinc-400 hover:text-white cursor-pointer"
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
          </CanvasStage>
        ) : (
          <div className="flex flex-col items-center gap-3 text-zinc-400">
            <div className="w-64 h-44 rounded-2xl border border-white/[0.08] bg-white/[0.02] flex flex-col items-center justify-center gap-2.5 animate-pulse">
              <Mountain className="w-9 h-9 text-zinc-600" />
              <p className="text-xs font-medium text-zinc-300">
                {progress?.active ? 'Streaming elevation tiles...' : 'Select a region to render terrain'}
              </p>
            </div>
          </div>
        )}

        {/* Unified Floating Export & Profile Dock */}
        {dem && (
          <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 studio-dock flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl whitespace-nowrap max-w-[96%]">
            <button
              onClick={() => setSliceMode((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                sliceMode
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                  : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.08]'
              }`}
              title="Click & drag a line across the map to measure an elevation cross-section"
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>{sliceMode ? 'Drag Line...' : 'Slice Profile'}</span>
            </button>
            <div className="w-px h-4 bg-white/10 mx-0.5 shrink-0" />
            <select
              value={exportScale}
              onChange={(e) => setExportScale(Number(e.target.value))}
              className="px-2 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[11px] text-zinc-200 font-mono shrink-0 focus:outline-none"
            >
              <option value={1} className="bg-zinc-900">1× ({dem.width}px)</option>
              <option value={2} className="bg-zinc-900">2× HD ({dem.width * 2}px)</option>
              <option value={4} className="bg-zinc-900">4× Print ({dem.width * 4}px)</option>
            </select>
            <button
              onClick={handleExportPNG}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-[11.5px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>PNG</span>
            </button>
            <button
              onClick={() => void handleCopyPNG()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] font-medium text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              title="Copy PNG directly to clipboard"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <Copy className="w-3.5 h-3.5 text-zinc-300 shrink-0" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              onClick={handleExportSVG}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] font-medium text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>SVG</span>
            </button>
            <button
              onClick={handleExportSTL}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] font-medium text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Box className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>STL</span>
            </button>
          </div>
        )}
      </main>

      {/* RIGHT SIDEBAR: Visual Styling Inspector */}
      {rightOpen && (
        <aside className="w-76 shrink-0 border-l studio-panel overflow-y-auto p-3.5 space-y-3.5">
          {/* Quick Visual Looks */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                <Wand2 className="w-3 h-3 text-emerald-400" />
                <span>Quick Looks</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={resetToDefaultLook}
                  title="Reset styling to default"
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Reset</span>
                </button>
                <button
                  onClick={() => setRightOpen(false)}
                  title="Collapse style panel"
                  className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
                >
                  <PanelRightClose className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {lookPresets.map((lp) => {
                const isActive = activeLook === lp.id;
                return (
                  <button
                    key={lp.id}
                    onClick={() => {
                      if (isActive) resetToDefaultLook();
                      else lp.apply();
                    }}
                    title={isActive ? 'Click again to reset to default look' : `Apply ${lp.label} look`}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                        : 'bg-white/[0.03] border-white/[0.08] text-zinc-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: lp.dot }} />
                    <span>{lp.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Render Style */}
          <div className="space-y-2 pt-3 border-t border-white/[0.07]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                <Layers className="w-3 h-3 text-emerald-400" />
                <span>Render Mode</span>
              </div>
              <button
                type="button"
                onClick={() => setMaskOcean((v) => !v)}
                title="Mask oceans, harbors, bays, and Great Lakes using OpenStreetMap coastlines"
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition-colors cursor-pointer ${
                  maskOcean
                    ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                    : 'bg-white/[0.03] border-white/[0.08] text-zinc-400'
                }`}
              >
                {maskOcean ? 'Water Masked' : 'Mask Water'}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1 bg-white/[0.03] p-1 rounded-xl border border-white/[0.07]">
              {[
                { id: 'hypsometric', label: 'Relief' },
                { id: 'ridgeline', label: 'Ridgeline' },
                { id: 'contours', label: 'Contours' },
              ].map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setStyle(s.id as TerrainStyle);
                    setActiveLook('');
                  }}
                  className={`py-1 rounded-lg text-[11.5px] font-medium border transition-all cursor-pointer ${
                    style === s.id
                      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35'
                      : 'text-zinc-400 border-transparent hover:text-zinc-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Color Palette Grid */}
          <div className="space-y-2 pt-3 border-t border-white/[0.07]">
            <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
              <span>Color Palette ({COLOR_PALETTES.length})</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
              {COLOR_PALETTES.map((pal) => {
                const active = paletteId === pal.id;
                return (
                  <button
                    key={pal.id}
                    onClick={() => {
                      setPaletteId(pal.id);
                      setActiveLook('');
                    }}
                    title={pal.description}
                    className={`text-left p-1.5 rounded-lg border transition-all cursor-pointer ${
                      active
                        ? 'bg-white/[0.08] border-emerald-500/60 ring-1 ring-emerald-500/20'
                        : 'bg-white/[0.02] border-white/[0.07] hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="text-[10.5px] font-medium text-zinc-200 truncate mb-1">
                      {pal.name}
                    </div>
                    <div
                      className="h-2 w-full rounded-full"
                      style={{ background: getPaletteCssGradient(pal) }}
                    />
                  </button>
                );
              })}
            </div>

            {style === 'hypsometric' && (
              <div className="pt-1.5">
                <div className="flex items-center justify-between text-[11.5px] mb-1">
                  <span className="text-zinc-400">Stepped Bands</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setSteppedBands(0)}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono cursor-pointer border ${
                        steppedBands === 0
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          : 'bg-white/[0.03] text-zinc-400 border-white/[0.08]'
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
                      className="w-12 px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-right font-mono text-[10.5px] text-zinc-100"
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
                  style={{
                    background: `linear-gradient(to right, #10b981 0%, #10b981 ${((steppedBands === 0 ? 0 : steppedBands - 1) / 15) * 100}%, rgba(255,255,255,0.10) ${((steppedBands === 0 ? 0 : steppedBands - 1) / 15) * 100}%, rgba(255,255,255,0.10) 100%)`,
                  }}
                  className="w-full studio-range"
                />
              </div>
            )}
          </div>

          {style === 'ridgeline' && (
            <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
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
            <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
              <SliderInput
                label="Contour Levels"
                value={contourLevels}
                min={6}
                max={28}
                onChange={setContourLevels}
              />
            </div>
          )}

          {/* Poster & Labels */}
          <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
            <button
              onClick={() => setOpenPoster((v) => !v)}
              className="w-full flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400 cursor-pointer"
            >
              <span className="flex items-center gap-1">
                {openPoster ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                Poster &amp; Atlas Finish
              </span>
              <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                {BG_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    onClick={() => setBgColor(sw.hex)}
                    title={sw.label}
                    className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                      bgColor === sw.hex ? 'border-emerald-400 scale-115 ring-2 ring-emerald-500/30' : 'border-white/25'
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
              <div className="space-y-2.5">
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="Map Title"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-emerald-500/50"
                  />
                  <input
                    type="text"
                    value={customSubtitle}
                    onChange={(e) => setCustomSubtitle(e.target.value)}
                    placeholder="Subtitle"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[11.5px] text-zinc-300 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>

                {/* Clean Pill Toggle Groups */}
                <div className="grid grid-cols-2 gap-1.5">
                  <ToggleChip label="Border" checked={showBorder} onChange={setShowBorder} />
                  <ToggleChip label="Cities" checked={showCities} onChange={setShowCities} icon={MapPin} />
                  <ToggleChip label="Highest Pt" checked={showHighestPoint} onChange={setShowHighestPoint} icon={Triangle} tone="amber" />
                  <ToggleChip label="Lowest Pt" checked={showLowestPoint} onChange={setShowLowestPoint} icon={Triangle} tone="sky" />
                  <ToggleChip label="Title" checked={showTitle} onChange={setShowTitle} icon={Type} />
                  <ToggleChip label="Subtitle" checked={showSubtitle} onChange={setShowSubtitle} icon={Type} />
                  <ToggleChip label="Colorbar" checked={showLegend} onChange={setShowLegend} icon={Palette} />
                  <ToggleChip label="Compass" checked={showCompassRose} onChange={setShowCompassRose} icon={Compass} tone="amber" />
                  <ToggleChip label="Lat/Lon Grid" checked={showGraticule} onChange={setShowGraticule} icon={Grid3X3} tone="amber" />
                  <ToggleChip
                    label="Double Frame"
                    checked={showDoubleFrame}
                    onChange={setShowDoubleFrame}
                    icon={Frame}
                    tone="amber"
                  />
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
                <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                  <form onSubmit={handleAddCity} className="flex gap-1.5">
                    <input
                      type="text"
                      value={cityQuery}
                      onChange={(e) => setCityQuery(e.target.value)}
                      placeholder="Add city or landmark..."
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
                    />
                    <button
                      type="submit"
                      disabled={addingCity}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] cursor-pointer disabled:opacity-50"
                      title="Add city label to map"
                    >
                      {addingCity ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    </button>
                  </form>
                  {cities.length > 0 && (
                    <div className="flex flex-wrap gap-1 max-h-18 overflow-y-auto">
                      {cities.map((c, i) => (
                        <span
                          key={`${c.name}-${i}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-[10.5px] text-zinc-300"
                        >
                          {c.name}
                          <button
                            type="button"
                            onClick={() => setCities((prev) => prev.filter((_, idx) => idx !== i))}
                            className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {showLegend && (
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="text-zinc-400">Colorbar</span>
                    <div className="flex gap-0.5 bg-white/[0.03] p-0.5 rounded-lg border border-white/[0.08]">
                      {[
                        { id: 'round', label: 'Round' },
                        { id: 'percentiles', label: '10/50/90% + Hist' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          onClick={() => setLegendStyle(opt.id as LegendStyle)}
                          className={`px-2 py-0.5 rounded-md text-[10.5px] cursor-pointer ${
                            legendStyle === opt.id ? 'bg-white/[0.10] text-emerald-300 font-medium' : 'text-zinc-400'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-zinc-400">Units</span>
                  <div className="flex gap-0.5 bg-white/[0.03] p-0.5 rounded-lg border border-white/[0.08]">
                    {(['ft', 'm'] as ElevationUnit[]).map((u) => (
                      <button
                        key={u}
                        onClick={() => setUnit(u)}
                        className={`px-2.5 py-0.5 rounded-md text-[10.5px] font-mono cursor-pointer ${
                          unit === u ? 'bg-white/[0.10] text-zinc-100' : 'text-zinc-400'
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

          {/* Lighting & Water */}
          {style === 'hypsometric' && (
            <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
              <button
                onClick={() => setOpenLighting((v) => !v)}
                className="w-full flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  {openLighting ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  <Sun className="w-3 h-3 text-amber-400" />
                  Lighting &amp; Water
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {hillshade ? `${sunAzimuth}°/${sunAltitude}°` : 'Flat'}
                </span>
              </button>

              {openLighting && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <ToggleChip label="Shaded Relief" checked={hillshade} onChange={setHillshade} icon={Sun} tone="amber" />
                    <button
                      onClick={() => {
                        setHillshade(true);
                        setSunAzimuth(315);
                        setSunAltitude(20);
                        setVertExag(1.5);
                      }}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-[10.5px] text-amber-300 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      Golden Hr
                    </button>
                  </div>

                  {hillshade && (
                    <div className="space-y-2">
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

                  <div className="pt-2 border-t border-white/[0.06] space-y-2">
                    <ToggleChip
                      label="Flood / Water Level"
                      checked={floodEnabled}
                      onChange={setFloodEnabled}
                      icon={Waves}
                      tone="sky"
                    />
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
      )}
    </div>
  );
}
