import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import worldTopo50m from 'world-atlas/countries-50m.json';
import worldTopo110m from 'world-atlas/countries-110m.json';
import usStatesTopo from 'us-atlas/states-10m.json';
import type { BBox, CityMarker, SelectedArea } from '../types';

export interface RegionOption {
  id: string;
  name: string;
  kind: 'country' | 'us-state';
  bbox: BBox;
  feature: Feature<Polygon | MultiPolygon>;
}

// Curated cities for popular regions (matching user's notebooks & iconic regions)
const REGION_CITIES: Record<string, CityMarker[]> = {
  Arizona: [
    { name: 'Phoenix', lon: -112.074, lat: 33.4484 },
    { name: 'Tucson', lon: -110.9747, lat: 32.2226 },
    { name: 'Flagstaff', lon: -111.6513, lat: 35.1983 },
    { name: 'Sedona', lon: -111.761, lat: 34.8697 },
    { name: 'Yuma', lon: -114.6277, lat: 32.6927 },
    { name: 'Page', lon: -111.4558, lat: 36.9147 },
  ],
  Colorado: [
    { name: 'Denver', lon: -104.9903, lat: 39.7392 },
    { name: 'Colorado Springs', lon: -104.8214, lat: 38.8339 },
    { name: 'Grand Junction', lon: -108.5506, lat: 39.0639 },
    { name: 'Aspen', lon: -106.8175, lat: 39.1911 },
    { name: 'Durango', lon: -107.8801, lat: 37.2753 },
    { name: 'Fort Collins', lon: -105.0844, lat: 40.5853 },
  ],
  Austria: [
    { name: 'Vienna', lon: 16.3738, lat: 48.2082 },
    { name: 'Graz', lon: 15.4395, lat: 47.0707 },
    { name: 'Linz', lon: 14.2858, lat: 48.3069 },
    { name: 'Salzburg', lon: 13.055, lat: 47.8095 },
    { name: 'Innsbruck', lon: 11.4041, lat: 47.2692 },
  ],
  Switzerland: [
    { name: 'Zurich', lon: 8.5417, lat: 47.3769 },
    { name: 'Geneva', lon: 6.1432, lat: 46.2044 },
    { name: 'Bern', lon: 7.4474, lat: 46.948 },
    { name: 'Zermatt', lon: 7.7491, lat: 46.0207 },
  ],
  California: [
    { name: 'Los Angeles', lon: -118.2437, lat: 34.0522 },
    { name: 'San Francisco', lon: -122.4194, lat: 37.7749 },
    { name: 'San Diego', lon: -117.1611, lat: 32.7157 },
    { name: 'Sacramento', lon: -121.4944, lat: 38.5816 },
    { name: 'Yosemite', lon: -119.5383, lat: 37.8651 },
  ],
  Washington: [
    { name: 'Seattle', lon: -122.3321, lat: 47.6062 },
    { name: 'Spokane', lon: -117.426, lat: 47.6588 },
    { name: 'Mt. Rainier', lon: -121.7603, lat: 46.8523 },
    { name: 'Mt. St. Helens', lon: -122.1956, lat: 46.1914 },
  ],
  Italy: [
    { name: 'Rome', lon: 12.4964, lat: 41.9028 },
    { name: 'Milan', lon: 9.19, lat: 45.4642 },
    { name: 'Naples', lon: 14.2681, lat: 40.8518 },
    { name: 'Venice', lon: 12.3155, lat: 45.4408 },
    { name: 'Palermo', lon: 13.3615, lat: 38.1157 },
  ],
  Japan: [
    { name: 'Tokyo', lon: 139.6917, lat: 35.6895 },
    { name: 'Osaka', lon: 135.5023, lat: 34.6937 },
    { name: 'Sapporo', lon: 141.3545, lat: 43.0618 },
    { name: 'Mt. Fuji', lon: 138.7274, lat: 35.3606 },
  ],
  Nepal: [
    { name: 'Kathmandu', lon: 85.324, lat: 27.7172 },
    { name: 'Pokhara', lon: 83.9856, lat: 28.2096 },
    { name: 'Mt. Everest', lon: 86.925, lat: 27.9881 },
  ],
  Iceland: [
    { name: 'Reykjavik', lon: -21.9426, lat: 64.1466 },
    { name: 'Akureyri', lon: -18.1262, lat: 65.6885 },
  ],
};

