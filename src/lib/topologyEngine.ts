import { feature, neighbors } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import { geoArea, geoCentroid } from 'd3-geo';
import worldTopo110m from 'world-atlas/countries-110m.json';

export interface CountryNode {
  index: number;
  id: string;
  name: string;
  feature: Feature<Polygon | MultiPolygon>;
  neighborIndices: number[];
  borderCount: number;
  areaKm2: number;
  centroid: [number, number];
}

const EARTH_RADIUS_KM = 6371.0088;
const SPHERE_AREA_FACTOR = EARTH_RADIUS_KM * EARTH_RADIUS_KM;

let cachedGraph: CountryNode[] | null = null;

/**
 * Build the global country adjacency graph directly from TopoJSON shared arcs (instant client-side).
 */
export function getWorldTopologyGraph(): CountryNode[] {
  if (cachedGraph) return cachedGraph;
  const topo = worldTopo110m as unknown as Topology<{ countries: GeometryCollection }>;
  const fc = feature(topo, topo.objects.countries);
  const adj = neighbors(topo.objects.countries.geometries);

  cachedGraph = fc.features.map((f, idx) => {
    const polyFeat = f as Feature<Polygon | MultiPolygon>;
    const name = String((f.properties as Record<string, unknown>)?.name ?? `Country ${idx}`);
    const neighborIndices = adj[idx] ?? [];
    const areaSteradians = geoArea(polyFeat);
    const centroid = geoCentroid(polyFeat) as [number, number];
    return {
      index: idx,
      id: String(f.id ?? idx),
      name,
      feature: polyFeat,
      neighborIndices,
      borderCount: neighborIndices.length,
      areaKm2: Math.round(areaSteradians * SPHERE_AREA_FACTOR),
      centroid,
    };
  });

  return cachedGraph;
}

/**
 * Compute BFS degrees-of-separation (fewest land border crossings) from a selected origin country.
 */
export function computeBorderHops(nodes: CountryNode[], originIndex: number): Map<number, number> {
  const dist = new Map<number, number>();
  const queue: number[] = [originIndex];
  dist.set(originIndex, 0);

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const d = dist.get(cur)!;
    for (const nxt of nodes[cur].neighborIndices) {
      if (!dist.has(nxt)) {
        dist.set(nxt, d + 1);
        queue.push(nxt);
      }
    }
  }
  return dist;
}

/**
 * Compute the exact antipode coordinate on the opposite side of Earth.
 */
export function computeAntipode(lon: number, lat: number): [number, number] {
  const antiLon = lon > 0 ? lon - 180 : lon + 180;
  const antiLat = -lat;
  return [antiLon, antiLat];
}

/**
 * Rotate a GeoJSON Polygon/MultiPolygon to its antipode on the opposite side of Earth.
 */
export function antipodeFeature(feat: Feature<Polygon | MultiPolygon>): Feature<Polygon | MultiPolygon> {
  const transformRing = (ring: number[][]) =>
    ring.map(([lon, lat]) => computeAntipode(lon, lat));

  if (feat.geometry.type === 'Polygon') {
    return {
      type: 'Feature',
      properties: { ...(feat.properties ?? {}), antipode: true },
      geometry: {
        type: 'Polygon',
        coordinates: feat.geometry.coordinates.map(transformRing),
      },
    };
  }
  return {
    type: 'Feature',
    properties: { ...(feat.properties ?? {}), antipode: true },
    geometry: {
      type: 'MultiPolygon',
      coordinates: feat.geometry.coordinates.map((poly) => poly.map(transformRing)),
    },
  };
}
