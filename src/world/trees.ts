import * as THREE from 'three';
import * as mat from './materials';
import { rng } from './geometry2d';
import { PROTOS, type Seed } from './types';

/** Collects tubes and leaves with the attributes the growth shader needs. */
export class Growth {
  pos: number[] = []; nor: number[] = []; col: number[] = []; cen: number[] = []; t: number[] = []; idx: number[] = [];

  private vert(p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, centre: THREE.Vector3, t: number) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.col.push(c.r, c.g, c.b);
    this.cen.push(centre.x, centre.y, centre.z); this.t.push(t);
  }

  tube(pts: THREE.Vector3[], r0: number, r1: number, t0: number, t1: number, color: THREE.Color, sides = 5) {
    const base = this.pos.length / 3, n = pts.length;
    const dir = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      dir.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      a.set(0, 0, 1);
      if (Math.abs(dir.z) > 0.9) a.set(1, 0, 0);
      a.cross(dir).normalize(); b.crossVectors(dir, a);
      const f = i / (n - 1), r = r0 + (r1 - r0) * f;
      for (let s = 0; s < sides; s++) {
        const q = (s / sides) * Math.PI * 2;
        const normal = a.clone().multiplyScalar(Math.cos(q)).addScaledVector(b, Math.sin(q));
        this.vert(pts[i].clone().addScaledVector(normal, r), normal, color, pts[i], t0 + (t1 - t0) * f);
        if (i) {
          const p = base + i * sides + s, u = base + i * sides + ((s + 1) % sides);
          this.idx.push(p - sides, u - sides, u, p - sides, u, p);
        }
      }
    }
  }

  /** A leaf spray at `at` that unfurls out of its twig at `from`. */
  leaf(at: THREE.Vector3, from: THREE.Vector3, size: number, normal: THREE.Vector3, color: THREE.Color, t: number, rand: () => number) {
    const dir = () => new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5);
    const u = dir().normalize(), v = dir().cross(u).normalize(), base = this.pos.length / 3;
    // Three uneven lobes read as foliage in silhouette, where one quad would read as confetti.
    for (const [a, b] of [[-0.5, 0], [-0.1, 0.5], [0.05, 0.16], [0.6, 0.38], [0.24, 0], [0.62, -0.4], [0, -0.17], [-0.12, -0.5]])
      this.vert(at.clone().addScaledVector(u, size * a).addScaledVector(v, size * b), normal, color, from, t);
    for (const [a, b, c] of [[0, 1, 2], [2, 3, 4], [4, 5, 6], [6, 7, 0], [0, 2, 6], [2, 4, 6]]) this.idx.push(base + a, base + b, base + c);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aCenter', new THREE.Float32BufferAttribute(this.cen, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(this.t, 1));
    g.setIndex(this.idx);
    return g;
  }
}

const BARK = new THREE.Color(0x2c241d);

/** Trunk, limbs and a heavy round crown. The last kind is nearly bare. */
const KINDS = [
  { trunk: 3.2, girth: 0.52, crown: [4.0, 2.9], leaves: 620 },
  { trunk: 2.2, girth: 0.34, crown: [2.7, 2.0], leaves: 420 },
  { trunk: 3.8, girth: 0.44, crown: [3.0, 3.7], leaves: 560 },
  { trunk: 3.4, girth: 0.32, crown: [3.4, 3.2], leaves: 60 },
];

