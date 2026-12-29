import { describe, expect, it } from 'vitest';
import { inside, resolveCollision, rect, roadDistance, splitRoad } from '../src/world/geometry2d';
import { parseOsm, project, unproject } from '../src/world/osm';
import { ProceduralWorld } from '../src/world/procedural';
import { plantSeeds } from '../src/world/world';
import { CHUNK, chunkOf, type Pt } from '../src/world/types';

const home = { lat: 45.5, lon: -73.6 };
const geo = (pts: Pt[]) => pts.map(([x, z]) => { const [lat, lon] = unproject(x, z, home); return { lat, lon }; });

describe('projection', () => {
  it('round-trips, with north towards -z and east towards +x', () => {
    const [lat, lon] = unproject(300, -200, home);
    const [x, z] = project(lat, lon, home);
    expect(x).toBeCloseTo(300, 4);
    expect(z).toBeCloseTo(-200, 4);
    expect(lat).toBeGreaterThan(home.lat);
  });
});

describe('splitRoad', () => {
  it('cuts at chunk borders without losing length or leaving gaps', () => {
    const pieces = [...splitRoad([[-300, 10], [300, 90]], 8, 'street').values()].flat().sort((a, b) => a.start - b.start);
    let total = 0;
    pieces.forEach((r, i) => {
      if (i) expect(r.pts[0]).toEqual(pieces[i - 1].pts.at(-1));
      for (let k = 1; k < r.pts.length; k++) total += Math.hypot(r.pts[k][0] - r.pts[k - 1][0], r.pts[k][1] - r.pts[k - 1][1]);
    });
    expect(total).toBeCloseTo(Math.hypot(600, 80), 6);
  });
  it('survives repeated points and hairpins', () => {
    for (const r of [...splitRoad([[0, 0], [0, 0], [50, 0], [0, 0.001]], 8, 'street').values()].flat())
      for (const n of r.normals) expect(Number.isFinite(n[0]) && Math.hypot(...n) < 2).toBe(true);
  });
});

describe('collision', () => {
  it('pushes the runner out of a house from either side of the wall', () => {
    const b = [{ footprint: rect(0, 0, 10, 10, 0.4), height: 3, seed: 0 }];
    for (const p of [[0.5, 4], [5.1, 0.2], [-4, -1]] as Pt[]) {
      const [x, z] = resolveCollision(p[0], p[1], 0.45, b);
      expect(inside(x, z, b[0].footprint)).toBe(false);
    }
  });
});

describe('imagined town', () => {
  it('is the same every time, and differs by seed', () => {
    expect(new ProceduralWorld(7).generate(3, -4)).toMatchObject({ buildings: new ProceduralWorld(7).generate(3, -4).buildings });
    expect(new ProceduralWorld(8).generate(3, -4).buildings).not.toEqual(new ProceduralWorld(7).generate(3, -4).buildings);
  });
  it('keeps houses off the streets, and seeds off both', () => {
    const w = new ProceduralWorld(7);
    for (const [cx, cz] of [[0, 0], [5, -3], [-12, 9]]) {
      const near = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => w.generate(cx + a, cz + b)));
      const roads = near.flatMap((c) => c.roads), c = w.generate(cx, cz);
      expect(c.roads.length).toBeGreaterThan(0);
      for (const b of c.buildings) for (const [x, z] of b.footprint)
        expect(Math.min(...roads.map((r) => roadDistance(x, z, r) - r.width / 2))).toBeGreaterThan(0);
      const seeds = plantSeeds(cx, cz, c, near);
      expect(seeds.length).toBeGreaterThan(5);
      for (const s of seeds) {
        expect(near.some((n) => n.buildings.some((b) => inside(s.x, s.z, b.footprint)))).toBe(false);
        expect(chunkOf(s.x)).toBe(cx);
      }
    }
  });
});

describe('OpenStreetMap', () => {
  const ring = geo([...rect(20, 40, 10, 10, 0), rect(20, 40, 10, 10, 0)[0]]);
  it('reads roads, buildings and heights, and skips tunnels', () => {
    const r = parseOsm([
      { type: 'way', id: 1, tags: { highway: 'tertiary' }, geometry: geo([[10, 10], [150, 10]]) },
      { type: 'way', id: 2, tags: { highway: 'primary', tunnel: 'yes' }, geometry: geo([[10, 60], [150, 60]]) },
      { type: 'way', id: 3, tags: { building: 'yes', 'building:levels': '4' }, geometry: ring },
    ], home);
    const c = r.get('0,0')!;
    expect(c.roads).toHaveLength(1);
    expect(c.buildings).toHaveLength(1);
    expect(c.buildings[0].height).toBeCloseTo(12.4);
  });
  it('imagines houses only where a residential street has none mapped', () => {
    const street = { type: 'way', id: 9, tags: { highway: 'residential' }, geometry: geo([[5, 80], [CHUNK - 5, 80]]) };
    const bare = parseOsm([street], home).get('0,0')!;
    expect(bare.buildings.length).toBeGreaterThan(5);
    for (const b of bare.buildings) for (const [x, z] of b.footprint) expect(roadDistance(x, z, bare.roads[0])).toBeGreaterThan(4);
    const three = [1, 2, 3].map((id) => ({ type: 'way', id, tags: { building: 'yes' }, geometry: ring }));
    expect(parseOsm([street, ...three], home).get('0,0')!.buildings).toHaveLength(3);
  });
});
