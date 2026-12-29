import { clamp, eroded, fbm, hash, mix, noise, smooth } from './noise';

export type RGB = [number, number, number];
export type Kind = 'steppe' | 'peaks' | 'dunes' | 'stonewood' | 'mesas' | 'drowned';

interface Palette { ground: RGB; lush: RGB; rock: RGB; grass: number; trees: number; mist: number }

/** Each kind of land has one idea, and several climates it can happen in. */
const LANDS: Record<Kind, { weight: number; palettes: Palette[] }> = {
  steppe: { weight: 1.1, palettes: [
    { ground: [.38, .27, .1], lush: [.5, .36, .12], rock: [.3, .26, .22], grass: 1, trees: .3, mist: .5 },
    { ground: [.13, .2, .06], lush: [.2, .3, .08], rock: [.27, .27, .25], grass: 1, trees: .6, mist: .9 },
    { ground: [.24, .12, .2], lush: [.36, .17, .3], rock: [.22, .2, .23], grass: .9, trees: .15, mist: .8 },
  ] },
  peaks: { weight: 1, palettes: [
    { ground: [.16, .19, .09], lush: [.2, .25, .1], rock: [.2, .2, .22], grass: .5, trees: 1, mist: 1 },
    { ground: [.25, .19, .13], lush: [.33, .21, .1], rock: [.26, .19, .16], grass: .4, trees: .7, mist: .7 },
  ] },
  dunes: { weight: .9, palettes: [
    { ground: [.6, .38, .18], lush: [.68, .45, .23], rock: [.42, .25, .14], grass: 0, trees: 0, mist: .25 },
    { ground: [.7, .66, .6], lush: [.78, .74, .68], rock: [.5, .46, .42], grass: 0, trees: 0, mist: .5 },
    { ground: [.46, .15, .07], lush: [.55, .2, .09], rock: [.3, .11, .07], grass: 0, trees: 0, mist: .25 },
  ] },
  stonewood: { weight: 1, palettes: [
    { ground: [.12, .18, .07], lush: [.17, .27, .09], rock: [.4, .38, .33], grass: .9, trees: 1, mist: 1.8 },
    { ground: [.4, .31, .16], lush: [.5, .39, .18], rock: [.45, .29, .19], grass: .6, trees: .25, mist: .9 },
  ] },
  mesas: { weight: 1, palettes: [
    { ground: [.45, .24, .12], lush: [.42, .33, .15], rock: [.52, .2, .1], grass: .2, trees: .12, mist: .3 },
    { ground: [.44, .39, .27], lush: [.33, .35, .16], rock: [.62, .52, .38], grass: .4, trees: .25, mist: .4 },
  ] },
  drowned: { weight: 1.2, palettes: [
    { ground: [.66, .63, .58], lush: [.55, .54, .46], rock: [.45, .43, .4], grass: .1, trees: .04, mist: .9 },
    { ground: [.09, .09, .1], lush: [.13, .16, .09], rock: [.08, .08, .09], grass: .3, trees: .1, mist: 1.2 },
  ] },
};
const KINDS = Object.keys(LANDS) as Kind[];
const TOTAL = KINDS.reduce((n, k) => n + LANDS[k].weight, 0);

export interface Region { cx: number; cz: number; x: number; z: number; kind: Kind; palette: Palette; tint: RGB; id: number }

const CELL = 5200, BLEND = 1100;
export const SEA = 0;

/** What the ground is like at a point. Reused between calls: copy what you keep. */
export interface Ground { h: number; r: number; g: number; b: number; grass: number; trees: number; mist: number }

/** The whole land, as a pure function of a seed. Safe to run in any thread, for any place, in any order. */
export class Land {
  private regions = new Map<string, Region>();
  private near: Region[] = [];
  private block = { cx: NaN, cz: NaN };
  private weights: number[] = [];

  constructor(readonly seed: number) {}

