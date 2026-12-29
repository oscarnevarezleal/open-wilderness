import * as THREE from 'three';
import { inAir } from './render/air';
import { hash, mix, rng, smooth } from './gen/noise';
import type { Land } from './gen/land';

const CELL = 7800, SIGHT = 11000, UP = new THREE.Vector3(0, 1, 0);

interface Leg { hip: THREE.Vector3; foot: THREE.Vector3; from: THREE.Vector3; to: THREE.Vector3; t: number; phase: number; thigh: THREE.Mesh; shin: THREE.Mesh; pad: THREE.Mesh }

/** Something enormous, going somewhere, that takes no notice of you. */
class Strider {
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3(); // world x and z, body height in y
  private legs: Leg[] = [];
  private body = new THREE.Group();
  private neck: THREE.Mesh[] = [];
  private heading = 0;
  private started = false;

  constructor(private land: Land, private home: { x: number; z: number; r: number }, private lag: number, readonly size: number, m: THREE.Material, green: THREE.Material, parts: ReturnType<typeof shapes>) {
    const S = size, hull = new THREE.Mesh(parts.hull, m);
    const moss = new THREE.Mesh(parts.moss, green);
    hull.scale.setScalar(S); moss.scale.setScalar(S); this.body.add(hull, moss);
    for (let i = 0; i < 6; i++) { const n = new THREE.Mesh(parts.bone, m); this.neck.push(n); this.group.add(n); }
    const head = new THREE.Mesh(parts.head, m); head.scale.setScalar(S); this.neck.push(head);
    this.group.add(this.body, head);
    for (const [x, z, ph] of [[-.13, .26, 0], [.13, .26, .5], [-.14, -.3, .75], [.14, -.3, .25]]) {
      const leg = { hip: new THREE.Vector3(x * S, -.05 * S, z * S), foot: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1, phase: ph, thigh: new THREE.Mesh(parts.limb, m), shin: new THREE.Mesh(parts.limb, m), pad: new THREE.Mesh(parts.pad, m) };
      leg.pad.scale.setScalar(S); this.legs.push(leg); this.group.add(leg.thigh, leg.shin, leg.pad);
    }
    this.group.traverse((o) => { o.castShadow = true; o.frustumCulled = false; });
  }

  /** The route is a slow, wandering loop, known in advance from the time alone. */
  private route(t: number, out: THREE.Vector3) {
    const { x, z, r } = this.home, a = ((t - this.lag) * 7.5) / r, k = 1 + 0.24 * Math.sin(a * 3 + x);
    return out.set(x + Math.cos(a) * r * k, 0, z + Math.sin(a) * r * k);
  }

