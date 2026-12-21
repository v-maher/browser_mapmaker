import { contours } from 'd3-contour';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { CityMarker, DemGrid } from '../types';
import { COLOR_PALETTES, getPaletteLUT } from './colormaps';

export type TerrainStyle = 'hypsometric' | 'ridgeline' | 'contours';
export type ElevationUnit = 'ft' | 'm';

export interface TerrainRenderOptions {
  style: TerrainStyle;
  paletteId: string;
  steppedBands: number; // 0 = continuous (unless palette is stepped)
  hillshade: boolean;
  sunAzimuth: number;   // degrees, e.g. 315
  sunAltitude: number;  // degrees, e.g. 20
  vertExag: number;     // 0.2 - 5.0
  floodEnabled: boolean;
  floodLevelMeters: number;
  maskOcean?: boolean; // Mask out underwater bathymetry (elev <= 0m) so land color scale stays clean
  showBorder: boolean;
  showCities: boolean;
  showHighestPoint?: boolean;
  showLowestPoint?: boolean;
  labelSize?: number; // base font px (default 11)
  showLegend: boolean;
  showTitle: boolean;
  title: string;
  subtitle: string;
  unit: ElevationUnit;
  bgColor: string;
  ridgeLines: number;   // for ridgeline mode (30-120)
  ridgeAmp: number;     // vertical amplitude multiplier
  contourLevels: number; // for contour mode (8-30)
  geometry?: Feature<Polygon | MultiPolygon>;
  cities?: CityMarker[];
  // Optional overrides for shared-scale collages
  vmin?: number;
  vmax?: number;
  seaLevelMask?: boolean;
}

function latToMercatorY(lat: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function overlayBlend(base: number, shade: number): number {
  // base and shade in [0, 1]
  return base < 0.5 ? 2 * base * shade : 1 - 2 * (1 - base) * (1 - shade);
}

/**
 * Compute pixel-space hillshade illumination in [0, 1] using Horn's 3x3 gradient.
 */
function computeHillshade(
  dem: DemGrid,
  azimuthDeg: number,
  altitudeDeg: number,
  vertExag: number
): Float32Array {
  const { width, height, elevations, bbox } = dem;
  const out = new Float32Array(width * height);
  out.fill(0.5);

  // Approximate meters per pixel
  const midLat = (bbox[1] + bbox[3]) / 2;
  const metersPerDegLon = 111320 * Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
  const cellX = Math.max(1, ((bbox[2] - bbox[0]) * metersPerDegLon) / width);
  const cellY = Math.max(1, ((bbox[3] - bbox[1]) * 111320) / height);

  const azRad = ((360 - azimuthDeg + 90) * Math.PI) / 180;
  const altRad = (altitudeDeg * Math.PI) / 180;
  const sinAlt = Math.sin(altRad);
  const cosAlt = Math.cos(altRad);
  const cosAz = Math.cos(azRad);
  const sinAz = Math.sin(azRad);

  const zFactor = vertExag * 2.2;

  for (let y = 1; y < height - 1; y++) {
    const rowOff = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOff + x;
      const center = elevations[idx];
      if (Number.isNaN(center)) continue;

      const tl = Number.isNaN(elevations[idx - width - 1]) ? center : elevations[idx - width - 1];
      const tc = Number.isNaN(elevations[idx - width]) ? center : elevations[idx - width];
      const tr = Number.isNaN(elevations[idx - width + 1]) ? center : elevations[idx - width + 1];
      const ml = Number.isNaN(elevations[idx - 1]) ? center : elevations[idx - 1];
      const mr = Number.isNaN(elevations[idx + 1]) ? center : elevations[idx + 1];
      const bl = Number.isNaN(elevations[idx + width - 1]) ? center : elevations[idx + width - 1];
      const bc = Number.isNaN(elevations[idx + width]) ? center : elevations[idx + width];
      const br = Number.isNaN(elevations[idx + width + 1]) ? center : elevations[idx + width + 1];

      const dzdx = ((tr + 2 * mr + br) - (tl + 2 * ml + bl)) / (8 * cellX);
      const dzdy = ((bl + 2 * bc + br) - (tl + 2 * tc + tr)) / (8 * cellY);

      const nx = -dzdx * zFactor;
      const ny = -dzdy * zFactor;
      const nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);

      const lx = cosAlt * cosAz;
      const ly = cosAlt * sinAz;
      const lz = sinAlt;

      const dot = (nx * lx + ny * ly + nz * lz) / len;
      out[idx] = Math.max(0.12, Math.min(0.95, 0.5 + (dot - 0.5) * 0.9));
    }
  }
  return out;
}

/**
 * Detect 12-nautical-mile maritime polygons (e.g. Aruba, Malta) where >55% of the
 * polygon is open ocean, and crop tightly to the actual land coastline with 8% margin.
 */