  region(cx: number, cz: number): Region {
    const key = `${cx},${cz}`;
    let r = this.regions.get(key);
    if (!r) {
      if (this.regions.size > 4000) this.regions.clear();
      const h = (k: number) => hash(cx, cz, this.seed + k);
      let pick = h(1) * TOTAL, kind = KINDS[0];
      for (const k of KINDS) { kind = k; pick -= LANDS[k].weight; if (pick < 0) break; }
      const { palettes } = LANDS[kind];
      r = {
        cx, cz, kind, id: Math.floor(h(5) * 1e9),
        x: (cx + 0.5 + (h(2) - 0.5) * 0.75) * CELL, z: (cz + 0.5 + (h(3) - 0.5) * 0.75) * CELL,
        palette: palettes[Math.floor(h(4) * palettes.length)],
        tint: [0.88 + h(6) * 0.24, 0.9 + h(7) * 0.2, 0.86 + h(8) * 0.28],
      };
      this.regions.set(key, r);
    }
    return r;
  }

  /** Fills `near` and `weights`; borders wander, and lands melt into each other across them. */
  private locate(x: number, z: number) {
    const s = this.seed;
    const wx = x + 1300 * noise(x / 3700, z / 3700, s + 11) + 260 * noise(x / 900, z / 900, s + 13);
    const wz = z + 1300 * noise(x / 3700, z / 3700, s + 12) + 260 * noise(x / 900, z / 900, s + 14);
    const cx = Math.floor(wx / CELL), cz = Math.floor(wz / CELL);
    const { near, weights } = this;
    if (cx !== this.block.cx || cz !== this.block.cz) {
      near.length = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) near.push(this.region(cx + i, cz + j));
      this.block.cx = cx; this.block.cz = cz;
    }
    let min = Infinity;
    for (let i = 0; i < 9; i++) { const r = near[i], dx = wx - r.x, dz = wz - r.z, d = Math.sqrt(dx * dx + dz * dz); weights[i] = d; if (d < min) min = d; }
    let sum = 0;
    for (let i = 0; i < 9; i++) { const w = Math.max(0, 1 - (weights[i] - min) / BLEND); sum += weights[i] = w * w * (3 - 2 * w); }
    for (let i = 0; i < 9; i++) weights[i] /= sum;
  }

  regionAt(x: number, z: number): Region {
    this.locate(x, z);
    let best = 0;
    for (let i = 1; i < 9; i++) if (this.weights[i] > this.weights[best]) best = i;
    return this.near[best];
  }

  height(x: number, z: number, spacing = 1): number {
    this.locate(x, z);
    // Slow swells of the whole country, so even one kind of land has high and low places.
    const swell = fbm(x, z, 9000, 3, spacing, this.seed + 20);
    let h = 0;
    for (let i = 0; i < 9; i++) if (this.weights[i] > 0) h += this.weights[i] * this.shape(this.near[i].kind, x, z, spacing, swell);
    return h;
  }

  private shape(kind: Kind, x: number, z: number, sp: number, swell: number): number {
    const s = this.seed;
    switch (kind) {
      case 'steppe':
        return 105 + swell * 190 + fbm(x, z, 1300, 5, sp, s + 30) * 150 + eroded(x, z, 420, 6, sp, s + 40) * 36;
      case 'peaks': {
        const big = 1 - Math.abs(noise(x / 3400, z / 3400, s + 50));
        return 190 + swell * 220 + big * big * 620 + eroded(x, z, 2100, 9, sp, s + 52) * 1050 + fbm(x, z, 90, 3, sp, s + 66) * 10;
      }
      case 'dunes': {
        const wx = x + fbm(x, z, 1500, 3, sp, s + 70) * 700, u = wx / 520 + noise(x / 1900, z / 1900, s + 71) * 1.2;
        const f = u - Math.floor(u), long = noise(Math.floor(u) * 7.3, z / 800, s + 73) * 0.5 + 0.5;
        const crest = f < 0.72 ? smooth(0, 0.72, f) * 0.35 + (f / 0.72) * 0.65 : 1 - smooth(0.72, 1, f); // long windward side, steep lee
        return 70 + swell * 130 + crest * (45 + 95 * long) * (sp < 160 ? 1 : 0.7) + fbm(x, z, 160, 3, sp, s + 75) * 7;
      }
      case 'stonewood': {
        let h = 62 + swell * 110 + fbm(x, z, 800, 5, sp, s + 80) * 80;
        const G = 300, gx = Math.floor(x / G), gz = Math.floor(z / G);
        const wob = 1 + 0.35 * noise(x / 46, z / 46, s + 84);
        let top = 0;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const a = hash(gx + i, gz + j, s + 81);
          if (a < 0.34) continue;
          const px = (gx + i + 0.2 + 0.6 * hash(gx + i, gz + j, s + 82)) * G, pz = (gz + j + 0.2 + 0.6 * hash(gx + i, gz + j, s + 83)) * G;
          const rad = 26 + 62 * hash(gx + i, gz + j, s + 85), d = Math.hypot(x - px, z - pz) * wob;
          if (d > rad * 1.5) continue;
          top = Math.max(top, (90 + 300 * a * a) * (0.86 * (1 - smooth(rad * 0.58, rad, d)) + 0.14 * (1 - smooth(0, rad * 1.5, d))));
        }
        h += top + (top > 20 ? fbm(x, z, 40, 2, sp, s + 87) * 12 : 0);
        return h;
      }
      case 'mesas': {
        const n = clamp(0.42 + swell * 0.5 + fbm(x, z, 2300, 6, sp, s + 90) * 1.05) * 5, k = Math.floor(n), f = n - k;
        return 50 + (k + smooth(0.62, 0.86, f) + f * 0.12) * 118 + eroded(x, z, 260, 5, sp, s + 97) * 16;
      }
      case 'drowned': {
        const n = fbm(x, z, 1100, 5, sp, s + 100);
        return -3.2 + n * 9 + Math.pow(Math.max(0, n - 0.2), 1.6) * 330 + fbm(x, z, 60, 2, sp, s + 106) * 1.1;
      }
    }
  }

  /** Colour and cover. `ny` is how level the ground is, 1 being flat. */
  cover(x: number, z: number, h: number, ny: number, out: Ground): Ground {
    this.locate(x, z);
    const s = this.seed, patch = noise(x / 340, z / 340, s + 110) * 0.6 + noise(x / 70, z / 70, s + 111) * 0.4;
    let r = 0, g = 0, b = 0, grass = 0, trees = 0, mist = 0;
    for (let i = 0; i < 9; i++) {
      const w = this.weights[i];
      if (!w) continue;
      const { palette: p, tint, kind } = this.near[i];
      const t = smooth(-0.35, 0.45, patch), cliff = 1 - smooth(kind === 'peaks' ? 0.66 : 0.72, kind === 'peaks' ? 0.86 : 0.9, ny);
      const band = kind === 'mesas' || kind === 'stonewood' ? 0.86 + 0.34 * noise(h / 46, (x + z) / 1700, s + 112) : 1;
      const c = (k: 0 | 1 | 2) => mix(mix(p.ground[k], p.lush[k], t), p.rock[k] * band, cliff) * tint[k];
      r += w * c(0); g += w * c(1); b += w * c(2);
      const soil = (1 - cliff) * smooth(1, 5, h);
      grass += w * p.grass * soil * smooth(-0.6, 0.1, patch);
      trees += w * p.trees * soil * smooth(-0.1, 0.4, noise(x / 420, z / 420, s + 114));
      mist += w * p.mist;
    }
    const snow = smooth(640, 860, h + patch * 130) * smooth(0.55, 0.8, ny), wet = 1 - smooth(-0.5, 2.5, h);
    r = mix(r, 0.82, snow) * (1 - wet * 0.45); g = mix(g, 0.86, snow) * (1 - wet * 0.42); b = mix(b, 0.93, snow) * (1 - wet * 0.36);
    out.h = h; out.r = r; out.g = g; out.b = b; out.mist = mist;
    out.grass = grass * (1 - snow); out.trees = trees * (1 - smooth(480, 680, h));
    return out;
  }
}
