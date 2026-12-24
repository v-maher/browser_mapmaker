import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { BBox } from '../types';
import { getCachedTile, putCachedTile } from './storage';
import { latToTileY, lonToTileX } from './demEngine';

const OPENFREEMAP_TILEJSON = 'https://tiles.openfreemap.org/planet';
let cachedTemplate: string | null = null;

async function getWaterTileTemplate(signal?: AbortSignal): Promise<string> {
  if (cachedTemplate) return cachedTemplate;
  const res = await fetch(OPENFREEMAP_TILEJSON, { signal, mode: 'cors' });
  if (!res.ok) throw new Error(`OpenFreeMap TileJSON HTTP ${res.status}`);
  const json = (await res.json()) as { tiles?: string[] };
  if (!json.tiles || json.tiles.length === 0) {
    throw new Error('OpenFreeMap TileJSON missing tile URL template');
  }
  cachedTemplate = json.tiles[0];
  return cachedTemplate;
}

function latToMercatorY(lat: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function chooseWaterZoom(bbox: BBox): number {
  const [w, s, e, n] = bbox;
  const maxTiles = 25;
  let chosen = 4;
  for (let z = 4; z <= 13; z++) {
    const cols = Math.max(1, lonToTileX(e, z) - lonToTileX(w, z) + 1);
    const rows = Math.max(1, latToTileY(s, z) - latToTileY(n, z) + 1);
    if (cols * rows <= maxTiles) {
      chosen = z;
    } else {
      break;
    }
  }
  return chosen;
}

/**
 * Fetch OpenFreeMap CDN vector tiles' `water` polygon layer (oceans, harbors, bays, Great Lakes,
 * rivers) and rasterize a crisp binary water mask (1 = water, 0 = land) at exact DEM dimensions.
 * Handles islands inside water (Manhattan, Staten Island, Aruba, Long Island) via MVT evenodd winding.
 */
export async function fetchWaterMask(
  bbox: BBox,
  width: number,
  height: number,
  signal?: AbortSignal
): Promise<Uint8Array | undefined> {
  try {
    const template = await getWaterTileTemplate(signal);
    const z = chooseWaterZoom(bbox);
    const [west, south, east, north] = bbox;
    const n = Math.pow(2, z);

    const x0 = Math.max(0, lonToTileX(west, z));
    const x1 = Math.min(n - 1, lonToTileX(east, z));
    const y0 = Math.max(0, latToTileY(north, z));
    const y1 = Math.min(n - 1, latToTileY(south, z));

    const tiles: Array<{ x: number; y: number }> = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        tiles.push({ x, y });
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#ffffff';

    const mercN = latToMercatorY(north);
    const mercS = latToMercatorY(south);
    const mercSpanY = Math.max(1e-9, mercS - mercN);
    const spanLon = Math.max(1e-9, east - west);

    const tileBuffers = new Map<string, ArrayBuffer>();
    const CONCURRENCY = 6;
    let cursor = 0;

    const worker = async () => {
      while (cursor < tiles.length) {
        if (signal?.aborted) return;
        const t = tiles[cursor++];
        const cacheKey = `ofm-pbf/${z}/${t.x}/${t.y}`;
        let blob = await getCachedTile(cacheKey);
        if (!blob) {
          const url = template
            .replace('{z}', String(z))
            .replace('{x}', String(t.x))
            .replace('{y}', String(t.y));
          const res = await fetch(url, { signal, mode: 'cors' });
          if (!res.ok) continue;
          blob = await res.blob();
          void putCachedTile(cacheKey, blob);
        }
        const buf = await blob.arrayBuffer();
        if (buf.byteLength > 0) {
          tileBuffers.set(`${t.x}/${t.y}`, buf);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tiles.length) }, () => worker()));
    if (signal?.aborted) return undefined;

    // Rasterize each tile clipped cleanly to its exact tile bounds (prevents MVT buffer double-fill)
    for (const t of tiles) {
      const buf = tileBuffers.get(`${t.x}/${t.y}`);
      if (!buf) continue;

      const vt = new VectorTile(new PbfReader(new Uint8Array(buf)) as never);
      const waterLayer = vt.layers['water'];
      if (!waterLayer || waterLayer.length === 0) continue;

      const extent = waterLayer.extent || 4096;
      const tileLonW = (t.x / n) * 360 - 180;
      const tileLonE = ((t.x + 1) / n) * 360 - 180;
      const tileMercN = t.y / n;
      const tileMercS = (t.y + 1) / n;

      const clipX0 = ((tileLonW - west) / spanLon) * width;
      const clipX1 = ((tileLonE - west) / spanLon) * width;
      const clipY0 = ((tileMercN - mercN) / mercSpanY) * height;
      const clipY1 = ((tileMercS - mercN) / mercSpanY) * height;

      const tilePxW = clipX1 - clipX0;
      const tilePxH = clipY1 - clipY0;

      ctx.save();
      ctx.beginPath();
      // Slight 0.5px overlap prevents hairline anti-alias cracks along tile boundaries
      ctx.rect(clipX0 - 0.5, clipY0 - 0.5, tilePxW + 1, tilePxH + 1);
      ctx.clip();

      for (let i = 0; i < waterLayer.length; i++) {
        const feat = waterLayer.feature(i);
        if (feat.type !== 3) continue; // Polygon only
        const rings = feat.loadGeometry();
        if (!rings || rings.length === 0) continue;

        ctx.beginPath();
        for (const ring of rings) {
          for (let k = 0; k < ring.length; k++) {
            const pt = ring[k];
            const px = clipX0 + (pt.x / extent) * tilePxW;
            const py = clipY0 + (pt.y / extent) * tilePxH;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        }
        ctx.fill('evenodd');
      }
      ctx.restore();
    }

    const rgba = ctx.getImageData(0, 0, width, height).data;
    const out = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i++) {
      out[i] = rgba[i * 4 + 3] > 127 ? 1 : 0;
    }
    return out;
  } catch {
    return undefined;
  }
}