export function computeFeatureBBox(feat: Feature<Polygon | MultiPolygon>): BBox {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;

  const processRing = (ring: number[][]) => {
    for (const [lon, lat] of ring) {
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
  };

  if (feat.geometry.type === 'Polygon') {
    for (const ring of feat.geometry.coordinates) processRing(ring);
  } else if (feat.geometry.type === 'MultiPolygon') {
    // Handle antimeridian-crossing countries gracefully by focusing on main landmass if span > 200 deg
    const allPolys = feat.geometry.coordinates;
    for (const poly of allPolys) {
      for (const ring of poly) processRing(ring);
    }
    if (east - west > 200) {
      // Pick the largest polygon in the western or eastern hemisphere
      let bestPoly = allPolys[0];
      let bestLen = 0;
      for (const poly of allPolys) {
        const len = poly[0]?.length ?? 0;
        if (len > bestLen) {
          bestLen = len;
          bestPoly = poly;
        }
      }
      west = Infinity;
      south = Infinity;
      east = -Infinity;
      north = -Infinity;
      for (const ring of bestPoly) processRing(ring);
    }
  }

  return [
    Math.max(-180, west),
    Math.max(-85, south),
    Math.min(180, east),
    Math.min(85, north),
  ];
}

let cachedCountries50m: RegionOption[] | null = null;
let cachedCountries110m: Feature<Polygon | MultiPolygon>[] | null = null;
let cachedUsStates: RegionOption[] | null = null;

export function getWorldCountries50m(): RegionOption[] {
  if (cachedCountries50m) return cachedCountries50m;
  const topo = worldTopo50m as unknown as Topology<{ countries: GeometryCollection }>;
  const fc = feature(topo, topo.objects.countries);
  const items: RegionOption[] = fc.features
    .filter((f): f is Feature<Polygon | MultiPolygon, Record<string, unknown>> =>
      Boolean(f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
    )
    .map((f) => {
      const name = String(f.properties?.name ?? 'Unknown');
      return {
        id: `country-${f.id ?? name}`,
        name,
        kind: 'country' as const,
        bbox: computeFeatureBBox(f),
        feature: f,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  cachedCountries50m = items;
  return items;
}

export function getWorldCountries110m(): Feature<Polygon | MultiPolygon>[] {
  if (cachedCountries110m) return cachedCountries110m;
  const topo = worldTopo110m as unknown as Topology<{ countries: GeometryCollection }>;
  const fc = feature(topo, topo.objects.countries);
  const items: Feature<Polygon | MultiPolygon>[] = fc.features.filter(
    (f): f is Feature<Polygon | MultiPolygon, Record<string, unknown>> =>
      Boolean(f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
  );
  cachedCountries110m = items;
  return items;
}

export function getUsStates(): RegionOption[] {
  if (cachedUsStates) return cachedUsStates;
  const topo = usStatesTopo as unknown as Topology<{ states: GeometryCollection }>;
  const fc = feature(topo, topo.objects.states);
  const items: RegionOption[] = fc.features
    .filter((f): f is Feature<Polygon | MultiPolygon, Record<string, unknown>> =>
      Boolean(f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
    )
    .map((f) => {
      const name = String(f.properties?.name ?? 'Unknown');
      return {
        id: `us-state-${f.id ?? name}`,
        name,
        kind: 'us-state' as const,
        bbox: computeFeatureBBox(f),
        feature: f,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  cachedUsStates = items;
  return items;
}

export function regionToSelectedArea(opt: RegionOption): SelectedArea {
  return {
    id: opt.id,
    name: opt.name,
    kind: opt.kind,
    bbox: opt.bbox,
    geometry: opt.feature,
    cities: REGION_CITIES[opt.name] ?? [],
  };
}

export function getDefaultArea(): SelectedArea {
  const states = getUsStates();
  const az = states.find((s) => s.name === 'Arizona') ?? states[0];
  return regionToSelectedArea(az);
}

export interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  category?: string;
  type?: string;
  importance?: number;
  boundingbox: [string, string, string, string]; // [south, north, west, east]
  geojson?: Polygon | MultiPolygon;
}

interface ContinentDef {
  id: string;
  name: string;
  aliases: string[];
  clipBBox: BBox; // [west, south, east, north] to exclude far-flung overseas territories & antimeridian wraps
  countries: Set<string>;
  cities: CityMarker[];
}

const CONTINENT_DEFS: ContinentDef[] = [
  {
    id: 'continent-africa',
    name: 'Africa',
    aliases: ['africa'],
    clipBBox: [-26, -36, 52, 38],
    countries: new Set([
      'Algeria','Angola','Benin','Botswana','Burkina Faso','Burundi','Cabo Verde','Cameroon',
      'Central African Rep.','Chad','Comoros','Congo','Dem. Rep. Congo',"Côte d'Ivoire",'Djibouti',
      'Egypt','Eq. Guinea','Eritrea','eSwatini','Ethiopia','Gabon','Gambia','Ghana','Guinea',
      'Guinea-Bissau','Kenya','Lesotho','Liberia','Libya','Madagascar','Malawi','Mali','Mauritania',
      'Mauritius','Morocco','Mozambique','Namibia','Niger','Nigeria','Rwanda','São Tomé and Principe',
      'Senegal','Seychelles','Sierra Leone','Somalia','Somaliland','South Africa','S. Sudan','Sudan',
      'Tanzania','Togo','Tunisia','Uganda','W. Sahara','Zambia','Zimbabwe',
    ]),
    cities: [
      { name: 'Cairo', lon: 31.2357, lat: 30.0444 },
      { name: 'Lagos', lon: 3.3792, lat: 6.5244 },
      { name: 'Nairobi', lon: 36.8219, lat: -1.2921 },
      { name: 'Cape Town', lon: 18.4241, lat: -33.9249 },
      { name: 'Kilimanjaro', lon: 37.3556, lat: -3.0674 },
    ],
  },
  {
    id: 'continent-south-america',
    name: 'South America',
    aliases: ['south america', 's america'],
    clipBBox: [-82, -56, -34, 13],
    countries: new Set([
      'Argentina','Bolivia','Brazil','Chile','Colombia','Ecuador','Falkland Is.','Guyana',
      'Paraguay','Peru','Suriname','Uruguay','Venezuela','France',
    ]),
    cities: [
      { name: 'São Paulo', lon: -46.6333, lat: -23.5505 },
      { name: 'Buenos Aires', lon: -58.3816, lat: -34.6037 },
      { name: 'Lima', lon: -77.0428, lat: -12.0464 },
      { name: 'Bogotá', lon: -74.0721, lat: 4.711 },
      { name: 'Aconcagua', lon: -70.0109, lat: -32.6532 },
    ],
  },
  {
    id: 'continent-north-america',
    name: 'North America',
    aliases: ['north america', 'n america'],
    clipBBox: [-168, 7, -52, 84],
    countries: new Set([
      'Canada','United States of America','Mexico','Guatemala','Belize','Honduras','El Salvador',
      'Nicaragua','Costa Rica','Panama','Cuba','Jamaica','Haiti','Dominican Rep.','Bahamas',
      'Puerto Rico','Greenland','Trinidad and Tobago',
    ]),
    cities: [
      { name: 'New York', lon: -74.006, lat: 40.7128 },
      { name: 'Mexico City', lon: -99.1332, lat: 19.4326 },
      { name: 'Los Angeles', lon: -118.2437, lat: 34.0522 },
      { name: 'Toronto', lon: -79.3832, lat: 43.6532 },
      { name: 'Denali', lon: -151.0074, lat: 63.0692 },
    ],
  },
  {
    id: 'continent-europe',
    name: 'Europe',
    aliases: ['europe'],
    clipBBox: [-25, 34, 48, 72],
    countries: new Set([
      'Albania','Andorra','Austria','Belarus','Belgium','Bosnia and Herz.','Bulgaria','Croatia',
      'Czechia','Denmark','Estonia','Finland','France','Germany','Greece','Hungary','Iceland',
      'Ireland','Italy','Kosovo','Latvia','Liechtenstein','Lithuania','Luxembourg','Macedonia',
      'Malta','Moldova','Monaco','Montenegro','Netherlands','Norway','Poland','Portugal','Romania',
      'Russia','San Marino','Serbia','Slovakia','Slovenia','Spain','Sweden','Switzerland','Ukraine',
      'United Kingdom',
    ]),
    cities: [
      { name: 'London', lon: -0.1276, lat: 51.5072 },
      { name: 'Paris', lon: 2.3522, lat: 48.8566 },
      { name: 'Berlin', lon: 13.405, lat: 52.52 },
      { name: 'Rome', lon: 12.4964, lat: 41.9028 },
      { name: 'Mont Blanc', lon: 6.8652, lat: 45.8326 },
    ],
  },
  {
    id: 'continent-asia',
    name: 'Asia',
    aliases: ['asia'],
    clipBBox: [25, -11, 150, 78],
    countries: new Set([
      'Afghanistan','Armenia','Azerbaijan','Bahrain','Bangladesh','Bhutan','Brunei','Cambodia',
      'China','Cyprus','Georgia','India','Indonesia','Iran','Iraq','Israel','Japan','Jordan',
      'Kazakhstan','Kuwait','Kyrgyzstan','Laos','Lebanon','Malaysia','Maldives','Mongolia',
      'Myanmar','Nepal','North Korea','Oman','Pakistan','Palestine','Philippines','Qatar','Russia',
      'Saudi Arabia','Singapore','South Korea','Sri Lanka','Syria','Taiwan','Tajikistan','Thailand',
      'Timor-Leste','Turkey','Turkmenistan','United Arab Emirates','Uzbekistan','Vietnam','Yemen',
    ]),
    cities: [
      { name: 'Tokyo', lon: 139.6917, lat: 35.6895 },
      { name: 'New Delhi', lon: 77.209, lat: 28.6139 },
      { name: 'Beijing', lon: 116.4074, lat: 39.9042 },
      { name: 'Mt. Everest', lon: 86.925, lat: 27.9881 },
    ],
  },
  {
    id: 'continent-oceania',
    name: 'Oceania',
    aliases: ['oceania', 'australasia'],
    clipBBox: [112, -48, 179.5, 5],
    countries: new Set([
      'Australia','New Zealand','Papua New Guinea','Fiji','Solomon Is.','Vanuatu','New Caledonia',
    ]),
    cities: [
      { name: 'Sydney', lon: 151.2093, lat: -33.8688 },
      { name: 'Melbourne', lon: 144.9631, lat: -37.8136 },
      { name: 'Auckland', lon: 174.7633, lat: -36.8485 },
      { name: 'Aoraki / Mt. Cook', lon: 170.1418, lat: -43.595 },
    ],
  },
  {
    id: 'continent-antarctica',
    name: 'Antarctica',
    aliases: ['antarctica'],
    clipBBox: [-180, -85, 180, -60],
    countries: new Set(['Antarctica']),
    cities: [{ name: 'McMurdo', lon: 166.6667, lat: -77.8419 }],
  },
];

function ringInsideClip(ring: number[][], clip: BBox): boolean {
  let sx = 0;
  let sy = 0;
  for (const [lon, lat] of ring) {
    sx += lon;
    sy += lat;
  }
  const cx = sx / Math.max(1, ring.length);
  const cy = sy / Math.max(1, ring.length);
  return cx >= clip[0] && cx <= clip[2] && cy >= clip[1] && cy <= clip[3];
}

export function getContinentArea(query: string): SelectedArea | null {
  const q = query.trim().toLowerCase();
  const def = CONTINENT_DEFS.find((c) => c.aliases.includes(q));
  if (!def) return null;

  const world = getWorldCountries50m();
  const polys: number[][][][] = [];
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;

  for (const reg of world) {
    if (!def.countries.has(reg.name)) continue;
    const geom = reg.feature.geometry;
    const list = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    for (const poly of list) {
      if (!poly[0] || !ringInsideClip(poly[0], def.clipBBox)) continue;
      polys.push(poly);
      for (const [lon, lat] of poly[0]) {
        if (lon < west) west = lon;
        if (lon > east) east = lon;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
      }
    }
  }

  if (polys.length === 0) return null;
  const bbox: BBox = [
    Math.max(-180, west),
    Math.max(-84, south),
    Math.min(180, east),
    Math.min(84, north),
  ];

  return {
    id: def.id,
    name: def.name,
    kind: 'country',
    bbox,
    center: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2],
    geometry: {
      type: 'Feature',
      properties: { name: def.name },
      geometry: {
        type: 'MultiPolygon',
        coordinates: polys,
      },
    },
    cities: def.cities,
  };
}

export const SURPRISE_LANDFORMS: string[] = [
  'Africa',
  'South America',
  'Iceland',
  'Madagascar',
  'Mount Fuji',
  'Santorini',
  'Grand Canyon',
  'Faroe Islands',
  'Big Island, Hawaii',
  'Mount Kilimanjaro',
  'Corsica',
  'Tenerife',
  'New Zealand',
  'Norway',
  'Switzerland',
  'Sicily',
  'Tasmania',
  'Madeira',
  'Crater Lake',
  'Mount Rainier',
  'Aruba',
  'Japan',
  'Nepal',
  'Colorado',
];

const NOISE_POI_CATEGORIES = new Set(['amenity', 'tourism', 'shop', 'office', 'leisure', 'craft']);

function rankNominatimResult(item: NominatimResult): number {
  const cat = item.category ?? '';
  const typ = item.type ?? '';
  let score = item.importance ?? 0;
  // Strongly prioritize real landforms, peaks, volcanoes, boundaries, and places over schools/lodges
  if (cat === 'natural' && ['peak', 'volcano', 'mountain_range', 'ridge', 'valley', 'glacier', 'island'].includes(typ)) {
    score += 3.0;
  } else if (cat === 'natural' || cat === 'boundary' || cat === 'place') {
    score += 2.0;
  } else if (NOISE_POI_CATEGORIES.has(cat)) {
    score -= 2.5;
  }
  return score;
}

export async function searchPlaceNominatim(query: string): Promise<SelectedArea[]> {
  // Intercept continent queries locally with bundled full-continent polygons (avoids OSM Point-node 20km box!)
  const continent = getContinentArea(query);
  if (continent) return [continent];

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&limit=10&q=${encodeURIComponent(
    query
  )}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const rawItems = (await res.json()) as NominatimResult[];

  // Filter out schools, hotels, lodges, shops when genuine geographic results exist
  const geoOnly = rawItems.filter((it) => !NOISE_POI_CATEGORIES.has(it.category ?? ''));
  const pool = geoOnly.length > 0 ? geoOnly : rawItems;
  const items = [...pool].sort((a, b) => rankNominatimResult(b) - rankNominatimResult(a)).slice(0, 6);

  return items.map((item) => {
    let [south, north, west, east] = item.boundingbox.map(Number);
    const hasPoly =
      item.geojson &&
      (item.geojson.type === 'Polygon' || item.geojson.type === 'MultiPolygon');

    // If Nominatim returns a point / mountain peak with a tiny bbox (<0.05°),
    // pad into a crisp 20 km x 20 km topographic square around the summit!
    if (!hasPoly || east - west < 0.05 || north - south < 0.05) {
      const cLat = Number(item.lat);
      const cLon = Number(item.lon);
      if (Number.isFinite(cLat) && Number.isFinite(cLon)) {
        const halfKm = 10; // 20 km x 20 km box
        const dLat = halfKm / 111.32;
        const cosLat = Math.max(0.15, Math.cos((cLat * Math.PI) / 180));
        const dLon = halfKm / (111.32 * cosLat);
        west = cLon - dLon;
        east = cLon + dLon;
        south = cLat - dLat;
        north = cLat + dLat;
      }
    }

    const shortName = item.display_name.split(',')[0].trim();
    const cLon = Number(item.lon);
    const cLat = Number(item.lat);
    return {
      id: `nominatim-${item.place_id}`,
      name: shortName,
      kind: 'search' as const,
      bbox: [
        Math.max(-180, west),
        Math.max(-85, south),
        Math.min(180, east),
        Math.min(85, north),
      ],
      center: Number.isFinite(cLon) && Number.isFinite(cLat) ? [cLon, cLat] : undefined,
      geometry: hasPoly && east - west >= 0.05
        ? {
            type: 'Feature',
            properties: { name: shortName },
            geometry: item.geojson!,
          }
        : undefined,
      cities: REGION_CITIES[shortName] ?? [],
    };
  });
}
