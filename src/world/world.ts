import * as THREE from 'three';
import * as mat from './materials';
import { buildChunk, disposeChunk } from './build';
import { hash, inside, polyDistance, roadDistance } from './geometry2d';
import { Forest } from './trees';
import { CHUNK, PROTOS, chunkKey, chunkOf, type Building, type Pt, type RawChunk, type Seed, type WorldSource } from './types';

const RADIUS = 2;
const CELL = 10;

interface Chunk { raw: RawChunk; group: THREE.Group; lamps: THREE.Vector3[]; seeds: Seed[]; awake: Uint8Array }

export function plantSeeds(cx: number, cz: number, raw: RawChunk, near: RawChunk[]): Seed[] {
  const seeds: Seed[] = [], n = Math.floor(CHUNK / CELL);
  const buildings = near.flatMap((r) => r.buildings), roads = near.flatMap((r) => r.roads);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const h = (k: number) => hash(cx, cz, i, j, k);
      const x = cx * CHUNK + (i + 0.15 + h(1) * 0.7) * CELL, z = cz * CHUNK + (j + 0.15 + h(2) * 0.7) * CELL;
      // Verges are thick with seeds, so a street closes over behind whoever runs down it.
      let edge = Infinity;
      for (const r of roads) edge = Math.min(edge, roadDistance(x, z, r) - r.width / 2);
      if (edge < 2.4 || h(3) > (edge < 11 ? 0.85 : raw.density(x, z))) continue;
      if (buildings.some((b) => inside(x, z, b.footprint) || polyDistance(x, z, b.footprint).d < 1.8)) continue;
      seeds.push({ x, z, scale: 0.7 + h(4) * 0.75, rot: h(5) * 6.28, proto: Math.floor(h(6) * PROTOS) });
    }
  return seeds;
}

/** Streams chunks around the player, and remembers which trees they have woken. */
export class World {
  readonly group = new THREE.Group();
  readonly forest = new Forest();
  onWake: (s: Seed, at: number) => void = () => {};
  onTrouble: (message: string) => void = () => {};
  woken = 0;
  private chunks = new Map<string, Chunk>();
  private pending = new Set<string>();
  private retryAt = new Map<string, number>();
  private memory: Record<string, string>;
  private saveKey: string;
  private dirty = false;
  private ground: THREE.Mesh;

