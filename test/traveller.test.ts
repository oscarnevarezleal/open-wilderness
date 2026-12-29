import { describe, expect, it } from 'vitest';
import { Traveller, type Intent } from '../src/traveller';
import type { Land } from '../src/gen/land';

const on = (height: (x: number, z: number) => number) => { const t = new Traveller({ height } as unknown as Land); t.put(0, 0, 0); return t; };
const still: Intent = { x: 0, y: 0, jump: false, hold: false, fast: false };
const run = (t: Traveller, seconds: number, i: Partial<Intent> = {}, pitch = 0.1, each = () => {}) => { for (let k = 0; k < seconds * 60; k++) { t.update(1 / 60, { ...still, ...i }, 0, pitch, 0); each(); } };
const leap = (t: Traveller) => t.update(1 / 60, { ...still, jump: true }, 0, 0.1, 0);

describe('leaping and flying', () => {
  it('takes off on the third leap in a row', () => {
    const t = on(() => 10);
    leap(t); run(t, 0.3); leap(t); run(t, 0.3); expect(t.flying).toBe(false);
    leap(t); expect(t.flying).toBe(true);
    run(t, 4, { hold: true }); expect(t.above).toBeGreaterThan(40);
  });
  it('also counts leaps made on landing, but forgets them after a pause', () => {
    const t = on(() => 10);
    leap(t); run(t, 1); leap(t); run(t, 1.6); leap(t); expect(t.flying).toBe(true);
    const u = on(() => 10);
    for (let k = 0; k < 4; k++) { leap(u); run(u, 2.5); expect(u.flying).toBe(false); expect(u.above).toBeCloseTo(0); }
  });
  it('takes off when walking off somewhere high', () => {
    const t = on((_, z) => (z < 5 ? 200 : 0));
    run(t, 4, { y: 1 }); expect(t.flying).toBe(true);
  });
  it('is carried over a mountain in the way', () => {
    const t = on((_, z) => 600 * Math.exp(-(((z - 900) / 350) ** 2)));
    for (let k = 0; k < 3; k++) leap(t);
    let low = Infinity; run(t, 2, { hold: true }); run(t, 50, { y: 1 }, 0.1, () => { low = Math.min(low, t.above); });
    expect(t.flying).toBe(true); expect(t.z).toBeGreaterThan(1300); expect(low).toBeGreaterThan(1);
  });
  it('comes down when slowed and pointed at the ground, and walks again', () => {
    const t = on(() => 10);
    for (let k = 0; k < 3; k++) leap(t);
    run(t, 3, { hold: true }); run(t, 25, { y: -1 }, 0.6); expect(t.flying).toBe(false); expect(t.above).toBeCloseTo(0);
  });
});
