import { X, Info, Mountain, Map as MapIcon, Globe2, Search, ShieldCheck } from 'lucide-react';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

const DATA_SOURCES = [
  {
    icon: Mountain,
    accent: 'text-emerald-400',
    title: 'Terrain & Elevation (Terrain Studio)',
    source: 'AWS Open Data — Mapzen Terrarium Tiles',
    details:
      'Streams 256×256 RGB-encoded elevation tiles (derived from USGS 3DEP 10m in the US, SRTM 30m globally, and ETOPO1 bathymetry). Decoded 1:1 into Float32 meters with pre-resample seam despiking, 2-stage z12→z13 multi-cluster peak & valley refinement, and OpenFreeMap vector water-masking for crisp coastlines across oceans, harbors, and Great Lakes.',
  },
  {
    icon: MapIcon,
    accent: 'text-amber-400',
    title: 'Roads & Waterways (Urban & Waterways)',
    source: 'OpenFreeMap CDN — OpenMapTiles / OpenStreetMap',
    details:
      'Fetches static PBF vector tiles directly from OpenFreeMap’s global CDN (tiles.openfreemap.org), decoded client-side via @mapbox/vector-tile & pbf to extract highway hierarchy, local streets, rivers, single posters, up-to-10-city equal-scale collages, and street-bearing orientation roses.',
  },
  {
    icon: Search,
    accent: 'text-sky-400',
    title: 'Region, Peak & Address Search',
    source: 'OpenStreetMap Nominatim Geocoder',
    details:
      'Resolves all 7 continents (via bundled Natural Earth multi-country polygons), countries, states, provinces, islands, mountains (POI-filtered), and street addresses to live OpenStreetMap polygons and exact coordinates. Island maritime polygons are automatically cropped to land coastlines when Mask Ocean is enabled.',
  },
  {
    icon: Globe2,
    accent: 'text-violet-400',
    title: 'World Boundaries, Topology & Data Maps',
    source: 'Natural Earth (world-atlas 110m TopoJSON)',
    details:
      'Bundled directly inside the app for instant offline spherical area calculations, border-hop graph traversal (Degrees of Separation), True-Size orthographic overlays, and CSV/TSV/JSON world choropleths.',
  },
];

export function AboutModal({ open, onClose }: AboutModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">About MapInASnap &amp; Data Sources</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs text-slate-300">
          <p className="text-slate-400 leading-relaxed">
            <strong className="text-slate-100">MapInASnap</strong> is a 100% client-side browser
            cartography studio. Every terrain relief, ridgeline, contour, street poster, and data
            choropleth is computed and rendered directly on your device—no backend server required.
          </p>

          <div className="space-y-2.5">
            {DATA_SOURCES.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="p-3 rounded-xl bg-slate-950/75 border border-slate-800/90 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-slate-100">
                      <Icon className={`w-3.5 h-3.5 ${item.accent} shrink-0`} />
                      <span>{item.title}</span>
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-emerald-300/90 pl-5.5">
                    {item.source}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed pl-5.5">
                    {item.details}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-[11px] text-slate-300 leading-relaxed">
              <strong className="text-emerald-300">Privacy &amp; Local Caching:</strong> Uploaded
              CSV/JSON files never leave your browser. Fetched elevation and vector tiles are cached
              locally in IndexedDB so revisiting a region is instant, and you can inspect or clear
              the cache anytime from the header.
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between px-5 py-3 bg-slate-950/70 border-t border-slate-800 text-[11px] text-slate-500">
          <span>Map data &copy; OpenStreetMap contributors, USGS/SRTM, Natural Earth</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
