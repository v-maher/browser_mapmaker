import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { BBox } from '../types';
import { getCachedTile, putCachedTile } from './storage';
import { latToTileY, lonToTileX } from './demEngine';

export interface OsmPolyline {
  kind: 'motorway' | 'primary' | 'secondary' | 'residential' | 'waterway';
  coords: Array<[number, number]>; // [lon, lat]
}

export interface UrbanDataset {
  bbox: BBox;
  ways: OsmPolyline[];
  bearings: number[]; // 36 bins (each 10 degrees, 0..360), weighted by segment length
  gridOrderScore: number; // 0..100 (higher = more grid-aligned like Chicago/Phoenix)
  fetchedAt: number;
}

const OPENFREEMAP_TILEJSON = 'https://tiles.openfreemap.org/planet';

let cachedTileTemplate: string | null = null;
const inFlight = new Map<string, Promise<{ dataset: UrbanDataset; fromCache: boolean }>>();

async function getVectorTileTemplate(signal?: AbortSignal): Promise<string> {
  if (cachedTileTemplate) return cachedTileTemplate;
  const res = await fetch(OPENFREEMAP_TILEJSON, { signal, mode: 'cors' });
  if (!res.ok) throw new Error(`OpenFreeMap TileJSON HTTP ${res.status}`);
  const json = (await res.json()) as { tiles?: string[] };
  if (!json.tiles || json.tiles.length === 0) {
    throw new Error('OpenFreeMap TileJSON missing tile URL template');
  }
  cachedTileTemplate = json.tiles[0];
  return cachedTileTemplate;
}

export function estimateBBoxAreaKm2(bbox: BBox): number {
  const [w, s, e, n] = bbox;
  const midLat = (s + n) / 2;
  const widthKm = Math.abs(e - w) * 111.32 * Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
  const heightKm = Math.abs(n - s) * 111.32;
  return widthKm * heightKm;
}

export function bboxContains(outer: BBox, inner: BBox): boolean {
  const eps = 1e-4;
  return (
    inner[0] >= outer[0] - eps &&
    inner[1] >= outer[1] - eps &&
    inner[2] <= outer[2] + eps &&
    inner[3] <= outer[3] + eps
  );
}

export function clampToCitySlice(bbox: BBox, maxWidthKm = 8): BBox {
  const centerLon = (bbox[0] + bbox[2]) / 2;
  const centerLat = (bbox[1] + bbox[3]) / 2;
  const halfKm = maxWidthKm / 2;
  const dLat = halfKm / 111.32;
  const cosLat = Math.max(0.15, Math.cos((centerLat * Math.PI) / 180));
  const dLon = halfKm / (111.32 * cosLat);
  return [centerLon - dLon, centerLat - dLat, centerLon + dLon, centerLat + dLat];
}

function classifyRoadClass(
  cls: string | undefined,
  majorOnly: boolean
): OsmPolyline['kind'] | null {
  if (!cls) return null;
  if (cls === 'motorway' || cls === 'trunk') return 'motorway';
  if (cls === 'primary') return 'primary';
  if (cls === 'secondary' || cls === 'tertiary') return 'secondary';
  if (!majorOnly && (cls === 'minor' || cls === 'service' || cls === 'residential' || cls === 'unclassified')) {
    return 'residential';
  }
  return null;
}

function computeBearingHistogram(ways: OsmPolyline[]): { bearings: number[]; gridOrderScore: number } {
  const bins = new Array<number>(36).fill(0);
  let totalWeight = 0;

  for (const w of ways) {
    if (w.kind === 'waterway') continue;
    for (let i = 0; i < w.coords.length - 1; i++) {
      const [lon1, lat1] = w.coords[i];
      const [lon2, lat2] = w.coords[i + 1];
      const cosLat = Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
      const dx = (lon2 - lon1) * cosLat;
      const dy = lat2 - lat1;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1e-6) continue;

      let deg = (Math.atan2(dx, dy) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const opp = (deg + 180) % 360;

      const b1 = Math.floor(((deg + 5) % 360) / 10) % 36;
      const b2 = Math.floor(((opp + 5) % 360) / 10) % 36;
      bins[b1] += len;
      bins[b2] += len;
      totalWeight += len * 2;
    }
  }

  let entropy = 0;
  if (totalWeight > 0) {
    for (const v of bins) {
      if (v > 0) {
        const p = v / totalWeight;
        entropy -= p * Math.log(p);
      }
    }
  }
  // Geoff Boeing's published Orientation Order (phi):
  // Perfect 4-way grid has entropy H_g = ln(4); uniform random has H_max = ln(36).
  // phi = 1 - ((H_o - H_g) / (H_max - H_g))^2
  const hGrid = Math.log(4);
  const hMax = Math.log(36);
  const normalized = Math.max(0, Math.min(1, (entropy - hGrid) / (hMax - hGrid)));
  const gridOrderScore =
    totalWeight > 0 ? Math.round((1 - normalized * normalized) * 100) : 0;

  return { bearings: bins, gridOrderScore };
}

export function cropUrbanDataset(source: UrbanDataset, targetBBox: BBox): UrbanDataset {
  const [w, s, e, n] = targetBBox;
  const croppedWays = source.ways.filter((way) =>
    way.coords.some(([lon, lat]) => lon >= w && lon <= e && lat >= s && lat <= n)
  );
  const { bearings, gridOrderScore } = computeBearingHistogram(croppedWays);
  return {
    bbox: targetBBox,
    ways: croppedWays,
    bearings,
    gridOrderScore,
    fetchedAt: source.fetchedAt,
  };
}

