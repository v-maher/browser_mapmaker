import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type {
  BBox,
  DemGrid,
  DownloadEstimate,
  DownloadProgress,
  ElevationPoint,
  ResolutionPreset,
} from '../types';
import { getCachedTile, putCachedTile } from './storage';
import { fetchWaterMask } from './waterMask';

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
  draft: 700,
  standard: 1400,
  print: 2800,
};

const MAX_TILES_FOR_PRESET: Record<ResolutionPreset, number> = {
  draft: 25,
  standard: 75,
  print: 160,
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

  const gridWidth = Math.max(64, Math.round(rawW * scale));
  const gridHeight = Math.max(64, Math.round(rawH * scale));
  const midLat = (south + north) / 2;
  const widthMeters = Math.abs(east - west) * 111320 * Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
  const metersPerPixel = Math.max(1, Math.round(widthMeters / gridWidth));

  return {
    zoom: chosenZoom,
    tileCount,
    estimatedMB: Number(((tileCount * AVG_TILE_KB) / 1024).toFixed(1)),
    gridWidth,
    gridHeight,
    metersPerPixel,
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
 * Clean 1-pixel / thin-seam AWS Mapzen Terrarium corruption (e.g. 5,000ft seams in flat farmland)
 * directly on a raw 256x256 tile BEFORE bilinear resampling can smear them into 2x2 blocks.
 */
function despikeRawTile(grid: Float32Array, z: number): Float32Array {
  const out = new Float32Array(grid);
  const w = TILE_SIZE;
  const h = TILE_SIZE;
  const hardThresh = z >= 12 ? 75 : z >= 9 ? 140 : 260;
  const buf = new Float32Array(9);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const v = grid[idx];
      if (Number.isNaN(v)) continue;

      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const rOff = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const nv = grid[rOff + nx];
          if (!Number.isNaN(nv)) buf[cnt++] = nv;
        }
      }
      if (cnt < 4) continue;

      // Insertion sort <=9 elements in-place (zero GC pressure)
      for (let i = 1; i < cnt; i++) {
        const key = buf[i];
        let j = i - 1;
        while (j >= 0 && buf[j] > key) {
          buf[j + 1] = buf[j];
          j--;
        }
        buf[j + 1] = key;
      }
      const med = buf[cnt >> 1];
      const diff = Math.abs(v - med);
      if (diff > hardThresh) {
        out[idx] = med;
      } else if (diff > 45) {
        let nearMed = 0;
        for (let i = 0; i < cnt; i++) {
          if (Math.abs(buf[i] - med) < 35) nearMed++;
        }
        if (nearMed >= 5) out[idx] = med;
      }
    }
  }
  return out;
}

