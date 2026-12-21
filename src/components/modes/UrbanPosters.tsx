import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  Search,
  Compass,
  MapPin,
  Zap,
  RefreshCw,
} from 'lucide-react';
import type { BBox } from '../../types';
import {
  bboxContains,
  clampToCitySlice,
  cropUrbanDataset,
  fetchUrbanDataset,
  type UrbanDataset,
} from '../../lib/overpassEngine';
import { searchPlaceNominatim } from '../../lib/boundaries';
import { SliderInput } from '../SliderInput';

interface CityPreset {
  name: string;
  country: string;
  lon: number;
  lat: number;
}

const CITY_PRESETS: CityPreset[] = [
  { name: 'Chicago', country: 'USA', lon: -87.6298, lat: 41.8781 },
  { name: 'Phoenix', country: 'USA', lon: -112.074, lat: 33.4484 },
  { name: 'Paris', country: 'France', lon: 2.3522, lat: 48.8566 },
  { name: 'Vienna', country: 'Austria', lon: 16.3738, lat: 48.2082 },
  { name: 'Barcelona', country: 'Spain', lon: 2.1734, lat: 41.3851 },
  { name: 'Tokyo', country: 'Japan', lon: 139.7671, lat: 35.6812 },
];

interface PosterTheme {
  id: string;
  name: string;
  bg: string;
  motorway: string;
  primary: string;
  secondary: string;
  residential: string;
  waterway: string;
  text: string;
  subtext: string;
}

const THEMES: PosterTheme[] = [
  {
    id: 'midnight_gold',
    name: 'Midnight Gold',
    bg: '#09111f',
    motorway: '#fbbf24',
    primary: '#f59e0b',
    secondary: '#94a3b8',
    residential: '#334155',
    waterway: '#38bdf8',
    text: '#f8fafc',
    subtext: '#94a3b8',
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    bg: '#0d2b52',
    motorway: '#ffffff',
    primary: '#e0f2fe',
    secondary: '#7dd3fc',
    residential: '#38bdf8',
    waterway: '#0284c7',
    text: '#ffffff',
    subtext: '#bae6fd',
  },
  {
    id: 'minimal_ink',
    name: 'Minimalist Ink',
    bg: '#f7f4ee',
    motorway: '#0f172a',
    primary: '#1e293b',
    secondary: '#475569',
    residential: '#94a3b8',
    waterway: '#0284c7',
    text: '#0f172a',
    subtext: '#64748b',
  },
  {
    id: 'emerald_dark',
    name: 'Obsidian Emerald',
    bg: '#060c14',
    motorway: '#34d399',
    primary: '#10b981',
    secondary: '#0f766e',
    residential: '#1e293b',
    waterway: '#38bdf8',
    text: '#ecfdf5',
    subtext: '#6ee7b7',
  },
];

type DistanceUnit = 'km' | 'mi';
const KM_PER_MILE = 1.60934;

interface UrbanPostersProps {
  onCacheUpdated: () => void;
}

