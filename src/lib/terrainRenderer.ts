import { contours } from 'd3-contour';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { CityMarker, DemGrid } from '../types';
import { COLOR_PALETTES, getPaletteLUT } from './colormaps';

export type TerrainStyle = 'hypsometric' | 'ridgeline' | 'contours';
export type ElevationUnit = 'ft' | 'm';
export type LegendStyle = 'round' | 'percentiles';

export interface ProfileLine {
  x0: number; // normalized [0..1] across map width
  y0: number; // normalized [0..1] across map height
  x1: number;
  y1: number;
}

export interface ProfileSampleResult {
  points: Array<{ t: number; elevMeters: number | null }>;
  distanceKm: number;
  minMeters: number;
  maxMeters: number;
  gainMeters: number;
  lossMeters: number;
}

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
  maskOcean?: boolean; // Mask out water bodies so land color scale stays clean
  showBorder: boolean;
  showCities: boolean;
  showHighestPoint?: boolean;
  showLowestPoint?: boolean;
  showCompassRose?: boolean;
  showGraticule?: boolean;
  showDoubleFrame?: boolean;
  profileLine?: ProfileLine | null;
  labelSize?: number; // base font px (default 11)
  showLegend: boolean;
  legendStyle?: LegendStyle;
  showTitle: boolean;
  showSubtitle?: boolean;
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

function isWaterAt(dem: DemGrid, idx: number, fallbackOcean: boolean): boolean {
  if (dem.waterMask && dem.waterMask[idx] === 1) return true;
  if (fallbackOcean) {
    const v = dem.elevations[idx];
    if (!Number.isNaN(v) && v <= 0) return true;
  }
  return false;
}

/**
 * Detect 12-nautical-mile maritime polygons (e.g. Aruba, Malta) where >55% of the
 * polygon is water, and crop tightly to the actual land coastline with 8% margin.
 */
