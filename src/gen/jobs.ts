import { hash } from './noise';
import { Land, type Ground } from './land';

/** Work that can happen off the main thread. */
export type Job =
  | { kind: 'tile'; x: number; z: number; size: number; heights?: boolean }
  | { kind: 'far'; x: number; z: number; size: number; n: number }
  | { kind: 'props'; x: number; z: number; size: number };

export interface TileData { verts: Float32Array; normals: Uint16Array; colors: Uint8Array; heights?: Float32Array; min: number; max: number }
export interface PropsData { rocks: Float32Array; trees: Float32Array }
export type Result<J extends Job> = J extends { kind: 'tile' } ? TileData : J extends { kind: 'far' } ? Uint16Array : PropsData;

export const VERTS = 65; // per tile side
export const TEXELS = 129; // two samples per quad, for lighting finer than the mesh

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
export function half(v: number): number {
  f32[0] = v;
  const x = u32[0], sign = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112;
  if (e <= 0) return sign;
  return e >= 31 ? sign | 0x7bff : sign | (e << 10) | ((x >>> 13) & 1023);
}

const ground: Ground = { h: 0, r: 0, g: 0, b: 0, grass: 0, trees: 0, mist: 0 };

export function run<J extends Job>(land: Land, job: J): Result<J> {
  return (job.kind === 'tile' ? tile(land, job) : job.kind === 'far' ? far(land, job) : props(land, job)) as Result<J>;
}

function tile(land: Land, { x, z, size, heights }: { x: number; z: number; size: number; heights?: boolean }): TileData {
  const n = TEXELS, step = size / (n - 1), w = n + 2, h = new Float32Array(w * w);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) h[j * w + i] = land.height(x + (i - 1) * step, z + (j - 1) * step, step);
  const normals = new Uint16Array(n * n * 4), colors = new Uint8Array(n * n * 4);
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = (j + 1) * w + i + 1, y = h[c], o = (j * n + i) * 4;
    if (y < min) min = y;
    if (y > max) max = y;
    let nx = (h[c - 1] - h[c + 1]) / (2 * step), nz = (h[c - w] - h[c + w]) / (2 * step);
    const l = 1 / Math.sqrt(nx * nx + nz * nz + 1);
    nx *= l; nz *= l;
    land.cover(x + i * step, z + j * step, y, l, ground);
    normals[o] = half(nx); normals[o + 1] = half(nz); normals[o + 2] = half(ground.mist); normals[o + 3] = half(l);
    // Square-root encoded, which spends the eight bits where dark colours need them.
    colors[o] = Math.sqrt(Math.min(1, ground.r)) * 255; colors[o + 1] = Math.sqrt(Math.min(1, ground.g)) * 255;
    colors[o + 2] = Math.sqrt(Math.min(1, ground.b)) * 255; colors[o + 3] = Math.min(1, ground.grass) * 255;
  }
  // Each vertex also knows where the next coarser level would put it, so levels can melt together.
  const m = VERTS, coarse = new Float32Array(m * m), verts = new Float32Array(m * m * 2), big = size / (m - 1);
  for (let j = 0; j < m; j += 2) for (let i = 0; i < m; i += 2) coarse[j * m + i] = land.height(x + i * big, z + j * big, step * 2);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const a = j * m + i, oi = i & 1, oj = j & 1;
    // Odd vertices sit on an edge of the coarser triangles; quads split from (0,0) to (1,1).
    const v = oi && oj ? (coarse[a - m - 1] + coarse[a + m + 1]) / 2 : oi ? (coarse[a - 1] + coarse[a + 1]) / 2 : oj ? (coarse[a - m] + coarse[a + m]) / 2 : coarse[a];
    verts[a * 2] = h[(j * 2 + 1) * w + i * 2 + 1]; verts[a * 2 + 1] = v;
  }
  const out: TileData = { verts, normals, colors, min, max };
  if (heights) {
    out.heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.heights[j * n + i] = h[(j + 1) * w + i + 1];
  }
  return out;
}

/** Coarse heights of everything in view: what mountains cast their shadows with. */
function far(land: Land, { x, z, size, n }: { x: number; z: number; size: number; n: number }): Uint16Array {
  const out = new Uint16Array(n * n), step = size / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[j * n + i] = half(land.height(x + (i + 0.5) * step, z + (j + 0.5) * step, step));
  return out;
}

/** Small things, for scale. Four numbers each: x, y, z, size (offset by a random turn in the shader). */
function props(land: Land, { x, z, size }: { x: number; z: number; size: number }): PropsData {
  const rocks: number[] = [], trees: number[] = [], G = 13, n = Math.floor(size / G), s = land.seed;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const kx = Math.round(x / G) + i, kz = Math.round(z / G) + j, r = hash(kx, kz, s + 200);
    const px = x + (i + hash(kx, kz, s + 201)) * G, pz = z + (j + hash(kx, kz, s + 202)) * G;
    if (r > 0.3 && r < 0.955) continue;
    const h = land.height(px, pz, 2), e = 3;
    const ny = 1 / Math.hypot(1, (land.height(px + e, pz, 2) - h) / e, (land.height(px, pz + e, 2) - h) / e);
    if (h < -1.5) continue;
    land.cover(px, pz, h, ny, ground);
    if (r <= 0.3) { if (r / 0.3 < ground.trees && ny > 0.8) trees.push(px - x, h, pz - z, 5 + 9 * hash(kx, kz, s + 203) ** 2); }
    else if (ground.grass > 0.05 || ny < 0.9 || r > 0.993) rocks.push(px - x, h, pz - z, 0.5 + 4.2 * hash(kx, kz, s + 204) ** 4);
  }
  return { rocks: new Float32Array(rocks), trees: new Float32Array(trees) };
}
