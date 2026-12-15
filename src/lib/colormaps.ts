export interface ColorPalette {
  id: string;
  name: string;
  kind: 'continuous' | 'stepped';
  stops: string[];
  description: string;
}

export const COLOR_PALETTES: ColorPalette[] = [
  {
    id: 'gist_earth',
    name: 'Earth Relief (gist_earth)',
    kind: 'continuous',
    stops: ['#1a4d2e', '#3a7d44', '#76a051', '#b4b86a', '#c9a66b', '#a87d56', '#8d6e63', '#c8c2bd', '#ffffff'],
    description: 'Classic natural terrain ramp (used in volcano collages)',
  },
  {
    id: 'spectral',
    name: 'Spectral',
    kind: 'continuous',
    stops: ['#5e4fa2', '#3288bd', '#66c2a5', '#abdda4', '#e6f598', '#fee08b', '#fdae61', '#f46d43', '#d53e4f', '#9e0142'],
    description: 'High-contrast vivid elevation spectrum',
  },
  {
    id: 'spectral_r',
    name: 'Spectral Reversed',
    kind: 'continuous',
    stops: ['#9e0142', '#d53e4f', '#f46d43', '#fdae61', '#fee08b', '#e6f598', '#abdda4', '#66c2a5', '#3288bd', '#5e4fa2'],
    description: 'Austria & Alpine favorite — warm valleys to cool peaks',
  },
  {
    id: 'desert_southwest',
    name: 'Desert Southwest',
    kind: 'continuous',
    stops: ['#2c5530', '#6b8e4e', '#c8b878', '#d99b52', '#c46338', '#8c3b2b', '#7a5c58', '#e8dfd5'],
    description: 'Warm sandstone canyons to snow-capped peaks',
  },
  {
    id: 'viridis',
    name: 'Viridis',
    kind: 'continuous',
    stops: ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
    description: 'Perceptually uniform scientific palette',
  },
  {
    id: 'vintage_atlas',
    name: 'Vintage Atlas',
    kind: 'continuous',
    stops: ['#6d8a68', '#98ad7e', '#c8cc9c', '#e6d8ad', '#d4b483', '#b88b5a', '#966642', '#e8e2d5'],
    description: 'Antique printed cartographic hypsometric tint',
  },
  {
    id: 'monochrome_ink',
    name: 'Minimalist Slate',
    kind: 'continuous',
    stops: ['#0f172a', '#1e293b', '#334155', '#475569', '#64748b', '#94a3b8', '#cbd5e1', '#f8fafc'],
    description: 'Clean grayscale elevation for modern posters',
  },
  {
    id: 'stepped_natural',
    name: 'Stepped Natural Bands',
    kind: 'stepped',
    stops: [
      '#2d6a4f',
      '#52b788',
      '#95d5b2',
      '#d8f3dc',
      '#e9c46a',
      '#f4a261',
      '#e76f51',
      '#b56576',
      '#947554',
      '#e5e5e5',
    ],
    description: 'Discrete hypsometric elevation bands (like Tamil Nadu & AZ maps)',
  },
  {
    id: 'stepped_vibgyor',
    name: 'Stepped VIBGYOR',
    kind: 'stepped',
    stops: ['#4b0082', '#0000ff', '#00a8e8', '#00b894', '#f9ca24', '#f0932b', '#eb4d4b'],
    description: 'Bold 7-band rainbow elevation tiers (like AZ VIBGYOR)',
  },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const lutCache = new Map<string, Uint8Array>();

/**
 * Build a 256-entry RGB lookup table (768 bytes) for fast per-pixel shading.
 */
export function getPaletteLUT(paletteId: string, bandCount?: number): Uint8Array {
  const key = `${paletteId}:${bandCount ?? 'default'}`;
  const existing = lutCache.get(key);
  if (existing) return existing;

  const palette = COLOR_PALETTES.find((p) => p.id === paletteId) ?? COLOR_PALETTES[0];
  const rgbStops = palette.stops.map(hexToRgb);
  const lut = new Uint8Array(256 * 3);

  const isStepped = palette.kind === 'stepped' || (bandCount !== undefined && bandCount > 0);
  const steps = bandCount && bandCount > 1 ? bandCount : rgbStops.length;

  for (let i = 0; i < 256; i++) {
    let t = i / 255;
    if (isStepped) {
      const idx = Math.min(steps - 1, Math.floor(t * steps));
      t = steps > 1 ? idx / (steps - 1) : 0;
    }

    const pos = t * (rgbStops.length - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(rgbStops.length - 1, i0 + 1);
    const f = pos - i0;

    lut[i * 3] = Math.round(rgbStops[i0][0] + (rgbStops[i1][0] - rgbStops[i0][0]) * f);
    lut[i * 3 + 1] = Math.round(rgbStops[i0][1] + (rgbStops[i1][1] - rgbStops[i0][1]) * f);
    lut[i * 3 + 2] = Math.round(rgbStops[i0][2] + (rgbStops[i1][2] - rgbStops[i0][2]) * f);
  }

  lutCache.set(key, lut);
  return lut;
}

export function getPaletteCssGradient(palette: ColorPalette): string {
  if (palette.kind === 'stepped') {
    const n = palette.stops.length;
    const parts = palette.stops.map((c, idx) => {
      const a = ((idx / n) * 100).toFixed(1);
      const b = (((idx + 1) / n) * 100).toFixed(1);
      return `${c} ${a}%, ${c} ${b}%`;
    });
    return `linear-gradient(to right, ${parts.join(', ')})`;
  }
  return `linear-gradient(to right, ${palette.stops.join(', ')})`;
}
