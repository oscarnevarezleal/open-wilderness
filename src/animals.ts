import * as THREE from 'three';
import { resolveCollision } from './world/geometry2d';
import type { World } from './world/world';

type Ring = [y: number, z: number, rx: number, ry: number];

/** Skin a run of ellipses, then split it into loose faces that know their own centre, so it can fly apart. */
function loft(rings: Ring[], sides = 9, x = 0): THREE.BufferGeometry {
  const v: THREE.Vector3[][] = rings.map(([y, z, rx, ry], i) => {
    const a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)];
    const ty = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(ty, tz) || 1;
    return Array.from({ length: sides }, (_, s) => {
      const q = (s / sides) * Math.PI * 2, c = Math.cos(q) * rx, n = Math.sin(q) * ry;
      return new THREE.Vector3(x + c, y + (n * tz) / l, z - (n * ty) / l);
    });
  });
  const tris: THREE.Vector3[] = [];
  for (let i = 1; i < v.length; i++)
    for (let s = 0; s < sides; s++) {
      const u = (s + 1) % sides;
      tris.push(v[i - 1][s], v[i - 1][u], v[i][u], v[i - 1][s], v[i][u], v[i][s]);
    }
  for (const [ring, flip] of [[v[0], true], [v[v.length - 1], false]] as const)
    for (let s = 1; s < sides - 1; s++) tris.push(ring[0], ring[flip ? s + 1 : s], ring[flip ? s : s + 1]);
  return shatterable(tris);
}