function renderUrbanPoster(
  canvas: HTMLCanvasElement,
  dataset: UrbanDataset,
  theme: PosterTheme,
  cityName: string,
  subtitle: string,
  gridDimsLabel: string,
  showCompassOnPoster: boolean,
  size: number
) {
  const scale = size / 900;
  const footerH = Math.round(115 * scale);
  canvas.width = size;
  canvas.height = size + footerH;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const pad = Math.round(34 * scale);
  const mapSize = size - pad * 2;
  const [w, s, e, n] = dataset.bbox;
  const spanX = Math.max(1e-6, e - w);
  const spanY = Math.max(1e-6, n - s);

  const projX = (lon: number) => pad + ((lon - w) / spanX) * mapSize;
  const projY = (lat: number) => pad + ((n - lat) / spanY) * mapSize;

  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, mapSize, mapSize);
  ctx.clip();

  const order: Array<{ kind: UrbanDataset['ways'][number]['kind']; color: string; width: number }> = [
    { kind: 'waterway', color: theme.waterway, width: 3.5 * scale },
    { kind: 'residential', color: theme.residential, width: 0.9 * scale },
    { kind: 'secondary', color: theme.secondary, width: 1.5 * scale },
    { kind: 'primary', color: theme.primary, width: 2.3 * scale },
    { kind: 'motorway', color: theme.motorway, width: 3.2 * scale },
  ];

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const layer of order) {
    ctx.strokeStyle = layer.color;
    ctx.lineWidth = layer.width;
    ctx.beginPath();
    for (const way of dataset.ways) {
      if (way.kind !== layer.kind) continue;
      way.coords.forEach(([lon, lat], i) => {
        const x = projX(lon);
        const y = projY(lat);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
    }
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = theme.secondary;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.5 * scale;
  ctx.strokeRect(pad, pad, mapSize, mapSize);
  ctx.globalAlpha = 1;

  // Footer typography: ALWAYS show grid dimensions; show GRID ORDER only if rose is toggled ON
  ctx.fillStyle = theme.text;
  ctx.font = `700 ${Math.round(32 * scale)}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cityName.toUpperCase(), canvas.width / 2, size + Math.round(36 * scale));

  const footerMeta = showCompassOnPoster
    ? `${subtitle}  •  ${gridDimsLabel.toUpperCase()}  •  GRID ORDER: ${dataset.gridOrderScore}/100`
    : `${subtitle}  •  ${gridDimsLabel.toUpperCase()}`;

  ctx.fillStyle = theme.subtext;
  ctx.font = `500 ${Math.round(13 * scale)}px "JetBrains Mono", monospace`;
  ctx.fillText(footerMeta, canvas.width / 2, size + Math.round(72 * scale));

  if (showCompassOnPoster) {
    const cx = canvas.width - Math.round(78 * scale);
    const cy = size + Math.round(54 * scale);
    const maxR = Math.round(32 * scale);
    const maxBin = Math.max(1e-6, ...dataset.bearings);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = theme.subtext;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = scale;
    ctx.beginPath();
    ctx.arc(0, 0, maxR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = theme.motorway;
    dataset.bearings.forEach((val, idx) => {
      const a0 = ((idx * 10 - 95) * Math.PI) / 180;
      const a1 = ((idx * 10 - 85) * Math.PI) / 180;
      const r = (val / maxBin) * maxR;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, a0, a1);
      ctx.closePath();
      ctx.fill();
    });
    ctx.restore();
  }
}

export function UrbanPosters({ onCacheUpdated }: UrbanPostersProps) {
  const [cityName, setCityName] = useState('Chicago');
  const [activeCoords, setActiveCoords] = useState<{ lon: number; lat: number }>({
    lon: CITY_PRESETS[0].lon,
    lat: CITY_PRESETS[0].lat,
  });
  const [subtitle, setSubtitle] = useState('41.88° N, 87.63° W');
  const [distUnit, setDistUnit] = useState<DistanceUnit>('mi');
  const [sliceKm, setSliceKm] = useState(3 * KM_PER_MILE);
  const [majorRoadsOnly, setMajorRoadsOnly] = useState(false);
  const [themeId, setThemeId] = useState('midnight_gold');
  const [showCompassOnPoster, setShowCompassOnPoster] = useState(true);
  const [exportSize, setExportSize] = useState<number>(2400);

  const [dataset, setDataset] = useState<UrbanDataset | null>(null);
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  // Keep in-memory larger datasets per city+detail so shrinking a grid (15x15 -> 10x10) is INSTANT!
  const memoryPoolRef = useRef<Array<{ majorOnly: boolean; data: UrbanDataset }>>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const theme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];

  const sliceMiles = Math.max(1, Math.min(25, Math.round(sliceKm / KM_PER_MILE)));
  const displaySliceLabel =
    distUnit === 'mi'
      ? `${sliceMiles} mi × ${sliceMiles} mi`
      : `${Math.round(sliceKm)} km × ${Math.round(sliceKm)} km`;

  const loadCity = useCallback(
    async (name: string, lon: number, lat: number, km: number, majorOnly: boolean) => {
      abortRef.current?.abort();
      const targetBBox: BBox = clampToCitySlice([lon - 0.1, lat - 0.1, lon + 0.1, lat + 0.1], km);

      setCityName(name);
      setActiveCoords({ lon, lat });
      const ns = lat >= 0 ? 'N' : 'S';
      const ew = lon >= 0 ? 'E' : 'W';
      setSubtitle(`${Math.abs(lat).toFixed(2)}° ${ns}, ${Math.abs(lon).toFixed(2)}° ${ew}`);
      setError(null);

      // Instant local crop if we already have a superset grid in memory with compatible detail
      const superset = memoryPoolRef.current.find(
        (entry) =>
          (entry.majorOnly === majorOnly || (!entry.majorOnly && majorOnly)) &&
          bboxContains(entry.data.bbox, targetBBox)
      );
      if (superset) {
        const cropped = cropUrbanDataset(superset.data, targetBBox);
        setDataset(cropped);
        setFromCache(true);
        setLoading(false);
        return;
      }

      const ac = new AbortController();
      abortRef.current = ac;
      setLoading(true);

      try {
        const res = await fetchUrbanDataset(targetBBox, {
          signal: ac.signal,
          majorRoadsOnly: majorOnly,
        });
        memoryPoolRef.current.unshift({ majorOnly, data: res.dataset });
        if (memoryPoolRef.current.length > 6) memoryPoolRef.current.pop();
        setDataset(res.dataset);
        setFromCache(res.fromCache);
        onCacheUpdated();
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError(
            err instanceof Error
              ? err.message
              : 'Overpass query failed — retry or enable "Major roads only"'
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [onCacheUpdated]
  );

  useEffect(() => {
    const init = CITY_PRESETS[0];
    void loadCity(init.name, init.lon, init.lat, sliceKm, majorRoadsOnly);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dataset || !canvasRef.current) return;
    // Apply instant client-side filtering when hiding residential streets
    const viewDataset = majorRoadsOnly
      ? { ...dataset, ways: dataset.ways.filter((w) => w.kind !== 'residential') }
      : dataset;
    renderUrbanPoster(
      canvasRef.current,
      viewDataset,
      theme,
      cityName,
      subtitle,
      displaySliceLabel,
      showCompassOnPoster,
      900
    );
  }, [dataset, majorRoadsOnly, theme, cityName, subtitle, displaySliceLabel, showCompassOnPoster]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await searchPlaceNominatim(query.trim());
      if (res.length > 0) {
        const top = res[0];
        const lon = top.center ? top.center[0] : (top.bbox[0] + top.bbox[2]) / 2;
        const lat = top.center ? top.center[1] : (top.bbox[1] + top.bbox[3]) / 2;
        await loadCity(top.name, lon, lat, sliceKm, majorRoadsOnly);
      } else {
        setError('City not found');
        setLoading(false);
      }
    } catch {
      setError('Search failed');
      setLoading(false);
    }
  };

  const handleExportPNG = () => {
    if (!dataset) return;
    const viewDataset = majorRoadsOnly
      ? { ...dataset, ways: dataset.ways.filter((w) => w.kind !== 'residential') }
      : dataset;
    const off = document.createElement('canvas');
    renderUrbanPoster(
      off,
      viewDataset,
      theme,
      cityName,
      subtitle,
      displaySliceLabel,
      showCompassOnPoster,
      exportSize
    );
    const link = document.createElement('a');
    link.download = `mapinasnap_${cityName.toLowerCase().replace(/\s+/g, '_')}_streets_${exportSize}px.png`;
    link.href = off.toDataURL('image/png');
    link.click();
  };

  const maxBin = dataset ? Math.max(1e-6, ...dataset.bearings) : 1;

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* LEFT SIDEBAR: Compact Single-Screen */}
      <aside className="w-72 shrink-0 border-r border-slate-800/90 bg-slate-900/60 overflow-y-auto p-3 space-y-3">
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Search Any City
          </div>
          <form onSubmit={handleSearch} className="flex gap-1">
            <div className="relative flex-1">
              <Search className="w-3 h-3 text-slate-500 absolute left-2 top-2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="San Francisco, Kyoto, Rome..."
                className="w-full pl-7 pr-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              Go
            </button>
          </form>

          <div className="grid grid-cols-3 gap-1">
            {CITY_PRESETS.map((c) => (
              <button
                key={c.name}
                onClick={() => void loadCity(c.name, c.lon, c.lat, sliceKm, majorRoadsOnly)}
                className={`flex items-center gap-1 px-1.5 py-1 rounded-md border text-[10px] transition-colors cursor-pointer ${
                  cityName === c.name
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <MapPin className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">{c.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Grid Size with km / mi Switch + Numeric Input */}
        <div className="space-y-2 pt-2.5 border-t border-slate-800/80">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Grid Extent
            </span>
            <div className="flex gap-0.5 bg-slate-950 p-0.5 rounded border border-slate-800 text-[10px]">
              {(['mi', 'km'] as DistanceUnit[]).map((u) => (
                <button
                  key={u}
                  onClick={() => setDistUnit(u)}
                  className={`px-2 py-0.5 rounded font-mono cursor-pointer ${
                    distUnit === u ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          {distUnit === 'mi' ? (
            <SliderInput
              label="Square Size"
              value={sliceMiles}
              min={1}
              max={25}
              suffix="mi"
              onChange={(mi) => {
                const km = mi * KM_PER_MILE;
                setSliceKm(km);
                if (mi >= 5) setMajorRoadsOnly(true);
              }}
            />
          ) : (
            <SliderInput
              label="Square Size"
              value={Math.round(sliceKm)}
              min={2}
              max={40}
              suffix="km"
              onChange={(km) => {
                setSliceKm(km);
                if (km >= 8) setMajorRoadsOnly(true);
              }}
            />
          )}

          <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={majorRoadsOnly}
              onChange={(e) => {
                const next = e.target.checked;
                setMajorRoadsOnly(next);
                if (!next && dataset && !dataset.ways.some((w) => w.kind === 'residential')) {
                  void loadCity(cityName, activeCoords.lon, activeCoords.lat, sliceKm, false);
                }
              }}
              className="accent-emerald-500"
            />
            Major roads &amp; rivers only (hide local streets)
          </label>

          <button
            onClick={() =>
              void loadCity(cityName, activeCoords.lon, activeCoords.lat, sliceKm, majorRoadsOnly)
            }
            disabled={loading}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-[11px] font-semibold text-white cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Apply Grid ({displaySliceLabel})
          </button>
        </div>

        {/* Poster Themes + Compact Legend */}
        <div className="space-y-2 pt-2.5 border-t border-slate-800/80">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Theme &amp; Legend
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => setThemeId(t.id)}
                className={`p-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                  themeId === t.id
                    ? 'border-emerald-400 ring-1 ring-emerald-400/40'
                    : 'border-slate-800 hover:border-slate-700'
                }`}
                style={{ backgroundColor: t.bg }}
              >
                <div className="text-[11px] font-semibold" style={{ color: t.text }}>
                  {t.name}
                </div>
                <div className="flex gap-1 mt-1">
                  <span className="w-3 h-1 rounded-full" style={{ backgroundColor: t.motorway }} />
                  <span className="w-3 h-1 rounded-full" style={{ backgroundColor: t.primary }} />
                  <span className="w-3 h-1 rounded-full" style={{ backgroundColor: t.waterway }} />
                </div>
              </button>
            ))}
          </div>

          <div className="p-2 rounded-md bg-slate-950 border border-slate-800 grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
            {[
              { label: 'Highways', color: theme.motorway },
              { label: 'Primary', color: theme.primary },
              { label: 'Secondary', color: theme.secondary },
              { label: 'Local', color: theme.residential },
              { label: 'Waterways', color: theme.waterway },
            ].map((row) => (
              <div key={row.label} className="flex items-center gap-1.5 text-slate-300">
                <span className="w-3.5 h-1 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                <span>{row.label}</span>
              </div>
            ))}
          </div>

          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showCompassOnPoster}
              onChange={(e) => setShowCompassOnPoster(e.target.checked)}
              className="accent-emerald-500"
            />
            Show Orientation Rose &amp; Grid Order
          </label>
        </div>

        {/* Compact Street Orientation Compass Card */}
        {dataset && showCompassOnPoster && (
          <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <Compass className="w-3 h-3 text-amber-400" />
                <span>Orientation Rose</span>
              </div>
              <span className="text-[10px] font-mono text-emerald-300">
                Order: {dataset.gridOrderScore}/100
              </span>
            </div>

            <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 flex items-center gap-2.5">
              <svg viewBox="-100 -100 200 200" className="w-20 h-20 shrink-0">
                <circle r="85" fill="none" stroke="#1e293b" strokeWidth="1" />
                <line x1="-85" y1="0" x2="85" y2="0" stroke="#1e293b" strokeWidth="1" />
                <line x1="0" y1="-85" x2="0" y2="85" stroke="#1e293b" strokeWidth="1" />
                {dataset.bearings.map((val, idx) => {
                  const r = (val / maxBin) * 82;
                  const a0 = ((idx * 10 - 95) * Math.PI) / 180;
                  const a1 = ((idx * 10 - 85) * Math.PI) / 180;
                  const x0 = Math.cos(a0) * r;
                  const y0 = Math.sin(a0) * r;
                  const x1 = Math.cos(a1) * r;
                  const y1 = Math.sin(a1) * r;
                  return (
                    <path
                      key={idx}
                      d={`M 0 0 L ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`}
                      fill="#fbbf24"
                      fillOpacity={0.85}
                      stroke="#09111f"
                      strokeWidth="0.6"
                    />
                  );
                })}
              </svg>
              <div className="text-[10px] text-slate-400 space-y-1">
                <div className="font-mono text-slate-300 flex items-center gap-1.5">
                  <span>{dataset.ways.length.toLocaleString()} ways</span>
                  {fromCache && (
                    <span className="flex items-center gap-0.5 text-sky-300">
                      <Zap className="w-2.5 h-2.5" /> Instant
                    </span>
                  )}
                </div>
                <p className="text-[9.5px] leading-snug text-slate-500">
                  70+ = strict grid (Chicago); &lt;35 = organic (Paris).
                </p>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* MAIN POSTER VIEWPORT */}
      <main className="flex-1 relative studio-canvas-bg flex flex-col items-center justify-center p-4 overflow-hidden">
        {loading && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-slate-900/95 border border-slate-700 text-xs text-slate-200 shadow-xl">
            <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
            Fetching OpenStreetMap geometry for {cityName} ({displaySliceLabel})...
          </div>
        )}

        {error && (
          <div className="mb-3 px-3.5 py-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 max-w-md text-center">
            {error}
          </div>
        )}

        {dataset && (
          <div className="pb-10 flex items-center justify-center">
            <canvas
              ref={canvasRef}
              className="max-w-full max-h-[calc(100vh-120px)] w-auto h-auto rounded-xl shadow-2xl border border-slate-800"
            />
          </div>
        )}

        {dataset && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900/95 backdrop-blur border border-slate-700/80 shadow-xl">
            <select
              value={exportSize}
              onChange={(e) => setExportSize(Number(e.target.value))}
              className="px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] text-slate-200 font-mono"
            >
              <option value={1200}>1200px (Web)</option>
              <option value={2400}>2400px (Print HD)</option>
              <option value={3600}>3600px (Ultra 4K)</option>
            </select>
            <button
              onClick={handleExportPNG}
              className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export PNG
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
