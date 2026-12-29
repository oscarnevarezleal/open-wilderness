import * as THREE from 'three';
import { air, inAir } from './render/air';
import { noise, rng } from './gen/noise';
import type { Wonder, Wonders } from './gen/wonders';

/** Gathers stone. Every wonder is made of these few gestures: hewn blocks, turned columns, bent tubes, rough masses. */
class Stone {
  pos: number[] = []; tone: number[] = []; idx: number[] = [];
  private v(p: THREE.Vector3, t: number) { this.pos.push(p.x, p.y, p.z); this.tone.push(t); return this.pos.length / 3 - 1; }

  block(at: THREE.Matrix4, w: number, h: number, d: number, taper = 1, tone = 0) {
    const c: THREE.Vector3[] = [];
    for (const y of [-1, 1]) for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const k = y > 0 ? taper : 1; c.push(new THREE.Vector3((x * w * k) / 2, (y * h) / 2, (z * d * k) / 2).applyMatrix4(at)); }
    for (const [a, b, e, f] of [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]]) {
      const i = this.v(c[a], tone); this.v(c[b], tone); this.v(c[e], tone); this.v(c[f], tone);
      this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
  }

  /** A skin over rings of points. */
  skin(rings: THREE.Vector3[][], tone = 0, cap = true) {
    const n = rings[0].length, o = this.pos.length / 3;
    rings.forEach((r) => r.forEach((p) => this.v(p, tone)));
    for (let j = 1; j < rings.length; j++) for (let i = 0; i < n; i++) { const k = (i + 1) % n, a = o + (j - 1) * n, b = o + j * n; this.idx.push(a + i, b + i, b + k, a + i, b + k, a + k); }
    if (cap) for (const [j, f] of [[0, false], [rings.length - 1, true]] as const) for (let i = 1; i < n - 1; i++) { const a = o + j * n; if (f) this.idx.push(a, a + i + 1, a + i); else this.idx.push(a, a + i, a + i + 1); }
  }

  tube(pts: THREE.Vector3[], radius: (f: number) => number, sides = 8, tone = 0) {
    const d = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0.31, 0.2, 0.93);
    this.skin(pts.map((p, i) => {
      d.subVectors(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      a.crossVectors(up, d).normalize(); b.crossVectors(d, a);
      const r = radius(i / (pts.length - 1));
      return Array.from({ length: sides }, (_, s) => { const q = (s / sides) * Math.PI * 2; return p.clone().addScaledVector(a, Math.cos(q) * r).addScaledVector(b, Math.sin(q) * r); });
    }), tone);
  }

  mass(centre: THREE.Vector3, detail: number, shape: (dir: THREE.Vector3) => number, squash: THREE.Vector3, tone = 0) {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.getAttribute('position'), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const r = shape(v); v.multiplyScalar(r).multiply(squash).add(centre); this.idx.push(this.v(v, tone)); }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('aTone', new THREE.Float32BufferAttribute(this.tone, 1));
    g.setIndex(this.idx); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const place = (p: THREE.Vector3, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(1, 1, 1));

type Floor = (x: number, z: number) => number; // ground height relative to the base, in local space

