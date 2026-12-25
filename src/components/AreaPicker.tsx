import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  Search,
  MapPin,
  SquareDashedMousePointer,
  Loader2,
  Maximize2,
  X,
  Shuffle,
} from 'lucide-react';
import type { BBox, SelectedArea } from '../types';
import { searchPlaceNominatim, SURPRISE_LANDFORMS } from '../lib/boundaries';

interface AreaPickerProps {
  selectedArea: SelectedArea;
  onSelectArea: (area: SelectedArea) => void;
}

const QUICK_PICKS = ['Arizona', 'Africa', 'Europe', 'Mount Rainier'];

function createZeroApiStyle(): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '&copy; OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'osm-dark-muted',
        type: 'raster',
        source: 'osm',
        paint: {
          'raster-saturation': -0.72,
          'raster-brightness-max': 0.55,
          'raster-brightness-min': 0.04,
          'raster-contrast': 0.18,
        },
      },
    ],
  };
}

function bboxToGeoJson(bbox: BBox) {
  const [w, s, e, n] = bbox;
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: [
        [
          [w, s],
          [e, s],
          [e, n],
          [w, n],
          [w, s],
        ],
      ],
    },
  };
}

interface InteractiveMapCanvasProps {
  selectedArea: SelectedArea;
  drawActive: boolean;
  onFinishDraw: (bbox: BBox) => void;
  className?: string;
}

function InteractiveMapCanvas({
  selectedArea,
  drawActive,
  onFinishDraw,
  className = 'w-full h-full',
}: InteractiveMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const dragStartRef = useRef<maplibregl.LngLat | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: createZeroApiStyle(),
      center: [-111.7, 34.3],
      zoom: 4,
      attributionControl: false,
    });

    map.on('load', () => {
      map.addSource('selected-area', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'selected-area-fill',
        type: 'fill',
        source: 'selected-area',
        paint: { 'fill-color': '#10b981', 'fill-opacity': 0.24 },
      });
      map.addLayer({
        id: 'selected-area-line',
        type: 'line',
        source: 'selected-area',
        paint: { 'line-color': '#34d399', 'line-width': 2 },
      });

      map.addSource('draw-preview', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'draw-preview-fill',
        type: 'fill',
        source: 'draw-preview',
        paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.22 },
      });
      map.addLayer({
        id: 'draw-preview-line',
        type: 'line',
        source: 'draw-preview',
        paint: {
          'line-color': '#fbbf24',
          'line-width': 2,
          'line-dasharray': [2, 2],
        },
      });

      syncOverlay(map, selectedArea);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncOverlay = (map: maplibregl.Map, area: SelectedArea) => {
    const src = map.getSource('selected-area') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const [w, s, e, n] = area.bbox;
    const feat = area.geometry ?? bboxToGeoJson(area.bbox);
    src.setData({ type: 'FeatureCollection', features: [feat] });
    try {
      map.fitBounds(
        [
          [w, s],
          [e, n],
        ],
        { padding: 24, maxZoom: 11, duration: 350 }
      );
    } catch {
      // ignore invalid bounds
    }
  };

  useEffect(() => {
    if (mapRef.current && mapRef.current.isStyleLoaded()) {
      syncOverlay(mapRef.current, selectedArea);
    }
  }, [selectedArea]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (drawActive) {
      map.dragPan.disable();
      map.boxZoom.disable();
      map.getCanvas().style.cursor = 'crosshair';
    } else {
      map.dragPan.enable();
      map.boxZoom.enable();
      map.getCanvas().style.cursor = '';
      const preview = map.getSource('draw-preview') as maplibregl.GeoJSONSource | undefined;
      preview?.setData({ type: 'FeatureCollection', features: [] });
    }

    const onDown = (e: maplibregl.MapMouseEvent) => {
      if (!drawActive) return;
      e.preventDefault();
      dragStartRef.current = e.lngLat;
    };

    const onMove = (e: maplibregl.MapMouseEvent) => {
      if (!drawActive || !dragStartRef.current) return;
      const p1 = dragStartRef.current;
      const p2 = e.lngLat;
      const bbox: BBox = [
        Math.min(p1.lng, p2.lng),
        Math.min(p1.lat, p2.lat),
        Math.max(p1.lng, p2.lng),
        Math.max(p1.lat, p2.lat),
      ];
      const preview = map.getSource('draw-preview') as maplibregl.GeoJSONSource | undefined;
      preview?.setData({ type: 'FeatureCollection', features: [bboxToGeoJson(bbox)] });
    };

    const onUp = (e: maplibregl.MapMouseEvent) => {
      if (!drawActive || !dragStartRef.current) return;
      const p1 = dragStartRef.current;
      const p2 = e.lngLat;
      dragStartRef.current = null;

      const preview = map.getSource('draw-preview') as maplibregl.GeoJSONSource | undefined;
      preview?.setData({ type: 'FeatureCollection', features: [] });

      const west = Math.min(p1.lng, p2.lng);
      const east = Math.max(p1.lng, p2.lng);
      const south = Math.min(p1.lat, p2.lat);
      const north = Math.max(p1.lat, p2.lat);
      if (east - west < 0.01 || north - south < 0.01) return;

      onFinishDraw([west, south, east, north]);
    };

    map.on('mousedown', onDown);
    map.on('mousemove', onMove);
    map.on('mouseup', onUp);
    return () => {
      map.off('mousedown', onDown);
      map.off('mousemove', onMove);
      map.off('mouseup', onUp);
    };
  }, [drawActive, onFinishDraw]);

  return <div ref={containerRef} className={className} />;
}

