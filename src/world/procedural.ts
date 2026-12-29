import { hash, rect, splitRoad } from './geometry2d';
import { CHUNK, chunkKey, chunkOf, type Building, type Pt, type RawChunk, type Road, type WorldSource } from './types';

const BLOCK = CHUNK / 2;

/** An endless imagined suburb: a street grid, gently bent, so it never quite repeats. */
export class ProceduralWorld implements WorldSource {
  readonly key: string;
  private cache = new Map<string, RawChunk>();

  constructor(readonly seed: number) {
    this.key = `imagined-${seed}`;
  }

  private warp(x: number, z: number): Pt {
    const s = this.seed % 97;
    return [
      x + 16 * Math.sin(z / 130 + s) + 7 * Math.sin(z / 47 + x / 210),
      z + 14 * Math.sin(x / 150 + s * 2) + 5 * Math.sin(x / 53 + z / 190),
    ];
  }

  async raw(cx: number, cz: number): Promise<RawChunk> {
    return this.generate(cx, cz);
  }

  generate(cx: number, cz: number): RawChunk {
    const key = chunkKey(cx, cz);
    const hit = this.cache.get(key);
    if (hit) return hit;

    const roads: Road[] = [], buildings: Building[] = [];
    // The grid is bent, so features drift across borders. Build a margin and keep what lands here.
    const add = (pts: Pt[], width: number) => roads.push(...(splitRoad(pts, width, 'street').get(key) ?? []));
    const x0 = (cx - 1) * CHUNK, z0 = (cz - 1) * CHUNK;
    const line = (f: (t: number) => Pt) => {
      const pts: Pt[] = [];
      for (let t = 0; t <= CHUNK * 3; t += 10) pts.push(f(t));
      return pts;
    };
    for (let z = z0; z <= z0 + CHUNK * 3; z += BLOCK) add(line((t) => this.warp(x0 + t, z)), 8);
    for (let x = x0; x <= x0 + CHUNK * 3; x += CHUNK) add(line((t) => this.warp(x, z0 + t)), 9);

    const LOT = 20;
    for (let bz = z0; bz <= z0 + CHUNK * 3; bz += BLOCK) {
      for (let i = 0; i < (CHUNK * 3) / LOT; i++) {
        const gx = x0 + (i + 0.5) * LOT;
        const fromCross = Math.abs(gx - Math.round(gx / CHUNK) * CHUNK);
        if (fromCross < 14) continue;
        for (const side of [-1, 1]) {
          const id = [this.seed, Math.round(gx), Math.round(bz), side];
          if (this.isPark(gx, bz + side * 18) || hash(...id, 1) < 0.1) continue;
          const [x, z] = this.warp(gx, bz + side * (17 + hash(...id, 2) * 3));
          if (chunkOf(x) !== cx || chunkOf(z) !== cz) continue;
          const [ax, az] = this.warp(gx - 5, bz), [ex, ez] = this.warp(gx + 5, bz);
          buildings.push({
            footprint: rect(x, z, 10 + hash(...id, 3) * 5, 8 + hash(...id, 4) * 3, Math.atan2(ez - az, ex - ax)),
            height: hash(...id, 5) < 0.45 ? 5.8 : 3.4,
            seed: hash(...id, 6),
          });
        }
      }
    }
    const chunk = { roads, buildings, density: (x: number, z: number) => (this.isPark(x, z) ? 0.7 : 0.25) };
    this.cache.set(key, chunk);
    return chunk;
  }

  /** Some whole blocks were never built on. */
  private isPark(x: number, z: number): boolean {
    return hash(this.seed, Math.floor(x / CHUNK), Math.floor(z / BLOCK), 77) < 0.12;
  }
}
