import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type {
  BBox,
  DemGrid,
  DownloadEstimate,
  DownloadProgress,
  ResolutionPreset,
} from '../types';
import { getCachedTile, putCachedTile } from './storage';

const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const TILE_SIZE = 256;
const AVG_TILE_KB = 42; // Empirical average Terrarium PNG size

export function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * Math.pow(2, z));
}

export function latToTileY(lat: number, z: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z)
  );
}

export function tileXToLon(x: number, z: number): number {
  return (x / Math.pow(2, z)) * 360 - 180;
}

export function tileYToLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function latToMercatorY(lat: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

const TARGET_MAX_DIM: Record<ResolutionPreset, number> = {
  draft: 600,
  standard: 1200,
  print: 2200,
};

const MAX_TILES_FOR_PRESET: Record<ResolutionPreset, number> = {
  draft: 25,
  standard: 80,
  print: 220,
};

/**
 * Pick an optimal Terrarium zoom level for the given BBox and resolution preset,
 * returning exact tile count and estimated download MB before fetching.
 */
export function estimateDemDownload(bbox: BBox, preset: ResolutionPreset): DownloadEstimate {
  const [west, south, east, north] = bbox;
  const maxTiles = MAX_TILES_FOR_PRESET[preset];
  const targetDim = TARGET_MAX_DIM[preset];

  let chosenZoom = 3;
  for (let z = 3; z <= 13; z++) {
    const x0 = lonToTileX(west, z);
    const x1 = lonToTileX(east, z);
    const y0 = latToTileY(north, z);
    const y1 = latToTileY(south, z);
    const cols = Math.max(1, x1 - x0 + 1);
    const rows = Math.max(1, y1 - y0 + 1);
    const count = cols * rows;
    if (count <= maxTiles) {
      chosenZoom = z;
      if (Math.max(cols, rows) * TILE_SIZE >= targetDim) {
        break;
      }
    } else {
      break;
    }
  }

  const x0 = lonToTileX(west, chosenZoom);
  const x1 = lonToTileX(east, chosenZoom);
  const y0 = latToTileY(north, chosenZoom);
  const y1 = latToTileY(south, chosenZoom);
  const tileCount = Math.max(1, x1 - x0 + 1) * Math.max(1, y1 - y0 + 1);

  // Compute output grid aspect ratio in Web Mercator space
  const mercW = Math.max(1e-6, (east - west) / 360);
  const mercH = Math.max(1e-6, Math.abs(latToMercatorY(south) - latToMercatorY(north)));
  const rawW = mercW * Math.pow(2, chosenZoom) * TILE_SIZE;
  const rawH = mercH * Math.pow(2, chosenZoom) * TILE_SIZE;
  const scale = Math.min(1, targetDim / Math.max(rawW, rawH));

  return {
    zoom: chosenZoom,
    tileCount,
    estimatedMB: Number(((tileCount * AVG_TILE_KB) / 1024).toFixed(1)),
    gridWidth: Math.max(64, Math.round(rawW * scale)),
    gridHeight: Math.max(64, Math.round(rawH * scale)),
  };
}

/**
 * Rasterize a GeoJSON Polygon/MultiPolygon into a binary Uint8Array mask at exact grid dimensions.
 */
export function buildPolygonMask(
  geometry: Feature<Polygon | MultiPolygon> | undefined,
  bbox: BBox,
  width: number,
  height: number
): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (!geometry) {
    mask.fill(1);
    return mask;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#ffffff';

  const [west, south, east, north] = bbox;
  const mercN = latToMercatorY(north);
  const mercS = latToMercatorY(south);
  const mercSpanY = Math.max(1e-9, mercS - mercN);
  const spanX = Math.max(1e-9, east - west);

  const projectX = (lon: number) => ((lon - west) / spanX) * width;
  const projectY = (lat: number) => ((latToMercatorY(lat) - mercN) / mercSpanY) * height;

  const drawPolygon = (rings: number[][][]) => {
    ctx.beginPath();
    for (const ring of rings) {
      ring.forEach(([lon, lat], idx) => {
        const x = projectX(lon);
        const y = projectY(lat);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
    }
    ctx.fill('evenodd');
  };

  if (geometry.geometry.type === 'Polygon') {
    drawPolygon(geometry.geometry.coordinates);
  } else if (geometry.geometry.type === 'MultiPolygon') {
    for (const poly of geometry.geometry.coordinates) {
      drawPolygon(poly);
    }
  }

  const imgData = ctx.getImageData(0, 0, width, height).data;
  for (let i = 0; i < width * height; i++) {
    mask[i] = imgData[i * 4 + 3] > 127 ? 1 : 0;
  }
  return mask;
}

/**
 * Fetch Terrarium elevation tiles (with IndexedDB caching, concurrency, live progress & cancel),
 * stitch into a cropped DemGrid, and apply optional GeoJSON boundary mask.
 */
export async function fetchDemGrid(options: {
  bbox: BBox;
  preset: ResolutionPreset;
  geometry?: Feature<Polygon | MultiPolygon>;
  label?: string;
  signal?: AbortSignal;
  onProgress?: (p: DownloadProgress) => void;
}): Promise<DemGrid> {
  const { bbox, preset, geometry, label = 'Downloading elevation tiles', signal, onProgress } = options;
  const est = estimateDemDownload(bbox, preset);
  const z = est.zoom;
  const [west, south, east, north] = bbox;

  const x0 = Math.max(0, lonToTileX(west, z));
  const x1 = Math.min(Math.pow(2, z) - 1, lonToTileX(east, z));
  const y0 = Math.max(0, latToTileY(north, z));
  const y1 = Math.min(Math.pow(2, z) - 1, latToTileY(south, z));

  const cols = x1 - x0 + 1;
  const rows = y1 - y0 + 1;
  const tiles: Array<{ z: number; x: number; y: number; col: number; row: number }> = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      tiles.push({ z, x, y, col: x - x0, row: y - y0 });
    }
  }

  const total = tiles.length;
  let completed = 0;
  let cachedHits = 0;
  let bytesDownloaded = 0;
  const startTime = performance.now();

  const report = () => {
    const elapsedSec = (performance.now() - startTime) / 1000;
    const remaining = total - completed;
    const rate = completed > 0 ? completed / Math.max(0.1, elapsedSec) : 0;
    const etaSeconds = rate > 0 && remaining > 0 ? Math.ceil(remaining / rate) : null;
    onProgress?.({
      active: completed < total,
      label,
      completed,
      total,
      cachedHits,
      bytesDownloaded,
      etaSeconds,
    });
  };
  report();

  // Stitch into an offscreen tile mosaic canvas
  const mosaic = document.createElement('canvas');
  mosaic.width = cols * TILE_SIZE;
  mosaic.height = rows * TILE_SIZE;
  const mctx = mosaic.getContext('2d', { willReadFrequently: true })!;
  // Fill with sea-level Terrarium encoding (32768 -> R=128, G=0, B=0)
  mctx.fillStyle = 'rgb(128, 0, 0)';
  mctx.fillRect(0, 0, mosaic.width, mosaic.height);

  const CONCURRENCY = 6;
  let cursor = 0;

  const worker = async () => {
    while (cursor < tiles.length) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const tile = tiles[cursor++];
      const cacheKey = `terrarium/${tile.z}/${tile.x}/${tile.y}`;
      let blob = await getCachedTile(cacheKey);
      if (blob) {
        cachedHits++;
      } else {
        const url = `${TERRARIUM_URL}/${tile.z}/${tile.x}/${tile.y}.png`;
        const res = await fetch(url, { signal, mode: 'cors' });
        if (!res.ok) {
          completed++;
          report();
          continue;
        }
        blob = await res.blob();
        bytesDownloaded += blob.size;
        void putCachedTile(cacheKey, blob);
      }

      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const bmp = await createImageBitmap(blob);
      mctx.drawImage(bmp, tile.col * TILE_SIZE, tile.row * TILE_SIZE);
      bmp.close();

      completed++;
      report();
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tiles.length) }, () => worker()));

  // Crop & resample mosaic to exact BBox and output grid dimensions
  const n = Math.pow(2, z);
  const mosaicLeftPx = ((west + 180) / 360) * n * TILE_SIZE - x0 * TILE_SIZE;
  const mosaicRightPx = ((east + 180) / 360) * n * TILE_SIZE - x0 * TILE_SIZE;
  const mosaicTopPx = latToMercatorY(north) * n * TILE_SIZE - y0 * TILE_SIZE;
  const mosaicBottomPx = latToMercatorY(south) * n * TILE_SIZE - y0 * TILE_SIZE;

  const cropW = Math.max(1, mosaicRightPx - mosaicLeftPx);
  const cropH = Math.max(1, mosaicBottomPx - mosaicTopPx);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = est.gridWidth;
  outCanvas.height = est.gridHeight;
  const octx = outCanvas.getContext('2d', { willReadFrequently: true })!;
  // Use nearest-neighbor (imageSmoothingEnabled = false) so Terrarium RGB channels aren't blended into corrupted elevations!
  octx.imageSmoothingEnabled = false;
  octx.drawImage(
    mosaic,
    mosaicLeftPx,
    mosaicTopPx,
    cropW,
    cropH,
    0,
    0,
    est.gridWidth,
    est.gridHeight
  );

  const rgba = octx.getImageData(0, 0, est.gridWidth, est.gridHeight).data;
  const mask = buildPolygonMask(geometry, bbox, est.gridWidth, est.gridHeight);
  const totalPx = est.gridWidth * est.gridHeight;
  const elevations = new Float32Array(totalPx);

  let minElev = Infinity;
  let maxElev = -Infinity;

  for (let i = 0; i < totalPx; i++) {
    if (mask[i] === 0) {
      elevations[i] = NaN;
      continue;
    }
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const elevMeters = r * 256 + g + b / 256 - 32768;
    elevations[i] = elevMeters;
    if (elevMeters < minElev) minElev = elevMeters;
    if (elevMeters > maxElev) maxElev = elevMeters;
  }

  if (!Number.isFinite(minElev)) {
    minElev = 0;
    maxElev = 1000;
  }

  return {
    width: est.gridWidth,
    height: est.gridHeight,
    elevations,
    mask,
    bbox,
    minElev,
    maxElev,
    zoom: z,
  };
}

/**
 * Helper to create a latitude-corrected equal-km² square bounding box around a (lon, lat) center.
 */
export function squareBBoxKm(lon: number, lat: number, widthKm: number): BBox {
  const halfKm = widthKm / 2;
  const dLat = halfKm / 111.32;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLon = halfKm / (111.32 * cosLat);
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}