function chooseVectorZoom(bbox: BBox, majorOnly: boolean): number {
  const widthKm = Math.sqrt(Math.max(1e-4, estimateBBoxAreaKm2(bbox)));
  if (majorOnly) {
    if (widthKm <= 12) return 12;
    if (widthKm <= 28) return 11;
    return 10;
  }
  if (widthKm <= 5) return 14;
  if (widthKm <= 10) return 13;
  if (widthKm <= 22) return 12;
  return 11;
}

function tilePointToLonLat(
  tx: number,
  ty: number,
  z: number,
  px: number,
  py: number,
  extent: number
): [number, number] {
  const n = Math.pow(2, z);
  const lon = ((tx + px / extent) / n) * 360 - 180;
  const mercY = Math.PI - (2 * Math.PI * (ty + py / extent)) / n;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(mercY) - Math.exp(-mercY)));
  return [lon, lat];
}

/**
 * Fetch roads & waterways directly from OpenFreeMap CDN vector tiles (PBF),
 * decoded 100% client-side with zero Overpass rate limits and sub-second speed.
 */
export async function fetchUrbanDataset(
  bbox: BBox,
  options?: { signal?: AbortSignal; majorRoadsOnly?: boolean }
): Promise<{ dataset: UrbanDataset; fromCache: boolean }> {
  const majorOnly = Boolean(options?.majorRoadsOnly);
  const key = `ofm-urban:${majorOnly ? 'major' : 'all'}:${bbox.map((v) => v.toFixed(4)).join(',')}`;

  const existing = inFlight.get(key);
  if (existing) return existing;

  const run = (async () => {
    const template = await getVectorTileTemplate(options?.signal);
    const z = chooseVectorZoom(bbox, majorOnly);
    const [west, south, east, north] = bbox;

    const x0 = Math.max(0, lonToTileX(west, z));
    const x1 = Math.min(Math.pow(2, z) - 1, lonToTileX(east, z));
    const y0 = Math.max(0, latToTileY(north, z));
    const y1 = Math.min(Math.pow(2, z) - 1, latToTileY(south, z));

    const tiles: Array<{ z: number; x: number; y: number }> = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        tiles.push({ z, x, y });
      }
    }

    const ways: OsmPolyline[] = [];
    let allCached = true;
    const CONCURRENCY = 6;
    let cursor = 0;

    const worker = async () => {
      while (cursor < tiles.length) {
        if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const t = tiles[cursor++];
        const cacheKey = `ofm-pbf/${t.z}/${t.x}/${t.y}`;
        let blob = await getCachedTile(cacheKey);
        if (!blob) {
          allCached = false;
          const url = template
            .replace('{z}', String(t.z))
            .replace('{x}', String(t.x))
            .replace('{y}', String(t.y));
          const res = await fetch(url, { signal: options?.signal, mode: 'cors' });
          if (!res.ok) continue;
          blob = await res.blob();
          void putCachedTile(cacheKey, blob);
        }

        const buf = await blob.arrayBuffer();
        if (buf.byteLength === 0) continue;
        const vt = new VectorTile(new PbfReader(new Uint8Array(buf)) as never);

        // Roads from OpenMapTiles `transportation` layer
        const roadLayer = vt.layers['transportation'];
        if (roadLayer) {
          const extent = roadLayer.extent || 4096;
          for (let i = 0; i < roadLayer.length; i++) {
            const feat = roadLayer.feature(i);
            if (feat.type !== 2) continue; // LineString only
            const kind = classifyRoadClass(String(feat.properties['class'] ?? ''), majorOnly);
            if (!kind) continue;
            const geom = feat.loadGeometry();
            for (const line of geom) {
              if (line.length < 2) continue;
              const coords: Array<[number, number]> = line.map((pt) =>
                tilePointToLonLat(t.x, t.y, t.z, pt.x, pt.y, extent)
              );
              ways.push({ kind, coords });
            }
          }
        }

        // Rivers & canals from `waterway` layer
        const waterLayer = vt.layers['waterway'];
        if (waterLayer) {
          const extent = waterLayer.extent || 4096;
          for (let i = 0; i < waterLayer.length; i++) {
            const feat = waterLayer.feature(i);
            if (feat.type !== 2) continue;
            const geom = feat.loadGeometry();
            for (const line of geom) {
              if (line.length < 2) continue;
              const coords: Array<[number, number]> = line.map((pt) =>
                tilePointToLonLat(t.x, t.y, t.z, pt.x, pt.y, extent)
              );
              ways.push({ kind: 'waterway', coords });
            }
          }
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tiles.length) }, () => worker()));

    // Filter to ways touching the requested bounding box
    const clippedWays = ways.filter((way) =>
      way.coords.some(([lon, lat]) => lon >= west && lon <= east && lat >= south && lat <= north)
    );

    const { bearings, gridOrderScore } = computeBearingHistogram(clippedWays);
    return {
      dataset: {
        bbox,
        ways: clippedWays,
        bearings,
        gridOrderScore,
        fetchedAt: Date.now(),
      },
      fromCache: allCached,
    };
  })();

  inFlight.set(key, run);
  try {
    return await run;
  } finally {
    inFlight.delete(key);
  }
}