function prototype(kind: number): THREE.BufferGeometry {
  const { trunk, girth, crown, leaves } = KINDS[kind];
  const rand = rng(kind * 7919 + 3), g = new Growth();
  const centre = new THREE.Vector3(0, trunk + crown[1] * 0.75, 0);
  const tips: { p: THREE.Vector3; t: number }[] = [];
  const crownPoint = (r: number) => {
    const a = rand() * Math.PI * 2, y = rand() * 1.75 - 0.75, s = Math.sqrt(Math.max(0, 1 - y * y));
    return new THREE.Vector3(Math.cos(a) * s * crown[0], y * crown[1], Math.sin(a) * s * crown[0]).multiplyScalar(r).add(centre);
  };
  const limb = (from: THREE.Vector3, to: THREE.Vector3, r: number, t0: number, t1: number, sides: number) => {
    const pts: THREE.Vector3[] = [], len = from.distanceTo(to), n = 5;
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1), p = from.clone().lerp(to, f), bend = Math.sin(f * Math.PI) * len * 0.12;
      pts.push(p.add(new THREE.Vector3((rand() - 0.5) * bend, bend * 0.9, (rand() - 0.5) * bend)));
    }
    g.tube(pts, r, r * 0.35, t0, t1, BARK, sides);
    return pts;
  };

  const lean = (rand() - 0.5) * 0.5;
  const spine = [[-0.3, 1.5], [0.25, 1.15], [1, 0.92], [trunk * 0.65, 0.82], [trunk, 0.86], [trunk + crown[1] * 0.4, 0.45]]
    .map(([y, w]) => ({ p: new THREE.Vector3(lean * (y / trunk) ** 2, y, 0), w }));
  for (let i = 1; i < spine.length; i++)
    g.tube([spine[i - 1].p, spine[i].p], girth * spine[i - 1].w, girth * spine[i].w, (i - 1) * 0.07, i * 0.07, BARK, 8);

  const limbs = kind === 3 ? 13 : 9;
  for (let i = 0; i < limbs; i++) {
    const from = spine[3].p.clone().lerp(spine[5].p, 0.25 + 0.75 * rand());
    const pts = limb(from, crownPoint(0.8), girth * 0.36, 0.3, 0.62, 5);
    for (let k = 0; k < (kind === 3 ? 6 : 3); k++) {
      const a = pts[2 + Math.floor(rand() * 3)], b = a.clone().lerp(crownPoint(1), 0.45);
      const twig = limb(a, b, girth * 0.11, 0.58, 0.8, 3);
      tips.push({ p: twig[4], t: 0.8 });
    }
    tips.push({ p: pts[4], t: 0.62 });
  }
  for (let i = 0; i < leaves; i++) {
    const at = crownPoint(0.72 + 0.34 * Math.sqrt(rand()));
    at.y += Math.sin(at.x * 2.1 + kind) * Math.cos(at.z * 1.9) * 0.35; // lumpy, not a ball
    const n = at.clone().sub(centre).normalize();
    const c = new THREE.Color().setHSL(0.26 + rand() * 0.07, 0.24, 0.06 + rand() * 0.07 + Math.max(0, n.y) * 0.05);
    const near = tips.reduce((b, q) => (q.p.distanceToSquared(at) < b.p.distanceToSquared(at) ? q : b));
    g.leaf(at, near.p, 0.75 + rand() * 0.55, n, c, Math.min(0.98, near.t + 0.03 + rand() * 0.17), rand);
  }
  return g.geometry();
}

const CAPACITY = 900;
const dummy = new THREE.Object3D();

/** All awake trees, four draw calls. Slots are packed: releasing one moves the last into its place. */
export class Forest {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private births: THREE.InstancedBufferAttribute[] = [];
  private owners: Seed[][] = [];
  private slots = new Map<Seed, number>();

  constructor() {
    for (let i = 0; i < PROTOS; i++) {
      const g = prototype(i), births = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
      g.setAttribute('aBirth', births);
      const m = new THREE.InstancedMesh(g, mat.tree, CAPACITY);
      m.customDepthMaterial = mat.treeDepth;
      m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
      this.meshes.push(m); this.births.push(births); this.owners.push([]);
      this.group.add(m);
    }
  }

  get count() { return this.slots.size; }

  add(s: Seed, birth: number) {
    const m = this.meshes[s.proto], own = this.owners[s.proto];
    if (this.slots.has(s) || own.length >= CAPACITY) return;
    const i = own.push(s) - 1;
    this.slots.set(s, i);
    dummy.position.set(s.x, 0, s.z); dummy.rotation.y = s.rot; dummy.scale.setScalar(s.scale); dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
    this.births[s.proto].setX(i, birth);
    this.touch(s.proto);
  }

  remove(s: Seed) {
    const i = this.slots.get(s);
    if (i === undefined) return;
    const m = this.meshes[s.proto], own = this.owners[s.proto], b = this.births[s.proto];
    const last = own.pop()!;
    this.slots.delete(s);
    if (last !== s) {
      own[i] = last;
      this.slots.set(last, i);
      m.getMatrixAt(own.length, dummy.matrix); m.setMatrixAt(i, dummy.matrix);
      b.setX(i, b.getX(own.length));
    }
    this.touch(s.proto);
  }

  private touch(p: number) {
    this.meshes[p].count = this.owners[p].length;
    this.meshes[p].instanceMatrix.needsUpdate = true;
    this.births[p].needsUpdate = true;
  }
}

const SHARDS = 700;

/** A ring buffer of ground shards, thrown on the GPU. */
export class Shards {
  readonly mesh: THREE.InstancedMesh;
  private vel = new THREE.InstancedBufferAttribute(new Float32Array(SHARDS * 4).fill(-1e4), 4);
  private next = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, -0.3, 0.45, 0.05, -0.4, 0.2, -0.04, 0.5], 3));
    g.computeVertexNormals();
    g.setAttribute('aVel', this.vel);
    this.mesh = new THREE.InstancedMesh(g, mat.shard, SHARDS);
    this.mesh.frustumCulled = false;
  }

  burst(s: Seed, at: number) {
    for (let i = 0; i < 9; i++) {
      const k = this.next++ % SHARDS, a = Math.random() * 6.28, v = 1 + Math.random() * 2.6;
      dummy.position.set(s.x, 0, s.z); dummy.rotation.y = a; dummy.scale.setScalar(0.25 + Math.random() * 0.6); dummy.updateMatrix();
      this.mesh.setMatrixAt(k, dummy.matrix);
      this.vel.setXYZW(k, Math.cos(a) * v, 5 + Math.random() * 6, Math.sin(a) * v, at + 0.1);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.vel.needsUpdate = true;
  }
}