function cropMaritimeDemIfNeeded(dem: DemGrid): { dem: DemGrid; isMaritime: boolean } {
  const { width, height, elevations, mask, bbox } = dem;
  let validCount = 0;
  let landCount = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const v = elevations[rowOff + x];
      if (Number.isNaN(v)) continue;
      validCount++;
      if (v > 0) {
        landCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Trigger only when polygon is mostly ocean (>55% water) and has meaningful land
  if (validCount === 0 || landCount < 40 || landCount / validCount >= 0.45) {
    return { dem, isMaritime: false };
  }

  const landW = maxX - minX + 1;
  const landH = maxY - minY + 1;
  const padX = Math.max(4, Math.round(landW * 0.08));
  const padY = Math.max(4, Math.round(landH * 0.08));

  const cx0 = Math.max(0, minX - padX);
  const cx1 = Math.min(width - 1, maxX + padX);
  const cy0 = Math.max(0, minY - padY);
  const cy1 = Math.min(height - 1, maxY + padY);
  const cw = cx1 - cx0 + 1;
  const ch = cy1 - cy0 + 1;

  const newElev = new Float32Array(cw * ch);
  const newMask = new Uint8Array(cw * ch);
  let newMin = Infinity;
  let newMax = -Infinity;

  for (let y = 0; y < ch; y++) {
    const srcOff = (cy0 + y) * width + cx0;
    const dstOff = y * cw;
    for (let x = 0; x < cw; x++) {
      const v = elevations[srcOff + x];
      newElev[dstOff + x] = v;
      newMask[dstOff + x] = mask[srcOff + x];
      if (!Number.isNaN(v) && v > 0) {
        if (v < newMin) newMin = v;
        if (v > newMax) newMax = v;
      }
    }
  }

  const [w, s, e, n] = bbox;
  const newBBox: [number, number, number, number] = [
    w + (cx0 / width) * (e - w),
    n - ((cy1 + 1) / height) * (n - s),
    w + ((cx1 + 1) / width) * (e - w),
    n - (cy0 / height) * (n - s),
  ];

  return {
    isMaritime: true,
    dem: {
      width: cw,
      height: ch,
      elevations: newElev,
      mask: newMask,
      bbox: newBBox,
      minElev: Number.isFinite(newMin) ? newMin : 0,
      maxElev: Number.isFinite(newMax) ? newMax : 100,
      zoom: dem.zoom,
    },
  };
}

/**
 * Returns true only if the DEM genuinely contains ocean/sea pixels (at least 0.5% of
 * valid pixels <= 0 m and bathymetry reaching <= -5 m), preventing stray river or
 * border pixels in landlocked regions (like Arizona) from shifting the color scale.
 */
export function demHasOcean(dem: DemGrid): boolean {
  if (dem.minElev > -5) return false;
  let valid = 0;
  let water = 0;
  for (let i = 0; i < dem.elevations.length; i++) {
    const v = dem.elevations[i];
    if (Number.isNaN(v)) continue;
    valid++;
    if (v <= 0) water++;
  }
  return valid > 0 && water / valid >= 0.005;
}

/**
 * Render a DemGrid onto an HTMLCanvasElement (used for live preview and high-DPI PNG export).
 * scaleFactor > 1 renders crisp upscaled typography, borders, contours, and ridgelines for print.
 */
export function renderTerrainToCanvas(
  canvas: HTMLCanvasElement,
  rawDem: DemGrid,
  opts: TerrainRenderOptions,
  targetSize?: { width: number; height: number },
  scaleFactor = 1
): void {
  const isTransparent = opts.bgColor === 'transparent';
  const effectiveMaskOcean = Boolean(opts.maskOcean && demHasOcean(rawDem));
  const { dem, isMaritime } = effectiveMaskOcean
    ? cropMaritimeDemIfNeeded(rawDem)
    : { dem: rawDem, isMaritime: false };

  const s = Math.max(1, scaleFactor);
  const rawMapW = targetSize ? targetSize.width : Math.round(dem.width * s);
  const uiScale = Math.max(s, rawMapW / 720);

  const padTop = Math.round((opts.showTitle ? 64 : 24) * uiScale);
  const padBottom = Math.round((opts.showLegend ? 72 : 24) * uiScale);
  const padSide = Math.round(28 * uiScale);

  const mapW = targetSize ? targetSize.width - padSide * 2 : Math.round(dem.width * s);
  const mapH = targetSize ? targetSize.height - padTop - padBottom : Math.round(dem.height * s);

  canvas.width = mapW + padSide * 2;
  canvas.height = mapH + padTop + padBottom;

  const ctx = canvas.getContext('2d')!;
  if (isTransparent) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = opts.bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Compute effective land elevation range only when ocean bathymetry is actually present
  const renderOpts: TerrainRenderOptions = { ...opts, maskOcean: effectiveMaskOcean };
  let vmin = renderOpts.vmin ?? dem.minElev;
  let vmax = renderOpts.vmax ?? dem.maxElev;
  if (effectiveMaskOcean && renderOpts.vmin === undefined) {
    let landMin = Infinity;
    let landMax = -Infinity;
    for (let i = 0; i < dem.elevations.length; i++) {
      const v = dem.elevations[i];
      if (!Number.isNaN(v) && v > 0) {
        if (v < landMin) landMin = v;
        if (v > landMax) landMax = v;
      }
    }
    if (Number.isFinite(landMin)) {
      vmin = landMin;
      vmax = Math.max(landMin + 1, landMax);
    }
  }
  const span = Math.max(1, vmax - vmin);

  if (renderOpts.style === 'hypsometric') {
    renderHypsometricLayer(ctx, dem, renderOpts, padSide, padTop, mapW, mapH, vmin, span);
  } else if (renderOpts.style === 'ridgeline') {
    renderRidgelineLayer(ctx, dem, renderOpts, padSide, padTop, mapW, mapH, vmin, span, uiScale);
  } else if (renderOpts.style === 'contours') {
    renderContoursLayer(ctx, dem, renderOpts, padSide, padTop, mapW, mapH, vmin, vmax, uiScale);
  }

  // Draw crisp GeoJSON boundary border (suppressed in ridgeline mode and maritime-cropped islands;
  // when Mask Ocean is active, offshore maritime segments are clipped so only land borders draw)
  if (renderOpts.showBorder && renderOpts.geometry && renderOpts.style !== 'ridgeline' && !isMaritime) {
    drawBoundaryOverlay(
      ctx,
      renderOpts.geometry,
      dem,
      padSide,
      padTop,
      mapW,
      mapH,
      renderOpts.bgColor,
      uiScale,
      effectiveMaskOcean
    );
  }

  // Draw city markers & labels
  const baseLabelSize = renderOpts.labelSize ?? 11;
  if (renderOpts.showCities && renderOpts.cities && renderOpts.cities.length > 0) {
    drawCitiesOverlay(ctx, renderOpts.cities, dem.bbox, padSide, padTop, mapW, mapH, uiScale, baseLabelSize);
  }

  // Draw Highest / Lowest elevation point annotations
  if (renderOpts.showHighestPoint || renderOpts.showLowestPoint) {
    drawExtremaOverlay(ctx, dem, renderOpts, padSide, padTop, mapW, mapH, uiScale, baseLabelSize);
  }

  // Draw Title & Subtitle
  if (renderOpts.showTitle && renderOpts.title) {
    const isLightBg = isColorLight(renderOpts.bgColor);
    ctx.fillStyle = isLightBg ? '#0f172a' : '#f8fafc';
    ctx.font = `700 ${Math.round(22 * uiScale)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(renderOpts.title, canvas.width / 2, Math.round(26 * uiScale));

    if (renderOpts.subtitle) {
      ctx.fillStyle = isLightBg ? '#475569' : '#94a3b8';
      ctx.font = `500 ${Math.round(12 * uiScale)}px "JetBrains Mono", monospace`;
      ctx.fillText(renderOpts.subtitle, canvas.width / 2, Math.round(46 * uiScale));
    }
  }

  // Draw Elevation Colorbar Legend
  if (renderOpts.showLegend) {
    drawLegend(ctx, renderOpts, vmin, vmax, canvas.width, canvas.height - Math.round(40 * uiScale), uiScale);
  }
}

function renderHypsometricLayer(
  ctx: CanvasRenderingContext2D,
  dem: DemGrid,
  opts: TerrainRenderOptions,
  ox: number,
  oy: number,
  drawW: number,
  drawH: number,
  vmin: number,
  span: number
) {
  const { width, height, elevations } = dem;
  const lut = getPaletteLUT(opts.paletteId, opts.steppedBands > 0 ? opts.steppedBands : undefined);
  const shade = opts.hillshade
    ? computeHillshade(dem, opts.sunAzimuth, opts.sunAltitude, opts.vertExag)
    : null;

  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const octx = off.getContext('2d')!;
  const img = octx.createImageData(width, height);
  const data = img.data;

  const total = width * height;
  for (let i = 0; i < total; i++) {
    const elev = elevations[i];
    const p = i * 4;
    if (Number.isNaN(elev) || (opts.maskOcean && !opts.floodEnabled && elev <= 0)) {
      data[p + 3] = 0;
      continue;
    }

    // Flood or sea-level ocean masking
    if ((opts.floodEnabled && elev <= opts.floodLevelMeters) || (opts.seaLevelMask && elev <= 1.0)) {
      const depthFactor = opts.floodEnabled
        ? Math.max(0.45, 1 - Math.min(1, (opts.floodLevelMeters - elev) / 250))
        : 0.85;
      data[p] = Math.round(28 * depthFactor);
      data[p + 1] = Math.round(107 * depthFactor);
      data[p + 2] = Math.round(176 * depthFactor);
      data[p + 3] = 255;
      continue;
    }

    const norm = Math.max(0, Math.min(1, (elev - vmin) / span));
    const idx = Math.round(norm * 255) * 3;
    let r = lut[idx] / 255;
    let g = lut[idx + 1] / 255;
    let b = lut[idx + 2] / 255;

    if (shade) {
      const s = shade[i];
      r = overlayBlend(r, s);
      g = overlayBlend(g, s);
      b = overlayBlend(b, s);
    }

    data[p] = Math.round(Math.max(0, Math.min(1, r)) * 255);
    data[p + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
    data[p + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
    data[p + 3] = 255;
  }

  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, ox, oy, drawW, drawH);
}

function renderRidgelineLayer(
  ctx: CanvasRenderingContext2D,
  dem: DemGrid,
  opts: TerrainRenderOptions,
  ox: number,
  oy: number,
  drawW: number,
  drawH: number,
  vmin: number,
  span: number,
  scaleFactor = 1
) {
  const { width, height, elevations } = dem;
  const numLines = Math.max(20, Math.min(120, opts.ridgeLines));
  const lut = getPaletteLUT(opts.paletteId);
  const isLightBg = isColorLight(opts.bgColor);
  const ampPx = (drawH / numLines) * 3.6 * opts.ridgeAmp;
  const topHeadroom = Math.min(drawH * 0.16, ampPx * 0.85);
  const usableH = Math.max(20, drawH - topHeadroom);

  ctx.save();
  ctx.lineWidth = 1.35 * scaleFactor;
  ctx.lineJoin = 'round';

  for (let l = 0; l < numLines; l++) {
    const t = l / (numLines - 1);
    const srcY = Math.min(height - 1, Math.floor(t * (height - 1)));
    const baseY = oy + topHeadroom + t * usableH;

    // Sample horizontally
    const stepX = Math.max(1, Math.floor(width / 220));
    let inSegment = false;
    let segPoints: Array<{ x: number; y: number; norm: number }> = [];

    const flushSegment = () => {
      if (segPoints.length < 2) {
        segPoints = [];
        return;
      }
      // Fill occlusion polygon underneath to hide earlier lines (erase to alpha when transparent)
      ctx.beginPath();
      ctx.moveTo(segPoints[0].x, baseY + 2);
      for (const pt of segPoints) ctx.lineTo(pt.x, pt.y);
      ctx.lineTo(segPoints[segPoints.length - 1].x, baseY + 2);
      ctx.closePath();
      if (opts.bgColor === 'transparent') {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = '#000000';
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = opts.bgColor;
        ctx.fill();
      }

      // Stroke ridge line with average elevation tint or crisp ink
      const avgNorm = segPoints.reduce((a, b) => a + b.norm, 0) / segPoints.length;
      const lutIdx = Math.round(Math.max(0, Math.min(1, avgNorm)) * 255) * 3;
      const strokeColor =
        opts.paletteId === 'monochrome_ink'
          ? isLightBg
            ? '#0f172a'
            : '#f8fafc'
          : `rgb(${lut[lutIdx]}, ${lut[lutIdx + 1]}, ${lut[lutIdx + 2]})`;

      ctx.beginPath();
      segPoints.forEach((pt, i) => {
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = strokeColor;
      ctx.stroke();
      segPoints = [];
    };

    for (let x = 0; x < width; x += stepX) {
      const elev = elevations[srcY * width + x];
      if (Number.isNaN(elev) || (opts.maskOcean && elev <= 0)) {
        if (inSegment) {
          flushSegment();
          inSegment = false;
        }
        continue;
      }
      inSegment = true;
      const norm = Math.max(0, Math.min(1, (elev - vmin) / span));
      const px = ox + (x / (width - 1)) * drawW;
      const py = baseY - norm * ampPx;
      segPoints.push({ x: px, y: py, norm });
    }
    flushSegment();
  }
  ctx.restore();
}

function renderContoursLayer(
  ctx: CanvasRenderingContext2D,
  dem: DemGrid,
  opts: TerrainRenderOptions,
  ox: number,
  oy: number,
  drawW: number,
  drawH: number,
  vmin: number,
  vmax: number,
  scaleFactor = 1
) {
  const { width, height, elevations } = dem;
  // Downsample slightly for smooth fast marching-squares if very large
  const maxC = 320;
  const scale = Math.min(1, maxC / Math.max(width, height));
  const cw = Math.max(32, Math.round(width * scale));
  const ch = Math.max(32, Math.round(height * scale));

  const grid = new Array<number>(cw * ch);
  for (let y = 0; y < ch; y++) {
    const sy = Math.min(height - 1, Math.floor((y / ch) * height));
    for (let x = 0; x < cw; x++) {
      const sx = Math.min(width - 1, Math.floor((x / cw) * width));
      const v = elevations[sy * width + sx];
      grid[y * cw + x] = Number.isNaN(v) || (opts.maskOcean && v <= 0) ? vmin - 1000 : v;
    }
  }

  const levels = Math.max(6, Math.min(30, opts.contourLevels));
  const thresholds: number[] = [];
  for (let i = 1; i <= levels; i++) {
    thresholds.push(vmin + ((vmax - vmin) * i) / (levels + 1));
  }

  const polys = contours().size([cw, ch]).thresholds(thresholds)(grid);
  const lut = getPaletteLUT(opts.paletteId);
  const sx = drawW / cw;
  const sy = drawH / ch;

  ctx.save();
  for (let idx = 0; idx < polys.length; idx++) {
    const mp = polys[idx];
    const t = idx / Math.max(1, polys.length - 1);
    const lIdx = Math.round(t * 255) * 3;
    const isMajor = idx % 4 === 0;
    ctx.strokeStyle = `rgb(${lut[lIdx]}, ${lut[lIdx + 1]}, ${lut[lIdx + 2]})`;
    ctx.lineWidth = (isMajor ? 1.7 : 0.85) * scaleFactor;
    ctx.beginPath();
    for (const poly of mp.coordinates) {
      for (const ring of poly) {
        ring.forEach(([px, py], i) => {
          const rx = ox + px * sx;
          const ry = oy + py * sy;
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        });
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawBoundaryOverlay(
  ctx: CanvasRenderingContext2D,
  geometry: Feature<Polygon | MultiPolygon>,
  dem: DemGrid,
  ox: number,
  oy: number,
  drawW: number,
  drawH: number,
  bgColor: string,
  scaleFactor = 1,
  clipToLand = false
) {
  const [west, south, east, north] = dem.bbox;
  const mercN = latToMercatorY(north);
  const mercS = latToMercatorY(south);
  const mercSpanY = Math.max(1e-9, mercS - mercN);
  const spanX = Math.max(1e-9, east - west);

  const projX = (lon: number) => ox + ((lon - west) / spanX) * drawW;
  const projY = (lat: number) => oy + ((latToMercatorY(lat) - mercN) / mercSpanY) * drawH;

  const isOnLand = (lon: number, lat: number): boolean => {
    if (!clipToLand) return true;
    const gx = Math.round(((lon - west) / spanX) * (dem.width - 1));
    const gy = Math.round(((latToMercatorY(lat) - mercN) / mercSpanY) * (dem.height - 1));
    // Check 3x3 neighborhood on DEM so coastal land borders stay crisp while offshore maritime lines drop
    for (let dy = -1; dy <= 1; dy++) {
      const py = gy + dy;
      if (py < 0 || py >= dem.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const px = gx + dx;
        if (px < 0 || px >= dem.width) continue;
        const v = dem.elevations[py * dem.width + px];
        if (!Number.isNaN(v) && v > 0) return true;
      }
    }
    return false;
  };

  ctx.save();
  ctx.strokeStyle = isColorLight(bgColor) ? 'rgba(15, 23, 42, 0.85)' : 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = 1.4 * scaleFactor;
  ctx.beginPath();

  const trace = (rings: number[][][]) => {
    for (const ring of rings) {
      if (!clipToLand) {
        ring.forEach(([lon, lat], i) => {
          const x = projX(lon);
          const y = projY(lat);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
      } else {
        for (let i = 0; i < ring.length - 1; i++) {
          const [lon1, lat1] = ring[i];
          const [lon2, lat2] = ring[i + 1];
          if (isOnLand(lon1, lat1) || isOnLand(lon2, lat2)) {
            ctx.moveTo(projX(lon1), projY(lat1));
            ctx.lineTo(projX(lon2), projY(lat2));
          }
        }
      }
    }
  };

  if (geometry.geometry.type === 'Polygon') {
    trace(geometry.geometry.coordinates);
  } else {
    for (const p of geometry.geometry.coordinates) trace(p);
  }
  ctx.stroke();
  ctx.restore();
}

function drawCitiesOverlay(
  ctx: CanvasRenderingContext2D,
  cities: CityMarker[],
  bbox: [number, number, number, number],
  ox: number,
  oy: number,
  drawW: number,
  drawH: number,
  scaleFactor = 1,
  labelSize = 11
) {
  const [west, south, east, north] = bbox;
  const mercN = latToMercatorY(north);
  const mercS = latToMercatorY(south);
  const mercSpanY = Math.max(1e-9, mercS - mercN);
  const spanX = Math.max(1e-9, east - west);

  ctx.save();
  ctx.font = `600 ${Math.round(labelSize * scaleFactor)}px Inter, sans-serif`;
  ctx.textBaseline = 'middle';

  for (const city of cities) {
    if (city.lon < west || city.lon > east || city.lat < south || city.lat > north) continue;
    const x = ox + ((city.lon - west) / spanX) * drawW;
    const y = oy + ((latToMercatorY(city.lat) - mercN) / mercSpanY) * drawH;

    // Dot
    const dotR = Math.max(2.5, labelSize * 0.3) * scaleFactor;
    ctx.beginPath();
    ctx.arc(x, y, dotR, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5 * scaleFactor;
    ctx.stroke();

    // Flip text left if close to right edge
    const nearRight = x > ox + drawW * 0.78;
    ctx.textAlign = nearRight ? 'right' : 'left';
    const tx = nearRight ? x - (dotR + 4 * scaleFactor) : x + (dotR + 4 * scaleFactor);

    // Label halo + text
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.lineWidth = Math.max(2.5, labelSize * 0.28) * scaleFactor;
    ctx.lineJoin = 'round';
    ctx.strokeText(city.name, tx, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(city.name, tx, y);
  }
  ctx.restore();
}

function drawExtremaOverlay(
  ctx: CanvasRenderingContext2D,
  dem: DemGrid,
  opts: TerrainRenderOptions,
  ox: number,
  oy: number,
  drawW: number,
  drawH: number,
  scaleFactor = 1,
  labelSize = 11
) {
  const { width, height, elevations } = dem;
  let maxVal = -Infinity;
  let maxX = -1;
  let maxY = -1;
  let minVal = Infinity;
  let minX = -1;
  let minY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const v = elevations[rowOff + x];
      if (Number.isNaN(v)) continue;
      if (opts.maskOcean && v <= 0) continue;
      if (v > maxVal) {
        maxVal = v;
        maxX = x;
        maxY = y;
      }
      if (v < minVal) {
        minVal = v;
        minX = x;
        minY = y;
      }
    }
  }

  const mult = opts.unit === 'ft' ? 3.28084 : 1;
  const unitLbl = opts.unit === 'ft' ? 'ft' : 'm';

  const drawMarker = (
    gx: number,
    gy: number,
    valMeters: number,
    isHigh: boolean
  ) => {
    if (gx < 0 || gy < 0) return;
    const x = ox + (gx / Math.max(1, width - 1)) * drawW;
    const y = oy + (gy / Math.max(1, height - 1)) * drawH;
    const triR = Math.max(4.5, labelSize * 0.45) * scaleFactor;

    ctx.save();
    // Triangle marker (upward for highest, downward for lowest)
    ctx.beginPath();
    if (isHigh) {
      ctx.moveTo(x, y - triR);
      ctx.lineTo(x + triR * 0.9, y + triR * 0.75);
      ctx.lineTo(x - triR * 0.9, y + triR * 0.75);
    } else {
      ctx.moveTo(x, y + triR);
      ctx.lineTo(x + triR * 0.9, y - triR * 0.75);
      ctx.lineTo(x - triR * 0.9, y - triR * 0.75);
    }
    ctx.closePath();
    ctx.fillStyle = isHigh ? '#fbbf24' : '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6 * scaleFactor;
    ctx.stroke();

    const text = `${isHigh ? 'High' : 'Low'}: ${Math.round(valMeters * mult).toLocaleString()} ${unitLbl}`;
    ctx.font = `700 ${Math.round(labelSize * scaleFactor)}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'middle';
    const nearRight = x > ox + drawW * 0.72;
    ctx.textAlign = nearRight ? 'right' : 'left';
    const tx = nearRight ? x - (triR + 5 * scaleFactor) : x + (triR + 5 * scaleFactor);

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.lineWidth = Math.max(2.8, labelSize * 0.3) * scaleFactor;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, tx, y);
    ctx.fillStyle = isHigh ? '#fde68a' : '#bae6fd';
    ctx.fillText(text, tx, y);
    ctx.restore();
  };

  if (opts.showHighestPoint && Number.isFinite(maxVal)) {
    drawMarker(maxX, maxY, maxVal, true);
  }
  if (opts.showLowestPoint && Number.isFinite(minVal)) {
    drawMarker(minX, minY, minVal, false);
  }
}

