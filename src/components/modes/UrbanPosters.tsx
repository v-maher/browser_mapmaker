import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  Search,
  Compass,
  MapPin,
  Zap,
  RefreshCw,
  Copy,
  Check,
  Shuffle,
  LayoutGrid,
  Plus,
  X,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import type { BBox, SelectedArea } from '../../types';
import {
  bboxContains,
  clampToCitySlice,
  cropUrbanDataset,
  fetchUrbanDataset,
  type UrbanDataset,
} from '../../lib/overpassEngine';
import { searchPlaceNominatim } from '../../lib/boundaries';
import { SliderInput } from '../SliderInput';
import { CanvasStage } from '../CanvasStage';
import { ToggleChip } from '../ToggleChip';
import { useToast } from '../Toast';

interface CityItem {
  id: string;
  name: string;
  lon: number;
  lat: number;
  subtitle: string;
}

interface LoadedCityEntry {
  dataset: UrbanDataset;
  majorOnly: boolean;
  fromCache: boolean;
}

const CITY_PRESETS: Array<{ name: string; lon: number; lat: number }> = [
  { name: 'Chicago', lon: -87.6298, lat: 41.8781 },
  { name: 'Phoenix', lon: -112.074, lat: 33.4484 },
  { name: 'Paris', lon: 2.3522, lat: 48.8566 },
  { name: 'Vienna', lon: 16.3738, lat: 48.2082 },
  { name: 'Barcelona', lon: 2.1734, lat: 41.3851 },
  { name: 'Tokyo', lon: 139.7671, lat: 35.6812 },
];

const COLLAGE_PACKS: Array<{
  id: string;
  label: string;
  cities: Array<{ name: string; lon: number; lat: number }>;
}> = [
  {
    id: 'duel',
    label: '2: Grid vs Organic',
    cities: [
      { name: 'Phoenix', lon: -112.074, lat: 33.4484 },
      { name: 'Paris', lon: 2.3522, lat: 48.8566 },
    ],
  },
  {
    id: 'six',
    label: '6: World Icons',
    cities: [
      { name: 'Chicago', lon: -87.6298, lat: 41.8781 },
      { name: 'Paris', lon: 2.3522, lat: 48.8566 },
      { name: 'Tokyo', lon: 139.7671, lat: 35.6812 },
      { name: 'Barcelona', lon: 2.1734, lat: 41.3851 },
      { name: 'Vienna', lon: 16.3738, lat: 48.2082 },
      { name: 'Venice', lon: 12.3155, lat: 45.4408 },
    ],
  },
  {
    id: 'ten',
    label: '10: Global Grid',
    cities: [
      { name: 'Chicago', lon: -87.6298, lat: 41.8781 },
      { name: 'Phoenix', lon: -112.074, lat: 33.4484 },
      { name: 'Manhattan', lon: -73.9851, lat: 40.758 },
      { name: 'San Francisco', lon: -122.4194, lat: 37.7749 },
      { name: 'Barcelona', lon: 2.1734, lat: 41.3851 },
      { name: 'Paris', lon: 2.3522, lat: 48.8566 },
      { name: 'Rome', lon: 12.4964, lat: 41.9028 },
      { name: 'Amsterdam', lon: 4.9041, lat: 52.3676 },
      { name: 'Kyoto', lon: 135.7681, lat: 35.0116 },
      { name: 'Tokyo', lon: 139.7671, lat: 35.6812 },
    ],
  },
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
  {
    id: 'terracotta_cream',
    name: 'Terracotta',
    bg: '#f5efe6',
    motorway: '#a84a32',
    primary: '#c46c4e',
    secondary: '#9c8574',
    residential: '#c7b8a9',
    waterway: '#4c808a',
    text: '#2d221c',
    subtext: '#7a6558',
  },
  {
    id: 'nordic_slate',
    name: 'Nordic Slate',
    bg: '#161d26',
    motorway: '#e2e8f0',
    primary: '#93c5fd',
    secondary: '#64748b',
    residential: '#334155',
    waterway: '#38bdf8',
    text: '#f1f5f9',
    subtext: '#94a3b8',
  },
  {
    id: 'sakura_night',
    name: 'Sakura Night',
    bg: '#17131d',
    motorway: '#f4a5b5',
    primary: '#d47c93',
    secondary: '#7d6b8a',
    residential: '#3d3347',
    waterway: '#6ca0b8',
    text: '#faf0f2',
    subtext: '#b89fb0',
  },
  {
    id: 'vintage_atlas',
    name: 'Vintage Atlas',
    bg: '#ede5d2',
    motorway: '#4a3728',
    primary: '#6e523c',
    secondary: '#967c63',
    residential: '#bfa991',
    waterway: '#5d8285',
    text: '#2e2117',
    subtext: '#6e5846',
  },
  {
    id: 'monochrome_noir',
    name: 'Gallery Noir',
    bg: '#08080a',
    motorway: '#ffffff',
    primary: '#d4d4d8',
    secondary: '#71717a',
    residential: '#3f3f46',
    waterway: '#52525b',
    text: '#ffffff',
    subtext: '#a1a1aa',
  },
  {
    id: 'sunset_copper',
    name: 'Sunset Copper',
    bg: '#121016',
    motorway: '#e08e5a',
    primary: '#c46f45',
    secondary: '#7d5f58',
    residential: '#3a2f33',
    waterway: '#3b8c94',
    text: '#f7ece4',
    subtext: '#b39588',
  },
];

