import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Search, MapPin, SquareDashedMousePointer, Globe, Flag, Loader2 } from 'lucide-react';
import type { BBox, SelectedArea } from '../types';
import {
  getUsStates,
  getWorldCountries50m,
  regionToSelectedArea,
  searchPlaceNominatim,
} from '../lib/boundaries';

interface AreaPickerProps {
  selectedArea: SelectedArea;
  onSelectArea: (area: SelectedArea) => void;
}

type PickerTab = 'us-state' | 'country' | 'search' | 'draw';

export function AreaPicker({ selectedArea, onSelectArea }: AreaPickerProps) {
  const [tab, setTab] = useState<PickerTab>('us-state');
  const [filterText, setFilterText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<SelectedArea[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [drawActive, setDrawActive] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const dragStartRef = useRef<maplibregl.LngLat | null>(null);

  const usStates = useMemo(() => getUsStates(), []);
  const countries = useMemo(() => getWorldCountries50m(), []);

  const filteredList = useMemo(() => {
    const src = tab === 'us-state' ? usStates : countries;
    const q = filterText.trim().toLowerCase();
    if (!q) return src;
    return src.filter((r) => r.name.toLowerCase().includes(q));
  }, [tab, usStates, countries, filterText]);

  // Initialize compact MapLibre GL locator map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: {
        version: 8,
        sources: {
          carto: {
            type: 'raster',
            tiles: [
              'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
              'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
            ],
            tileSize: 256,
            attribution: '&copy; OpenStreetMap &copy; CARTO',
          },
        },
        layers: [{ id: 'carto-dark', type: 'raster', source: 'carto' }],
      },
      center: [-111.7, 34.3],
      zoom: 4.5,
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
        paint: {
          'fill-color': '#10b981',
          'fill-opacity': 0.22,
        },
      });
      map.addLayer({
        id: 'selected-area-line',
        type: 'line',
        source: 'selected-area',
        paint: {
          'line-color': '#34d399',
          'line-width': 2,
        },
      });
      updateMapOverlay(map, selectedArea);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateMapOverlay = (map: maplibregl.Map, area: SelectedArea) => {
    const src = map.getSource('selected-area') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const [w, s, e, n] = area.bbox;
    const feat = area.geometry ?? {
      type: 'Feature' as const,
      properties: { name: area.name },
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
    src.setData({ type: 'FeatureCollection', features: [feat] });
    try {
      map.fitBounds(
        [
          [w, s],
          [e, n],
        ],
        { padding: 20, maxZoom: 11, duration: 450 }
      );
    } catch {
      // ignore invalid bounds
    }
  };

  useEffect(() => {
    if (mapRef.current && mapRef.current.isStyleLoaded()) {
      updateMapOverlay(mapRef.current, selectedArea);
    }
  }, [selectedArea]);

  // Custom BBox drag handler on locator map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (drawActive) {
      map.dragPan.disable();
      map.getCanvas().style.cursor = 'crosshair';
    } else {
      map.dragPan.enable();
      map.getCanvas().style.cursor = '';
    }

    const onDown = (e: maplibregl.MapMouseEvent) => {
      if (!drawActive) return;
      dragStartRef.current = e.lngLat;
    };

    const onUp = (e: maplibregl.MapMouseEvent) => {
      if (!drawActive || !dragStartRef.current) return;
      const p1 = dragStartRef.current;
      const p2 = e.lngLat;
      dragStartRef.current = null;

      const west = Math.min(p1.lng, p2.lng);
      const east = Math.max(p1.lng, p2.lng);
      const south = Math.min(p1.lat, p2.lat);
      const north = Math.max(p1.lat, p2.lat);
      if (east - west < 0.01 || north - south < 0.01) return;

      const bbox: BBox = [west, south, east, north];
      onSelectArea({
        id: `custom-${Date.now()}`,
        name: `Custom Box (${((south + north) / 2).toFixed(2)}°, ${((west + east) / 2).toFixed(2)}°)`,
        kind: 'custom-bbox',
        bbox,
      });
      setDrawActive(false);
    };

    map.on('mousedown', onDown);
    map.on('mouseup', onUp);
    return () => {
      map.off('mousedown', onDown);
      map.off('mouseup', onUp);
    };
  }, [drawActive, onSelectArea]);

  const handleNominatimSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const results = await searchPlaceNominatim(searchQuery.trim());
      setSearchResults(results);
      if (results.length === 0) setSearchError('No places found. Try a broader query.');
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearchLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Compact Interactive Locator Map */}
      <div className="relative rounded-xl overflow-hidden border border-slate-800 h-44 bg-slate-950">
        <div ref={mapContainerRef} className="w-full h-full" />
        <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-950/85 backdrop-blur text-[11px] font-medium text-emerald-300 border border-emerald-500/30">
          {selectedArea.name}
        </div>
        {drawActive && (
          <div className="absolute bottom-2 left-2 right-2 px-2.5 py-1 rounded-md bg-amber-500/90 text-slate-950 text-[11px] font-semibold text-center">
            Click &amp; drag on the map to draw a bounding box
          </div>
        )}
      </div>

      {/* Picker Tabs */}
      <div className="grid grid-cols-4 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 text-[11px]">
        <button
          onClick={() => {
            setTab('us-state');
            setDrawActive(false);
          }}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-md font-medium cursor-pointer ${
            tab === 'us-state' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Flag className="w-3 h-3" />
          States
        </button>
        <button
          onClick={() => {
            setTab('country');
            setDrawActive(false);
          }}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-md font-medium cursor-pointer ${
            tab === 'country' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Globe className="w-3 h-3" />
          World
        </button>
        <button
          onClick={() => {
            setTab('search');
            setDrawActive(false);
          }}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-md font-medium cursor-pointer ${
            tab === 'search' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Search className="w-3 h-3" />
          Search
        </button>
        <button
          onClick={() => {
            setTab('draw');
            setDrawActive(true);
          }}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-md font-medium cursor-pointer ${
            tab === 'draw' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <SquareDashedMousePointer className="w-3 h-3" />
          Box
        </button>
      </div>

      {/* Tab Content */}
      {(tab === 'us-state' || tab === 'country') && (
        <div className="space-y-2">
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={tab === 'us-state' ? 'Filter US states (e.g. Arizona, Colorado)...' : 'Filter countries (e.g. Austria, Japan)...'}
            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60"
          />
          <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-800/80 bg-slate-950/60 divide-y divide-slate-800/60">
            {filteredList.slice(0, 60).map((opt) => {
              const isSelected = selectedArea.id === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => onSelectArea(regionToSelectedArea(opt))}
                  className={`w-full text-left px-2.5 py-1.5 text-xs flex items-center justify-between transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-500/15 text-emerald-300 font-medium'
                      : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <span className="truncate">{opt.name}</span>
                  {isSelected && <span className="text-[10px] font-mono">Active</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'search' && (
        <div className="space-y-2">
          <form onSubmit={handleNominatimSearch} className="flex gap-1.5">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tamil Nadu, Alberta, Mt. Fuji, Paris..."
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60"
            />
            <button
              type="submit"
              disabled={searchLoading}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
            >
              {searchLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Go'}
            </button>
          </form>
          {searchError && <p className="text-[11px] text-rose-400">{searchError}</p>}
          {searchResults.length > 0 && (
            <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/70 divide-y divide-slate-800/60">
              {searchResults.map((res) => (
                <button
                  key={res.id}
                  onClick={() => onSelectArea(res)}
                  className="w-full text-left px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800/70 flex items-center gap-1.5 cursor-pointer"
                >
                  <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span className="truncate">{res.name}</span>
                  {res.geometry && (
                    <span className="ml-auto text-[10px] font-mono text-sky-400 shrink-0">Polygon</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'draw' && (
        <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-400 space-y-2">
          <p>Drag across the locator map above to capture any custom rectangular area on Earth.</p>
          <button
            onClick={() => setDrawActive((v) => !v)}
            className={`w-full py-1.5 rounded-md font-medium cursor-pointer ${
              drawActive
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
          >
            {drawActive ? 'Drawing Active (Drag on Map)' : 'Re-enable Box Drawing'}
          </button>
        </div>
      )}
    </div>
  );
}
