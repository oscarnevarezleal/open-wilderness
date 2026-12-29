import { centroid, hash, inside, polyDistance, rect, roadDistance, splitRoad } from './geometry2d';
import { CHUNK, chunkKey, chunkOf, type Building, type Pt, type RawChunk, type Road, type WorldSource } from './types';

export interface Place { lat: number; lon: number; name: string }

const REGION = 7; // chunks per side, odd so that region 0 is centred on the home chunk
const HALF = (REGION - 1) / 2;
const regionOf = (c: number) => Math.floor((c + HALF) / REGION);
const GAP = 1500; // ms between requests
const EARTH = 6378137;
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

export async function geocode(query: string): Promise<Place | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Address search answered ${res.status}`);
  const [hit] = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  return hit ? { lat: +hit.lat, lon: +hit.lon, name: hit.display_name.split(',').slice(0, 2).join(',') } : null;
}

export function project(lat: number, lon: number, home: { lat: number; lon: number }): Pt {
  const rad = Math.PI / 180;
  return [(lon - home.lon) * rad * EARTH * Math.cos(home.lat * rad), -(lat - home.lat) * rad * EARTH];
}

export function unproject(x: number, z: number, home: { lat: number; lon: number }): [lat: number, lon: number] {
  const deg = 180 / Math.PI;
  return [home.lat - (z / EARTH) * deg, home.lon + (x / (EARTH * Math.cos(home.lat / deg))) * deg];
}

export interface OsmWay {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: ({ lat: number; lon: number } | null)[];
}

const WIDTHS: Record<string, number> = {
  motorway: 16, trunk: 14, primary: 12, secondary: 11, tertiary: 10, residential: 8, unclassified: 8,
  living_street: 7, service: 4.5, pedestrian: 5, footway: 2, path: 1.8, cycleway: 2.2, track: 3, steps: 2,
};
const PATHS = new Set(['pedestrian', 'footway', 'path', 'cycleway', 'track', 'steps']);

function heightOf(tags: Record<string, string>, id: number): number {
  const h = parseFloat(tags.height), levels = parseFloat(tags['building:levels']);
  if (h > 0) return Math.min(h, 400);
  if (levels > 0) return Math.min(levels * 3.1, 400);
  return 3.4 + hash(id, 5) * 3;
}

export type Region = Map<string, { roads: Road[]; buildings: Building[]; parks: Pt[][] }>;

/** Turn an Overpass answer into chunks. Each feature lands in exactly one chunk, whatever region returned it. */
export function parseOsm(ways: OsmWay[], home: { lat: number; lon: number }): Region {
  const region: Region = new Map();
  const at = (key: string) => {
    let c = region.get(key);
    if (!c) region.set(key, (c = { roads: [], buildings: [], parks: [] }));
    return c;
  };
  const keyOf = ([x, z]: Pt) => chunkKey(chunkOf(x), chunkOf(z));
  const streets: { pts: Pt[]; id: number; width: number }[] = [];

  for (const way of ways) {
    const tags = way.tags ?? {};
    const pts = (way.geometry ?? []).filter((g) => g !== null).map((g) => project(g.lat, g.lon, home));
    if (pts.length < 2) continue;
    if (tags.highway) {
      const width = WIDTHS[tags.highway.replace('_link', '')];
      if (!width || tags.area === 'yes' || (tags.tunnel && tags.tunnel !== 'no')) continue;
      const kind = PATHS.has(tags.highway) ? 'path' : 'street';
      for (const [key, roads] of splitRoad(pts, width, kind)) at(key).roads.push(...roads);
      if (tags.highway === 'residential') streets.push({ pts, id: way.id, width });
      continue;
    }
    const ring = pts.slice(0, -1); // closed ways repeat their first point
    if (ring.length < 3) continue;
    if (tags.building) {
      if (tags.location === 'underground') continue;
      at(keyOf(centroid(ring))).buildings.push({ footprint: ring, height: heightOf(tags, way.id), seed: hash(way.id) });
    } else {
      // Parks span chunks, so every chunk they may touch hears about them.
      const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
      for (let cx = chunkOf(Math.min(...xs)); cx <= chunkOf(Math.max(...xs)); cx++)
        for (let cz = chunkOf(Math.min(...zs)); cz <= chunkOf(Math.max(...zs)); cz++) at(chunkKey(cx, cz)).parks.push(ring);
    }
  }
  imagineHouses(region, streets, at);
  return region;
}

/** Much of the world has mapped streets but no mapped houses. Where a street is bare, imagine some. */
function imagineHouses(
  region: Region,
  streets: { pts: Pt[]; id: number; width: number }[],
  at: (key: string) => { buildings: Building[]; roads: Road[] },
) {
  const mapped = new Set<string>();
  for (const [key, c] of region) if (c.buildings.length >= 3) mapped.add(key);
  for (const { pts, id, width } of streets) {
    let carry = 12, n = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      for (; carry < len; carry += 20) {
        for (const side of [-1, 1]) {
          const off = side * (width / 2 + 12);
          const x = ax + ux * carry - uz * off, z = az + uz * carry + ux * off;
          const cx = chunkOf(x), cz = chunkOf(z), key = chunkKey(cx, cz);
          if (mapped.has(key) || hash(id, n++) < 0.12) continue;
          let free = true;
          for (let dx = -1; dx <= 1 && free; dx++)
            for (let dz = -1; dz <= 1 && free; dz++) {
              const c = region.get(chunkKey(cx + dx, cz + dz));
              if (!c) continue;
              free = !c.roads.some((r) => roadDistance(x, z, r) < r.width / 2 + 8) &&
                !c.buildings.some((b) => inside(x, z, b.footprint) || polyDistance(x, z, b.footprint).d < 9);
            }
          if (!free) continue;
          at(key).buildings.push({
            footprint: rect(x, z, 10 + hash(id, n, 1) * 4, 8 + hash(id, n, 2) * 2, Math.atan2(uz, ux)),
            height: hash(id, n, 3) < 0.45 ? 5.8 : 3.4,
            seed: hash(id, n, 4),
          });
        }
      }
      carry -= len;
    }
  }
}

/** A real place, streamed from OpenStreetMap a region at a time. */
export class OsmWorld implements WorldSource {
  readonly key: string;
  private regions = new Map<string, Promise<Region>>();
  private endpoints = [...ENDPOINTS];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly home: Place) {
    this.key = `osm-${home.lat.toFixed(4)},${home.lon.toFixed(4)}`;
  }

  async raw(cx: number, cz: number): Promise<RawChunk> {
    const rx = regionOf(cx), rz = regionOf(cz);
    const c = (await this.region(rx, rz)).get(chunkKey(cx, cz));
    const parks = c?.parks ?? [];
    return {
      roads: c?.roads ?? [],
      buildings: c?.buildings ?? [],
      density: (x, z) => (parks.some((p) => inside(x, z, p)) ? 0.7 : 0.22),
    };
  }

  private region(rx: number, rz: number): Promise<Region> {
    const key = chunkKey(rx, rz);
    let r = this.regions.get(key);
    if (!r) {
      // One request at a time: Overpass is a shared, volunteer-run service.
      r = this.queue.then(() => this.fetchRegion(rx, rz));
      this.queue = r.catch(() => {}).then(() => new Promise((next) => setTimeout(next, GAP)));
      r.catch(() => this.regions.delete(key)); // so a later visit retries
      this.regions.set(key, r);
    }
    return r;
  }

  private async fetchRegion(rx: number, rz: number): Promise<Region> {
    const size = REGION * CHUNK;
    const x = (rx * REGION - HALF) * CHUNK, z = (rz * REGION - HALF) * CHUNK;
    const [north, west] = unproject(x, z, this.home), [south, east] = unproject(x + size, z + size, this.home);
    const box = [south, west, north, east].map((v) => v.toFixed(6)).join(',');
    const query = `[out:json][timeout:25];(way["highway"](${box});way["building"](${box});` +
      `way["leisure"~"^(park|garden|nature_reserve)$"](${box});way["landuse"="forest"](${box});way["natural"="wood"](${box}););out geom;`;
    let last: unknown;
    for (const url of [...this.endpoints]) {
      try {
        const res = await fetch(url, {
          method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) throw new Error(`OpenStreetMap answered ${res.status}`);
        const json = (await res.json()) as { elements: OsmWay[]; remark?: string };
        if (json.remark?.includes('error')) throw new Error(json.remark);
        this.endpoints.sort((a, b) => +(b === url) - +(a === url)); // ask the one that answers first
        const parsed = parseOsm(json.elements, this.home);
        // Neighbouring regions share border features; keep only the chunks this region owns.
        for (const key of parsed.keys()) {
          const [cx, cz] = key.split(',').map(Number);
          if (regionOf(cx) !== rx || regionOf(cz) !== rz) parsed.delete(key);
        }
        return parsed;
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }
}