type DistanceUnit = 'km' | 'mi';
const KM_PER_MILE = 1.60934;
const MAX_COLLAGE_CITIES = 10;

function formatCoordSubtitle(lon: number, lat: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}° ${ns}, ${Math.abs(lon).toFixed(2)}° ${ew}`;
}

function makeCityItem(name: string, lon: number, lat: number, idx = 0): CityItem {
  return {
    id: `${name.toLowerCase().replace(/\s+/g, '-')}-${lon.toFixed(2)}-${lat.toFixed(2)}-${idx}`,
    name,
    lon,
    lat,
    subtitle: formatCoordSubtitle(lon, lat),
  };
}

function renderUrbanPoster(
  canvas: HTMLCanvasElement,
  dataset: UrbanDataset,
  theme: PosterTheme,
  cityName: string,
  subtitle: string,
  gridDimsLabel: string,
  showCompassOnPoster: boolean,
  showCenterPin: boolean,
  size: number,
  compactMeta = false
) {
  const scale = size / 900;
  const footerH = Math.round((compactMeta ? 96 : 115) * scale);
  canvas.width = size;
  canvas.height = size + footerH;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const pad = Math.round((compactMeta ? 22 : 34) * scale);
  const mapSize = size - pad * 2;
  const [w, s, e, n] = dataset.bbox;
  const spanX = Math.max(1e-6, e - w);
  const spanY = Math.max(1e-6, n - s);

  const projX = (lon: number) => pad + ((lon - w) / spanX) * mapSize;
  const projY = (lat: number) => pad + ((n - lat) / spanY) * mapSize;

  const widthKm = Math.abs(n - s) * 111.32;
  const localBoost = widthKm <= 2.5 ? 1.55 : 1.0;

  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, mapSize, mapSize);
  ctx.clip();

  const order: Array<{ kind: UrbanDataset['ways'][number]['kind']; color: string; width: number }> = [
    { kind: 'waterway', color: theme.waterway, width: 3.5 * scale },
    { kind: 'residential', color: theme.residential, width: 0.9 * localBoost * scale },
    { kind: 'secondary', color: theme.secondary, width: 1.5 * localBoost * scale },
    { kind: 'primary', color: theme.primary, width: 2.3 * localBoost * scale },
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

  if (showCenterPin) {
    const cx = pad + mapSize / 2;
    const cy = pad + mapSize / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 12 * scale, 0, Math.PI * 2);
    ctx.fillStyle = theme.motorway;
    ctx.globalAlpha = 0.25;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.arc(cx, cy, 5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = theme.motorway;
    ctx.fill();
    ctx.strokeStyle = theme.bg;
    ctx.lineWidth = 2 * scale;
    ctx.stroke();
  }

  ctx.restore();

  ctx.strokeStyle = theme.secondary;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.5 * scale;
  ctx.strokeRect(pad, pad, mapSize, mapSize);
  ctx.globalAlpha = 1;

  ctx.fillStyle = theme.text;
  ctx.font = `700 ${Math.round((compactMeta ? 34 : 32) * scale)}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cityName.toUpperCase(), canvas.width / 2, size + Math.round(30 * scale));

  const footerMeta = compactMeta
    ? showCompassOnPoster
      ? `ORDER: ${dataset.gridOrderScore}/100  •  ${subtitle}`
      : subtitle
    : showCompassOnPoster
      ? `${subtitle}  •  ${gridDimsLabel.toUpperCase()}  •  GRID ORDER: ${dataset.gridOrderScore}/100`
      : `${subtitle}  •  ${gridDimsLabel.toUpperCase()}`;

  ctx.fillStyle = theme.subtext;
  ctx.font = `500 ${Math.round((compactMeta ? 15 : 13) * scale)}px "JetBrains Mono", monospace`;
  ctx.fillText(footerMeta, canvas.width / 2, size + Math.round(64 * scale));

  if (showCompassOnPoster) {
    const cx = canvas.width - Math.round((compactMeta ? 64 : 78) * scale);
    const cy = size + Math.round(48 * scale);
    const maxR = Math.round((compactMeta ? 28 : 32) * scale);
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

function renderCollagePoster(
  canvas: HTMLCanvasElement,
  panels: Array<{ item: CityItem; dataset: UrbanDataset }>,
  colsOverride: number, // 0 = auto
  theme: PosterTheme,
  gridDimsLabel: string,
  showCompass: boolean,
  showCenterPin: boolean,
  panelSize: number,
  showTitle: boolean,
  showSubtitle: boolean,
  customTitle: string
) {
  if (panels.length === 0) return;
  const cols =
    colsOverride > 0
      ? Math.min(colsOverride, panels.length)
      : panels.length <= 2
        ? panels.length
        : panels.length <= 4
          ? 2
          : panels.length <= 6
            ? 3
            : panels.length <= 8
              ? 4
              : 5;
  const rows = Math.ceil(panels.length / cols);

  const scale = panelSize / 900;
  const panelH = panelSize + Math.round(96 * scale);
  const gap = Math.round(panelSize * 0.03);
  const outerPad = Math.round(panelSize * 0.05);
  const trimmedTitle = customTitle.trim();
  const hasTitle = showTitle && trimmedTitle.length > 0;
  const hasSubtitle = showSubtitle;
  const headerH =
    hasTitle && hasSubtitle
      ? Math.round(panelSize * 0.14)
      : hasTitle
        ? Math.round(panelSize * 0.105)
        : hasSubtitle
          ? Math.round(panelSize * 0.08)
          : outerPad;

  canvas.width = outerPad * 2 + cols * panelSize + (cols - 1) * gap;
  canvas.height = headerH + outerPad + rows * panelH + (rows - 1) * gap;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Unified Collage Header (independent custom title + optional scale note)
  if (hasTitle || hasSubtitle) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (hasTitle && hasSubtitle) {
      ctx.fillStyle = theme.text;
      ctx.font = `700 ${Math.round(panelSize * 0.055)}px Inter, sans-serif`;
      ctx.fillText(trimmedTitle, canvas.width / 2, headerH * 0.42);

      ctx.fillStyle = theme.subtext;
      ctx.font = `500 ${Math.round(panelSize * 0.025)}px "JetBrains Mono", monospace`;
      ctx.fillText(
        `EQUAL-SCALE COMPARISON  •  EACH PANEL: ${gridDimsLabel.toUpperCase()}`,
        canvas.width / 2,
        headerH * 0.78
      );
    } else if (hasTitle) {
      ctx.fillStyle = theme.text;
      ctx.font = `700 ${Math.round(panelSize * 0.055)}px Inter, sans-serif`;
      ctx.fillText(trimmedTitle, canvas.width / 2, headerH * 0.55);
    } else {
      ctx.fillStyle = theme.subtext;
      ctx.font = `500 ${Math.round(panelSize * 0.025)}px "JetBrains Mono", monospace`;
      ctx.fillText(
        `EQUAL-SCALE COMPARISON  •  EACH PANEL: ${gridDimsLabel.toUpperCase()}`,
        canvas.width / 2,
        headerH * 0.55
      );
    }
  }

  const temp = document.createElement('canvas');
  panels.forEach((p, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = outerPad + col * (panelSize + gap);
    const y = headerH + row * (panelH + gap);
    renderUrbanPoster(
      temp,
      p.dataset,
      theme,
      p.item.name,
      p.item.subtitle,
      gridDimsLabel,
      showCompass,
      showCenterPin,
      panelSize,
      true
    );
    ctx.drawImage(temp, x, y);
  });
}

