import * as THREE from 'three';
import { REBASE, air, inAir } from './air';
import type { Pool } from '../gen/pool';
import { TEXELS, VERTS, type TileData } from '../gen/jobs';

const ROOT = 8192, LEAF = 128, REACH = 2; // roots each side of centre
const SPLIT = 1.75; // a tile splits when the eye is nearer than this many of its sides

const texture = (data: Uint16Array | Uint8Array, type: THREE.TextureDataType) => {
  const t = new THREE.DataTexture(data, TEXELS, TEXELS, THREE.RGBAFormat, type);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
};

const base = (() => {
  const n = VERTS, pos: number[] = [], id: number[] = [], idx: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { pos.push(i / (n - 1), 0, j / (n - 1)); id.push(j * n + i); }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.push(a, a + n + 1, a + 1, a, a + n, a + n + 1); }
  // A skirt hangs from the edge, hiding hairline gaps while a neighbour is still loading.
  const edge: number[] = [];
  for (let i = 0; i < n - 1; i++) edge.push(i);
  for (let j = 0; j < n - 1; j++) edge.push(j * n + n - 1);
  for (let i = n - 1; i > 0; i--) edge.push((n - 1) * n + i);
  for (let j = n - 1; j > 0; j--) edge.push(j * n);
  const s0 = pos.length / 3;
  for (const e of edge) { pos.push(pos[e * 3], -1, pos[e * 3 + 2]); id.push(e); }
  edge.forEach((e, k) => { const f = edge[(k + 1) % edge.length], a = s0 + k, b = s0 + ((k + 1) % edge.length); idx.push(e, f, b, e, b, a); });
  return { pos: new THREE.Float32BufferAttribute(pos, 3), id, idx: new THREE.Uint16BufferAttribute(idx, 1), nor: new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3) };
})();

/** Ground surface code, shared with anything that must match the ground exactly. */
export const GROUND_HEAD = `
  uniform sampler2D tNormal, tColor; varying vec2 vT; vec3 gN; float gMist, gWet;
`;

function material(): THREE.MeshLambertMaterial {
  const u = { tNormal: { value: null }, tColor: { value: null }, uTile: { value: new THREE.Vector4() } };
  const m = inAir(new THREE.MeshLambertMaterial(), {
    key: 'ground', uniforms: u,
    vertexHead: 'attribute vec2 aH; uniform vec4 uTile; uniform vec3 uEye; varying vec2 vT;',
    vertex: `
      vec2 q = position.xz * uTile.z; float far = length(q + uTile.xy - uEye.xz);
      float k = smoothstep(uTile.w * .72, uTile.w * .98, far);
      transformed = vec3(q.x, mix(aH.x, aH.y, k) + position.y * uTile.z * .02, q.y);
      vT = (position.xz * ${TEXELS - 1}. + .5) / ${TEXELS}.;`,
    head: GROUND_HEAD,
    color: `
      vec4 nt = texture2D(tNormal, vT), ct = texture2D(tColor, vT);
      gN = normalize(vec3(nt.x, max(nt.w, .05), nt.y)); vec3 alb = ct.rgb * ct.rgb;
      vec2 w = vP.xz + uOrigin; float dist = length(vP - uEye), steep = 1. - smoothstep(.72, .9, gN.y);
      vec4 n1 = texture2D(tNoise, w / 512.), n2 = texture2D(tNoise, w / 64.), n3 = texture2D(tNoise, w / 8.);
      float near = exp(-dist / 90.), midd = exp(-dist / 900.);
      // Cliffs read sideways: layers of stone rather than a stretched floor.
      vec4 s1 = texture2D(tNoise, vec2((w.x + w.y) / 512., vP.y / 64.)), s2 = texture2D(tNoise, vec2((w.x - w.y) / 64., vP.y / 21.));
      float flatV = 1. + (n1.b - .5) * .3 + (n2.g - .5) * .5 * midd + (n3.b - .5) * .6 * near;
      float cliffV = 1. + (s1.b - .5) * .9 + (s2.g - .5) * .7 * midd;
      alb *= mix(flatV, cliffV, steep);
      vec2 e = vec2(1. / 256., 0.);
      vec2 g2 = vec2(texture2D(tNoise, w / 64. + e).g - n2.g, texture2D(tNoise, w / 64. + e.yx).g - n2.g) * 5. * midd;
      vec2 g3 = vec2(texture2D(tNoise, w / 8. + e).b - n3.b, texture2D(tNoise, w / 8. + e.yx).b - n3.b) * 1.6 * near;
      vec2 gc = vec2(s2.g - texture2D(tNoise, vec2((w.x - w.y) / 64. + e.x, vP.y / 21.)).g, s2.g - texture2D(tNoise, vec2((w.x - w.y) / 64., vP.y / 21. + e.x)).g) * 7. * midd;
      // Wind ripples on bare ground, close to
      float bare = (1. - ct.a) * (1. - steep) * exp(-dist / 60.);
      float rp = sin((w.x * .8 + w.y * .35 + n2.g * 9.) * 5.5) * bare;
      gN = normalize(gN - vec3(g2.x + g3.x, 0., g2.y + g3.y) * (1. - steep * .5) + steep * vec3(gc.x, gc.y * 1.2, -gc.x) + vec3(rp * .13, 0., rp * .06));
      alb *= 1. + rp * .06;
      diffuseColor.rgb = max(alb, vec3(.004));`,
    normal: 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);',
  });
  m.userData.u = u;
  return m;
}

