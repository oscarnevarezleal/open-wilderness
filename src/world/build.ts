import * as THREE from 'three';
import * as mat from './materials';
import { hash } from './geometry2d';
import type { Building, Pt, RawChunk, Road } from './types';

class Mesher {
  pos: number[] = []; uv: number[] = []; seed: number[] = []; idx: number[] = [];
  vert(x: number, y: number, z: number, u: number, v: number, s = 0) {
    this.pos.push(x, y, z); this.uv.push(u, v); this.seed.push(s);
    return this.pos.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) { this.idx.push(a, b, c, a, c, d); }
  mesh(material: THREE.Material, order = 0, shadow = false): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(this.seed, 1));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.renderOrder = order;
    m.receiveShadow = true;
    m.castShadow = shadow;
    return m;
  }
}

function strip(m: Mesher, r: Road, width: number, y: number) {
  let dist = r.start;
  r.pts.forEach(([x, z], i) => {
    if (i) dist += Math.hypot(x - r.pts[i - 1][0], z - r.pts[i - 1][1]);
    const [nx, nz] = r.normals[i], h = width / 2;
    const a = m.vert(x + nx * h, y, z + nz * h, h, dist);
    m.vert(x - nx * h, y, z - nz * h, -h, dist);
    if (i) m.quad(a - 2, a, a + 1, a - 1);
  });
}

function gable(roofs: Mesher, walls: Mesher, f: Pt[], h: number, seed: number) {
  const len = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Ridge runs along the longer side: a-b is an eave, b-c a gable end.
  const [a, b, c, d] = len(f[0], f[1]) >= len(f[1], f[2]) ? f : [f[1], f[2], f[3], f[0]];
  const w = len(b, c), rise = w * 0.34, over = 0.5;
  const mid = (p: Pt, q: Pt): Pt => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const r0 = mid(a, d), r1 = mid(b, c), l = len(r0, r1) || 1;
  const ux = ((r1[0] - r0[0]) / l) * over, uz = ((r1[1] - r0[1]) / l) * over;
  const drop = (over / (w / 2)) * rise;
  const out = (p: Pt, r: Pt, s: number): Pt => [p[0] + ((p[0] - r[0]) / (w / 2)) * over + ux * s, p[1] + ((p[1] - r[1]) / (w / 2)) * over + uz * s];
  const top = h + rise + 0.05;
  for (const [p, q] of [[a, b], [d, c]] as [Pt, Pt][]) {
    const e0 = out(p, r0, -1), e1 = out(q, r1, 1);
    const i = roofs.vert(e0[0], h - drop + 0.05, e0[1], 0, 0, seed);
    roofs.vert(e1[0], h - drop + 0.05, e1[1], l, 0, seed);
    roofs.vert(r1[0] + ux, top, r1[1] + uz, l, w / 2, seed);
    roofs.vert(r0[0] - ux, top, r0[1] - uz, 0, w / 2, seed);
    if (p === a) roofs.quad(i + 3, i + 2, i + 1, i); else roofs.quad(i, i + 1, i + 2, i + 3);
  }
  for (const [p, q, r] of [[b, c, r1], [d, a, r0]] as [Pt, Pt, Pt][]) {
    // v is kept inside the blank strip between window rows
    const i = walls.vert(p[0], h, p[1], 0, 0, seed);
    walls.vert(q[0], h, q[1], w, 0, seed);
    walls.vert(r[0], h + rise, r[1], w / 2, 0.5, seed);
    walls.idx.push(i, i + 1, i + 2);
  }
}

function building(walls: Mesher, roofs: Mesher, b: Building) {
  const f = b.footprint;
  let along = 0;
  for (let i = 0; i < f.length; i++) {
    const p = f[i], q = f[(i + 1) % f.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    // Snap window columns to each wall, so none are cut by a corner.
    const span = Math.max(1, Math.round(len / 3.1)) * 3.1;
    const v = walls.vert(p[0], 0, p[1], along, 0, b.seed);
    walls.vert(q[0], 0, q[1], along + span, 0, b.seed);
    walls.vert(q[0], b.height, q[1], along + span, b.height, b.seed);
    walls.vert(p[0], b.height, p[1], along, b.height, b.seed);
    walls.quad(v, v + 1, v + 2, v + 3);
    along += span;
  }
  const area = Math.abs(THREE.ShapeUtils.area(f.map(([x, z]) => new THREE.Vector2(x, z))));
  if (f.length === 4 && area < 320 && b.height < 11) return gable(roofs, walls, f, b.height, b.seed);
  const contour = f.map(([x, z]) => new THREE.Vector2(x, z));
  const base = roofs.pos.length / 3;
  for (const [x, z] of f) roofs.vert(x, b.height, z, x, z, b.seed);
  const cw = THREE.ShapeUtils.isClockWise(contour);
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, []))
    if (cw) roofs.idx.push(base + i, base + j, base + k); else roofs.idx.push(base + i, base + k, base + j);
}