function drawLegend(
  ctx: CanvasRenderingContext2D,
  opts: TerrainRenderOptions,
  vmin: number,
  vmax: number,
  canvasW: number,
  y: number,
  scaleFactor = 1
) {
  const barW = Math.min(Math.round(340 * scaleFactor), canvasW - Math.round(80 * scaleFactor));
  const barH = Math.round(12 * scaleFactor);
  const x0 = (canvasW - barW) / 2;
  const lut = getPaletteLUT(opts.paletteId, opts.steppedBands > 0 ? opts.steppedBands : undefined);
  const isLightBg = isColorLight(opts.bgColor);

  for (let i = 0; i < barW; i++) {
    const idx = Math.round((i / (barW - 1)) * 255) * 3;
    ctx.fillStyle = `rgb(${lut[idx]}, ${lut[idx + 1]}, ${lut[idx + 2]})`;
    ctx.fillRect(x0 + i, y, 1.5, barH);
  }
  ctx.strokeStyle = isLightBg ? 'rgba(15,23,42,0.35)' : 'rgba(248,250,252,0.25)';
  ctx.lineWidth = scaleFactor;
  ctx.strokeRect(x0, y, barW, barH);

  const mult = opts.unit === 'ft' ? 3.28084 : 1;
  const unitLabel = opts.unit === 'ft' ? 'ft' : 'm';
  const lowVal = Math.round(vmin * mult).toLocaleString();
  const midVal = Math.round(((vmin + vmax) / 2) * mult).toLocaleString();
  const highVal = Math.round(vmax * mult).toLocaleString();

  ctx.fillStyle = isLightBg ? '#334155' : '#cbd5e1';
  ctx.font = `500 ${Math.round(10 * scaleFactor)}px "JetBrains Mono", monospace`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(`${lowVal} ${unitLabel}`, x0, y + barH + Math.round(5 * scaleFactor));
  ctx.textAlign = 'center';
  ctx.fillText(`${midVal} ${unitLabel}`, x0 + barW / 2, y + barH + Math.round(5 * scaleFactor));
  ctx.textAlign = 'right';
  ctx.fillText(`${highVal} ${unitLabel}`, x0 + barW, y + barH + Math.round(5 * scaleFactor));
}

