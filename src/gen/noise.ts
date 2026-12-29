/** Integer hash to [0, 1). No tables, so nothing repeats however far you walk. */
export function hash(x: number, z: number, s: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function rng(seed: number): () => number {
  let i = 0;
  return () => hash(i++, seed, 71);
}

/** Value noise in [-1, 1] with its slope, left in `dx`/`dz` to avoid allocating in the hot path. */
export const slope = { dx: 0, dz: 0 };
export function noise(x: number, z: number, s: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const dux = 30 * fx * fx * (fx * (fx - 2) + 1), duz = 30 * fz * fz * (fz * (fz - 2) + 1);
  const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
  const k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  slope.dx = 2 * dux * (k1 + k4 * uz);
  slope.dz = 2 * duz * (k2 + k4 * ux);
  return 2 * (a + k1 * ux + k2 * uz + k4 * ux * uz) - 1;
}

/** Layers of noise. Layers finer than the sampling can show are left out, so distance never shimmers. */
export function fbm(x: number, z: number, wave: number, octaves: number, spacing: number, s: number): number {
  let sum = 0, amp = 0.5, px = x / wave, pz = z / wave, w = wave;
  for (let i = 0; i < octaves && w > spacing * 2.5; i++) {
    sum += amp * noise(px, pz, s + i);
    const t = px * 1.6 + pz * 1.2; // turn and double, which hides the lattice
    pz = pz * 1.6 - px * 1.2; px = t;
    amp *= 0.5; w *= 0.5;
  }
  return sum;
}

/** Noise whose detail is suppressed on slopes: reads as eroded ridges and smooth valley floors. */
export function eroded(x: number, z: number, wave: number, octaves: number, spacing: number, s: number): number {
  let sum = 0, amp = 0.5, px = x / wave, pz = z / wave, w = wave, dx = 0, dz = 0;
  for (let i = 0; i < octaves && w > spacing * 2.5; i++) {
    const n = noise(px, pz, s + i);
    dx += slope.dx * 0.62; dz += slope.dz * 0.62;
    sum += (amp * n) / (1 + dx * dx + dz * dz);
    const t = px * 1.6 + pz * 1.2;
    pz = pz * 1.6 - px * 1.2; px = t;
    amp *= 0.5; w *= 0.5;
  }
  return sum;
}

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
