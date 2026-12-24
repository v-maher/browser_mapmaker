import type { Feature, Polygon, MultiPolygon } from 'geojson';

export type StudioMode = 'terrain' | 'topology' | 'urban' | 'datamap';

export type BBox = [number, number, number, number]; // [west, south, east, north]

export interface CityMarker {
  name: string;
  lon: number;
  lat: number;
}

export interface SelectedArea {
  id: string;
  name: string;
  kind: 'country' | 'us-state' | 'custom-bbox' | 'search';
  bbox: BBox;
  center?: [number, number]; // [lon, lat] true place center (avoids offshore island bbox shifts like SF Farallons)
  geometry?: Feature<Polygon | MultiPolygon>;
  cities?: CityMarker[];
}

export type ResolutionPreset = 'draft' | 'standard' | 'print';

export interface DownloadEstimate {
  zoom: number;
  tileCount: number;
  estimatedMB: number;
  gridWidth: number;
  gridHeight: number;
  metersPerPixel: number;
}

export interface DownloadProgress {
  active: boolean;
  label: string;
  completed: number;
  total: number;
  cachedHits: number;
  bytesDownloaded: number;
  etaSeconds: number | null;
}

export interface ElevationPoint {
  lon: number;
  lat: number;
  elevMeters: number;
}

export interface DemGrid {
  width: number;
  height: number;
  elevations: Float32Array; // meters (NaN for masked-out pixels)
  mask: Uint8Array;         // 1 = inside region, 0 = outside
  waterMask?: Uint8Array;   // 1 = water body (ocean, harbor, lake, river from OpenFreeMap), 0 = land
  bbox: BBox;
  minElev: number;
  maxElev: number;
  zoom: number;
  /** High-resolution (z12/z13) refined extrema inside the region for consistent accuracy across Draft/Standard/Print */
  exactHigh?: ElevationPoint;
  exactLow?: ElevationPoint;
}

export interface StorageStats {
  usageBytes: number;
  quotaBytes: number;
  tileCount: number;
  osmCount: number;
  approxCacheBytes: number;
}
