import type { Kind, Land } from './land';
import { hash } from './noise';

export type Form = 'ring' | 'ribs' | 'shard' | 'stair' | 'tree' | 'hanging' | 'watchers';

export interface Wonder { key: string; form: Form; x: number; z: number; y: number; scale: number; turn: number; seed: number; name: string }

/** What a land is likely to be hiding. A thing should look as if it belongs, or as if it very much does not. */
const LIKELY: Record<Kind, Form[]> = {
  steppe: ['tree', 'watchers', 'ring', 'shard', 'hanging'],
  peaks: ['stair', 'ring', 'shard', 'hanging'],
  dunes: ['ribs', 'ring', 'shard', 'watchers'],
  stonewood: ['tree', 'stair', 'hanging', 'watchers'],
  mesas: ['shard', 'stair', 'ring', 'watchers'],
  drowned: ['ring', 'watchers', 'ribs', 'tree', 'hanging'],
};
const SIZE: Record<Form, [number, number]> = {
  ring: [150, 340], ribs: [110, 210], shard: [300, 620], stair: [260, 520], tree: [230, 430], hanging: [170, 330], watchers: [130, 270],
};
const TITLE: Record<Form, string[]> = {
  ring: ['The Wheel of', 'The Open Eye,', 'The Gate of'], ribs: ['The Bones of', 'What Is Left of', 'The Hull of'],
  shard: ['The Needle of', 'The Broken Hour,', 'The Pillar of'], stair: ['The Stair of', 'The Unfinished Climb,', 'The Way Up to'],
  tree: ['The Mother of', 'The Last Tree of', 'The Crown of'], hanging: ['The Hanging Hill of', 'The Stone That Left', 'The Shadow Over'],
  watchers: ['The Council of', 'Those Who Waited at', 'The Silent Ones of'],
};

const HEAD = ['Or', 'Ael', 'Tha', 'Mir', 'Osh', 'Ven', 'Kel', 'Ish', 'Uru', 'Nae', 'Sol', 'Bry', 'Hal', 'Yth', 'Ama', 'Dre'];
const MID = ['a', 'u', 'ei', 'o', 'am', 'or', 'i', 'an', 'el', 'uu'];
const TAIL = ['hai', 'ren', 'dun', 'mar', 'th', 'vess', 'lin', 'kar', 'sa', 'noor', 'wen', 'dal'];
export function placeName(seed: number): string {
  const h = (k: number) => hash(seed, k, 901);
  const pick = (a: string[], k: number) => a[Math.floor(h(k) * a.length)];
  return (pick(HEAD, 1) + (h(2) < 0.7 ? pick(MID, 3) : '') + pick(TAIL, 4)).replace(/([aeiou])\1+/g, '$1');
}

const CELL = 3300;

/** At most one wonder per cell, on the best of a few spots. */
export class Wonders {
  private cache = new Map<string, Wonder | null>();
  constructor(private land: Land) {}

  at(cx: number, cz: number): Wonder | null {
    const key = `${cx},${cz}`, hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    const { land } = this, h = (k: number) => hash(cx, cz, land.seed + 300 + k);
    let w: Wonder | null = null;
    if (h(0) < 0.74) {
      const mx = (cx + 0.5) * CELL, mz = (cz + 0.5) * CELL;
      const likely = LIKELY[land.regionAt(mx, mz).kind], form = likely[Math.floor(h(1) * likely.length)];
      const high = form === 'shard' || form === 'stair' || form === 'watchers';
      let best = -Infinity, x = mx, z = mz;
      for (let i = 0; i < 9; i++) {
        const px = (cx + 0.14 + 0.72 * h(10 + i)) * CELL, pz = (cz + 0.14 + 0.72 * h(30 + i)) * CELL, py = land.height(px, pz, 30);
        let rough = 0;
        for (const [a, b] of [[60, 0], [-60, 0], [0, 60], [0, -60]]) rough += Math.abs(land.height(px + a, pz + b, 30) - py);
        const score = -rough + (high ? py * 0.35 : 0) - (py < -4 ? 200 : 0) - (py > 700 ? 200 : 0);
        if (score > best) { best = score; x = px; z = pz; }
      }
      const [lo, hi] = SIZE[form], t = TITLE[form], seed = Math.floor(h(2) * 1e9);
      w = { key, form, x, z, y: land.height(x, z), scale: lo + (hi - lo) * h(3) ** 1.4, turn: h(4) * Math.PI * 2, seed, name: `${t[Math.floor(h(5) * t.length)]} ${placeName(seed)}` };
    }
    this.cache.set(key, w);
    return w;
  }

  around(x: number, z: number, radius: number): Wonder[] {
    const out: Wonder[] = [];
    for (let cx = Math.floor((x - radius) / CELL); cx <= Math.floor((x + radius) / CELL); cx++)
      for (let cz = Math.floor((z - radius) / CELL); cz <= Math.floor((z + radius) / CELL); cz++) {
        const w = this.at(cx, cz);
        if (w && Math.hypot(w.x - x, w.z - z) < radius) out.push(w);
      }
    return out;
  }

  /** Is the upper half of a wonder in plain sight from an eye at this point? */
  visible(w: Wonder, x: number, y: number, z: number): boolean {
    const d = Math.hypot(w.x - x, w.z - z), top = w.y + w.scale * 0.55;
    for (let t = 90; t < d - 200; t += 110 + t * 0.06) {
      const f = t / d;
      if (this.land.height(x + (w.x - x) * f, z + (w.z - z) * f, 60) > y + (top - y) * f) return false;
    }
    return true;
  }

  /** A place to begin: high ground from which several different wonders can be seen at once. */
  vantage(tries = 220): { x: number; z: number; yaw: number; seen: Wonder[] } {
    let best = { x: 0, z: 0, yaw: 0, seen: [] as Wonder[] }, top = -Infinity;
    for (let i = 0; i < tries; i++) {
      const a = i * 2.39996, r = 5200 * Math.sqrt(i / tries), x = Math.cos(a) * r, z = Math.sin(a) * r, y = this.land.height(x, z, 20);
      if (y < 25 || y > 620) continue;
      let lower = 0;
      for (let k = 0; k < 6; k++) lower += Math.min(80, Math.max(-60, y - this.land.height(x + Math.cos(k * 1.047) * 260, z + Math.sin(k * 1.047) * 260, 30)));
      if (lower < 40) continue;
      const seen = this.around(x, z, 6800).filter((w) => Math.hypot(w.x - x, w.z - z) > 1100 && this.visible(w, x, y + 6, z));
      for (const mid of seen) {
        const yaw = Math.atan2(mid.x - x, mid.z - z);
        const inView = seen.filter((w) => Math.abs(wrap(Math.atan2(w.x - x, w.z - z) - yaw)) < 0.62);
        const forms = new Set(inView.map((w) => w.form)).size, near = Math.min(...inView.map((w) => Math.hypot(w.x - x, w.z - z)));
        // The view needs room as well: ground falling away in front.
        const drop = y - this.land.height(x + Math.sin(yaw) * 400, z + Math.cos(yaw) * 400, 30);
        const score = Math.min(3, forms) * 120 + Math.min(4, inView.length) * 30 + Math.min(120, lower * 0.4) + Math.min(90, drop) - Math.abs(near - 1900) * 0.05;
        if (score > top) { top = score; best = { x, z, yaw, seen: inView }; }
      }
    }
    return best;
  }
}
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