class Tile {
  kids: Tile[] | null = null;
  mesh: THREE.Mesh | null = null;
  asked = false;
  dead = false;
  min = 0; max = 0;
  constructor(readonly x: number, readonly z: number, readonly size: number) {}
  distance(x: number, z: number) {
    return Math.hypot(Math.max(this.x - x, 0, x - this.x - this.size), Math.max(this.z - z, 0, z - this.z - this.size));
  }
}

/** Twenty kilometres of ground: fine underfoot, coarse at the horizon, with no visible seam between. */
export class Terrain {
  readonly group = new THREE.Group();
  readonly origin = new THREE.Vector2();
  private roots = new Map<string, Tile>();
  private spare: THREE.MeshLambertMaterial[] = [];
  private ready: { tile: Tile; data: TileData }[] = [];
  private shown = new Set<THREE.Mesh>();
  private eye = { x: 0, z: 0 };
  private farAt = { x: Infinity, z: Infinity, busy: false };
  count = 0;
  /** Tiles taken in per frame: many behind the curtain, few once you can see. */
  budget = 24;

  constructor(private pool: Pool) {}

  /** Moves the scene's zero point. Returns the shift to apply to everything else. */
  rebase(x: number, z: number): { dx: number; dz: number } | null {
    const nx = Math.round(x / REBASE) * REBASE, nz = Math.round(z / REBASE) * REBASE;
    if (Math.max(Math.abs(x - this.origin.x), Math.abs(z - this.origin.y)) < REBASE * 0.75 && (this.origin.x || this.origin.y || this.roots.size)) return null;
    const dx = nx - this.origin.x, dz = nz - this.origin.y;
    if (!dx && !dz) return null;
    this.origin.set(nx, nz);
    const P = 16384;
    air.uOrigin.value.set(((nx % P) + P) % P, ((nz % P) + P) % P);
    air.uFar.value.x -= dx; air.uFar.value.y -= dz;
    const move = (t: Tile) => { if (t.mesh) this.place(t); t.kids?.forEach(move); };
    this.roots.forEach(move);
    return { dx, dz };
  }

  private place(t: Tile) {
    const m = t.mesh!, x = t.x - this.origin.x, z = t.z - this.origin.y;
    m.position.set(x, 0, z);
    m.updateMatrix(); m.updateMatrixWorld(true);
    ((m.material as THREE.Material).userData.u.uTile.value as THREE.Vector4).set(x, z, t.size, SPLIT * t.size * 2);
  }

  update(x: number, z: number) {
    this.eye.x = x; this.eye.z = z;
    // Finish a few arrivals a frame, so uploads never bunch up into a stutter.
    for (let i = 0; i < this.budget && this.ready.length; i++) { const { tile, data } = this.ready.shift()!; if (!tile.dead) this.finish(tile, data); }

    const cx = Math.floor(x / ROOT), cz = Math.floor(z / ROOT);
    for (const [key, t] of this.roots) if (Math.max(Math.abs(t.x / ROOT - cx), Math.abs(t.z / ROOT - cz)) > REACH + 1) { this.drop(t); this.roots.delete(key); }
    const next = new Set<THREE.Mesh>();
    for (let i = -REACH; i <= REACH; i++) for (let j = -REACH; j <= REACH; j++) {
      const key = `${cx + i},${cz + j}`;
      let t = this.roots.get(key);
      if (!t) this.roots.set(key, (t = new Tile((cx + i) * ROOT, (cz + j) * ROOT, ROOT)));
      this.walk(t, next);
    }
    for (const m of this.shown) if (!next.has(m)) m.visible = false;
    for (const m of next) m.visible = true;
    this.shown = next;
    this.count = next.size;
    this.farMap(x, z);
  }