function build(w: Wonder, floor: Floor): THREE.BufferGeometry {
  const s = new Stone(), R = rng(w.seed), S = w.scale;
  switch (w.form) {
    case 'ring': {
      const n = 54, sunk = 0.15 + R() * 0.45, lean = (R() - 0.5) * 0.35, gap = R() * 6.28, wide = R() < 0.6 ? 0.25 + R() * 0.5 : 0, thick = S * (0.1 + R() * 0.07);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, off = Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap)));
        if (off < wide || R() < 0.03) continue;
        const slip = off < wide + 0.35 ? (R() - 0.5) * thick * 0.5 : (R() - 0.5) * thick * 0.07;
        const m = place(V(0, S * (1 - sunk), 0), lean, 0, 0).multiply(place(V(Math.cos(a) * (S + slip), Math.sin(a) * (S + slip), (R() - 0.5) * thick * 0.08), 0, 0, a));
        s.block(m, thick * (0.95 + R() * 0.12), ((Math.PI * 2 * S) / n) * 0.985, thick * (1.1 + R() * 0.1));
        if (i % 6 === 0) s.block(m.clone().multiply(place(V(-thick * 0.6, 0, 0))), thick * 0.3, S * 0.05, thick * 0.6, 0.7);
      }
      for (let i = 0; i < 7; i++) { const a = R() * 6.28, d = S * (0.35 + R() * 0.8), x = Math.cos(a) * d, z = Math.sin(a) * d; s.block(place(V(x, floor(x, z) + thick * 0.12, z), R(), R() * 6, R()), thick, S * 0.12, thick); }
      break;
    }
    case 'ribs': {
      const n = 11 + Math.floor(R() * 6), L = S * 3.6, curl = (R() - 0.5) * 1.1, spine: THREE.Vector3[] = [];
      for (let i = 0; i <= n; i++) {
        const f = i / n, x = (f - 0.5) * L, z = Math.sin(f * 2.4) * L * 0.16 * curl, size = Math.sin(Math.PI * (0.12 + f * 0.8)) ** 0.8;
        const y = floor(x, z) + S * size * 0.98;
        spine.push(V(x, y, z));
        if (i && i < n) for (const side of [-1, 1]) {
          if (R() < 0.13) continue;
          const cut = R() < 0.25 ? 0.45 + R() * 0.4 : 1, pts: THREE.Vector3[] = [];
          for (let k = 0; k <= 9; k++) { const q = (k / 9) * cut * 2.5, bow = S * 0.78 * size; pts.push(V(x + Math.sin(q) * S * 0.12, y - (1 - Math.cos(q)) * S * 0.62 * size, z + side * Math.sin(q * 0.93) * bow)); }
          s.tube(pts, (t) => S * 0.045 * size * (1 - t * 0.72) + S * 0.006, 7);
        }
        s.block(place(V(x, y + S * 0.05 * size, z), 0, 0, (R() - 0.5) * 0.2), S * 0.1, S * 0.2 * size, S * 0.07, 0.4);
      }
      s.tube(spine, (t) => S * 0.055 * Math.sin(Math.PI * (0.1 + t * 0.85)) + S * 0.01, 8);
      const h = spine[n], sk = S * 0.36; // the skull, chin in the dust
      s.mass(V(h.x + sk * 1.25, floor(h.x + sk, h.z) + sk * 0.5, h.z), 3, (d) => sk * (1 + 0.55 * Math.max(0, d.x) - 0.34 * Math.exp(-((d.x - 0.35) ** 2 + (Math.abs(d.z) - 0.75) ** 2 + (d.y - 0.35) ** 2) * 14)), V(1.25, 0.72, 0.7));
      break;
    }
    case 'shard': {
      const parts = 3 + Math.floor(R() * 4), sides = 4 + Math.floor(R() * 3), wide = S * (0.09 + R() * 0.05), twist = (R() - 0.5) * 0.5; let y = -S * 0.06;
      const lean = (R() - 0.5) * 0.12;
      for (let k = 0; k < parts; k++) {
        const len = (S / parts) * (0.8 + R() * 0.4), k0 = 1 - (k / parts) * 0.5, k1 = 1 - ((k + 1) / parts) * 0.5, turn = k * twist, cut0 = (R() - 0.5) * wide * 0.9, cut1 = (R() - 0.5) * wide * 0.9;
        const ringAt = (h: number, r: number, cut: number) => Array.from({ length: sides }, (_, i) => { const a = -(i / sides) * 6.2832 + turn, x = Math.cos(a) * r * wide, z = Math.sin(a) * r * wide * 0.62; return V(x + h * lean, h + (Math.cos(a) + Math.sin(a * 1.0)) * cut * r, z); });
        const top = k === parts - 1 ? 0.12 : k1;
        // Doubled rings keep the edges hard.
        for (const [a, b] of [[ringAt(y, k0, k ? cut0 : 0), ringAt(y + len, top, cut1)]]) for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; s.skin([[a[i], a[j], a[j].clone().lerp(a[i], 0.5)], [b[i], b[j], b[j].clone().lerp(b[i], 0.5)]], k / parts, false); if (i > 0 && i < sides - 1) { s.skin([[a[0], a[i], a[i + 1]], [a[0], a[i], a[i + 1]]], k / parts); s.skin([[b[0], b[i + 1], b[i]], [b[0], b[i + 1], b[i]]], k / parts); } }
        y += len + (k < parts - 1 ? S * (0.015 + R() * 0.035) * (k + 0.4) : 0);
      }
      for (let i = 0; i < 26; i++) { const a = R() * 6.28, r = wide * (1.3 + R() * 2.2), h = S * (0.25 + R() * 0.65); s.block(place(V(Math.cos(a) * r + h * lean, h, Math.sin(a) * r), R() * 3, R() * 3, R() * 3), wide * 0.2 * R() + 2, wide * 0.4 * R() + 2, wide * 0.2 * R() + 2, 0.6, 0.6); }
      break;
    }
    case 'stair': {
      const n = 64, turns = 0.7 + R() * 1.1, dir = R() < 0.5 ? 1 : -1, rad = S * (0.24 + R() * 0.16), wide = S * 0.15, lost = 0.35 + R() * 0.3;
      for (let i = 0; i < n; i++) {
        const f = i / n, a = f * turns * 6.2832 * dir, r = rad * (1 - f * 0.35), y = S * f;
        if (f > lost && R() < (f - lost) * 0.75) continue;
        const loose = f > lost ? (R() - 0.5) * (f - lost) * S * 0.09 : 0, x = Math.cos(a) * r, z = Math.sin(a) * r;
        s.block(place(V(x, y + loose, z), loose * 0.004, -a, loose * 0.006), wide, S * 0.02, ((6.2832 * rad * turns) / n) * 1.25, 1, f);
        if (f < lost && i % 5 === 0) { const g = floor(x, z), h = y - g + S * 0.05; if (h > 0) s.block(place(V(x, g - S * 0.05 + h / 2, z), 0, -a, 0), wide * 0.4, h, wide * 0.3, 0.85, f); }
      }
      s.block(place(V(Math.cos(turns * 6.28 * dir) * rad * 0.6, S * 1.07, Math.sin(turns * 6.28 * dir) * rad * 0.6), 0, -turns * 6.28 * dir, 0), wide * 0.16, S * 0.13, wide, 1, 1);
      break;
    }
    case 'tree': {
      const leafy = R() < 0.72, tips: THREE.Vector3[] = [];
      const limb = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
        const pts = [from.clone()], d = dir.clone();
        for (let i = 1; i < 7; i++) { d.x += (R() - 0.5) * 0.3; d.z += (R() - 0.5) * 0.3; d.y += depth ? 0.05 : 0; d.normalize(); pts.push(pts[i - 1].clone().addScaledVector(d, len / 6)); }
        s.tube(pts, (t) => r * (1 - t * 0.55) * (depth ? 1 : 1 + 1.3 * Math.exp(-t * 9)), depth ? 6 : 14);
        if (depth === 3) { tips.push(pts[6]); return; }
        for (let k = 0, m = [7, 4, 3][depth]; k < m; k++) {
          const at = pts[depth ? 2 + Math.floor(R() * 5) : 3 + Math.floor((k / m) * 4)], a = k * 2.4 + R(), out = depth ? 0.75 : 1.25;
          limb(at, d.clone().multiplyScalar(0.5).add(V(Math.cos(a) * out, 0.22 + R() * 0.45, Math.sin(a) * out)).normalize(), len * (0.52 + R() * 0.22), r * 0.42, depth + 1);
        }
      };
      limb(V(0, -S * 0.04, 0), V((R() - 0.5) * 0.15, 1, 0).normalize(), S * 0.5, S * 0.055, 0);
      for (let i = 0; i < 9; i++) { const a = i * 0.7 + R() * 0.4, pts: THREE.Vector3[] = []; for (let k = 0; k < 7; k++) { const d = S * (0.03 + k * 0.045), x = Math.cos(a + k * 0.06) * d, z = Math.sin(a + k * 0.06) * d; pts.push(V(x, floor(x, z) + S * 0.075 * Math.exp(-k * 0.62) - k * 0.5, z)); } s.tube(pts, (t) => S * 0.022 * (1 - t * 0.8), 6); }
      if (leafy) tips.forEach((p, i) => { if (i % 2) return; const r = S * (0.075 + R() * 0.05), sd = i * 13; s.mass(p, 2, (d) => r * (0.82 + 0.34 * noise(d.x * 2.6 + sd, d.z * 2.6 + d.y * 3, 5)), V(1.25, 0.62, 1.25), 2); });
      break;
    }
    case 'hanging': {
      const lift = S * (0.75 + R() * 0.5), sd = R() * 90;
      s.mass(V(0, lift + S * 0.4, 0), 5, (d) => {
        const down = Math.max(0, -d.y), rough = noise(d.x * 2.2 + sd, d.z * 2.2 + d.y * 1.7, 3) * 0.22 + noise(d.x * 6 + sd, d.z * 6 + d.y * 5, 4) * 0.09;
        return S * (d.y > 0.05 ? 0.62 - d.y * 0.42 + rough * 0.4 : 0.62 + down * down * 0.55 + rough * (0.5 + down));
      }, V(1, 0.85, 1), 0);
      for (let i = 0; i < 34; i++) { const a = R() * 6.28, r = S * (0.3 + R() * 0.75), k = S * (0.012 + 0.05 * R() ** 3); s.mass(V(Math.cos(a) * r, lift * (0.1 + R() * 0.95), Math.sin(a) * r), 1, (d) => k * (1 + 0.4 * noise(d.x * 2 + i, d.y * 2, 9)), V(1, 1.2, 1), 0.7); }
      break;
    }
    case 'watchers': {
      const n = 5 + Math.floor(R() * 4), rad = S * (0.9 + R() * 0.5), arc = R() < 0.5 ? 6.2832 : 3.4;
      for (let i = 0; i < n; i++) {
        const a = (i / (arc > 6 ? n : n - 1)) * arc, x = Math.cos(a) * rad, z = Math.sin(a) * rad, g = floor(x, z) - S * 0.05, h = S * (0.75 + R() * 0.35), fallen = R() < 0.12;
        const m = fallen ? place(V(x, g + h * 0.1, z), 1.35, -a - Math.PI / 2, 0.2) : place(V(x, g, z), 0.02 + R() * 0.07, -a - Math.PI / 2, (R() - 0.5) * 0.06);
        const broken = R() < 0.22, prof: [number, number, number, number][] = [[0, .2, .17, 0], [.1, .185, .155, 0], [.35, .145, .12, 0], [.58, .14, .105, 0], [.7, .172, .1, .005], [.755, .165, .09, .012], [.785, .09, .07, .02], [.8, .045, .045, .03]];
        const ringOf = ([y, rx, rz, f]: number[]) => Array.from({ length: 14 }, (_, k) => { const q = -(k / 14) * 6.2832, fold = y < 0.6 ? 1 + 0.045 * Math.cos(q * 7) : 1; return V(Math.cos(q) * rx * h * fold, y * h, Math.sin(q) * rz * h * fold + f * h).applyMatrix4(m); });
        s.skin(prof.map(ringOf), i / n);
        // Bowed towards whatever is in the middle
        if (!broken) s.skin([[.79, .03, .035, .035], [.815, .055, .062, .05], [.86, .068, .078, .062], [.92, .062, .075, .06], [.965, .04, .05, .045], [.985, .008, .01, .035]].map(ringOf), i / n);
      }
      break;
    }
  }
  return s.geometry();
}