function isColorLight(hex: string): boolean {
  const c = hex.replace('#', '');
  if (c.length !== 6) return false;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 140;
}

/**
 * Generate a crisp SVG matching the active style:
 * - ridgeline: occlusion-filled vector profile paths
 * - contours: marching-squares vector contour paths
 * - hypsometric: embedded high-res relief raster + crisp vector title
 */
export function exportTerrainSVG(dem: DemGrid, opts: TerrainRenderOptions): string {
  const w = 1200;
  const h = Math.round((dem.height / dem.width) * 1200);
  const vmin = opts.vmin ?? dem.minElev;
  const vmax = opts.vmax ?? dem.maxElev;
  const span = Math.max(1, vmax - vmin);
  const lut = getPaletteLUT(opts.paletteId);
  const isLightBg = isColorLight(opts.bgColor);

  const elements: string[] = [];

  if (opts.style === 'hypsometric') {
    const off = document.createElement('canvas');
    renderTerrainToCanvas(off, dem, opts, undefined, 2);
    const dataUrl = off.toDataURL('image/png');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${off.width} ${off.height}" width="${off.width}" height="${off.height}">
  <image href="${dataUrl}" width="${off.width}" height="${off.height}" />
</svg>`;
  }

  if (opts.style === 'ridgeline') {
    const numLines = Math.max(20, Math.min(110, opts.ridgeLines));
    const ampPx = (h / numLines) * 3.8 * opts.ridgeAmp;
    for (let l = 0; l < numLines; l++) {
      const t = l / (numLines - 1);
      const srcY = Math.min(dem.height - 1, Math.floor(t * (dem.height - 1)));
      const baseY = 60 + t * (h - 90);
      const stepX = Math.max(1, Math.floor(dem.width / 220));
      let segPts: Array<{ x: number; y: number; norm: number }> = [];

      const flush = () => {
        if (segPts.length < 2) {
          segPts = [];
          return;
        }
        const avgNorm = segPts.reduce((a, b) => a + b.norm, 0) / segPts.length;
        const lIdx = Math.round(Math.max(0, Math.min(1, avgNorm)) * 255) * 3;
        const stroke =
          opts.paletteId === 'monochrome_ink'
            ? isLightBg
              ? '#0f172a'
              : '#f8fafc'
            : `rgb(${lut[lIdx]},${lut[lIdx + 1]},${lut[lIdx + 2]})`;

        const polyD =
          `M ${segPts[0].x.toFixed(1)} ${(baseY + 2).toFixed(1)} ` +
          segPts.map((pt) => `L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ') +
          ` L ${segPts[segPts.length - 1].x.toFixed(1)} ${(baseY + 2).toFixed(1)} Z`;
        const lineD = segPts
          .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
          .join(' ');
        elements.push(`<path d="${polyD}" fill="${opts.bgColor}" stroke="none" />`);
        elements.push(`<path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="1.35" stroke-linejoin="round" />`);
        segPts = [];
      };

      for (let x = 0; x < dem.width; x += stepX) {
        const elev = dem.elevations[srcY * dem.width + x];
        if (Number.isNaN(elev)) {
          flush();
          continue;
        }
        const norm = Math.max(0, Math.min(1, (elev - vmin) / span));
        segPts.push({
          x: 40 + (x / (dem.width - 1)) * (w - 80),
          y: baseY - norm * ampPx,
          norm,
        });
      }
      flush();
    }
  } else {
    // Contour vector paths
    const maxC = 300;
    const scale = Math.min(1, maxC / Math.max(dem.width, dem.height));
    const cw = Math.max(32, Math.round(dem.width * scale));
    const ch = Math.max(32, Math.round(dem.height * scale));
    const grid = new Array<number>(cw * ch);
    for (let y = 0; y < ch; y++) {
      const sy = Math.min(dem.height - 1, Math.floor((y / ch) * dem.height));
      for (let x = 0; x < cw; x++) {
        const sx = Math.min(dem.width - 1, Math.floor((x / cw) * dem.width));
        const v = dem.elevations[sy * dem.width + sx];
        grid[y * cw + x] = Number.isNaN(v) ? vmin - 1000 : v;
      }
    }
    const levels = Math.max(6, Math.min(28, opts.contourLevels));
    const thresholds = Array.from({ length: levels }, (_, i) => vmin + ((vmax - vmin) * (i + 1)) / (levels + 1));
    const polys = contours().size([cw, ch]).thresholds(thresholds)(grid);
    const sx = (w - 80) / cw;
    const sy = (h - 100) / ch;

    polys.forEach((mp, idx) => {
      const t = idx / Math.max(1, polys.length - 1);
      const lIdx = Math.round(t * 255) * 3;
      const stroke = `rgb(${lut[lIdx]},${lut[lIdx + 1]},${lut[lIdx + 2]})`;
      let d = '';
      for (const poly of mp.coordinates) {
        for (const ring of poly) {
          ring.forEach(([px, py], i) => {
            const rx = (40 + px * sx).toFixed(1);
            const ry = (60 + py * sy).toFixed(1);
            d += i === 0 ? `M ${rx} ${ry}` : ` L ${rx} ${ry}`;
          });
        }
      }
      if (d) {
        elements.push(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${idx % 4 === 0 ? 1.6 : 0.85}" />`);
      }
    });
  }

  if (opts.showTitle && opts.title) {
    const titleFill = isLightBg ? '#0f172a' : '#f8fafc';
    elements.push(
      `<text x="${w / 2}" y="34" text-anchor="middle" fill="${titleFill}" font-family="Inter, sans-serif" font-size="24" font-weight="700">${opts.title}</text>`
    );
  }

  const bgRect =
    opts.bgColor === 'transparent'
      ? ''
      : `<rect width="100%" height="100%" fill="${opts.bgColor}" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  ${bgRect}
  ${elements.join('\n  ')}
</svg>`;
}