interface UrbanPostersProps {
  onCacheUpdated: () => void;
}

export function UrbanPosters({ onCacheUpdated }: UrbanPostersProps) {
  const { showToast } = useToast();
  const [leftOpen, setLeftOpen] = useState(true);
  const [collageMode, setCollageMode] = useState(false);
  const [collageCols, setCollageCols] = useState(0); // 0 = auto, 2..5
  const [showCollageTitle, setShowCollageTitle] = useState(true);
  const [showCollageSubtitle, setShowCollageSubtitle] = useState(true);
  const [collageTitle, setCollageTitle] = useState('URBAN STREET NETWORKS');
  const [cities, setCities] = useState<CityItem[]>(() => [
    makeCityItem(CITY_PRESETS[0].name, CITY_PRESETS[0].lon, CITY_PRESETS[0].lat, 0),
  ]);
  const [loadedMap, setLoadedMap] = useState<Record<string, LoadedCityEntry>>({});

  const [distUnit, setDistUnit] = useState<DistanceUnit>('mi');
  const [sliceKm, setSliceKm] = useState(3 * KM_PER_MILE);
  const [majorRoadsOnly, setMajorRoadsOnly] = useState(false);
  const [themeId, setThemeId] = useState('midnight_gold');
  const [showCompassOnPoster, setShowCompassOnPoster] = useState(true);
  const [showCenterPin, setShowCenterPin] = useState(false);
  const [exportSize, setExportSize] = useState<number>(2400);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<SelectedArea[]>([]);
  const [copied, setCopied] = useState(false);

  const memoryPoolRef = useRef<Array<{ majorOnly: boolean; data: UrbanDataset }>>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const theme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];
  const sliceMiles = Math.max(0.25, Math.min(25, Number((sliceKm / KM_PER_MILE).toFixed(2))));
  const sliceKmRounded = Math.max(0.4, Math.min(40, Number(sliceKm.toFixed(1))));
  const displaySliceLabel =
    distUnit === 'mi'
      ? `${sliceMiles} mi × ${sliceMiles} mi`
      : `${sliceKmRounded} km × ${sliceKmRounded} km`;

  const fetchCityData = useCallback(
    async (item: CityItem, km: number, majorOnly: boolean): Promise<LoadedCityEntry> => {
      const targetBBox: BBox = clampToCitySlice(
        [item.lon - 0.1, item.lat - 0.1, item.lon + 0.1, item.lat + 0.1],
        km
      );

      // Instant local crop ONLY if superset has at least the requested street detail!
      // (If majorOnly === false, require a superset that was ALSO fetched with majorOnly === false)
      const superset = memoryPoolRef.current.find(
        (entry) =>
          (majorOnly ? true : !entry.majorOnly) &&
          bboxContains(entry.data.bbox, targetBBox)
      );
      if (superset) {
        return {
          dataset: cropUrbanDataset(superset.data, targetBBox),
          majorOnly: superset.majorOnly,
          fromCache: true,
        };
      }

      const res = await fetchUrbanDataset(targetBBox, { majorRoadsOnly: majorOnly });
      memoryPoolRef.current.unshift({ majorOnly, data: res.dataset });
      if (memoryPoolRef.current.length > 24) memoryPoolRef.current.pop();
      return {
        dataset: res.dataset,
        majorOnly,
        fromCache: res.fromCache,
      };
    },
    []
  );

  const loadCities = useCallback(
    async (list: CityItem[], km: number, majorOnly: boolean) => {
      if (list.length === 0) return;
      setLoading(true);
      setError(null);
      try {
        const entries = await Promise.all(
          list.map(async (item) => [item.id, await fetchCityData(item, km, majorOnly)] as const)
        );
        setLoadedMap((prev) => {
          const next = { ...prev };
          for (const [id, entry] of entries) next[id] = entry;
          return next;
        });
        onCacheUpdated();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load vector street tiles');
      } finally {
        setLoading(false);
      }
    },
    [fetchCityData, onCacheUpdated]
  );

  // Initial Chicago load
  useEffect(() => {
    void loadCities(cities, sliceKm, majorRoadsOnly);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Render single or collage canvas whenever data or styling changes
  useEffect(() => {
    if (!canvasRef.current) return;
    const activeList = collageMode ? cities : cities.slice(0, 1);
    const filterWays = (d: UrbanDataset) =>
      majorRoadsOnly ? { ...d, ways: d.ways.filter((w) => w.kind !== 'residential') } : d;

    const readyPanels = activeList
      .map((item) => {
        const entry = loadedMap[item.id];
        return entry ? { item, dataset: filterWays(entry.dataset) } : null;
      })
      .filter((x): x is { item: CityItem; dataset: UrbanDataset } => x !== null);

    if (readyPanels.length === 0) return;

    if (collageMode && readyPanels.length > 1) {
      renderCollagePoster(
        canvasRef.current,
        readyPanels,
        collageCols,
        theme,
        displaySliceLabel,
        showCompassOnPoster,
        showCenterPin,
        520,
        showCollageTitle,
        showCollageSubtitle,
        collageTitle
      );
    } else {
      const p = readyPanels[0];
      renderUrbanPoster(
        canvasRef.current,
        p.dataset,
        theme,
        p.item.name,
        p.item.subtitle,
        displaySliceLabel,
        showCompassOnPoster,
        showCenterPin,
        900
      );
    }
  }, [
    cities,
    loadedMap,
    collageMode,
    collageCols,
    showCollageTitle,
    showCollageSubtitle,
    collageTitle,
    majorRoadsOnly,
    theme,
    displaySliceLabel,
    showCompassOnPoster,
    showCenterPin,
  ]);

  const handleToggleMajorRoads = (nextMajor: boolean) => {
    setMajorRoadsOnly(nextMajor);
    // When turning Major roads only OFF, sync EVERY active city that was fetched without local streets!
    if (!nextMajor) {
      const activeList = collageMode ? cities : cities.slice(0, 1);
      const needsStreetFetch = activeList.filter((c) => {
        const entry = loadedMap[c.id];
        return !entry || entry.majorOnly || !entry.dataset.ways.some((w) => w.kind === 'residential');
      });
      if (needsStreetFetch.length > 0) {
        void loadCities(needsStreetFetch, sliceKm, false);
      }
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await searchPlaceNominatim(query.trim());
      if (res.length === 0) {
        setError('Address or city not found');
        setSearchMatches([]);
        setLoading(false);
      } else if (res.length === 1) {
        await pickSearchMatch(res[0]);
      } else {
        setSearchMatches(res);
        setLoading(false);
      }
    } catch {
      setError('Search failed');
      setLoading(false);
    }
  };

  const pickSearchMatch = async (match: SelectedArea) => {
    setSearchMatches([]);
    setQuery('');
    const lon = match.center ? match.center[0] : (match.bbox[0] + match.bbox[2]) / 2;
    const lat = match.center ? match.center[1] : (match.bbox[1] + match.bbox[3]) / 2;
    const item = makeCityItem(match.name, lon, lat, Date.now());

    if (collageMode) {
      if (cities.length >= MAX_COLLAGE_CITIES) {
        setError(`Maximum ${MAX_COLLAGE_CITIES} cities in a collage`);
        return;
      }
      const nextList = [...cities, item];
      setCities(nextList);
      await loadCities([item], sliceKm, majorRoadsOnly);
    } else {
      const isAddressOrPoint = !match.geometry;
      const nextKm = isAddressOrPoint ? 0.75 * KM_PER_MILE : sliceKm;
      const nextMajor = isAddressOrPoint ? false : majorRoadsOnly;
      if (isAddressOrPoint) {
        setSliceKm(nextKm);
        setMajorRoadsOnly(false);
        setShowCenterPin(true);
      }
      setCities([item]);
      await loadCities([item], nextKm, nextMajor);
    }
  };

  const handleLoadPack = (pack: (typeof COLLAGE_PACKS)[number]) => {
    const nextList = pack.cities.map((c, idx) => makeCityItem(c.name, c.lon, c.lat, idx));
    setCollageMode(true);
    setShowCenterPin(false);
    setCities(nextList);
    void loadCities(nextList, sliceKm, majorRoadsOnly);
  };

  const renderExportCanvas = () => {
    const activeList = collageMode ? cities : cities.slice(0, 1);
    const filterWays = (d: UrbanDataset) =>
      majorRoadsOnly ? { ...d, ways: d.ways.filter((w) => w.kind !== 'residential') } : d;
    const readyPanels = activeList
      .map((item) => {
        const entry = loadedMap[item.id];
        return entry ? { item, dataset: filterWays(entry.dataset) } : null;
      })
      .filter((x): x is { item: CityItem; dataset: UrbanDataset } => x !== null);
    if (readyPanels.length === 0) return null;

    const off = document.createElement('canvas');
    if (collageMode && readyPanels.length > 1) {
      const panelPx = Math.max(600, Math.round(exportSize / Math.min(3, readyPanels.length)));
      renderCollagePoster(
        off,
        readyPanels,
        collageCols,
        theme,
        displaySliceLabel,
        showCompassOnPoster,
        showCenterPin,
        panelPx,
        showCollageTitle,
        showCollageSubtitle,
        collageTitle
      );
    } else {
      const p = readyPanels[0];
      renderUrbanPoster(
        off,
        p.dataset,
        theme,
        p.item.name,
        p.item.subtitle,
        displaySliceLabel,
        showCompassOnPoster,
        showCenterPin,
        exportSize
      );
    }
    return off;
  };

  const handleExportPNG = () => {
    const off = renderExportCanvas();
    if (!off) return;
    const link = document.createElement('a');
    const slug = collageMode
      ? `collage_${cities.length}_cities`
      : cities[0]?.name ?? 'city';
    link.download = `mapinasnap_${slug.toLowerCase().replace(/\s+/g, '_')}_streets.png`;
    link.href = off.toDataURL('image/png');
    link.click();
    showToast(`Exported ${exportSize}px PNG`);
  };

  const handleCopyPNG = async () => {
    const off = renderExportCanvas();
    if (!off) return;
    try {
      const blob = await new Promise<Blob | null>((res) => off.toBlob(res, 'image/png'));
      if (blob && navigator.clipboard && 'ClipboardItem' in window) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopied(true);
        showToast('Copied poster to clipboard');
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      showToast('Clipboard copy failed', 'warn');
    }
  };

  const primaryCity = cities[0];
  const primaryEntry = primaryCity ? loadedMap[primaryCity.id] : undefined;
  const maxBin = primaryEntry ? Math.max(1e-6, ...primaryEntry.dataset.bearings) : 1;

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden relative">
      {/* LEFT SIDEBAR: Compact Single-Screen */}
      {leftOpen && (
      <aside className="w-74 shrink-0 border-r studio-panel overflow-y-auto p-3.5 space-y-3">
        <div className="space-y-2">
          {/* Single vs Collage (2-10 Cities) Switch */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="grid grid-cols-2 gap-0.5 bg-white/[0.03] p-0.5 rounded-xl border border-white/[0.07] text-[10.5px] flex-1">
              <button
                onClick={() => setCollageMode(false)}
                className={`py-1 rounded-lg font-medium cursor-pointer transition-colors ${
                  !collageMode ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/35' : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
              >
                Single Poster
              </button>
              <button
                onClick={() => {
                  setCollageMode(true);
                  if (cities.length < 2) {
                    handleLoadPack(COLLAGE_PACKS[0]);
                  }
                }}
                className={`flex items-center justify-center gap-1 py-1 rounded-lg font-medium cursor-pointer transition-colors ${
                  collageMode ? 'bg-amber-500/15 text-amber-200 border border-amber-500/35' : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
              >
                <LayoutGrid className="w-3 h-3" />
                Collage (2–10)
              </button>
            </div>
            <button
              onClick={() => {
                if (collageMode) {
                  const pack = COLLAGE_PACKS[Math.floor(Math.random() * COLLAGE_PACKS.length)];
                  handleLoadPack(pack);
                } else {
                  const pool = COLLAGE_PACKS[2].cities;
                  const pick = pool[Math.floor(Math.random() * pool.length)];
                  const item = makeCityItem(pick.name, pick.lon, pick.lat, Date.now());
                  setShowCenterPin(false);
                  setCities([item]);
                  void loadCities([item], sliceKm, majorRoadsOnly);
                }
              }}
              title="Random city or collage pack"
              className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer"
            >
              <Shuffle className="w-3 h-3" />
            </button>
            <button
              onClick={() => setLeftOpen(false)}
              title="Collapse sidebar"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {collageMode
              ? `Add Cities (${cities.length}/${MAX_COLLAGE_CITIES})`
              : 'Search City or Street Address'}
          </div>
          <form onSubmit={handleSearch} className="flex gap-1">
            <div className="relative flex-1">
              <Search className="w-3 h-3 text-slate-500 absolute left-2 top-2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  collageMode ? 'Add city to collage...' : 'Address, neighborhood, or city...'
                }
                className="w-full pl-7 pr-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading || (collageMode && cities.length >= MAX_COLLAGE_CITIES)}
              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              {collageMode ? <Plus className="w-3.5 h-3.5" /> : 'Go'}
            </button>
          </form>

          {searchMatches.length > 0 && (
            <div className="max-h-28 overflow-y-auto rounded-md border border-slate-800 bg-slate-950 divide-y divide-slate-800/50">
              {searchMatches.map((m) => (
                <button
                  key={m.id}
                  onClick={() => void pickSearchMatch(m)}
                  className="w-full text-left px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <MapPin className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{m.name}</span>
                  <span className="ml-auto text-[9px] font-mono text-sky-400 shrink-0">
                    {m.geometry ? 'City' : 'Address'}
                  </span>
                </button>
              ))}
            </div>
          )}

          {collageMode ? (
            <div className="space-y-1.5">
              {/* Starter Packs */}
              <div className="grid grid-cols-3 gap-1">
                {COLLAGE_PACKS.map((pk) => (
                  <button
                    key={pk.id}
                    onClick={() => handleLoadPack(pk)}
                    className="px-1.5 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[9.5px] text-slate-300 truncate cursor-pointer"
                    title={pk.label}
                  >
                    {pk.label}
                  </button>
                ))}
              </div>

              {/* Active Collage Cities Chips */}
              <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto p-1 rounded-md bg-slate-950/70 border border-slate-800/80">
                {cities.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/80 text-[10px] text-slate-200"
                  >
                    {c.name}
                    {cities.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setCities((prev) => prev.filter((x) => x.id !== c.id))}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </span>
                ))}
              </div>

              {/* Collage Columns Selector */}
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-400">Grid Columns</span>
                <div className="flex gap-0.5 bg-slate-950 p-0.5 rounded border border-slate-800 font-mono">
                  {[
                    { v: 0, l: 'Auto' },
                    { v: 2, l: '2' },
                    { v: 3, l: '3' },
                    { v: 4, l: '4' },
                    { v: 5, l: '5' },
                  ].map((opt) => (
                    <button
                      key={opt.v}
                      onClick={() => setCollageCols(opt.v)}
                      className={`px-1.5 py-0.5 rounded cursor-pointer ${
                        collageCols === opt.v ? 'bg-slate-800 text-amber-300' : 'text-slate-400'
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>

              {/* Collage Title & Scale Note Controls */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] text-slate-300">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showCollageTitle}
                      onChange={(e) => setShowCollageTitle(e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span>Title</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showCollageSubtitle}
                      onChange={(e) => setShowCollageSubtitle(e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span>Scale note</span>
                  </label>
                </div>
                {showCollageTitle && (
                  <div className="relative">
                    <input
                      type="text"
                      value={collageTitle}
                      onChange={(e) => setCollageTitle(e.target.value)}
                      placeholder="Custom collage title..."
                      className="w-full pl-2 pr-6 py-1 rounded-md bg-slate-950 border border-slate-800 text-[10.5px] text-slate-100 placeholder:text-slate-500"
                    />
                    {collageTitle && (
                      <button
                        type="button"
                        onClick={() => setCollageTitle('')}
                        title="Clear title"
                        className="absolute right-1.5 top-1.5 text-slate-500 hover:text-slate-200 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1">
              {CITY_PRESETS.map((c) => (
                <button
                  key={c.name}
                  onClick={() => {
                    const item = makeCityItem(c.name, c.lon, c.lat, 0);
                    setShowCenterPin(false);
                    setCities([item]);
                    void loadCities([item], sliceKm, majorRoadsOnly);
                  }}
                  className={`flex items-center gap-1 px-1.5 py-1 rounded-md border text-[10px] transition-colors cursor-pointer ${
                    primaryCity?.name === c.name
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <MapPin className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Grid Size with km / mi Switch */}
        <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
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
              min={0.25}
              max={25}
              step={0.25}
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
              value={sliceKmRounded}
              min={0.4}
              max={40}
              step={0.2}
              suffix="km"
              onChange={(km) => {
                setSliceKm(km);
                if (km >= 8) setMajorRoadsOnly(true);
              }}
            />
          )}

          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-0.5 bg-white/[0.03] p-0.5 rounded-xl border border-white/[0.07] text-[10.5px]">
              <button
                type="button"
                onClick={() => handleToggleMajorRoads(false)}
                className={`py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                  !majorRoadsOnly
                    ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/35'
                    : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
              >
                All Streets
              </button>
              <button
                type="button"
                onClick={() => handleToggleMajorRoads(true)}
                className={`py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                  majorRoadsOnly
                    ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/35'
                    : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
              >
                Major Only
              </button>
            </div>
            <ToggleChip
              label="Center Pin"
              checked={showCenterPin}
              onChange={setShowCenterPin}
              icon={MapPin}
              tone="amber"
            />
          </div>

          <button
            onClick={() => {
              const activeList = collageMode ? cities : cities.slice(0, 1);
              void loadCities(activeList, sliceKm, majorRoadsOnly);
            }}
            disabled={loading}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-[11px] font-semibold text-white cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Apply Grid ({displaySliceLabel})
          </button>
        </div>

        {/* 10 Poster Themes */}
        <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Theme ({THEMES.length})
          </div>
          <div className="grid grid-cols-2 gap-1 max-h-28 overflow-y-auto pr-0.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => setThemeId(t.id)}
                className={`p-1.5 rounded-md border text-left transition-all cursor-pointer ${
                  themeId === t.id
                    ? 'border-emerald-400 ring-1 ring-emerald-400/40'
                    : 'border-slate-800 hover:border-slate-700'
                }`}
                style={{ backgroundColor: t.bg }}
              >
                <div className="text-[10px] font-semibold truncate" style={{ color: t.text }}>
                  {t.name}
                </div>
                <div className="flex gap-1 mt-0.5">
                  <span className="w-3 h-1 rounded-full" style={{ backgroundColor: t.motorway }} />
                  <span className="w-3 h-1 rounded-full" style={{ backgroundColor: t.primary }} />
                  <span className="w-3 h-1 rounded-full" style={{ backgroundColor: t.waterway }} />
                </div>
              </button>
            ))}
          </div>

          {!collageMode && primaryCity && (
            <input
              type="text"
              value={primaryCity.name}
              onChange={(e) =>
                setCities((prev) =>
                  prev.map((c, idx) => (idx === 0 ? { ...c, name: e.target.value } : c))
                )
              }
              placeholder="Poster Title"
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100"
            />
          )}

          <div className="p-1.5 rounded-md bg-slate-950 border border-slate-800 grid grid-cols-3 gap-x-1.5 gap-y-0.5 text-[9.5px]">
            {[
              { label: 'Highways', color: theme.motorway },
              { label: 'Primary', color: theme.primary },
              { label: 'Secondary', color: theme.secondary },
              { label: 'Local', color: theme.residential },
              { label: 'Water', color: theme.waterway },
            ].map((row) => (
              <div key={row.label} className="flex items-center gap-1 text-slate-300">
                <span className="w-2.5 h-1 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                <span>{row.label}</span>
              </div>
            ))}
          </div>

          <ToggleChip
            label="Orientation Rose & Grid Order"
            checked={showCompassOnPoster}
            onChange={setShowCompassOnPoster}
            icon={Compass}
            tone="amber"
          />
        </div>

        {/* Compact Street Orientation Compass Card (Single mode) */}
        {!collageMode && primaryEntry && showCompassOnPoster && (
          <div className="pt-2 border-t border-slate-800/80 space-y-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <Compass className="w-3 h-3 text-amber-400" />
                <span>Orientation Rose</span>
              </div>
              <span className="text-[10px] font-mono text-emerald-300">
                Order: {primaryEntry.dataset.gridOrderScore}/100
              </span>
            </div>

            <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 flex items-center gap-2.5">
              <svg viewBox="-100 -100 200 200" className="w-16 h-16 shrink-0">
                <circle r="85" fill="none" stroke="#1e293b" strokeWidth="1" />
                <line x1="-85" y1="0" x2="85" y2="0" stroke="#1e293b" strokeWidth="1" />
                <line x1="0" y1="-85" x2="0" y2="85" stroke="#1e293b" strokeWidth="1" />
                {primaryEntry.dataset.bearings.map((val, idx) => {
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
              <div className="text-[10px] text-slate-400 space-y-0.5">
                <div className="font-mono text-slate-300 flex items-center gap-1.5">
                  <span>{primaryEntry.dataset.ways.length.toLocaleString()} ways</span>
                  {primaryEntry.fromCache && (
                    <span className="flex items-center gap-0.5 text-sky-300">
                      <Zap className="w-2.5 h-2.5" /> Instant
                    </span>
                  )}
                </div>
                <p className="text-[9.5px] leading-snug text-slate-500">
                  70+ = strict grid; &lt;35 = organic.
                </p>
              </div>
            </div>
          </div>
        )}
      </aside>
      )}

      {/* MAIN POSTER VIEWPORT */}
      <main className="flex-1 relative studio-canvas-bg flex flex-col items-center justify-center p-4 overflow-hidden">
        {!leftOpen && (
          <button
            onClick={() => setLeftOpen(true)}
            title="Show Urban Controls"
            className="absolute top-3 left-3 z-20 studio-dock px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <PanelLeftOpen className="w-3.5 h-3.5 text-emerald-400" />
            <span>Controls</span>
          </button>
        )}

        {loading && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 studio-dock flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs text-zinc-200">
            <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
            Loading vector streets ({displaySliceLabel})...
          </div>
        )}

        {error && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 max-w-md text-center backdrop-blur">
            {error}
          </div>
        )}

        <CanvasStage
          zenMode={!leftOpen}
          onToggleZen={() => setLeftOpen((v) => !v)}
          resetKey={`${collageMode}-${cities.map((c) => c.id).join(',')}`}
        >
          <div className="pb-10 flex items-center justify-center max-w-full">
            <canvas
              ref={canvasRef}
              className="max-w-full max-h-[calc(100vh-140px)] w-auto h-auto rounded-lg shadow-[0_24px_60px_-15px_rgba(0,0,0,0.85)] ring-1 ring-white/10"
            />
          </div>
        </CanvasStage>

        <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 studio-dock flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl whitespace-nowrap">
          <select
            value={exportSize}
            onChange={(e) => setExportSize(Number(e.target.value))}
            className="px-2 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[11px] text-zinc-200 font-mono focus:outline-none"
          >
            <option value={1200} className="bg-zinc-900">1200px (Web)</option>
            <option value={2400} className="bg-zinc-900">2400px (Print HD)</option>
            <option value={3600} className="bg-zinc-900">3600px (Ultra 4K)</option>
          </select>
          <button
            onClick={handleExportPNG}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-[11.5px] font-semibold text-white cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export PNG
          </button>
          <button
            onClick={() => void handleCopyPNG()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] font-medium text-zinc-200 cursor-pointer transition-colors"
            title="Copy poster directly to clipboard"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-zinc-300" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </main>
    </div>
  );
}