/**
 * Fetch Terrarium elevation tiles (with IndexedDB caching, concurrency, live progress & cancel),
 * despike raw 256x256 tiles before resampling, stitch into a cropped DemGrid, and refine extrema.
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

  // Decode each 256x256 tile 1:1 into a Float32Array meter mosaic (NEVER resample Terrarium RGB via drawImage!)
  const mosaicW = cols * TILE_SIZE;
  const mosaicH = rows * TILE_SIZE;
  const mosaicMeters = new Float32Array(mosaicW * mosaicH);
  mosaicMeters.fill(NaN);

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = TILE_SIZE;
  tileCanvas.height = TILE_SIZE;
  const tctx = tileCanvas.getContext('2d', { willReadFrequently: true })!;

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
      // colorSpaceConversion: 'none' guarantees bit-exact Terrarium RGB channels
      const bmp = await createImageBitmap(blob, {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      });
      tctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
      tctx.drawImage(bmp, 0, 0, TILE_SIZE, TILE_SIZE);
      bmp.close();

      const tRgba = tctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
      const rawTile = new Float32Array(TILE_SIZE * TILE_SIZE);
      rawTile.fill(NaN);
      for (let i = 0; i < TILE_SIZE * TILE_SIZE; i++) {
        const p = i * 4;
        if (tRgba[p + 3] < 250) continue;
        const elev = tRgba[p] * 256 + tRgba[p + 1] + tRgba[p + 2] / 256 - 32768;
        if (elev >= -11000 && elev <= 9000) rawTile[i] = elev;
      }

      // Despike raw tile BEFORE bilinear resampling so Terrarium seam glitches never smear!
      const cleanTile = despikeRawTile(rawTile, z);
      const baseX = tile.col * TILE_SIZE;
      const baseY = tile.row * TILE_SIZE;

      for (let ty = 0; ty < TILE_SIZE; ty++) {
        const dstRow = (baseY + ty) * mosaicW + baseX;
        const srcRow = ty * TILE_SIZE;
        for (let tx = 0; tx < TILE_SIZE; tx++) {
          mosaicMeters[dstRow + tx] = cleanTile[srcRow + tx];
        }
      }

      completed++;
      report();
    }
  };

  // Launch OpenFreeMap vector water-mask fetch concurrently with Terrarium DEM tiles
  const waterMaskPromise = fetchWaterMask(bbox, est.gridWidth, est.gridHeight, signal);

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tiles.length) }, () => worker()));
  const waterMask = await waterMaskPromise;

  // Resample directly in Float32 meters (bilinear) to exact BBox and output grid dimensions
  const n = Math.pow(2, z);
  const mosaicLeftPx = ((west + 180) / 360) * n * TILE_SIZE - x0 * TILE_SIZE;
  const mosaicRightPx = ((east + 180) / 360) * n * TILE_SIZE - x0 * TILE_SIZE;
  const mosaicTopPx = latToMercatorY(north) * n * TILE_SIZE - y0 * TILE_SIZE;
  const mosaicBottomPx = latToMercatorY(south) * n * TILE_SIZE - y0 * TILE_SIZE;

  const cropW = Math.max(1, mosaicRightPx - mosaicLeftPx);
  const cropH = Math.max(1, mosaicBottomPx - mosaicTopPx);

  const w = est.gridWidth;
  const h = est.gridHeight;
  const mask = buildPolygonMask(geometry, bbox, w, h);
  const totalPx = w * h;
  const elevations = new Float32Array(totalPx);

  let minElev = Infinity;
  let maxElev = -Infinity;

  for (let gy = 0; gy < h; gy++) {
    const sy = mosaicTopPx + ((gy + 0.5) / h) * cropH;
    const iy = Math.max(0, Math.min(mosaicH - 1, Math.floor(sy)));
    const iy1 = Math.min(mosaicH - 1, iy + 1);
    const fy = Math.max(0, Math.min(1, sy - iy));
    const dstRow = gy * w;

    for (let gx = 0; gx < w; gx++) {
      const idx = dstRow + gx;
      if (mask[idx] === 0) {
        elevations[idx] = NaN;
        continue;
      }
      const sx = mosaicLeftPx + ((gx + 0.5) / w) * cropW;
      const ix = Math.max(0, Math.min(mosaicW - 1, Math.floor(sx)));
      const ix1 = Math.min(mosaicW - 1, ix + 1);
      const fx = Math.max(0, Math.min(1, sx - ix));

      const v00 = mosaicMeters[iy * mosaicW + ix];
      const v10 = mosaicMeters[iy * mosaicW + ix1];
      const v01 = mosaicMeters[iy1 * mosaicW + ix];
      const v11 = mosaicMeters[iy1 * mosaicW + ix1];

      let val: number;
      if (!Number.isNaN(v00) && !Number.isNaN(v10) && !Number.isNaN(v01) && !Number.isNaN(v11)) {
        const top = v00 + (v10 - v00) * fx;
        const bot = v01 + (v11 - v01) * fx;
        val = top + (bot - top) * fy;
      } else {
        // Fallback to nearest valid corner
        val = !Number.isNaN(v00) ? v00 : !Number.isNaN(v10) ? v10 : !Number.isNaN(v01) ? v01 : v11;
      }
      elevations[idx] = val;
    }
  }

  // Fast single-pixel radar pit/spike filter
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const v = elevations[idx];
      if (Number.isNaN(v)) continue;
      const n1 = elevations[idx - 1];
      const n2 = elevations[idx + 1];
      const n3 = elevations[idx - w];
      const n4 = elevations[idx + w];
      let nMin = Infinity;
      let nMax = -Infinity;
      let nSum = 0;
      let nCnt = 0;
      if (!Number.isNaN(n1)) { nMin = Math.min(nMin, n1); nMax = Math.max(nMax, n1); nSum += n1; nCnt++; }
      if (!Number.isNaN(n2)) { nMin = Math.min(nMin, n2); nMax = Math.max(nMax, n2); nSum += n2; nCnt++; }
      if (!Number.isNaN(n3)) { nMin = Math.min(nMin, n3); nMax = Math.max(nMax, n3); nSum += n3; nCnt++; }
      if (!Number.isNaN(n4)) { nMin = Math.min(nMin, n4); nMax = Math.max(nMax, n4); nSum += n4; nCnt++; }
      if (nCnt >= 3 && (v < nMin - 250 || v > nMax + 400)) {
        elevations[idx] = nSum / nCnt;
      }
    }
  }

  // Compute a fast P0.05 sanity floor (~20k samples) to reject tiny SRTM radar-reflection
  // river dips (e.g. 20ft/65ft positive radar pits in Nepal's 194ft Terai plains)
  const sampleVals: number[] = [];
  const sampleStride = Math.max(1, Math.floor(totalPx / 25000));
  for (let i = 0; i < totalPx; i += sampleStride) {
    const v = elevations[i];
    if (!Number.isNaN(v)) sampleVals.push(v);
  }
  sampleVals.sort((a, b) => a - b);
  const p005 =
    sampleVals.length > 200
      ? sampleVals[Math.max(0, Math.floor(sampleVals.length * 0.0005))]
      : -Infinity;
  // Allow real valleys up to 25m (~82ft) below P0.05, but reject deeper tiny SRTM noise pits
  const minSanityFloor = Number.isFinite(p005) ? p005 - 25 : -Infinity;

  // Detect tiny stray negative SRTM riverbed glitches (<0.08% of valid pixels below 0m)
  let totalValid = 0;
  let totalNeg = 0;
  for (let i = 0; i < totalPx; i++) {
    const v = elevations[i];
    if (Number.isNaN(v)) continue;
    totalValid++;
    if (v < 0) totalNeg++;
  }
  const ignoreStrayNegatives = totalValid > 0 && totalNeg > 0 && totalNeg / totalValid < 0.0008;
  const effectiveMinFloor = ignoreStrayNegatives ? Math.max(0, minSanityFloor) : minSanityFloor;

  // Divide grid into a 12x12 spatial grid to find top spatially distinct mountain ranges & valley floors
  const GRID_N = 12;
  const cellMaxVal = new Float32Array(GRID_N * GRID_N).fill(-Infinity);
  const cellMaxIdx = new Int32Array(GRID_N * GRID_N).fill(-1);
  const cellMinVal = new Float32Array(GRID_N * GRID_N).fill(Infinity);
  const cellMinIdx = new Int32Array(GRID_N * GRID_N).fill(-1);

  let minIdx = -1;
  let maxIdx = -1;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    const cy = Math.min(GRID_N - 1, Math.floor((y / h) * GRID_N));
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const v = elevations[i];
      if (Number.isNaN(v)) continue;
      const cx = Math.min(GRID_N - 1, Math.floor((x / w) * GRID_N));
      const cIdx = cy * GRID_N + cx;

      if (v > maxElev) {
        maxElev = v;
        maxIdx = i;
      }
      if (v > cellMaxVal[cIdx]) {
        cellMaxVal[cIdx] = v;
        cellMaxIdx[cIdx] = i;
      }

      if (v < effectiveMinFloor) continue;

      if (v < minElev) {
        minElev = v;
        minIdx = i;
      }
      if (v < cellMinVal[cIdx]) {
        cellMinVal[cIdx] = v;
        cellMinIdx[cIdx] = i;
      }
    }
  }

  // Fallback if region is tiny (<3px wide)
  if (!Number.isFinite(minElev)) {
    for (let i = 0; i < totalPx; i++) {
      const v = elevations[i];
      if (Number.isNaN(v)) continue;
      if (v < minElev) { minElev = v; minIdx = i; }
      if (v > maxElev) { maxElev = v; maxIdx = i; }
    }
  }
  if (!Number.isFinite(minElev)) {
    minElev = 0;
    maxElev = 1000;
  }

  const idxToLonLat = (idx: number): [number, number] => {
    const gx = idx % w;
    const gy = Math.floor(idx / w);
    const lon = west + ((gx + 0.5) / w) * (east - west);
    const mercN = latToMercatorY(north);
    const mercS = latToMercatorY(south);
    const mercY = mercN + ((gy + 0.5) / h) * (mercS - mercN);
    const nRad = Math.PI * (1 - 2 * mercY);
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(nRad) - Math.exp(-nRad)));
    return [lon, lat];
  };

  let exactHigh: ElevationPoint | undefined;
  let exactLow: ElevationPoint | undefined;

  if (z < 12 && maxIdx >= 0 && minIdx >= 0 && !signal?.aborted) {
    // Stage 1: Refine Top-8 spatially distinct peak clusters & Top-4 valley clusters at z12 (~30m/px)
    // z12 covers 4x wider area than z13 so sharp summits inside broad ranges are always captured!
    const peakCands = Array.from({ length: GRID_N * GRID_N }, (_, c) => ({
      val: cellMaxVal[c],
      idx: cellMaxIdx[c],
    }))
      .filter((c) => c.idx >= 0)
      .sort((a, b) => b.val - a.val)
      .slice(0, 8);

    const lowCands = Array.from({ length: GRID_N * GRID_N }, (_, c) => ({
      val: cellMinVal[c],
      idx: cellMinIdx[c],
    }))
      .filter((c) => c.idx >= 0)
      .sort((a, b) => a.val - b.val)
      .slice(0, 4);

    const [highResults, lowResults] = await Promise.all([
      Promise.all(
        peakCands.map((c) => {
          const [lon, lat] = idxToLonLat(c.idx);
          return refineExtremaAtZoom(lon, lat, 12, 'max', geometry, bbox, signal);
        })
      ),
      Promise.all(
        lowCands.map((c) => {
          const [lon, lat] = idxToLonLat(c.idx);
          return refineExtremaAtZoom(lon, lat, 12, 'min', geometry, bbox, signal, effectiveMinFloor);
        })
      ),
    ]);

    let bestHigh: ElevationPoint | undefined;
    for (const r of highResults) {
      if (r && (!bestHigh || r.elevMeters > bestHigh.elevMeters)) bestHigh = r;
    }
    let bestLow: ElevationPoint | undefined;
    for (const r of lowResults) {
      if (r && (!bestLow || r.elevMeters < bestLow.elevMeters)) bestLow = r;
    }

    // Stage 2: 1 extra z13 (~15m/px) tile on the winning peak to nail razor-sharp spires (e.g. Granite Peak)
    if (bestHigh && !signal?.aborted) {
      const z13Peak = await refineExtremaAtZoom(
        bestHigh.lon,
        bestHigh.lat,
        13,
        'max',
        geometry,
        bbox,
        signal
      );
      if (z13Peak && z13Peak.elevMeters >= bestHigh.elevMeters - 10) {
        bestHigh = z13Peak;
      }
    }

    // Always trust the despiked high-res verified extrema directly (never let coarse seams override!)
    if (bestHigh) {
      exactHigh = bestHigh;
      maxElev = bestHigh.elevMeters;
    }
    if (bestLow) {
      exactLow = bestLow;
      minElev = bestLow.elevMeters;
    }
  } else if (maxIdx >= 0 && minIdx >= 0) {
    const [hiLon, hiLat] = idxToLonLat(maxIdx);
    const [loLon, loLat] = idxToLonLat(minIdx);
    exactHigh = { lon: hiLon, lat: hiLat, elevMeters: maxElev };
    exactLow = { lon: loLon, lat: loLat, elevMeters: minElev };
  }

  return {
    width: est.gridWidth,
    height: est.gridHeight,
    elevations,
    mask,
    waterMask,
    bbox,
    minElev,
    maxElev,
    zoom: z,
    exactHigh,
    exactLow,
  };
}

/**
 * Fetch a single high-resolution Terrarium tile (z12 or z13) around a candidate peak or valley,
 * despike the raw 256x256 tile, mask via fast <2ms Canvas2D rasterization, and return exact elevation.
 */