  update(t: number, origin: THREE.Vector2, onStep: (at: THREE.Vector3, size: number) => void) {
    const S = this.size, now = this.route(t, new THREE.Vector3()), soon = this.route(t + 2, new THREE.Vector3());
    this.heading = Math.atan2(soon.x - now.x, soon.z - now.z);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), H = (x: number, z: number) => Math.max(-3, this.land.height(x, z, 8));
    let mean = 0;
    const STRIDE = 13; // seconds per cycle
    for (const l of this.legs) {
      const wx = now.x + l.hip.x * fz + l.hip.z * fx, wz = now.z - l.hip.x * fx + l.hip.z * fz;
      const c = (((t / STRIDE + l.phase) % 1) + 1) % 1, swing = c < 0.26 ? c / 0.26 : 1;
      if (!this.started) { l.to.set(wx, H(wx, wz), wz); l.from.copy(l.to); l.t = 1; }
      if (swing < 1 && l.t >= 1) { l.from.copy(l.to); const ahead = 7.5 * STRIDE * 0.62; const nx = wx + fx * ahead, nz = wz + fz * ahead; l.to.set(nx, H(nx, nz), nz); }
      if (swing >= 1 && l.t < 1) onStep(l.to, S);
      l.t = swing;
      const e = smooth(0, 1, swing); l.foot.lerpVectors(l.from, l.to, e); l.foot.y += Math.sin(e * Math.PI) * S * 0.17;
      mean += l.to.y / 4;
    }
    const y = mean + S * 0.95 + Math.sin(t * 0.97) * S * 0.008;
    this.pos.set(now.x, this.started ? mix(this.pos.y, y, 0.02) : y, now.z); this.started = true;
    const at = new THREE.Vector3(now.x - origin.x, this.pos.y, now.z - origin.y);
    this.body.position.copy(at); this.body.rotation.set(0, this.heading, Math.sin((t / STRIDE) * 6.283) * 0.03);
    const hip = new THREE.Vector3(), foot = new THREE.Vector3(), knee = new THREE.Vector3(), fwd = new THREE.Vector3(fx, 0, fz);
    this.legs.forEach((l, i) => {
      hip.copy(l.hip).applyEuler(this.body.rotation).add(at); foot.set(l.foot.x - origin.x, l.foot.y + S * 0.02, l.foot.z - origin.y);
      const d = Math.min(hip.distanceTo(foot), S * 1.045), bend = Math.sqrt(Math.max(0, (S * 0.53) ** 2 - (d / 2) ** 2));
      knee.lerpVectors(hip, foot, 0.47).addScaledVector(fwd, (i < 2 ? 1 : -1) * bend);
      span(l.thigh, hip, knee, S * 0.027); span(l.shin, knee, foot, S * 0.017); l.pad.position.copy(foot);
    });
    // A long neck that sways out ahead, looking at nothing you can see
    const p0 = new THREE.Vector3(0, 0.05 * S, 0.42 * S).applyEuler(this.body.rotation).add(at), p1 = new THREE.Vector3(), look = Math.sin(t * 0.07 + this.lag) * 0.7, dip = 0.5 + 0.5 * Math.sin(t * 0.045 + this.lag * 2);
    for (let i = 0; i < 6; i++) {
      const f = (i + 1) / 6, a = this.heading + look * f * f, rise = mix(0.115, 0.02, f * dip);
      p1.copy(p0).add(new THREE.Vector3(Math.sin(a) * S * 0.062, rise * S, Math.cos(a) * S * 0.062)); span(this.neck[i], p0, p1, S * (0.036 - i * 0.0036)); p0.copy(p1);
    }
    this.neck[6].position.copy(p0); this.neck[6].rotation.set(0.25 + dip * 0.4, this.heading + look, 0);
  }
}

function span(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const d = b.clone().sub(a), l = d.length();
  m.position.copy(a).addScaledVector(d, 0.5); m.scale.set(r, l, r); m.quaternion.setFromUnitVectors(UP, d.divideScalar(l || 1));
}

function shapes() {
  const lathe = (pts: number[][], n = 12) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
  const hull = lathe([[.001, -.46], [.05, -.42], [.1, -.3], [.135, -.1], [.14, .08], [.115, .26], [.07, .38], [.03, .45], [.001, .47]], 16).rotateX(Math.PI / 2);
  const p = hull.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), y = p.getY(i); p.setY(i, y * (y > 0 ? 1.15 : 0.8) + 0.06 * Math.cos(z * 3.2)); }
  hull.computeVertexNormals();
  const head = lathe([[.001, -.06], [.034, -.045], [.04, 0], [.026, .06], [.012, .12], [.001, .14]], 10).rotateX(Math.PI / 2);
  const limb = lathe([[1.25, -.5], [.95, -.42], [.72, 0], [.92, .42], [1.3, .5]], 8), pad = lathe([[.001, -.03], [.062, -.028], [.05, .01], [.024, .05], [.001, .055]], 10);
  const bone = lathe([[1.04, -.52], [1, -.3], [.95, 0], [.9, .3], [.86, .52]], 10);
  // A wood has taken root along its back, and long moss trails from its belly.
  const pos: number[] = [], R = rng(41);
  const spike = (x: number, y: number, z: number, w: number, h: number) => {
    for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.2832, b = ((i + 1) / 5) * 6.2832, p = [x + Math.cos(a) * w, y, z + Math.sin(a) * w, x, y + h, z, x + Math.cos(b) * w, y, z + Math.sin(b) * w]; pos.push(...(h > 0 ? p : [...p.slice(6), ...p.slice(3, 6), ...p.slice(0, 3)])); }
  };
  const top = (x: number, z: number, up: number) => { const r = 0.14 * Math.sqrt(Math.max(0, 1 - (z / 0.47) ** 2)), q = Math.sqrt(Math.max(0, r * r - x * x)); return (up > 0 ? q * 1.15 : -q * 0.8) + 0.06 * Math.cos(z * 3.2); };
  for (let i = 0; i < 90; i++) { const z = (R() - 0.5) * 0.72, x = (R() - 0.5) * 0.17, h = 0.03 + R() * 0.055; spike(x, top(x, z, 1) - 0.012, z, h * 0.24, h); }
  for (let i = 0; i < 70; i++) { const z = (R() - 0.5) * 0.74, x = (R() - 0.5) * 0.23, h = 0.05 + R() * R() * 0.3; spike(x, top(x, z, -1) + 0.012, z, 0.0035, -h); }
  const moss = new THREE.BufferGeometry(); moss.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); moss.computeVertexNormals();
  return { hull, head, limb, pad, bone, moss };
}

