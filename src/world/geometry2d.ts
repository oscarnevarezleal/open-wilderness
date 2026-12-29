import { CHUNK, chunkKey, chunkOf, type Building, type Pt, type Road } from './types';

/** Deterministic hash of integers to [0, 1). */
export function hash(...n: number[]): number {
  let h = 0x811c9dc5;
  for (const v of n) {
    h = Math.imul(h ^ (v | 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function rng(seed: number): () => number {
  let i = 0;
  return () => hash(seed, i++);
}

export function inside(x: number, z: number, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** Nearest point on segment ab to (x, z), with its distance. */
export function nearest(x: number, z: number, a: Pt, b: Pt): { x: number; z: number; d: number } {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len2)) : 0;
  const px = a[0] + dx * t, pz = a[1] + dz * t;
  return { x: px, z: pz, d: Math.hypot(x - px, z - pz) };
}

export function polyDistance(x: number, z: number, poly: Pt[]) {
  let best = { x: 0, z: 0, d: Infinity };
  for (let i = 0; i < poly.length; i++) {
    const n = nearest(x, z, poly[i], poly[(i + 1) % poly.length]);
    if (n.d < best.d) best = n;
  }
  return best;
}

export function roadDistance(x: number, z: number, road: Road): number {
  let best = Infinity;
  for (let i = 1; i < road.pts.length; i++) best = Math.min(best, nearest(x, z, road.pts[i - 1], road.pts[i]).d);
  return best;
}

export function centroid(poly: Pt[]): Pt {
  let x = 0, z = 0;
  for (const p of poly) { x += p[0]; z += p[1]; }
  return [x / poly.length, z / poly.length];
}

/** Push a circle out of any building it overlaps. */
export function resolveCollision(x: number, z: number, r: number, buildings: Building[]): Pt {
  for (let pass = 0; pass < 2; pass++) {
    for (const b of buildings) {
      const n = polyDistance(x, z, b.footprint);
      const isIn = inside(x, z, b.footprint);
      if (!isIn && n.d >= r) continue;
      const d = n.d || 1e-6;
      const s = (isIn ? -(r + d) : r - d) / d;
      x += (x - n.x) * s;
      z += (z - n.z) * s;
    }
  }
  return [x, z];
}

/** Resample a polyline, then cut it at chunk borders. Each piece belongs to exactly one chunk. */
export function splitRoad(pts: Pt[], width: number, kind: Road['kind'], step = 12): Map<string, Road[]> {
  const out = new Map<string, Road[]>();
  const p: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) { p.push(pts[0]); continue; }
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const n = Math.ceil(len / step);
    for (let k = 1; k <= n; k++) p.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  if (p.length < 2) return out;

  const normals = p.map((_, i): Pt => {
    const dir = (a: Pt, b: Pt): Pt => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const d0 = dir(p[Math.max(0, i - 1)], p[Math.max(1, i)]);
    const d1 = dir(p[Math.min(p.length - 2, i)], p[Math.min(p.length - 1, i + 1)]);
    let nx = -(d0[1] + d1[1]), nz = d0[0] + d1[0];
    const l = Math.hypot(nx, nz);
    if (l < 1e-3) return [-d0[1], d0[0]];
    nx /= l; nz /= l;
    // Miter, limited so hairpins do not spike.
    const m = Math.min(1.6, 1 / Math.max(0.2, -d0[1] * nx + d0[0] * nz));
    return [nx * m, nz * m];
  });

  let dist = 0, cur: Road | null = null, curKey = '';
  for (let i = 1; i < p.length; i++) {
    const key = chunkKey(chunkOf((p[i - 1][0] + p[i][0]) / 2), chunkOf((p[i - 1][1] + p[i][1]) / 2));
    if (!cur || key !== curKey) {
      cur = { pts: [p[i - 1]], normals: [normals[i - 1]], width, start: dist, kind };
      curKey = key;
      const list = out.get(key);
      if (list) list.push(cur); else out.set(key, [cur]);
    }
    cur.pts.push(p[i]);
    cur.normals.push(normals[i]);
    dist += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  }
  return out;
}

/** A house-shaped rectangle facing along `angle`. */
export function rect(x: number, z: number, w: number, d: number, angle: number): Pt[] {
  const c = Math.cos(angle), s = Math.sin(angle);
  return ([[-w, -d], [w, -d], [w, d], [-w, d]] as Pt[]).map(([a, b]) => [
    x + (a * c - b * s) / 2,
    z + (a * s + b * c) / 2,
  ]);
}

export const chunkCentre = (c: number) => (c + 0.5) * CHUNK;