/**
 * Generate a 3D-printable Binary STL mesh of the current terrain DEM (downsampled to ~140px max side for fast slicing).
 */
export function exportTerrainSTL(dem: DemGrid, vertExag: number): Blob {
  const maxDim = 140;
  const scale = Math.min(1, maxDim / Math.max(dem.width, dem.height));
  const gw = Math.max(16, Math.round(dem.width * scale));
  const gh = Math.max(16, Math.round(dem.height * scale));
  const span = Math.max(1, dem.maxElev - dem.minElev);

  const heights = new Float32Array(gw * gh);
  const valid = new Uint8Array(gw * gh);
  const modelW = 120; // mm
  const modelH = (gh / gw) * modelW;
  const maxZ = 18 * Math.max(0.3, Math.min(3, vertExag));
  const baseThick = 3; // mm

  for (let y = 0; y < gh; y++) {
    const sy = Math.min(dem.height - 1, Math.floor((y / gh) * dem.height));
    for (let x = 0; x < gw; x++) {
      const sx = Math.min(dem.width - 1, Math.floor((x / gw) * dem.width));
      const v = dem.elevations[sy * dem.width + sx];
      if (!Number.isNaN(v)) {
        valid[y * gw + x] = 1;
        heights[y * gw + x] = baseThick + ((v - dem.minElev) / span) * maxZ;
      }
    }
  }

  // Count triangles (top surface + flat base)
  const tris: number[] = [];
  const pushTri = (
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number
  ) => {
    tris.push(x1, y1, z1, x2, y2, z2, x3, y3, z3);
  };

  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      const i00 = y * gw + x;
      const i10 = y * gw + (x + 1);
      const i01 = (y + 1) * gw + x;
      const i11 = (y + 1) * gw + (x + 1);
      if (!valid[i00] || !valid[i10] || !valid[i01] || !valid[i11]) continue;

      const px0 = (x / (gw - 1)) * modelW;
      const px1 = ((x + 1) / (gw - 1)) * modelW;
      const py0 = ((gh - 1 - y) / (gh - 1)) * modelH;
      const py1 = ((gh - 1 - (y + 1)) / (gh - 1)) * modelH;

      // Top surface
      pushTri(px0, py0, heights[i00], px1, py0, heights[i10], px1, py1, heights[i11]);
      pushTri(px0, py0, heights[i00], px1, py1, heights[i11], px0, py1, heights[i01]);
      // Bottom flat cap
      pushTri(px0, py0, 0, px1, py1, 0, px1, py0, 0);
      pushTri(px0, py0, 0, px0, py1, 0, px1, py1, 0);
    }
  }

  const triCount = tris.length / 9;
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  view.setUint32(80, triCount, true);

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const b = t * 9;
    // Normal (0,0,1 placeholder — slicers auto-recompute normals)
    view.setFloat32(offset, 0, true);
    view.setFloat32(offset + 4, 0, true);
    view.setFloat32(offset + 8, 1, true);
    offset += 12;
    for (let k = 0; k < 9; k++) {
      view.setFloat32(offset, tris[b + k], true);
      offset += 4;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }

  return new Blob([buf], { type: 'application/octet-stream' });
}

export function getPaletteById(id: string) {
  return COLOR_PALETTES.find((p) => p.id === id) ?? COLOR_PALETTES[0];
}