function shatterable(tris: THREE.Vector3[]): THREE.BufferGeometry {
  const pos: number[] = [], mid: number[] = [], rnd: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const c = tris[i].clone().add(tris[i + 1]).add(tris[i + 2]).divideScalar(3), r = [Math.random(), Math.random(), Math.random()];
    for (let k = 0; k < 3; k++) { pos.push(...tris[i + k].toArray()); mid.push(c.x, c.y, c.z); rnd.push(...r); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aMid', new THREE.Float32BufferAttribute(mid, 3));
  g.setAttribute('aRnd', new THREE.Float32BufferAttribute(rnd, 3));
  g.computeVertexNormals();
  return g;
}

interface Species {
  name: string; color: number; scale: number; stride: number;
  body: Ring[]; tail: Ring[]; ears: [y: number, z: number, h: number];
  front: number; hind: number; hip: number; upper: number; lower: number; girth: number;
  antlers?: boolean; mane?: boolean;
}

const SPECIES: Species[] = [
  {
    name: 'stag', color: 0x2a211a, scale: 1.15, stride: 1,
    body: [[1.02, -.72, .05, .06], [1.03, -.62, .17, .19], [1.0, -.35, .2, .23], [.98, 0, .19, .22], [1.0, .32, .19, .26], [1.1, .52, .14, .22],
      [1.32, .68, .095, .15], [1.55, .8, .075, .11], [1.68, .87, .085, .1], [1.66, 1.0, .065, .075], [1.6, 1.16, .038, .045], [1.58, 1.21, .02, .025]],
    tail: [[1.1, -.7, .04, .03], [1.0, -.82, .035, .03], [.9, -.86, .01, .01]],
    ears: [1.74, .84, .17], front: .38, hind: -.52, hip: .95, upper: .46, lower: .5, girth: .075, antlers: true,
  },
  {
    name: 'doe', color: 0x35291f, scale: .98, stride: 1.1,
    body: [[1.02, -.7, .05, .06], [1.03, -.6, .16, .18], [.99, -.33, .19, .21], [.97, 0, .18, .2], [1.0, .3, .16, .22], [1.1, .48, .11, .17],
      [1.32, .62, .07, .11], [1.54, .74, .06, .085], [1.64, .8, .075, .085], [1.61, .94, .055, .062], [1.55, 1.08, .03, .035], [1.53, 1.12, .015, .02]],
    tail: [[1.1, -.68, .04, .03], [1.0, -.8, .035, .03], [.9, -.84, .01, .01]],
    ears: [1.7, .78, .19], front: .36, hind: -.5, hip: .95, upper: .46, lower: .5, girth: .065,
  },
  {
    name: 'fox', color: 0x5a2a12, scale: .62, stride: 1.5,
    body: [[.66, -.56, .05, .06], [.67, -.48, .12, .13], [.66, -.2, .13, .14], [.66, .12, .13, .15], [.7, .34, .11, .14], [.8, .46, .1, .11],
      [.9, .56, .11, .11], [.89, .66, .075, .075], [.85, .8, .035, .035], [.84, .87, .015, .015]],
    tail: [[.68, -.52, .04, .04], [.66, -.7, .09, .09], [.64, -.95, .11, .11], [.66, -1.18, .07, .07], [.68, -1.3, .01, .01]],
    ears: [.98, .54, .16], front: .3, hind: -.4, hip: .62, upper: .31, lower: .32, girth: .05,
  },
  {
    name: 'horse', color: 0x17130f, scale: 1.25, stride: .85,
    body: [[1.12, -.84, .08, .1], [1.13, -.7, .24, .26], [1.08, -.35, .26, .28], [1.05, .05, .25, .28], [1.08, .42, .22, .3], [1.22, .62, .16, .27],
      [1.45, .8, .1, .2], [1.68, .96, .085, .15], [1.8, 1.05, .1, .14], [1.72, 1.2, .085, .11], [1.55, 1.38, .06, .075], [1.5, 1.44, .035, .04]],
    tail: [[1.24, -.86, .05, .05], [1.15, -1.02, .08, .07], [.85, -1.12, .09, .07], [.6, -1.14, .02, .02]],
    ears: [1.92, 1.0, .13], front: .46, hind: -.62, hip: 1.02, upper: .5, lower: .54, girth: .095, mane: true,
  },
];

class Animal {
  readonly group = new THREE.Group();
  readonly slot: { side: number; ahead: number };
  /** 0 is loose shards, 1 is whole. */
  private form = { value: 0 };
  private legs: { hip: THREE.Group; knee: THREE.Group; offset: number }[] = [];
  private trunk = new THREE.Group();
  private meshes: THREE.Mesh[] = [];
  private vel = new THREE.Vector2();
  private phase = Math.random() * 6;

  constructor(readonly species: Species, i: number) {
    this.slot = { side: (i % 2 ? 1 : -1) * (3.5 + (i >> 1) * 2.4 + Math.random()), ahead: 5 - (i % 3) * 3.4 + Math.random() * 2 };
    const m = new THREE.MeshStandardMaterial({ color: species.color, roughness: .95, flatShading: true, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.uForm = this.form;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aMid, aRnd; uniform float uForm;')
        .replace('#include <begin_vertex>', `
          // Hooves arrive first, the head last.
          float k = smoothstep(0., 1., clamp(uForm * 2.2 - aRnd.x * .7 - clamp(aMid.y * .3, 0., .5), 0., 1.)), o = 1. - k;
          float q = o * (5. + aRnd.y * 9.);
          vec3 r = position - aMid;
          r.xy = mat2(cos(q), -sin(q), sin(q), cos(q)) * r.xy; r.yz = mat2(cos(q), -sin(q), sin(q), cos(q)) * r.yz;
          vec3 transformed = aMid + r * smoothstep(0., .25, k) * (1. + o * .8)
            + (aRnd - vec3(.5, .15, .5)) * vec3(5., 3.4, 5.) * o * o;`);
    };
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      this.meshes.push(mesh);
      to.add(mesh);
    };
    add(this.trunk, loft(species.body, 10));
    add(this.trunk, loft(species.tail, 6));
    const [ey, ez, eh] = species.ears;
    for (const s of [-1, 1]) add(this.trunk, loft([[ey - .04, ez, .035, .03], [ey + eh * .5, ez - .03, .04, .02], [ey + eh, ez - .05, .005, .005]], 5, s * .07));
    if (species.mane) add(this.trunk, loft([[1.95, .98, .02, .06], [1.78, .8, .03, .1], [1.52, .6, .03, .1], [1.34, .42, .01, .03]], 5));
    if (species.antlers) for (const s of [-1, 1]) {
      const beam = [[.05, 1.74, .84], [.2, 1.95, .72], [.36, 2.2, .68], [.38, 2.46, .8], [.3, 2.62, .92]];
      const tine = (a: number[], b: number[]) => add(this.trunk, spike(a, b, s));
      for (let i = 1; i < beam.length; i++) tine(beam[i - 1], beam[i]);
      tine(beam[1], [.22, 2.1, .95]); tine(beam[2], [.5, 2.42, .92]); tine(beam[3], [.52, 2.66, .72]);
    }
    this.group.add(this.trunk);
    const { front, hind, hip, upper, lower, girth } = species;
    [[front, -1, 0], [front, 1, .13], [hind, -1, .52], [hind, 1, .63]].forEach(([z, s, offset], i) => {
      const h = new THREE.Group(), k = new THREE.Group(), back = i > 1 ? 1.35 : 1;
      h.position.set(s * girth * 1.5, hip, z); k.position.y = -upper;
      add(h, loft([[.12, 0, girth * back, girth * 1.7 * back], [-upper * .5, 0, girth * .75, girth * 1.05 * back], [-upper, 0, girth * .48, girth * .55]], 7));
      add(k, loft([[0, 0, girth * .5, girth * .56], [-lower * .5, 0, girth * .33, girth * .36], [-lower * .88, 0, girth * .36, girth * .4], [-lower, .02, girth * .45, girth * .6]], 6));
      h.add(k); this.group.add(h);
      this.legs.push({ hip: h, knee: k, offset });
    });
    this.group.scale.setScalar(species.scale);
    this.group.visible = false;
  }

  get gone() { return !this.group.visible; }

  update(dt: number, present: boolean, at: THREE.Vector3, heading: number, speed: number, world: World) {
    const g = this.group, fx = Math.sin(heading), fz = Math.cos(heading);
    const tx = at.x + fx * this.slot.ahead - fz * this.slot.side, tz = at.z + fz * this.slot.ahead + fx * this.slot.side;
    if (this.gone) {
      if (!present) return;
      g.visible = true; g.position.set(tx, 0, tz); g.rotation.y = heading;
      this.vel.set(fx * speed, fz * speed);
    }
    this.form.value = THREE.MathUtils.clamp(this.form.value + dt * (present ? .45 : -.6), 0, 1);
    if (this.form.value === 0 && !present) { g.visible = false; return; }

    const dx = tx - g.position.x, dz = tz - g.position.z;
    const wantX = fx * speed + dx * .9, wantZ = fz * speed + dz * .9, w = Math.hypot(wantX, wantZ) || 1, cap = Math.min(w, 17) / w;
    this.vel.lerp(new THREE.Vector2(wantX * cap, wantZ * cap), 1 - Math.exp(-dt * 2.2));
    const [x, z] = resolveCollision(g.position.x + this.vel.x * dt, g.position.z + this.vel.y * dt, .9, world.buildingsNear(g.position.x, g.position.z));
    const v = this.vel.length();
    if (v > .4) {
      const goal = Math.atan2(this.vel.x, this.vel.y), turn = Math.atan2(Math.sin(goal - g.rotation.y), Math.cos(goal - g.rotation.y));
      g.rotation.y += turn * (1 - Math.exp(-dt * 6));
    }
    this.phase += dt * (v < .3 ? 0 : 3.4 + v * .75) * this.species.stride;
    const go = Math.min(1, v / 7), lift = Math.max(0, Math.sin(this.phase)) * .26 * go;
    g.position.set(x, lift, z);
    this.trunk.rotation.x = Math.sin(this.phase + .9) * .1 * go;
    for (const l of this.legs) {
      const p = this.phase + l.offset * Math.PI * 2;
      l.hip.rotation.x = -Math.sin(p) * .82 * go;
      l.knee.rotation.x = Math.max(0, Math.cos(p)) * 1.35 * go;
    }
    const whole = this.form.value > .85;
    for (const m of this.meshes) m.castShadow = whole;
  }
}

function spike(a: number[], b: number[], side: number): THREE.BufferGeometry {
  const p = new THREE.Vector3(a[0] * side, a[1], a[2]), q = new THREE.Vector3(b[0] * side, b[1], b[2]);
  const g = new THREE.CylinderGeometry(.013, .024, p.distanceTo(q) * 1.04, 5, 1).toNonIndexed();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()));
  g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
  const at = g.getAttribute('position');
  return shatterable(Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i)));
}

/** Animals come together out of shards as the void opens, run with you, and come apart when you stop. */
export class Herd {
  readonly group = new THREE.Group();
  onAppear: (name: string) => void = () => {};
  private animals = [0, 1, 2, 3, 1, 2, 3, 0].map((s, i) => new Animal(SPECIES[s], i));
  private gather = 0;

  constructor() { for (const a of this.animals) this.group.add(a.group); }

  get visible() { return this.animals.filter((a) => !a.gone).length; }

  /** Call them for a while, whatever the momentum. */
  summon() { this.gather = 14; }

  update(dt: number, momentum: number, at: THREE.Vector3, heading: number, speed: number, world: World) {
    this.gather = Math.max(0, this.gather - dt);
    this.animals.forEach((a, i) => {
      // One stag while it is still night; the rest follow with the white. Leaving needs a real drop.
      const need = (i ? .62 + i * .04 : .5) - (a.gone ? 0 : .12);
      const present = momentum > need || this.gather > i * .3 + .01;
      if (a.gone && present) this.onAppear(a.species.name);
      a.update(dt, present, at, heading, speed, world);
    });
  }
}