const GLOW: Record<Wonder['form'], number> = { ring: 0xffb257, ribs: 0xff6a4d, shard: 0x7fd4ff, stair: 0xffe2a0, tree: 0x9dff9a, hanging: 0xb79bff, watchers: 0xffc7e0 };
const STONE: Record<Wonder['form'], [number, number, number]> = { ring: [.3, .27, .24], ribs: [.62, .56, .47], shard: [.1, .105, .125], stair: [.46, .42, .36], tree: [.2, .15, .12], hanging: [.27, .25, .22], watchers: [.33, .31, .29] };
const LEAF: [number, number, number][] = [[.5, .1, .05], [.62, .42, .08], [.7, .6, .58], [.1, .2, .06]];

export class Colossus {
  readonly mesh: THREE.Mesh;
  readonly beam: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  readonly color: THREE.Color;
  awake = { value: 0 };
  target = 0;
  calling = 0;

  constructor(readonly w: Wonder, geometry: THREE.BufferGeometry, woken: boolean) {
    this.color = new THREE.Color(GLOW[w.form]);
    this.awake.value = this.target = woken ? 1 : 0;
    const stone = new THREE.Vector3(...STONE[w.form]), leaf = new THREE.Vector3(...LEAF[w.seed % 4]);
    const m = inAir(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
      key: 'colossus',
      uniforms: { uAwake: this.awake, uGlow: { value: this.color }, uStone: { value: stone }, uLeaf: { value: leaf }, uSize: { value: w.scale }, uLift: { value: w.form === 'shard' ? 1 : 0 } },
      vertexHead: 'attribute float aTone; varying float vTone; uniform float uAwake, uLift, uSize, uTime;',
      // Woken needles loosen: their pieces drift apart and breathe.
      vertex: 'vTone = aTone; transformed.y += uLift * uAwake * aTone * uSize * (.06 + .012 * sin(uTime * .4 + aTone * 9.));',
      head: 'varying float vTone; uniform float uAwake, uSize; uniform vec3 uGlow, uStone, uLeaf; float gVein;',
      color: `
        vec3 q = vL; float leafy = step(1.5, vTone), side = q.x + q.z * .73;
        vec4 a = texture2D(tNoise, vec2(side, q.y) / 210.), b = texture2D(tNoise, vec2(q.x - q.z, q.y * 1.7) / 47.), c = texture2D(tNoise, vec2(side, q.y) / 9.);
        float seen = exp(-length(vP - uEye) / 500.);
        vec3 st = uStone * (.62 + a.r * .55 + (b.g - .5) * .55 + (c.b - .5) * .4 * seen);
        st *= 1. - .35 * smoothstep(.52, .75, texture2D(tNoise, vec2(side / 60., q.y / 900.)).g); // rain streaks
        float ledge = smoothstep(.35, .85, normalize(cross(dFdx(vP), dFdy(vP))).y);
        st = mix(st, vec3(.12, .15, .06), ledge * smoothstep(.45, .6, b.g) * .6);
        vec3 lf = uLeaf * (.45 + 1.1 * b.g) * (.7 + .6 * c.b);
        diffuseColor.rgb = mix(st, lf, leafy);
        vec4 vv = texture2D(tNoise, vec2(side * .8 + 40., q.y) / (uSize * 2.6)); float line = abs(vv.g - .5) * 58. + abs(b.r - .5) * 2.; gVein = exp(-line * line * .8) * (.35 + .65 * smoothstep(.35, .6, vv.b));`,
      normal: `vec3 bump = vec3(b.g - texture2D(tNoise, vec2(q.x - q.z + 1., q.y * 1.7) / 47.).g, b.g - texture2D(tNoise, vec2(q.x - q.z, q.y * 1.7 + 1.) / 47.).g, 0.) * 3.; normal = normalize(normal + (viewMatrix * vec4(bump, 0.)).xyz);`,
      glow: 'float front = smoothstep(0., .25, uAwake * 1.6 - max(q.y, 0.) / uSize * .9); glow = uGlow * (gVein * 1.1 + .008 + leafy * .06) * front * (.8 + .2 * sin(uTime * 1.1 - q.y / uSize * 7.)) * (.8 + uNight * .5);',
    });
    this.mesh = new THREE.Mesh(geometry, m);
    this.mesh.rotation.y = w.turn;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // The answer: a thread of light into the sky, wide enough to be seen from another country.
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uC: { value: this.color }, uA: { value: 0 }, uTime: air.uTime },
      vertexShader: 'varying float vY; varying vec3 vN2, vV; void main(){ vec3 transformed = position; vY = uv.y; vN2 = normalize(normalMatrix * normal);\n#include <project_vertex>\nvV = normalize(-mvPosition.xyz); }',
      fragmentShader: 'varying float vY; varying vec3 vN2, vV; uniform vec3 uC; uniform float uA, uTime; void main(){ float e = pow(abs(dot(normalize(vec3(vN2.x, 0., vN2.z)), normalize(vec3(vV.x, 0., vV.z)))), 3.); gl_FragColor = vec4(uC * e * uA * pow(1. - vY, 1.6) * (.85 + .15 * sin(vY * 60. - uTime * 5.)) * 1.5, 1.); }',
    }));
    this.beam.scale.set(w.scale * 0.07 + 8, 5200, w.scale * 0.07 + 8);
    this.beam.frustumCulled = false; this.beam.renderOrder = 8; this.beam.visible = false;
  }

  update(dt: number) {
    this.awake.value += Math.sign(this.target - this.awake.value) * Math.min(Math.abs(this.target - this.awake.value), dt / 7);
    this.calling = Math.max(0, this.calling - dt);
    const a = this.beam.material.uniforms.uA, want = Math.min(1, this.calling / 5);
    a.value += (want - a.value) * (1 - Math.exp(-dt * 0.8));
    this.beam.visible = a.value > 0.004;
  }
}

