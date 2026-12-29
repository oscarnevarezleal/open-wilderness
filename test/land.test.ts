import { describe, expect, it } from 'vitest';
import { Land } from '../src/gen/land';
import { TEXELS, VERTS, half, run } from '../src/gen/jobs';
import { Wonders } from '../src/gen/wonders';

const land = new Land(4021);
describe('land', () => {
  it('is the same from any instance, and different by seed', () => {
    const b = new Land(4021), c = new Land(4022);
    let differ = 0;
    for (let i = 0; i < 200; i++) {
      const x = i * 913 - 9e4, z = i * -677;
      expect(b.height(x, z)).toBe(land.height(x, z));
      if (Math.abs(c.height(x, z) - land.height(x, z)) > 1) differ++;
    }
    expect(differ).toBeGreaterThan(150);
  });
  it('has cliffs but no tears, even a long way out', () => {
    for (const [ox, oz] of [[0, 0], [3e6, -8e6]]) {
      let worst = 0;
      for (let i = 0; i < 30000; i++) worst = Math.max(worst, Math.abs(land.height(ox + i * 0.9, oz + i * 0.7) - land.height(ox + i * 0.9 + 0.001, oz + i * 0.7)));
      expect(worst).toBeLessThan(0.1);
    }
  });
  it('holds every kind of land within a few hours of walking', () => {
    const kinds = new Set<string>();
    for (let x = -30000; x < 30000; x += 2500) for (let z = -30000; z < 30000; z += 2500) kinds.add(land.regionAt(x, z).kind);
    expect(kinds.size).toBe(6);
  });
});
describe('tiles', () => {
  it('meet at their edges', () => {
    const a = run(land, { kind: 'tile', x: 0, z: 0, size: 512 }), b = run(land, { kind: 'tile', x: 512, z: 0, size: 512 });
    for (let j = 0; j < VERTS; j++) for (const k of [0, 1])
      expect(a.verts[(j * VERTS + VERTS - 1) * 2 + k]).toBeCloseTo(b.verts[j * VERTS * 2 + k], 4);
    expect(a.normals.length).toBe(TEXELS * TEXELS * 4);
  });
  it('melt exactly into the coarser level', () => {
    const fine = run(land, { kind: 'tile', x: 1024, z: 1024, size: 1024 }), coarse = run(land, { kind: 'tile', x: 0, z: 0, size: 2048 });
    for (let j = 0; j < VERTS; j += 2) for (let i = 0; i < VERTS; i += 2)
      expect(fine.verts[(j * VERTS + i) * 2 + 1]).toBeCloseTo(coarse.verts[((32 + j / 2) * VERTS + 32 + i / 2) * 2], 4);
  });
  it('encodes half floats', () => { expect([half(1), half(-2), half(0), half(0.5)]).toEqual([0x3c00, 0xc000, 0, 0x3800]); });
});
describe('wonders', () => {
  it('start every world with several in sight', () => {
    const counts = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => new Wonders(new Land(s * 77)).vantage().seen.length);
    console.log('in sight at the start:', counts.join(' '));
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(3);
  });
});