const POLE_H = 8.5;
function box(m: Mesher, x: number, y: number, z: number, w: number, h: number, d: number, c: number, s: number) {
  const p = (a: number, b: number, e: number) => m.vert(x + a * c - e * s, y + b, z + a * s + e * c, 0, 0);
  const v = [p(-w, 0, -d), p(w, 0, -d), p(w, 0, d), p(-w, 0, d), p(-w, h, -d), p(w, h, -d), p(w, h, d), p(-w, h, d)];
  for (const [a, b, e, g] of [[0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0], [4, 7, 6, 5]]) m.quad(v[a], v[b], v[e], v[g]);
}

function poles(r: Road, wood: Mesher, lamps: Mesher, wires: number[], heads: THREE.Vector3[]) {
  let prev: number[] | null = null, dist = 0, next = 6;
  for (let i = 1; i < r.pts.length; i++) {
    const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], len = Math.hypot(bx - ax, bz - az);
    for (; next < dist + len; next += 36) {
      const t = (next - dist) / len, ux = (bx - ax) / len, uz = (bz - az) / len, off = r.width / 2 + 2.6;
      const x = ax + (bx - ax) * t - uz * off, z = az + (bz - az) * t + ux * off;
      box(wood, x, 0, z, 0.13, POLE_H, 0.13, ux, uz);
      box(wood, x, POLE_H - 0.9, z, 0.07, 0.12, 1.1, ux, uz);
      const lx = x + uz * 1.9, lz = z - ux * 1.9;
      box(wood, x + uz, 6.2, z - ux, 0.04, 0.07, 1, ux, uz);
      box(lamps, lx, 6.1, lz, 0.14, 0.09, 0.26, ux, uz);
      heads.push(new THREE.Vector3(lx, 6.0, lz));
      const ends = [-1, 0, 1].flatMap((k) => [x - uz * k, POLE_H - 0.75, z + ux * k]);
      if (prev) for (let k = 0; k < 9; k += 3) {
        const at = (q: number) => [
          prev![k] + (ends[k] - prev![k]) * q, POLE_H - 0.75 - Math.sin(q * Math.PI) * 0.9, prev![k + 2] + (ends[k + 2] - prev![k + 2]) * q];
        for (let q = 0; q < 6; q++) wires.push(...at(q / 6), ...at((q + 1) / 6));
      }
      prev = ends;
    }
    dist += len;
  }
}

export function buildChunk(raw: RawChunk): { group: THREE.Group; lamps: THREE.Vector3[] } {
  const g = new THREE.Group();
  const walks = new Mesher(), roads = new Mesher(), paths = new Mesher(), walls = new Mesher(), roofs = new Mesher();
  const wood = new Mesher(), lamps = new Mesher(), wires: number[] = [], heads: THREE.Vector3[] = [];
  for (const r of raw.roads) {
    if (r.kind === 'path') { strip(paths, r, r.width, 0.02); continue; }
    if (r.width >= 7) {
      strip(walks, r, r.width + 4, 0.02);
      if (hash(r.pts[0][0], r.pts[0][1]) < 0.75) poles(r, wood, lamps, wires, heads);
    }
    strip(roads, r, r.width, 0.03);
  }
  for (const b of raw.buildings) building(walls, roofs, b);
  const parts = [
    paths.mesh(mat.path, -4), walks.mesh(mat.sidewalk, -3), roads.mesh(mat.road, -2),
    walls.mesh(mat.wall, 0, true), roofs.mesh(mat.roof, 0, true), wood.mesh(mat.pole, 0, true), lamps.mesh(mat.lampGlow),
  ];
  for (const p of parts) if (p) g.add(p);
  if (wires.length) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
    g.add(new THREE.LineSegments(wg, mat.wire));
  }
  if (heads.length) g.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(heads), mat.halo));
  return { group: g, lamps: heads };
}

export function disposeChunk(g: THREE.Group) {
  g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  g.removeFromParent();
}