// The stock chunk would apply the instance matrix, which these do not use.
const PLAIN_VERTEX = THREE.ShaderChunk.project_vertex.replace(/#ifdef USE_INSTANCING[\s\S]*?#endif/, '');

/** Birds the size of sails, wheeling round each wonder. Without them you could not tell how big it is. */
function flock(w: Wonder): THREE.InstancedMesh {
  const n = 34, g = new THREE.BufferGeometry(), R = rng(w.seed + 5), o = new Float32Array(n * 4);
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 1.1, -.18, 0, -.7, .18, 0, -.7, 0, 0, .4, -3, 0, -.5, 0, 0, -.35, 0, 0, .4, 0, 0, -.35, 3, 0, -.5], 3));
  for (let i = 0; i < n; i++) o.set([w.scale * (0.45 + R() * 1.1), w.scale * (0.35 + R() * 0.9), R() * 6.28, (0.6 + R() * 0.7) * (R() < 0.5 ? 1 : -1)], i * 4);
  g.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(o, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: air, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 aOrbit; uniform float uTime; varying vec3 vP;
      void main(){ float a = aOrbit.z + uTime * aOrbit.w * 11. / aOrbit.x, dir = sign(aOrbit.w); vec3 q = position; float glide = smoothstep(-.2, .5, sin(uTime * .5 + aOrbit.z * 3.));
        q.y += abs(q.x) * sin(uTime * 5. + aOrbit.z * 9.) * .32 * glide + abs(q.x) * .1; vec2 f = vec2(-sin(a), cos(a)) * dir;
        vec3 transformed = vec3(cos(a) * aOrbit.x, aOrbit.y + sin(uTime * .3 + aOrbit.z * 5.) * 12., sin(a) * aOrbit.x) + vec3(f.y * q.x + f.x * q.z, q.y, -f.x * q.x + f.y * q.z);
        vP = (modelMatrix * vec4(transformed, 1.)).xyz;
        #include <project_vertex>
      }`.replace('#include <project_vertex>', PLAIN_VERTEX),
    fragmentShader: `varying vec3 vP; uniform vec3 uEye; uniform sampler2D tSky; void main(){ float d = length(vP - uEye); vec3 v = (vP - uEye) / d; vec3 s = texture2D(tSky, vec2(atan(v.z, v.x) / 6.2831853 + .5, sqrt(max(v.y, .02)))).rgb; gl_FragColor = vec4(mix(s, vec3(.02), exp(-d * 9e-5) * .92), 1.); }`,
  });
  const mesh = new THREE.InstancedMesh(g, m, n);
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, new THREE.Matrix4());
  mesh.frustumCulled = false;
  return mesh;
}

const SIGHT = 12500;

export class Colossi {
  readonly group = new THREE.Group();
  readonly live = new Map<string, { c: Colossus; g: THREE.Group; birds: THREE.InstancedMesh }>();
  readonly woken: Set<string>;
  private queue: Wonder[] = [];

  constructor(private plan: Wonders, private height: (x: number, z: number) => number, woken: string[]) { this.woken = new Set(woken); }

  rebased(o: THREE.Vector2) { for (const { c, g } of this.live.values()) g.position.set(c.w.x - o.x, c.w.y, c.w.z - o.y); }

  update(dt: number, x: number, z: number, o: THREE.Vector2, budget = 1) {
    for (const [k, l] of this.live) {
      l.c.update(dt);
      const d = Math.hypot(l.c.w.x - x, l.c.w.z - z);
      l.birds.visible = d < 5000;
      if (d < SIGHT * 1.15) continue;
      l.g.removeFromParent(); l.c.mesh.geometry.dispose(); (l.c.mesh.material as THREE.Material).dispose(); l.c.beam.geometry.dispose(); l.c.beam.material.dispose(); l.birds.geometry.dispose(); this.live.delete(k);
    }
    if (!this.queue.length) this.queue = this.plan.around(x, z, SIGHT).filter((w) => !this.live.has(w.key)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    for (let i = 0; i < budget && this.queue.length; i++) {
      const w = this.queue.shift()!;
      if (this.live.has(w.key)) continue;
      const cs = Math.cos(w.turn), sn = Math.sin(w.turn);
      const floor: Floor = (a, b) => this.height(w.x + a * cs + b * sn, w.z - a * sn + b * cs) - w.y;
      const c = new Colossus(w, build(w, floor), this.woken.has(w.key)), g = new THREE.Group(), birds = flock(w);
      g.add(c.mesh, c.beam, birds);
      g.position.set(w.x - o.x, w.y, w.z - o.y);
      this.live.set(w.key, { c, g, birds });
      this.group.add(g);
    }
  }

  get building() { return this.queue.length; }

  nearest(x: number, z: number): { c: Colossus; d: number } | null {
    let best: { c: Colossus; d: number } | null = null;
    for (const { c } of this.live.values()) { const d = Math.hypot(c.w.x - x, c.w.z - z); if (!best || d < best.d) best = { c, d }; }
    return best;
  }

  /** Wakes one, and has another, unvisited and a fair way off, reply. */
  wake(c: Colossus): Colossus | null {
    c.target = 1; this.woken.add(c.w.key);
    const next = [...this.live.values()].map((l) => l.c).filter((o) => !this.woken.has(o.w.key))
      .map((o) => ({ o, d: Math.hypot(o.w.x - c.w.x, o.w.z - c.w.z) })).sort((a, b) => Math.abs(a.d - 4200) - Math.abs(b.d - 4200))[0]?.o;
    if (next) next.calling = 75;
    return next ?? null;
  }
}
