import type { BBox } from '../types';
import { getCachedOsm, putCachedOsm } from './storage';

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

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export function estimateBBoxAreaKm2(bbox: BBox): number {
  const [w, s, e, n] = bbox;
  const midLat = (s + n) / 2;
  const widthKm = Math.abs(e - w) * 111.32 * Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
  const heightKm = Math.abs(n - s) * 111.32;
  return widthKm * heightKm;
}

/**
 * Clamp a large bounding box to a centered city-sized slice (default 8km x 8km)
 * so client-side Overpass queries remain fast and polite.
 */
export function clampToCitySlice(bbox: BBox, maxWidthKm = 8): BBox {
  const centerLon = (bbox[0] + bbox[2]) / 2;
  const centerLat = (bbox[1] + bbox[3]) / 2;
  const halfKm = maxWidthKm / 2;
  const dLat = halfKm / 111.32;
  const cosLat = Math.max(0.15, Math.cos((centerLat * Math.PI) / 180));
  const dLon = halfKm / (111.32 * cosLat);
  return [centerLon - dLon, centerLat - dLat, centerLon + dLon, centerLat + dLat];
}

function classifyWay(tags: Record<string, string> | undefined): OsmPolyline['kind'] | null {
  if (!tags) return null;
  if (tags.waterway || tags.natural === 'water') return 'waterway';
  const hw = tags.highway;
  if (!hw) return null;
  if (['motorway', 'motorway_link', 'trunk', 'trunk_link'].includes(hw)) return 'motorway';
  if (['primary', 'primary_link'].includes(hw)) return 'primary';
  if (['secondary', 'secondary_link', 'tertiary', 'tertiary_link'].includes(hw)) return 'secondary';
  if (['residential', 'unclassified', 'living_street', 'service'].includes(hw)) return 'residential';
  return null;
}

/**
 * Compute 36-bin (10-degree) bidirectional street orientation histogram & grid-order score.
 */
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

      const b1 = Math.floor(deg / 10) % 36;
      const b2 = Math.floor(opp / 10) % 36;
      bins[b1] += len;
      bins[b2] += len;
      totalWeight += len * 2;
    }
  }

  // Shannon entropy over the 36 bins -> orientation order (1 - normalized entropy)
  let entropy = 0;
  if (totalWeight > 0) {
    for (const v of bins) {
      if (v > 0) {
        const p = v / totalWeight;
        entropy -= p * Math.log(p);
      }
    }
  }
  const maxEntropy = Math.log(36);
  const gridOrderScore = totalWeight > 0 ? Math.round(Math.max(0, Math.min(100, (1 - entropy / maxEntropy) * 140))) : 0;

  return { bearings: bins, gridOrderScore };
}

export async function fetchUrbanDataset(
  bbox: BBox,
  options?: { signal?: AbortSignal; majorRoadsOnly?: boolean }
): Promise<{ dataset: UrbanDataset; fromCache: boolean }> {
  const majorOnly = Boolean(options?.majorRoadsOnly);
  const cacheKey = `osm:${majorOnly ? 'major:' : 'all:'}${bbox.map((v) => v.toFixed(4)).join(',')}`;
  const cached = await getCachedOsm<UrbanDataset>(cacheKey);
  if (cached) {
    return { dataset: cached, fromCache: true };
  }

  const [w, s, e, n] = bbox;
  const areaKm2 = estimateBBoxAreaKm2(bbox);
  const hwRegex = majorOnly
    ? areaKm2 > 450
      ? '^(motorway|trunk|primary|secondary)$'
      : '^(motorway|trunk|primary|secondary|tertiary)$'
    : '^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street)$';
  const query = `[out:json][timeout:60];
(
  way["highway"~"${hwRegex}"](${s},${w},${n},${e});
  way["waterway"~"^(river|canal|stream)$"](${s},${w},${n},${e});
);
out body geom;`;

  let lastErr: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: options?.signal,
      });
      if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
      const json = (await res.json()) as {
        elements?: Array<{
          type: string;
          tags?: Record<string, string>;
          geometry?: Array<{ lon: number; lat: number }>;
        }>;
      };

      const ways: OsmPolyline[] = [];
      for (const el of json.elements ?? []) {
        if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
        const kind = classifyWay(el.tags);
        if (!kind) continue;
        ways.push({
          kind,
          coords: el.geometry.map((pt) => [pt.lon, pt.lat]),
        });
      }

      const { bearings, gridOrderScore } = computeBearingHistogram(ways);
      const dataset: UrbanDataset = {
        bbox,
        ways,
        bearings,
        gridOrderScore,
        fetchedAt: Date.now(),
      };
      void putCachedOsm(cacheKey, dataset);
      return { dataset, fromCache: false };
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Failed to fetch OpenStreetMap data');
}