async function refineExtremaAtZoom(
  lon: number,
  lat: number,
  z: number,
  mode: 'max' | 'min',
  geometry: Feature<Polygon | MultiPolygon> | undefined,
  bbox: BBox,
  signal?: AbortSignal,
  minFloor = -Infinity
): Promise<ElevationPoint | null> {
  const tx = Math.max(0, Math.min(Math.pow(2, z) - 1, lonToTileX(lon, z)));
  const ty = Math.max(0, Math.min(Math.pow(2, z) - 1, latToTileY(lat, z)));
  const cacheKey = `terrarium/${z}/${tx}/${ty}`;

  try {
    let blob = await getCachedTile(cacheKey);
    if (!blob) {
      const url = `${TERRARIUM_URL}/${z}/${tx}/${ty}.png`;
      const res = await fetch(url, { signal, mode: 'cors' });
      if (!res.ok) return null;
      blob = await res.blob();
      void putCachedTile(cacheKey, blob);
    }
    if (signal?.aborted) return null;

    const bmp = await createImageBitmap(blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const c = document.createElement('canvas');
    c.width = TILE_SIZE;
    c.height = TILE_SIZE;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0, TILE_SIZE, TILE_SIZE);
    bmp.close();

    const rgba = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
    const rawGrid = new Float32Array(TILE_SIZE * TILE_SIZE);
    rawGrid.fill(NaN);

    for (let i = 0; i < TILE_SIZE * TILE_SIZE; i++) {
      const p = i * 4;
      if (rgba[p + 3] < 250) continue;
      const elev = rgba[p] * 256 + rgba[p + 1] + rgba[p + 2] / 256 - 32768;
      if (elev >= -11000 && elev <= 9000) rawGrid[i] = elev;
    }

    const grid = despikeRawTile(rawGrid, z);

    const tileW = tileXToLon(tx, z);
    const tileE = tileXToLon(tx + 1, z);
    const tileN = tileYToLat(ty, z);
    const tileS = tileYToLat(ty + 1, z);
    const tileBBox: BBox = [tileW, tileS, tileE, tileN];
    const [bW, bS, bE, bN] = bbox;

    const tileMask = buildPolygonMask(geometry, tileBBox, TILE_SIZE, TILE_SIZE);

    let bestVal = mode === 'max' ? -Infinity : Infinity;
    let bestLon = lon;
    let bestLat = lat;
    const n = Math.pow(2, z);

    for (let py = 1; py < TILE_SIZE - 1; py++) {
      const mercY = (ty + (py + 0.5) / TILE_SIZE) / n;
      const nRad = Math.PI * (1 - 2 * mercY);
      const pLat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(nRad) - Math.exp(-nRad)));
      if (pLat < bS || pLat > bN) continue;

      const rowOff = py * TILE_SIZE;
      for (let px = 1; px < TILE_SIZE - 1; px++) {
        const idx = rowOff + px;
        if (tileMask[idx] === 0) continue;
        const v = grid[idx];
        if (Number.isNaN(v)) continue;
        if (mode === 'min' && v < minFloor) continue;

        const isBetter = mode === 'max' ? v > bestVal : v < bestVal;
        if (!isBetter) continue;

        const pLon = tileW + ((px + 0.5) / TILE_SIZE) * (tileE - tileW);
        if (pLon < bW || pLon > bE) continue;

        bestVal = v;
        bestLon = pLon;
        bestLat = pLat;
      }
    }

    if (!Number.isFinite(bestVal)) return null;
    return { lon: bestLon, lat: bestLat, elevMeters: bestVal };
  } catch {
    return null;
  }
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