export class Striders {
  readonly group = new THREE.Group();
  onStep: (at: THREE.Vector3, size: number) => void = () => {};
  private herds = new Map<string, Strider[]>();
  private parts = shapes();
  private m = inAir(new THREE.MeshLambertMaterial(), { key: 'strider', color: 'vec4 a = texture2D(tNoise, vL.xy * .37 + vL.z * .21); vec4 f = texture2D(tNoise, vL.yz * 1.9 + vL.x); diffuseColor.rgb = mix(vec3(.2,.175,.155), vec3(.1,.12,.07), smoothstep(.45, .65, a.g)) * (.5 + f.g * 1.);' });
  private green = inAir(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { key: 'moss', vertexHead: 'uniform float uTime;', vertex: 'float hang = max(-.09 - position.y, 0.); transformed.xz += vec2(sin(uTime * .7 + position.z * 9.), cos(uTime * .6 + position.x * 11.)) * hang * .16;', color: 'diffuseColor.rgb = mix(vec3(.13,.13,.07), vec3(.05,.085,.03), step(0., vL.y)) * (.7 + .8 * texture2D(tNoise, vL.xz * 3.).b);' });
  constructor(private land: Land) {}

  update(t: number, x: number, z: number, origin: THREE.Vector2) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = cx + i, b = cz + j, key = `${a},${b}`, h = (k: number) => hash(a, b, this.land.seed + 700 + k);
      if (this.herds.has(key) || h(0) > 0.6) continue;
      const home = { x: (a + 0.3 + h(1) * 0.4) * CELL, z: (b + 0.3 + h(2) * 0.4) * CELL, r: 900 + h(3) * 1300 };
      const kind = this.land.regionAt(home.x, home.z).kind;
      const herd = kind === 'peaks' || kind === 'stonewood' ? [] : Array.from({ length: 2 + Math.floor(h(4) * 3) }, (_, k) => new Strider(this.land, home, k * 34 + h(5) * 900, (k ? 90 : 150) + h(6 + k) * 60, this.m, this.green, this.parts));
      this.herds.set(key, herd);
      for (const s of herd) this.group.add(s.group);
    }
    for (const [key, herd] of this.herds) {
      const [a, b] = key.split(',').map(Number);
      if (Math.max(Math.abs(a - cx), Math.abs(b - cz)) > 2) { herd.forEach((s) => s.group.removeFromParent()); this.herds.delete(key); continue; }
      for (const s of herd) { s.update(t, origin, this.onStep); s.group.visible = Math.hypot(s.pos.x - x, s.pos.z - z) < SIGHT; }
    }
  }
  /** Nearest visible giant, in world coordinates. */
  nearest(x: number, z: number) {
    let best: { p: THREE.Vector3; d: number } | null = null;
    for (const herd of this.herds.values()) for (const s of herd) { const d = Math.hypot(s.pos.x - x, s.pos.z - z); if (!best || d < best.d) best = { p: s.pos, d }; }
    return best;
  }
}
