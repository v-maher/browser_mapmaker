export interface ColorPalette {
  id: string;
  name: string;
  kind: 'continuous' | 'stepped';
  stops: string[];
  description: string;
}

export const COLOR_PALETTES: ColorPalette[] = [
  {
    id: 'swiss_imhof',
    name: 'Swiss Relief',
    kind: 'continuous',
    stops: ['#4a6b53', '#6c8c69', '#9cb084', '#c7c49b', '#d1b894', '#bd9b7b', '#9c7e6c', '#b8b2ab', '#e8e6e1'],
    description: 'Calm, museum-grade Swiss shaded relief palette',
  },
  {
    id: 'national_park',
    name: 'National Park',
    kind: 'continuous',
    stops: ['#3d5a4c', '#627d63', '#8fa07a', '#bfb893', '#c9a87c', '#a88768', '#846d60', '#a9a29c', '#dedad4'],
    description: 'Muted pine valleys, warm sandstone ridges, and stone peaks',
  },
  {
    id: 'desert_canyon',
    name: 'Desert Canyon',
    kind: 'continuous',
    stops: ['#5a6b5c', '#8a9176', '#bfb493', '#c99c72', '#b57654', '#8f5946', '#7d6864', '#d9d0c7'],
    description: 'Soft sage desert floor to muted clay and limestone mesas',
  },
  {
    id: 'nordic_fjord',
    name: 'Nordic Fjord',
    kind: 'continuous',
    stops: ['#2b4450', '#45636b', '#6b8482', '#9aa89e', '#c2c6bc', '#a8a9a5', '#d2d4d2', '#eceeed'],
    description: 'Cool slate-teal basins rising to soft alpine snow',
  },
  {
    id: 'vintage_atlas',
    name: 'Vintage Atlas',
    kind: 'continuous',
    stops: ['#4b644e', '#6f8767', '#9ead7d', '#c5b482', '#b3895b', '#8c583a', '#6e4430', '#dfd5c3'],
    description: 'Rich antique engraved cartographic hypsometric tint',
  },
  {
    id: 'muted_spectral',
    name: 'Muted Spectral',
    kind: 'continuous',
    stops: ['#4c5b8c', '#4f7d99', '#6b9e96', '#9ab596', '#cfd1a3', '#debf8c', '#d4986a', '#bf7158', '#994d4c'],
    description: 'Desaturated editorial cool-to-warm elevation ramp',
  },
  {
    id: 'arctic_ice',
    name: 'Arctic Ice',
    kind: 'continuous',
    stops: ['#1a2e44', '#2c4c6b', '#496f8f', '#7297b2', '#9fbcd1', '#c7dbe8', '#e6eff5', '#f8fafc'],
    description: 'Deep glacial navy to crisp snow white',
  },
  {
    id: 'volcanic_basalt',
    name: 'Volcanic Basalt',
    kind: 'continuous',
    stops: ['#1c1917', '#352f2c', '#574a42', '#7c6252', '#a67758', '#c4916a', '#d6b28f', '#ebe2d8'],
    description: 'Dark lava rock rising into warm ash and pumice',
  },
  {
    id: 'autumn_ridge',
    name: 'Autumn Ridge',
    kind: 'continuous',
    stops: ['#3a4f41', '#637352', '#999660', '#c79e58', '#c97b4b', '#a85740', '#7d443c', '#d9cfc7'],
    description: 'Forest moss, golden ochre, and russet ridges',
  },
  {
    id: 'emerald_relief',
    name: 'Emerald Relief',
    kind: 'continuous',
    stops: ['#13382c', '#1f5443', '#31755d', '#4f9678', '#7ab596', '#a9cfb7', '#d4e6d9', '#f0f7f2'],
    description: 'Lush monochrome emerald topographic gradient',
  },
  {
    id: 'sepia_ink',
    name: 'Sepia Ink',
    kind: 'continuous',
    stops: ['#291d16', '#453226', '#664c3a', '#8a6b54', '#ad8e75', '#ccb29b', '#e3d2c1', '#f5ede4'],
    description: 'Classic warm sepia etching tones',
  },
  {
    id: 'blueprint_topo',
    name: 'Blueprint Topo',
    kind: 'continuous',
    stops: ['#0c2240', '#163963', '#235387', '#3a71ab', '#5d93c7', '#8db8de', '#bfd9f0', '#eaf3fc'],
    description: 'Architectural cyanotype blue elevation ramp',
  },
  {
    id: 'ocean_bathymetry',
    name: 'Bathymetry',
    kind: 'continuous',
    stops: ['#081d38', '#0e355e', '#1a5582', '#317ba3', '#60a3bd', '#9bc7cf', '#d6c8a5', '#9c8a6b', '#e6e1d8'],
    description: 'Deep ocean trenches to coastal shelves and land',
  },
  {
    id: 'monochrome_ink',
    name: 'Charcoal Ink',
    kind: 'continuous',
    stops: ['#111827', '#1f2937', '#334155', '#475569', '#64748b', '#94a3b8', '#cbd5e1', '#e5e7eb'],
    description: 'Refined slate grayscale for minimalist posters',
  },
  {
    id: 'stepped_natural',
    name: 'Stepped Natural',
    kind: 'stepped',
    stops: [
      '#466352',
      '#648066',
      '#889e7c',
      '#b2ba96',
      '#d1c49d',
      '#c7a57c',
      '#b08564',
      '#946d59',
      '#a89b92',
      '#dedad4',
    ],
    description: 'Harmonious discrete elevation tiers (soft natural tones)',
  },
  {
    id: 'spectral_vivid',
    name: 'Classic Spectral',
    kind: 'continuous',
    stops: ['#5e4fa2', '#3288bd', '#66c2a5', '#abdda4', '#e6f598', '#fee08b', '#fdae61', '#f46d43', '#d53e4f'],
    description: 'High-contrast classic scientific spectrum',
  },
  {
    id: 'terracotta_clay',
    name: 'Terracotta Clay',
    kind: 'continuous',
    stops: ['#3d4a3e', '#65735c', '#9c9e7e', '#ccb995', '#c9936e', '#b36e52', '#8c4c3e', '#d6c8bc'],
    description: 'Mediterranean olive valleys to warm terracotta ridges',
  },
  {
    id: 'pacific_nw',
    name: 'Pacific NW',
    kind: 'continuous',
    stops: ['#1b362d', '#2e5244', '#4d705c', '#748f78', '#99a896', '#b5b8b1', '#d1d4d0', '#f0f2f0'],
    description: 'Deep evergreen fir rising to misty granite and snow',
  },
  {
    id: 'glacier_slate',
    name: 'Glacier Slate',
    kind: 'continuous',
    stops: ['#1c2833', '#2e4053', '#4a6278', '#6f89a0', '#96afc2', '#bdd1df', '#dde9f0', '#f5f9fc'],
    description: 'Cool glacial moraine slate to bright icefields',
  },
  {
    id: 'sandstone_sage',
    name: 'Sandstone Sage',
    kind: 'continuous',
    stops: ['#525e4f', '#7d856c', '#b0ab89', '#d1b588', '#c78c5e', '#a86244', '#7d4638', '#cfbda8'],
    description: 'Muted desert sagebrush to red-rock canyon walls',
  },
  {
    id: 'sakura_mist',
    name: 'Sakura Mist',
    kind: 'continuous',
    stops: ['#2a2c3b', '#444659', '#676478', '#8f8291', '#b59ea6', '#d4bcc0', '#ebd8da', '#faf2f2'],
    description: 'Soft Japanese woodblock indigo to pale blossom cream',
  },
  {
    id: 'copper_patina',
    name: 'Copper Patina',
    kind: 'continuous',
    stops: ['#19383a', '#295757', '#457873', '#6f968b', '#a3a893', '#c49d74', '#b07b54', '#e3d5c5'],
    description: 'Oxidized verdigris teal to warm burnished bronze',
  },
  {
    id: 'nocturne_gold',
    name: 'Nocturne Gold',
    kind: 'continuous',
    stops: ['#0d1321', '#1a243b', '#2c3a59', '#495875', '#787d8a', '#a89a7c', '#cfb67e', '#f2e2b6'],
    description: 'Midnight indigo lowlands ascending to antique gold peaks',
  },
  {
    id: 'highland_heather',
    name: 'Highland Heather',
    kind: 'continuous',
    stops: ['#2b362e', '#475447', '#6a7060', '#877f7d', '#9e8894', '#b5a2ad', '#cfc4ca', '#ece8ea'],
    description: 'Scottish peat moss, misty heather, and silver summits',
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
 * bandCount >= 2 overrides continuous palettes with discrete elevation bands.
 */
export function getPaletteLUT(paletteId: string, bandCount?: number): Uint8Array {
  const effectiveBands = bandCount && bandCount >= 2 ? bandCount : 0;
  const key = `${paletteId}:${effectiveBands}`;
  const existing = lutCache.get(key);
  if (existing) return existing;

  const palette = COLOR_PALETTES.find((p) => p.id === paletteId) ?? COLOR_PALETTES[0];
  const rgbStops = palette.stops.map(hexToRgb);
  const lut = new Uint8Array(256 * 3);

  const isStepped = palette.kind === 'stepped' || effectiveBands >= 2;
  const steps = effectiveBands >= 2 ? effectiveBands : rgbStops.length;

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