  constructor(readonly source: WorldSource) {
    this.saveKey = `wilderness:${source.key}`;
    this.memory = load(this.saveKey);
    for (const bits of Object.values(this.memory)) this.woken += bits.split('1').length - 1;
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2), mat.ground);
    this.ground.renderOrder = -5;
    this.ground.receiveShadow = true;
    this.group.add(this.ground, this.forest.group);
  }

  /** Resolves once everything around a point has loaded, or failed. */
  async prepare(x: number, z: number) {
    const cx = chunkOf(x), cz = chunkOf(z), jobs: Promise<void>[] = [];
    for (let dx = -RADIUS; dx <= RADIUS; dx++) for (let dz = -RADIUS; dz <= RADIUS; dz++) jobs.push(this.load(cx + dx, cz + dz));
    await Promise.all(jobs);
  }

  update(x: number, z: number) {
    this.ground.position.set(Math.round(x), 0, Math.round(z));
    const cx = chunkOf(x), cz = chunkOf(z);
    for (const [key, c] of this.chunks) {
      const [kx, kz] = key.split(',').map(Number);
      if (Math.max(Math.abs(kx - cx), Math.abs(kz - cz)) <= RADIUS + 1) continue;
      disposeChunk(c.group);
      for (const s of c.seeds) this.forest.remove(s);
      this.chunks.delete(key);
    }
    for (let dx = -RADIUS; dx <= RADIUS; dx++) for (let dz = -RADIUS; dz <= RADIUS; dz++) void this.load(cx + dx, cz + dz);
  }

  private async load(cx: number, cz: number) {
    const key = chunkKey(cx, cz);
    if (this.chunks.has(key) || this.pending.has(key) || (this.retryAt.get(key) ?? 0) > performance.now()) return;
    this.pending.add(key);
    try {
      const raw = await this.source.raw(cx, cz);
      const near: Promise<RawChunk>[] = [];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) near.push(this.source.raw(cx + dx, cz + dz));
      const seeds = plantSeeds(cx, cz, raw, await Promise.all(near));
      const { group, lamps } = buildChunk(raw), awake = new Uint8Array(seeds.length), bits = this.memory[key] ?? '';
      seeds.forEach((s, i) => { if (bits[i] === '1') { awake[i] = 1; this.forest.add(s, -100); } });
      this.group.add(group);
      this.chunks.set(key, { raw, group, lamps, seeds, awake });
    } catch (e) {
      this.retryAt.set(key, performance.now() + 20000);
      this.onTrouble(e instanceof Error ? e.message : String(e));
    } finally {
      this.pending.delete(key);
    }
  }

  /** Wake sleeping seeds within `radius`. Nearer ones rise first. Returns how many woke. */
  wake(x: number, z: number, radius: number, spread = 0.03): number {
    let n = 0;
    for (const [key, c] of this.nearby(x, z, radius)) {
      let changed = false;
      c.seeds.forEach((s, i) => {
        if (c.awake[i]) return;
        const d = Math.hypot(s.x - x, s.z - z);
        if (d > radius) return;
        c.awake[i] = 1; changed = true; n++;
        const at = mat.time.value + d * spread;
        this.forest.add(s, at);
        this.onWake(s, at);
      });
      if (changed) { this.memory[key] = c.awake.join(''); this.dirty = true; }
    }
    this.woken += n;
    return n;
  }

  buildingsNear(x: number, z: number): Building[] {
    return this.nearby(x, z, 60).flatMap(([, c]) => c.raw.buildings);
  }

  /** The closest `n` street lamps, nearest first. */
  lampsNear(x: number, z: number, n: number): { p: THREE.Vector3; d: number }[] {
    return this.nearby(x, z, 130)
      .flatMap(([, c]) => c.lamps.map((p) => ({ p, d: Math.hypot(p.x - x, p.z - z) })))
      .sort((a, b) => a.d - b.d).slice(0, n);
  }

  /** A street point about `want` metres from home, and the direction the street runs there. */
  streetPoint(want: number): { x: number; z: number; heading: number } | null {
    let best: { x: number; z: number; heading: number } | null = null, score = Infinity;
    for (const c of this.chunks.values())
      for (const r of c.raw.roads) {
        if (r.kind !== 'street' || r.width < 6 || r.width > 11) continue;
        for (let i = 1; i < r.pts.length; i++) {
          const [x, z] = r.pts[i], [px, pz]: Pt = r.pts[i - 1];
          const s = Math.abs(Math.hypot(x, z) - want);
          if (s >= score) continue;
          score = s;
          let hx = x - px, hz = z - pz;
          if (hx * -x + hz * -z < 0) { hx = -hx; hz = -hz; } // face home
          best = { x, z, heading: Math.atan2(hx, hz) };
        }
      }
    return best;
  }

  get empty() {
    for (const c of this.chunks.values()) if (c.raw.roads.length || c.raw.buildings.length) return false;
    return true;
  }
  get loaded() { return this.chunks.size; }

  save() {
    if (!this.dirty) return;
    this.dirty = false;
    try { localStorage.setItem(this.saveKey, JSON.stringify(this.memory)); } catch { /* storage full or blocked: play on */ }
  }

  private nearby(x: number, z: number, r: number): [string, Chunk][] {
    const out: [string, Chunk][] = [];
    for (let cx = chunkOf(x - r); cx <= chunkOf(x + r); cx++)
      for (let cz = chunkOf(z - r); cz <= chunkOf(z + r); cz++) {
        const key = chunkKey(cx, cz), c = this.chunks.get(key);
        if (c) out.push([key, c]);
      }
    return out;
  }
}

function load(key: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { return {}; }
}