function cropMaritimeDemIfNeeded(
  dem: DemGrid,
  fallbackOcean: boolean
): { dem: DemGrid; isMaritime: boolean } {
  const { width, height, elevations, mask, waterMask, bbox } = dem;
  let validCount = 0;
  let landCount = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const v = elevations[idx];
      if (Number.isNaN(v)) continue;
      validCount++;
      if (!isWaterAt(dem, idx, fallbackOcean)) {
        landCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Trigger only when polygon is mostly water (>55% water) and has meaningful land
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
  const newWater = waterMask ? new Uint8Array(cw * ch) : undefined;
  let newMin = Infinity;
  let newMax = -Infinity;

  for (let y = 0; y < ch; y++) {
    const srcOff = (cy0 + y) * width + cx0;
    const dstOff = y * cw;
    for (let x = 0; x < cw; x++) {
      const sIdx = srcOff + x;
      const v = elevations[sIdx];
      newElev[dstOff + x] = v;
      newMask[dstOff + x] = mask[sIdx];
      if (newWater && waterMask) newWater[dstOff + x] = waterMask[sIdx];
      if (!Number.isNaN(v) && !isWaterAt(dem, sIdx, fallbackOcean)) {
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
      waterMask: newWater,
      bbox: newBBox,
      minElev: Number.isFinite(newMin) ? newMin : 0,
      maxElev: Number.isFinite(newMax) ? newMax : 100,
      zoom: dem.zoom,
      exactHigh: dem.exactHigh,
      exactLow: dem.exactLow,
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

export interface TerrainCanvasLayout {
  uiScale: number;
  padSide: number;
  padTop: number;
  padBottom: number;
  mapX: number;
  mapY: number;
  mapW: number;
  mapH: number;
  frameInset: number;
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  canvasW: number;
  canvasH: number;
}

/**
 * Shared layout calculation used by both renderTerrainToCanvas and TerrainStudio's
 * Elevation Profile Slicer so pointer coordinates stay pixel-accurate.
 */
export function computeTerrainCanvasLayout(
  demWidth: number,
  demHeight: number,
  opts: Pick<
    TerrainRenderOptions,
    | 'style'
    | 'showTitle'
    | 'showSubtitle'
    | 'title'
    | 'subtitle'
    | 'showLegend'
    | 'legendStyle'
    | 'showDoubleFrame'
    | 'showGraticule'
    | 'showCompassRose'
  >,
  targetSize?: { width: number; height: number },
  scaleFactor = 1
): TerrainCanvasLayout {
  const s = Math.max(1, scaleFactor);
  const rawMapW = targetSize ? targetSize.width : Math.round(demWidth * s);
  const uiScale = Math.max(s, rawMapW / 720);

  const hasTitle = Boolean(opts.showTitle && opts.title?.trim());
  const hasSubtitle = Boolean((opts.showSubtitle ?? true) && opts.subtitle?.trim());
  const headerBase =
    hasTitle && hasSubtitle ? 64 : hasTitle ? 48 : hasSubtitle ? 42 : 24;

  const hasFrameOrGrid = Boolean(opts.showDoubleFrame || opts.showGraticule);
  const frameInset = hasFrameOrGrid ? Math.round(14 * uiScale) : 0;
  const ridgeExtraTop = opts.style === 'ridgeline' ? Math.round(28 * uiScale) : 0;
  const legendExtra = opts.showLegend && opts.legendStyle === 'percentiles' ? Math.round(22 * uiScale) : 0;

  const padSide = opts.showGraticule
    ? Math.round(68 * uiScale)
    : opts.showDoubleFrame
      ? Math.round(36 * uiScale)
      : Math.round(28 * uiScale);

  const padTop =
    Math.round(headerBase * uiScale) +
    ridgeExtraTop +
    (hasFrameOrGrid ? frameInset + Math.round(8 * uiScale) : 0);

  const footerBase = opts.showLegend
    ? Math.round(72 * uiScale) + legendExtra
    : opts.showCompassRose
      ? Math.round(66 * uiScale)
      : Math.round(24 * uiScale);

  const gridBottomExtra = opts.showGraticule
    ? frameInset + Math.round(22 * uiScale)
    : opts.showDoubleFrame
      ? frameInset + Math.round(10 * uiScale)
      : 0;

  const padBottom = footerBase + gridBottomExtra;

  const mapW = targetSize ? targetSize.width - padSide * 2 : Math.round(demWidth * s);
  const mapH = targetSize ? targetSize.height - padTop - padBottom : Math.round(demHeight * s);

  const mapX = padSide;
  const mapY = padTop;
  const frameX = mapX - frameInset;
  const frameY = mapY - frameInset;
  const frameW = mapW + frameInset * 2;
  const frameH = mapH + frameInset * 2;

  return {
    uiScale,
    padSide,
    padTop,
    padBottom,
    mapX,
    mapY,
    mapW,
    mapH,
    frameInset,
    frameX,
    frameY,
    frameW,
    frameH,
    canvasW: mapW + padSide * 2,
    canvasH: mapH + padTop + padBottom,
  };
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
  const hasOceanBathymetry = demHasOcean(rawDem);
  const hasVectorWater = Boolean(rawDem.waterMask);
  const effectiveMaskWater = Boolean(opts.maskOcean && (hasVectorWater || hasOceanBathymetry));
  const { dem } = effectiveMaskWater
    ? cropMaritimeDemIfNeeded(rawDem, hasOceanBathymetry)
    : { dem: rawDem };

  const layout = computeTerrainCanvasLayout(dem.width, dem.height, opts, targetSize, scaleFactor);
  const { uiScale, mapX, mapY, mapW, mapH, frameX, frameY, frameW, frameH, canvasW, canvasH } = layout;

  canvas.width = canvasW;
  canvas.height = canvasH;

  const ctx = canvas.getContext('2d')!;
  if (isTransparent) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = opts.bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Compute effective land elevation range when masking water bodies (oceans, harbors, lakes)
  const renderOpts: TerrainRenderOptions = { ...opts, maskOcean: effectiveMaskWater };
  let vmin = renderOpts.vmin ?? dem.minElev;
  let vmax = renderOpts.vmax ?? dem.maxElev;
  if (effectiveMaskWater && renderOpts.vmin === undefined) {
    // Only recompute landMin from grid when ocean bathymetry is present (preserves z12/z13 exactLow for inland states like Ohio/AZ)
    if (hasOceanBathymetry) {
      let landMin = Infinity;
      let landMax = -Infinity;
      for (let i = 0; i < dem.elevations.length; i++) {
        const v = dem.elevations[i];
        if (!Number.isNaN(v) && !isWaterAt(dem, i, true)) {
          if (v < landMin) landMin = v;
          if (v > landMax) landMax = v;
        }
      }
      if (Number.isFinite(landMin)) {
        vmin = landMin;
        vmax = Math.max(landMin + 1, landMax, dem.exactHigh?.elevMeters ?? -Infinity);
      }
    }
  }
  const span = Math.max(1, vmax - vmin);

  // Draw lat/lon graticule BEHIND the terrain with labels outside the frame
  if (renderOpts.showGraticule) {
    drawGraticuleOverlay(
      ctx,
      dem.bbox,
      mapX,
      mapY,
      mapW,
      mapH,
      frameX,
      frameY,
      frameW,
      frameH,
      Boolean(renderOpts.showDoubleFrame),
      renderOpts.bgColor,
      uiScale
    );
  }

  if (renderOpts.style === 'hypsometric') {
    renderHypsometricLayer(ctx, dem, renderOpts, mapX, mapY, mapW, mapH, vmin, span, hasOceanBathymetry);
  } else if (renderOpts.style === 'ridgeline') {
    renderRidgelineLayer(ctx, dem, renderOpts, mapX, mapY, mapW, mapH, vmin, span, uiScale, hasOceanBathymetry);
  } else if (renderOpts.style === 'contours') {
    renderContoursLayer(ctx, dem, renderOpts, mapX, mapY, mapW, mapH, vmin, vmax, uiScale, hasOceanBathymetry);
  }

  // Draw crisp continuous boundary border (suppressed in ridgeline mode;
  // when Mask Water is active, traces the exact visible land silhouette so borders
  // wrap continuously around inland edges, coastlines, harbors, and Great Lakes with zero gaps)
  if (renderOpts.showBorder && renderOpts.geometry && renderOpts.style !== 'ridgeline') {
    drawBoundaryOverlay(
      ctx,
      renderOpts.geometry,
      dem,
      mapX,
      mapY,
      mapW,
      mapH,
      renderOpts.bgColor,
      uiScale,
      effectiveMaskWater,
      hasOceanBathymetry
    );
  }

  // Draw antique double poster frame cleanly OUTSIDE the map inset
  if (renderOpts.showDoubleFrame) {
    drawDoubleFrameOverlay(ctx, frameX, frameY, frameW, frameH, renderOpts.bgColor, uiScale);
  }

  // Draw active A -> B elevation profile transect line
  if (renderOpts.profileLine) {
    drawProfileTransectOverlay(ctx, renderOpts.profileLine, mapX, mapY, mapW, mapH, uiScale);
  }

  // Draw city markers & labels
  const baseLabelSize = renderOpts.labelSize ?? 11;
  if (renderOpts.showCities && renderOpts.cities && renderOpts.cities.length > 0) {
    drawCitiesOverlay(ctx, renderOpts.cities, dem.bbox, mapX, mapY, mapW, mapH, uiScale, baseLabelSize);
  }

  // Draw Highest / Lowest elevation point annotations
  if (renderOpts.showHighestPoint || renderOpts.showLowestPoint) {
    drawExtremaOverlay(ctx, dem, renderOpts, mapX, mapY, mapW, mapH, uiScale, baseLabelSize);
  }

  // Draw Title & Subtitle independently
  const hasTitle = Boolean(renderOpts.showTitle && renderOpts.title?.trim());
  const hasSubtitle = Boolean((renderOpts.showSubtitle ?? true) && renderOpts.subtitle?.trim());
  if (hasTitle || hasSubtitle) {
    const isLightBg = isColorLight(renderOpts.bgColor);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (hasTitle) {
      ctx.fillStyle = isLightBg ? '#0f172a' : '#f8fafc';
      ctx.font = `700 ${Math.round(22 * uiScale)}px Inter, sans-serif`;
      ctx.fillText(renderOpts.title.trim(), canvas.width / 2, Math.round(26 * uiScale));
    }

    if (hasSubtitle) {
      ctx.fillStyle = isLightBg ? '#475569' : '#94a3b8';
      ctx.font = `500 ${Math.round(12 * uiScale)}px "JetBrains Mono", monospace`;
      const subY = hasTitle ? Math.round(46 * uiScale) : Math.round(24 * uiScale);
      ctx.fillText(renderOpts.subtitle.trim(), canvas.width / 2, subY);
    }
  }

  // Draw Elevation Colorbar Legend
  if (renderOpts.showLegend) {
    drawLegend(ctx, dem, renderOpts, vmin, vmax, canvas.width, canvas.height - Math.round(42 * uiScale), uiScale);
  }

  // Draw classic 8-point compass rose in the bottom-right footer margin (never overlapping the map)
  if (renderOpts.showCompassRose) {
    const compassR = Math.round(16 * uiScale);
    const compassX = Math.min(
      canvas.width - Math.round(30 * uiScale),
      frameX + frameW - Math.round(8 * uiScale)
    );
    const compassY = canvas.height - Math.round(32 * uiScale);
    drawCompassRoseOverlay(ctx, compassX, compassY, compassR, renderOpts.bgColor, uiScale);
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
  span: number,
  fallbackOcean = false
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
    if (Number.isNaN(elev) || (opts.maskOcean && !opts.floodEnabled && isWaterAt(dem, i, fallbackOcean))) {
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
  scaleFactor = 1,
  fallbackOcean = false
) {
  const { width, height, elevations } = dem;
  const numLines = Math.max(20, Math.min(120, opts.ridgeLines));
  const lut = getPaletteLUT(opts.paletteId);
  const isLightBg = isColorLight(opts.bgColor);
  // Calibrated amplitude keeps southern plateaus from swallowing northern basins (like Page, AZ)
  const ampPx = (drawH / numLines) * 2.4 * opts.ridgeAmp;

  ctx.save();
  ctx.lineWidth = 1.35 * scaleFactor;
  ctx.lineJoin = 'round';

  for (let l = 0; l < numLines; l++) {
    const t = l / (numLines - 1);
    const srcY = Math.min(height - 1, Math.floor(t * (height - 1)));
    // Keep 1:1 geographic latitude alignment with city markers (no internal top squash!)
    const baseY = oy + t * drawH;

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
      const pIdx = srcY * width + x;
      const elev = elevations[pIdx];
      if (Number.isNaN(elev) || (opts.maskOcean && isWaterAt(dem, pIdx, fallbackOcean))) {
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
  scaleFactor = 1,
  fallbackOcean = false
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
      const pIdx = sy * width + sx;
      const v = elevations[pIdx];
      grid[y * cw + x] = Number.isNaN(v) || (opts.maskOcean && isWaterAt(dem, pIdx, fallbackOcean)) ? vmin - 1000 : v;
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
  clipToLand = false,
  fallbackOcean = false
) {
  ctx.save();
  ctx.strokeStyle = isColorLight(bgColor) ? 'rgba(15, 23, 42, 0.85)' : 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = 1.4 * scaleFactor;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();

  if (clipToLand) {
    // Trace the exact visible land silhouette (padded by 1px of 0s so edges touching the bbox close cleanly)
    const w = dem.width;
    const h = dem.height;
    const gw = w + 2;
    const gh = h + 2;
    const grid = new Array<number>(gw * gh).fill(0);

    for (let y = 0; y < h; y++) {
      const srcRow = y * w;
      const dstRow = (y + 1) * gw + 1;
      for (let x = 0; x < w; x++) {
        const idx = srcRow + x;
        const v = dem.elevations[idx];
        if (!Number.isNaN(v) && !isWaterAt(dem, idx, fallbackOcean)) {
          grid[dstRow + x] = 1;
        }
      }
    }

    const polys = contours().size([gw, gh]).thresholds([0.5])(grid);
    for (const mp of polys) {
      for (const poly of mp.coordinates) {
        // Stroke ONLY the exterior landmass ring (poly[0]); skip interior holes (poly[1..])
        // so inland lakes, reservoirs, and rivers don't get borders drawn around them.
        const outerRing = poly[0];
        if (!outerRing || outerRing.length < 10) continue;
        outerRing.forEach(([px, py], i) => {
          const rx = ox + Math.max(0, Math.min(1, (px - 1) / w)) * drawW;
          const ry = oy + Math.max(0, Math.min(1, (py - 1) / h)) * drawH;
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        });
        ctx.closePath();
      }
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  const [west, south, east, north] = dem.bbox;
  const mercN = latToMercatorY(north);
  const mercS = latToMercatorY(south);
  const mercSpanY = Math.max(1e-9, mercS - mercN);
  const spanX = Math.max(1e-9, east - west);

  const projX = (lon: number) => ox + ((lon - west) / spanX) * drawW;
  const projY = (lat: number) => oy + ((latToMercatorY(lat) - mercN) / mercSpanY) * drawH;

  const trace = (rings: number[][][]) => {
    for (const ring of rings) {
      ring.forEach(([lon, lat], i) => {
        const x = projX(lon);
        const y = projY(lat);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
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
      const idx = rowOff + x;
      const v = elevations[idx];
      if (Number.isNaN(v)) continue;
      if (opts.maskOcean && (dem.waterMask?.[idx] === 1 || v <= 0)) continue;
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

  // If high-resolution z13 refined extrema are available (and valid for current ocean-mask setting), use them!
  const [west, south, east, north] = dem.bbox;
  const mercN = latToMercatorY(north);
  const mercS = latToMercatorY(south);
  const mercSpanY = Math.max(1e-9, mercS - mercN);
  const spanX = Math.max(1e-9, east - west);

  const lonLatToGrid = (lon: number, lat: number): [number, number] => [
    ((lon - west) / spanX) * Math.max(1, width - 1),
    ((latToMercatorY(lat) - mercN) / mercSpanY) * Math.max(1, height - 1),
  ];

  if (dem.exactHigh && (!opts.maskOcean || dem.exactHigh.elevMeters > 0)) {
    const [gx, gy] = lonLatToGrid(dem.exactHigh.lon, dem.exactHigh.lat);
    if (gx >= 0 && gx <= width && gy >= 0 && gy <= height) {
      maxVal = dem.exactHigh.elevMeters;
      maxX = gx;
      maxY = gy;
    }
  }
  if (dem.exactLow && (!opts.maskOcean || dem.exactLow.elevMeters > 0)) {
    const [gx, gy] = lonLatToGrid(dem.exactLow.lon, dem.exactLow.lat);
    if (gx >= 0 && gx <= width && gy >= 0 && gy <= height) {
      minVal = dem.exactLow.elevMeters;
      minX = gx;
      minY = gy;
    }
  }

  if (opts.showHighestPoint && Number.isFinite(maxVal)) {
    drawMarker(maxX, maxY, maxVal, true);
  }
  if (opts.showLowestPoint && Number.isFinite(minVal)) {
    drawMarker(minX, minY, minVal, false);
  }
}

function niceTickStep(range: number, targetTicks = 5): number {
  const rough = Math.max(1, range / targetTicks);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  if (norm <= 1.5) return 1 * mag;
  if (norm <= 3) return 2 * mag;
  if (norm <= 7) return 5 * mag;
  return 10 * mag;
}

function formatElevCompact(val: number): string {
  const rounded = Math.round(val);
  if (Math.abs(rounded) >= 10000 && rounded % 1000 === 0) return `${rounded / 1000}k`;
  return rounded.toLocaleString();
}

function drawLegend(
  ctx: CanvasRenderingContext2D,
  dem: DemGrid,
  opts: TerrainRenderOptions,
  vmin: number,
  vmax: number,
  canvasW: number,
  y: number,
  scaleFactor = 1
) {
  const sideReserve = opts.showCompassRose ? Math.round(165 * scaleFactor) : Math.round(90 * scaleFactor);
  const barW = Math.max(Math.round(140 * scaleFactor), Math.min(Math.round(420 * scaleFactor), canvasW - sideReserve));
  const barH = Math.round(12 * scaleFactor);
  const x0 = (canvasW - barW) / 2;
  const lut = getPaletteLUT(opts.paletteId, opts.steppedBands > 0 ? opts.steppedBands : undefined);
  const isLightBg = isColorLight(opts.bgColor);
  const textColor = isLightBg ? '#334155' : '#cbd5e1';
  const mutedColor = isLightBg ? 'rgba(15,23,42,0.45)' : 'rgba(203,213,225,0.45)';
  const legendMode: LegendStyle = opts.legendStyle ?? 'round';

  const mult = opts.unit === 'ft' ? 3.28084 : 1;
  const unitLabel = opts.unit === 'ft' ? 'ft' : 'm';
  const span = Math.max(1, vmax - vmin);

  // Mode 2: Mini Elevation Histogram silhouette right above the colorbar
  if (legendMode === 'percentiles') {
    const bins = 64;
    const hist = new Uint32Array(bins);
    const samples: number[] = [];
    const stride = Math.max(1, Math.floor(dem.elevations.length / 20000));
    for (let i = 0; i < dem.elevations.length; i += stride) {
      const v = dem.elevations[i];
      if (Number.isNaN(v)) continue;
      if (opts.maskOcean && (dem.waterMask?.[i] === 1 || v <= 0)) continue;
      samples.push(v);
      const b = Math.max(0, Math.min(bins - 1, Math.floor(((v - vmin) / span) * bins)));
      hist[b]++;
    }

    let maxBinCount = 1;
    for (let b = 0; b < bins; b++) {
      if (hist[b] > maxBinCount) maxBinCount = hist[b];
    }

    const histH = Math.round(22 * scaleFactor);
    const binW = barW / bins;
    ctx.save();
    for (let b = 0; b < bins; b++) {
      const h = (hist[b] / maxBinCount) * histH;
      if (h < 0.5) continue;
      const lIdx = Math.round((b / (bins - 1)) * 255) * 3;
      ctx.fillStyle = `rgba(${lut[lIdx]}, ${lut[lIdx + 1]}, ${lut[lIdx + 2]}, 0.65)`;
      ctx.fillRect(x0 + b * binW, y - 2 * scaleFactor - h, Math.ceil(binW), h);
    }
    ctx.restore();

    // Draw gradient bar
    for (let i = 0; i < barW; i++) {
      const idx = Math.round((i / (barW - 1)) * 255) * 3;
      ctx.fillStyle = `rgb(${lut[idx]}, ${lut[idx + 1]}, ${lut[idx + 2]})`;
      ctx.fillRect(x0 + i, y, 1.5, barH);
    }
    ctx.strokeStyle = isLightBg ? 'rgba(15,23,42,0.35)' : 'rgba(248,250,252,0.28)';
    ctx.lineWidth = scaleFactor;
    ctx.strokeRect(x0, y, barW, barH);

    // Compute exact P10, P50 (Median), P90 land-area percentiles
    samples.sort((a, b) => a - b);
    const pctAt = (p: number) =>
      samples.length > 0 ? samples[Math.min(samples.length - 1, Math.floor(p * samples.length))] : vmin + p * span;

    const markers = [
      { tag: '10%', val: pctAt(0.1) },
      { tag: '50%', val: pctAt(0.5) },
      { tag: '90%', val: pctAt(0.9) },
    ];

    ctx.save();
    ctx.font = `500 ${Math.round(9.5 * scaleFactor)}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'top';

    // Endpoints (Min / Max)
    ctx.fillStyle = mutedColor;
    ctx.textAlign = 'left';
    ctx.fillText(`${formatElevCompact(vmin * mult)}`, x0, y + barH + Math.round(5 * scaleFactor));
    ctx.textAlign = 'right';
    ctx.fillText(`${formatElevCompact(vmax * mult)} ${unitLabel}`, x0 + barW, y + barH + Math.round(5 * scaleFactor));

    // P10 / P50 / P90 vertical ticks + labels with smart collision spacing
    let lastLabelRight = x0 + Math.round(42 * scaleFactor);
    const maxLabelRight = x0 + barW - Math.round(52 * scaleFactor);

    for (const m of markers) {
      const t = Math.max(0, Math.min(1, (m.val - vmin) / span));
      const mx = x0 + t * barW;

      // Crisp tick line across bar + histogram
      ctx.strokeStyle = isLightBg ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.2 * scaleFactor;
      ctx.beginPath();
      ctx.moveTo(mx, y - Math.round(4 * scaleFactor));
      ctx.lineTo(mx, y + barH + Math.round(4 * scaleFactor));
      ctx.stroke();

      const lbl = `${m.tag}:${formatElevCompact(m.val * mult)}`;
      const tw = ctx.measureText(lbl).width;
      const leftEdge = mx - tw / 2;
      const rightEdge = mx + tw / 2;
      if (leftEdge > lastLabelRight + 6 * scaleFactor && rightEdge < maxLabelRight) {
        ctx.fillStyle = textColor;
        ctx.textAlign = 'center';
        ctx.fillText(lbl, mx, y + barH + Math.round(5 * scaleFactor));
        lastLabelRight = rightEdge;
      }
    }
    ctx.restore();
    return;
  }

  // Mode 1: Classic Atlas / USGS Nice Round Elevation Ticks
  for (let i = 0; i < barW; i++) {
    const idx = Math.round((i / (barW - 1)) * 255) * 3;
    ctx.fillStyle = `rgb(${lut[idx]}, ${lut[idx + 1]}, ${lut[idx + 2]})`;
    ctx.fillRect(x0 + i, y, 1.5, barH);
  }
  ctx.strokeStyle = isLightBg ? 'rgba(15,23,42,0.35)' : 'rgba(248,250,252,0.28)';
  ctx.lineWidth = scaleFactor;
  ctx.strokeRect(x0, y, barW, barH);

  const minU = vmin * mult;
  const maxU = vmax * mult;
  const step = niceTickStep(maxU - minU, 5);
  const firstTick = Math.ceil(minU / step) * step;

  ctx.save();
  ctx.font = `500 ${Math.round(9.5 * scaleFactor)}px "JetBrains Mono", monospace`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = textColor;

  // Draw nice round interior ticks
  let lastRight = -Infinity;
  for (let val = firstTick; val <= maxU; val += step) {
    const t = (val - minU) / Math.max(1e-6, maxU - minU);
    if (t < 0.04 || t > 0.96) continue;
    const tx = x0 + t * barW;

    ctx.strokeStyle = isLightBg ? 'rgba(15,23,42,0.65)' : 'rgba(248,250,252,0.65)';
    ctx.lineWidth = 1.1 * scaleFactor;
    ctx.beginPath();
    ctx.moveTo(tx, y + barH);
    ctx.lineTo(tx, y + barH + Math.round(4 * scaleFactor));
    ctx.stroke();

    const lbl = formatElevCompact(val);
    const tw = ctx.measureText(lbl).width;
    if (tx - tw / 2 > lastRight + 8 * scaleFactor) {
      ctx.textAlign = 'center';
      ctx.fillText(lbl, tx, y + barH + Math.round(6 * scaleFactor));
      lastRight = tx + tw / 2;
    }
  }

  // Subtle unit tag on right margin
  ctx.fillStyle = mutedColor;
  ctx.textAlign = 'left';
  ctx.fillText(unitLabel, x0 + barW + Math.round(6 * scaleFactor), y + Math.round(1 * scaleFactor));
  ctx.restore();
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
    const ampPx = (h / numLines) * 2.4 * opts.ridgeAmp;
    for (let l = 0; l < numLines; l++) {
      const t = l / (numLines - 1);
      const srcY = Math.min(dem.height - 1, Math.floor(t * (dem.height - 1)));
      const baseY = 72 + t * (h - 102);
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

function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371.0088;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Sample an elevation cross-section along a normalized line [0..1] across a DemGrid.
 */
export function sampleElevationProfile(
  dem: DemGrid,
  line: ProfileLine,
  maskWater = true
): ProfileSampleResult {
  const steps = 160;
  const points: Array<{ t: number; elevMeters: number | null }> = [];
  let minMeters = Infinity;
  let maxMeters = -Infinity;
  let gainMeters = 0;
  let lossMeters = 0;
  let prevValid: number | null = null;

  const [w, s, e, n] = dem.bbox;
  const lon0 = w + line.x0 * (e - w);
  const lon1 = w + line.x1 * (e - w);
  const lat0 = n - line.y0 * (n - s);
  const lat1 = n - line.y1 * (n - s);
  const distanceKm = haversineKm(lon0, lat0, lon1, lat1);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const gx = Math.max(0, Math.min(dem.width - 1, Math.round((line.x0 + (line.x1 - line.x0) * t) * (dem.width - 1))));
    const gy = Math.max(0, Math.min(dem.height - 1, Math.round((line.y0 + (line.y1 - line.y0) * t) * (dem.height - 1))));
    const idx = gy * dem.width + gx;
    const raw = dem.elevations[idx];
    const isWater = maskWater && (dem.waterMask?.[idx] === 1 || raw <= 0);
    if (Number.isNaN(raw) || isWater) {
      points.push({ t, elevMeters: null });
      continue;
    }
    points.push({ t, elevMeters: raw });
    if (raw < minMeters) minMeters = raw;
    if (raw > maxMeters) maxMeters = raw;
    if (prevValid !== null) {
      const diff = raw - prevValid;
      if (diff > 0) gainMeters += diff;
      else lossMeters += -diff;
    }
    prevValid = raw;
  }

  if (!Number.isFinite(minMeters)) {
    minMeters = 0;
    maxMeters = 100;
  }
  return { points, distanceKm, minMeters, maxMeters, gainMeters, lossMeters };
}

function drawGraticuleOverlay(
  ctx: CanvasRenderingContext2D,
  bbox: [number, number, number, number],
  mapX: number,
  mapY: number,
  mapW: number,
  mapH: number,
  frameX: number,
  frameY: number,
  frameW: number,
  frameH: number,
  hasDoubleFrame: boolean,
  bgColor: string,
  scaleFactor: number
) {
  const [west, south, east, north] = bbox;
  const mercN = latToMercatorY(north);
  const mercS = latToMercatorY(south);
  const mercSpanY = Math.max(1e-9, mercS - mercN);
  const spanX = Math.max(1e-9, east - west);

  const degStep = (span: number) => {
    const raw = span / 4;
    if (raw >= 20) return 20;
    if (raw >= 10) return 10;
    if (raw >= 5) return 5;
    if (raw >= 2) return 2;
    if (raw >= 1) return 1;
    if (raw >= 0.5) return 0.5;
    return 0.2;
  };

  const lonStep = degStep(east - west);
  const latStep = degStep(north - south);
  const isLight = isColorLight(bgColor);

  const outerPad = hasDoubleFrame ? 4 * scaleFactor : 0;
  const outerLeft = frameX - outerPad;
  const outerBottom = frameY + frameH + outerPad;
  const tickLen = 4.5 * scaleFactor;

  ctx.save();
  const gridColor = isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(226, 232, 240, 0.16)';
  const tickColor = isLight ? 'rgba(15, 23, 42, 0.55)' : 'rgba(226, 232, 240, 0.45)';
  ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.7)' : 'rgba(203, 213, 225, 0.7)';
  ctx.font = `500 ${Math.round(8.5 * scaleFactor)}px "JetBrains Mono", monospace`;

  // Subtle single frame border when Double Frame is off so grid ticks anchor cleanly
  if (!hasDoubleFrame) {
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.28)' : 'rgba(226, 232, 240, 0.22)';
    ctx.lineWidth = 0.9 * scaleFactor;
    ctx.strokeRect(frameX, frameY, frameW, frameH);
  }

  const firstLon = Math.ceil(west / lonStep) * lonStep;
  for (let lon = firstLon; lon < east; lon += lonStep) {
    const x = mapX + ((lon - west) / spanX) * mapW;

    // Dashed meridian behind terrain across the framed area
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 0.8 * scaleFactor;
    ctx.setLineDash([4 * scaleFactor, 4 * scaleFactor]);
    ctx.beginPath();
    ctx.moveTo(x, frameY);
    ctx.lineTo(x, frameY + frameH);
    ctx.stroke();

    // Solid exterior tick mark below frame
    ctx.setLineDash([]);
    ctx.strokeStyle = tickColor;
    ctx.lineWidth = 0.9 * scaleFactor;
    ctx.beginPath();
    ctx.moveTo(x, outerBottom);
    ctx.lineTo(x, outerBottom + tickLen);
    ctx.stroke();

    const lbl = `${Math.abs(lon).toFixed(lonStep < 1 ? 1 : 0)}°${lon >= 0 ? 'E' : 'W'}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(lbl, x, outerBottom + tickLen + 2.5 * scaleFactor);
  }

  const firstLat = Math.ceil(south / latStep) * latStep;
  for (let lat = firstLat; lat < north; lat += latStep) {
    const y = mapY + ((latToMercatorY(lat) - mercN) / mercSpanY) * mapH;

    // Dashed parallel behind terrain across the framed area
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 0.8 * scaleFactor;
    ctx.setLineDash([4 * scaleFactor, 4 * scaleFactor]);
    ctx.beginPath();
    ctx.moveTo(frameX, y);
    ctx.lineTo(frameX + frameW, y);
    ctx.stroke();

    // Solid exterior tick mark to the left of frame
    ctx.setLineDash([]);
    ctx.strokeStyle = tickColor;
    ctx.lineWidth = 0.9 * scaleFactor;
    ctx.beginPath();
    ctx.moveTo(outerLeft, y);
    ctx.lineTo(outerLeft - tickLen, y);
    ctx.stroke();

    const lbl = `${Math.abs(lat).toFixed(latStep < 1 ? 1 : 0)}°${lat >= 0 ? 'N' : 'S'}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, outerLeft - tickLen - 3 * scaleFactor, y);
  }
  ctx.restore();
}

function drawDoubleFrameOverlay(
  ctx: CanvasRenderingContext2D,
  frameX: number,
  frameY: number,
  frameW: number,
  frameH: number,
  bgColor: string,
  scaleFactor: number
) {
  const isLight = isColorLight(bgColor);
  ctx.save();
  ctx.strokeStyle = isLight ? 'rgba(30, 41, 59, 0.72)' : 'rgba(226, 232, 240, 0.55)';
  ctx.lineWidth = 1.6 * scaleFactor;
  ctx.strokeRect(frameX, frameY, frameW, frameH);
  ctx.lineWidth = 0.85 * scaleFactor;
  ctx.strokeRect(
    frameX - 4 * scaleFactor,
    frameY - 4 * scaleFactor,
    frameW + 8 * scaleFactor,
    frameH + 8 * scaleFactor
  );
  ctx.restore();
}

function drawCompassRoseOverlay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  bgColor: string,
  scaleFactor: number
) {
  const isLight = isColorLight(bgColor);
  const ink = isLight ? '#1e293b' : '#e2e8f0';
  const accent = isLight ? '#92400e' : '#fbbf24';

  ctx.save();
  ctx.translate(cx, cy);

  // Outer ring
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1 * scaleFactor;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.92;

  // 4 minor diagonal points
  const minor = radius * 0.55;
  const inner = radius * 0.16;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * minor, Math.sin(a) * minor);
    ctx.lineTo(Math.cos(a + 0.35) * inner, Math.sin(a + 0.35) * inner);
    ctx.closePath();
    ctx.fillStyle = ink;
    ctx.fill();
  }

  // 4 cardinal points (North highlighted)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    ctx.lineTo(Math.cos(a + 0.25) * inner * 1.4, Math.sin(a + 0.25) * inner * 1.4);
    ctx.closePath();
    ctx.fillStyle = i === 0 ? accent : ink;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    ctx.lineTo(Math.cos(a - 0.25) * inner * 1.4, Math.sin(a - 0.25) * inner * 1.4);
    ctx.closePath();
    ctx.strokeStyle = i === 0 ? accent : ink;
    ctx.lineWidth = 0.9 * scaleFactor;
    ctx.stroke();
  }

  // 'N' label
  ctx.fillStyle = accent;
  ctx.font = `700 ${Math.round(9 * scaleFactor)}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N', 0, -radius - 2 * scaleFactor);
  ctx.restore();
}

function drawProfileTransectOverlay(
  ctx: CanvasRenderingContext2D,
  line: ProfileLine,
  ox: number,
  oy: number,
  drawW: number,
  drawH: number,
  scaleFactor: number
) {
  const x0 = ox + line.x0 * drawW;
  const y0 = oy + line.y0 * drawH;
  const x1 = ox + line.x1 * drawW;
  const y1 = oy + line.y1 * drawH;

  ctx.save();
  // Dark halo + dashed amber transect line
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = 4 * scaleFactor;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2 * scaleFactor;
  ctx.setLineDash([6 * scaleFactor, 4 * scaleFactor]);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.setLineDash([]);

  // Endpoints A and B
  const pts: Array<[number, number, string]> = [
    [x0, y0, 'A'],
    [x1, y1, 'B'],
  ];
  for (const [px, py, lbl] of pts) {
    ctx.beginPath();
    ctx.arc(px, py, 7.5 * scaleFactor, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6 * scaleFactor;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.round(9.5 * scaleFactor)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, px, py + 0.5 * scaleFactor);
  }
  ctx.restore();
}