export function AreaPicker({ selectedArea, onSelectArea }: AreaPickerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<SelectedArea[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [drawActive, setDrawActive] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const handleFinishDraw = (bbox: BBox) => {
    const [west, south, east, north] = bbox;
    onSelectArea({
      id: `custom-${Date.now()}`,
      name: `Custom Box (${((south + north) / 2).toFixed(2)}°, ${((west + east) / 2).toFixed(2)}°)`,
      kind: 'custom-bbox',
      bbox,
    });
    setDrawActive(false);
    setExpanded(false);
  };

  const runSearch = async (q: string, autoPickFirst = false) => {
    if (!q.trim()) return;
    setSearchLoading(true);
    setSearchError(null);
    setDrawActive(false);
    try {
      const results = await searchPlaceNominatim(q.trim());
      if (results.length === 0) {
        setSearchError('No places found. Try a broader query.');
        setSearchResults([]);
      } else if (autoPickFirst) {
        onSelectArea(results[0]);
        setSearchResults([]);
      } else {
        setSearchResults(results);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleNominatimSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(searchQuery, false);
  };

  return (
    <div className="space-y-2">
      {/* Compact Interactive Locator Map */}
      <div className="relative rounded-lg overflow-hidden border border-slate-800 h-32 bg-slate-950">
        {!expanded && (
          <InteractiveMapCanvas
            selectedArea={selectedArea}
            drawActive={drawActive}
            onFinishDraw={handleFinishDraw}
          />
        )}
        <div className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded bg-slate-950/85 backdrop-blur text-[10px] font-medium text-emerald-300 border border-emerald-500/30 max-w-[72%] truncate">
          {selectedArea.name}
        </div>
        <button
          onClick={() => setExpanded(true)}
          title="Expand map for easier box drawing"
          className="absolute top-1.5 right-1.5 p-1 rounded bg-slate-950/85 hover:bg-slate-800 text-slate-300 border border-slate-700/80 cursor-pointer"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
        {drawActive && !expanded && (
          <div className="absolute bottom-1.5 left-1.5 right-1.5 px-2 py-0.5 rounded bg-amber-500/90 text-slate-950 text-[10px] font-semibold text-center">
            Drag to draw box (or click Expand ↗)
          </div>
        )}
      </div>

      {/* Expanded Precision Map Modal */}
      {expanded && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-6">
          <div className="w-[min(960px,92vw)] h-[min(640px,82vh)] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-950/80">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-slate-100">
                  Precision Region Picker — {selectedArea.name}
                </span>
                <button
                  onClick={() => setDrawActive((v) => !v)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    drawActive
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <SquareDashedMousePointer className="w-3.5 h-3.5" />
                  {drawActive ? 'Drawing Active — Click & Drag Box' : 'Draw Bounding Box'}
                </button>
              </div>
              <button
                onClick={() => setExpanded(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 relative">
              <InteractiveMapCanvas
                selectedArea={selectedArea}
                drawActive={drawActive}
                onFinishDraw={handleFinishDraw}
              />
            </div>
          </div>
        </div>
      )}

      {/* Search Any Place + Draw Box */}
      <form onSubmit={handleNominatimSearch} className="flex gap-1">
        <div className="relative flex-1">
          <Search className="w-3 h-3 text-slate-500 absolute left-2 top-2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Country, state, island, peak..."
            className="w-full pl-6.5 pr-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60"
          />
        </div>
        <button
          type="submit"
          disabled={searchLoading}
          className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
        >
          {searchLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Go'}
        </button>
        <button
          type="button"
          onClick={() => setDrawActive((v) => !v)}
          title="Draw custom bounding box on map"
          className={`px-2 py-1 rounded-md border text-[11px] cursor-pointer ${
            drawActive
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
              : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <SquareDashedMousePointer className="w-3.5 h-3.5" />
        </button>
      </form>

      {/* Quick Starter Chips + Surprise Me! */}
      <div className="flex flex-wrap items-center gap-1">
        {QUICK_PICKS.map((place) => (
          <button
            key={place}
            type="button"
            disabled={searchLoading}
            onClick={() => void runSearch(place, true)}
            className="px-1.5 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[10px] text-slate-300 transition-colors cursor-pointer"
          >
            {place}
          </button>
        ))}
        <button
          type="button"
          disabled={searchLoading}
          onClick={() => {
            const pick =
              SURPRISE_LANDFORMS[Math.floor(Math.random() * SURPRISE_LANDFORMS.length)];
            setSearchQuery(pick);
            void runSearch(pick, true);
          }}
          title="Explore a random dramatic landform or continent"
          className="ml-auto flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] font-medium text-emerald-300 transition-colors cursor-pointer"
        >
          <Shuffle className="w-2.5 h-2.5" />
          Surprise
        </button>
      </div>

      {searchError && <p className="text-[10px] text-rose-400">{searchError}</p>}

      {searchResults.length > 0 && (
        <div className="max-h-32 overflow-y-auto rounded-md border border-slate-800 bg-slate-950/80 divide-y divide-slate-800/50">
          {searchResults.map((res) => (
            <button
              key={res.id}
              onClick={() => {
                onSelectArea(res);
                setSearchResults([]);
              }}
              className="w-full text-left px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800/70 flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="truncate">{res.name}</span>
              <span className="ml-auto text-[9px] font-mono text-sky-400 shrink-0">
                {res.geometry ? 'Polygon' : '20km Box'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
