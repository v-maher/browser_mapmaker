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
  showBorder: boolean;
  showCities: boolean;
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
 * Render a DemGrid onto an HTMLCanvasElement (used for live preview and high-DPI PNG export).
 * scaleFactor > 1 renders crisp upscaled typography, borders, contours, and ridgelines for print.
 */
export function renderTerrainToCanvas(
  canvas: HTMLCanvasElement,
  dem: DemGrid,
  opts: TerrainRenderOptions,
  targetSize?: { width: number; height: number },
  scaleFactor = 1
): void {
  const s = Math.max(1, scaleFactor);
  const padTop = Math.round((opts.showTitle ? 64 : 24) * s);
  const padBottom = Math.round((opts.showLegend ? 68 : 24) * s);
  const padSide = Math.round(28 * s);

  const mapW = targetSize ? targetSize.width - padSide * 2 : Math.round(dem.width * s);
  const mapH = targetSize ? targetSize.height - padTop - padBottom : Math.round(dem.height * s);

  canvas.width = mapW + padSide * 2;
  canvas.height = mapH + padTop + padBottom;

  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = opts.bgColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const vmin = opts.vmin ?? dem.minElev;
  const vmax = opts.vmax ?? dem.maxElev;
  const span = Math.max(1, vmax - vmin);

  if (opts.style === 'hypsometric') {
    renderHypsometricLayer(ctx, dem, opts, padSide, padTop, mapW, mapH, vmin, span);
  } else if (opts.style === 'ridgeline') {
    renderRidgelineLayer(ctx, dem, opts, padSide, padTop, mapW, mapH, vmin, span, s);
  } else if (opts.style === 'contours') {
    renderContoursLayer(ctx, dem, opts, padSide, padTop, mapW, mapH, vmin, vmax, s);
  }

  // Draw crisp GeoJSON boundary border
  if (opts.showBorder && opts.geometry) {
    drawBoundaryOverlay(ctx, opts.geometry, dem.bbox, padSide, padTop, mapW, mapH, opts.bgColor, s);
  }

  // Draw city markers & labels
  if (opts.showCities && opts.cities && opts.cities.length > 0) {
    drawCitiesOverlay(ctx, opts.cities, dem.bbox, padSide, padTop, mapW, mapH, s);
  }

  // Draw Title & Subtitle
  if (opts.showTitle && opts.title) {
    const isLightBg = isColorLight(opts.bgColor);
    ctx.fillStyle = isLightBg ? '#0f172a' : '#f8fafc';
    ctx.font = `700 ${Math.round(22 * s)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.title, canvas.width / 2, Math.round(26 * s));

    if (opts.subtitle) {
      ctx.fillStyle = isLightBg ? '#475569' : '#94a3b8';
      ctx.font = `500 ${Math.round(12 * s)}px "JetBrains Mono", monospace`;
      ctx.fillText(opts.subtitle, canvas.width / 2, Math.round(46 * s));
    }
  }

  // Draw Elevation Colorbar Legend
  if (opts.showLegend) {
    drawLegend(ctx, opts, vmin, vmax, canvas.width, canvas.height - Math.round(36 * s), s);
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
    if (Number.isNaN(elev)) {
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
  const ampPx = (drawH / numLines) * 3.8 * opts.ridgeAmp;

  ctx.save();
  ctx.lineWidth = 1.35 * scaleFactor;
  ctx.lineJoin = 'round';

  for (let l = 0; l < numLines; l++) {
    const t = l / (numLines - 1);
    const srcY = Math.min(height - 1, Math.floor(t * (height - 1)));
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
      // Fill occlusion polygon underneath to hide earlier lines
      ctx.beginPath();
      ctx.moveTo(segPoints[0].x, baseY + 2);
      for (const pt of segPoints) ctx.lineTo(pt.x, pt.y);
      ctx.lineTo(segPoints[segPoints.length - 1].x, baseY + 2);
      ctx.closePath();
      ctx.fillStyle = opts.bgColor;
      ctx.fill();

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
      if (Number.isNaN(elev)) {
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
      grid[y * cw + x] = Number.isNaN(v) ? vmin - 1000 : v;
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
  bbox: [number, number, number, number],
  ox: number,
  oy: number,
  drawW: number,
  drawH: number,
  bgColor: string,
  scaleFactor = 1
) {
  const [west, south, east, north] = bbox;
  const mercN = latToMercatorY(north);
  const mercS = latToMercatorY(south);
  const mercSpanY = Math.max(1e-9, mercS - mercN);
  const spanX = Math.max(1e-9, east - west);

  const projX = (lon: number) => ox + ((lon - west) / spanX) * drawW;
  const projY = (lat: number) => oy + ((latToMercatorY(lat) - mercN) / mercSpanY) * drawH;

  ctx.save();
  ctx.strokeStyle = isColorLight(bgColor) ? 'rgba(15, 23, 42, 0.85)' : 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = 1.4 * scaleFactor;
  ctx.beginPath();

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
  scaleFactor = 1
) {
  const [west, south, east, north] = bbox;
  const mercN = latToMercatorY(north);
  const mercS = latToMercatorY(south);
  const mercSpanY = Math.max(1e-9, mercS - mercN);
  const spanX = Math.max(1e-9, east - west);

  ctx.save();
  ctx.font = `600 ${Math.round(11 * scaleFactor)}px Inter, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  for (const city of cities) {
    if (city.lon < west || city.lon > east || city.lat < south || city.lat > north) continue;
    const x = ox + ((city.lon - west) / spanX) * drawW;
    const y = oy + ((latToMercatorY(city.lat) - mercN) / mercSpanY) * drawH;

    // Dot
    ctx.beginPath();
    ctx.arc(x, y, 3.5 * scaleFactor, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5 * scaleFactor;
    ctx.stroke();

    // Label halo + text
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 3 * scaleFactor;
    ctx.strokeText(city.name, x + 7 * scaleFactor, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(city.name, x + 7 * scaleFactor, y);
  }
  ctx.restore();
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

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <rect width="100%" height="100%" fill="${opts.bgColor}" />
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