  private walk(t: Tile, out: Set<THREE.Mesh>) {
    this.ask(t);
    const d = t.distance(this.eye.x, this.eye.z);
    if (t.size > LEAF && d < t.size * SPLIT) {
      const h = t.size / 2;
      t.kids ??= [new Tile(t.x, t.z, h), new Tile(t.x + h, t.z, h), new Tile(t.x, t.z + h, h), new Tile(t.x + h, t.z + h, h)];
      if (t.kids.every((k) => k.mesh)) { for (const k of t.kids) this.walk(k, out); return; }
      if (t.mesh) for (const k of t.kids) this.ask(k);
    } else if (t.kids && d > t.size * SPLIT * 1.25) { t.kids.forEach((k) => this.drop(k)); t.kids = null; }
    if (t.mesh) out.add(t.mesh);
  }

  private ask(t: Tile) {
    if (t.asked) return;
    t.asked = true;
    // Bigger tiles first at any distance: the horizon should exist before the pebbles do.
    this.pool.ask({ kind: 'tile', x: t.x, z: t.z, size: t.size }, () => (t.dead ? -1 : t.distance(this.eye.x, this.eye.z) / t.size - t.size / 2000), (data) => { if (!t.dead) this.ready.push({ tile: t, data }); });
  }

  private finish(t: Tile, d: TileData) {
    const g = new THREE.BufferGeometry(), aH = new Float32Array(base.id.length * 2);
    base.id.forEach((v, i) => { aH[i * 2] = d.verts[v * 2]; aH[i * 2 + 1] = d.verts[v * 2 + 1]; });
    g.setAttribute('position', base.pos); g.setAttribute('normal', base.nor);
    g.setAttribute('aH', new THREE.BufferAttribute(aH, 2));
    g.setIndex(base.idx);
    const mid = (d.min + d.max) / 2;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(t.size / 2, mid - (t.size > 2000 ? 120 : 0), t.size / 2), Math.hypot(t.size * 0.71, (d.max - d.min) / 2 + t.size * 0.03) + (t.size > 2000 ? 200 : 20));
    const m = this.spare.pop() ?? material();
    m.userData.u.tNormal.value = texture(d.normals, THREE.HalfFloatType);
    m.userData.u.tColor.value = texture(d.colors, THREE.UnsignedByteType);
    t.mesh = new THREE.Mesh(g, m);
    t.min = d.min; t.max = d.max;
    t.mesh.matrixAutoUpdate = false; t.mesh.receiveShadow = true; t.mesh.visible = false;
    this.place(t);
    this.group.add(t.mesh);
  }

  private drop(t: Tile) {
    t.dead = true;
    t.kids?.forEach((k) => this.drop(k));
    if (!t.mesh) return;
    const m = t.mesh.material as THREE.MeshLambertMaterial;
    m.userData.u.tNormal.value.dispose(); m.userData.u.tColor.value.dispose();
    t.mesh.geometry.dispose(); t.mesh.removeFromParent();
    this.spare.push(m);
  }

  /** Is the ground around the player as fine as it will get? */
  get settled() { return this.pool.waiting === 0 && this.ready.length === 0 && this.count > 0; }

  private farMap(x: number, z: number) {
    const f = this.farAt, size = 24576, n = 256;
    if (f.busy || Math.max(Math.abs(x - f.x), Math.abs(z - f.z)) < 2500) return;
    f.busy = true;
    const step = size / n, px = Math.round((x - size / 2) / step) * step, pz = Math.round((z - size / 2) / step) * step;
    this.pool.ask({ kind: 'far', x: px, z: pz, size, n }, () => 0.5, (data) => {
      const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType);
      t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
      air.tFar.value?.dispose();
      air.tFar.value = t;
      air.uFar.value.set(px - this.origin.x, pz - this.origin.y, size, 1);
      f.x = x; f.z = z; f.busy = false;
    });
  }
}
