import * as THREE from 'three';
import { air, inAir } from './render/air';
import { clamp, mix, smooth } from './gen/noise';
import { wrap } from './gen/wonders';
import type { Land } from './gen/land';

export interface Intent { x: number; y: number; jump: boolean; hold: boolean; fast: boolean }

const JUMPS = [7.2, 12.5]; // the third leaves the ground for good
const wade = -0.55;

/** Someone small in a wide hat. Walks, leaps, and with enough leaping, flies. */
export class Traveller {
  readonly group = new THREE.Group();
  /** World position, in doubles. The scene only ever sees it relative to the origin. */
  x = 0; y = 0; z = 0;
  heading = 0;
  speed = 0;
  vy = 0;
  flying = false;
  /** How far the wings are open, 0 to 1. */
  wing = 0;
  above = 0;
  onJump: (n: number) => void = () => {};
  onFly: () => void = () => {};
  onLand: (hard: number) => void = () => {};
  onStep: (wet: boolean) => void = () => {};
  private leaps = 0;
  private rest = 0;
  private phase = 0;
  private bank = 0;
  private tilt = 0;
  private body = new THREE.Group();
  private legs: THREE.Group[] = [];
  private sway = { value: new THREE.Vector4() };
  private wings: THREE.Mesh;
  private open = { value: 0 };
  private ribbon: THREE.Mesh;
  private trail: THREE.Vector3[] = [];

  constructor(private land: Land) {
    const cloth = inAir(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
      key: 'cloak', uniforms: { uSway: this.sway }, vertexHead: 'uniform vec4 uSway; uniform float uTime;',
      vertex: `float dn = clamp((1.42 - position.y) / 1.1, 0., 1.); float an = atan(position.z, position.x);
        transformed.xz *= 1. + dn * .05 * sin(an * 5. + uTime * 2.) ; transformed.xz += uSway.xy * dn * dn; transformed.y += uSway.z * dn * dn + .03 * dn * sin(an * 3. + uTime * 7.) * uSway.w;
        transformed.xz += vec2(sin(uTime * 9. + position.y * 6.), cos(uTime * 8. + position.y * 5.)) * .035 * dn * uSway.w;`,
      color: 'diffuseColor.rgb = mix(vec3(.055,.085,.14), vec3(.1,.15,.22), smoothstep(.35, 1.45, vL.y)) * (.85 + .3 * texture2D(tNoise, vL.xy * .9 + vL.z).b); if (vL.y < .5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62,.2,.07), step(.42, vL.y));',
    });
    const cloak = new THREE.Mesh(new THREE.LatheGeometry([[.4, .34], [.385, .43], [.36, .55], [.29, .85], [.235, 1.12], [.215, 1.3], [.15, 1.42], [.07, 1.47]].map(([x, y]) => new THREE.Vector2(x, y)), 28), cloth);
    const straw = inAir(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { key: 'straw', color: 'float an = atan(vL.z, vL.x); diffuseColor.rgb = vec3(.62,.46,.25) * (.72 + .28 * step(.25, fract(length(vL.xz) * 17.))) * (.9 + .1 * sin(an * 40.));' });
    const hat = new THREE.Mesh(new THREE.LatheGeometry([[.47, 1.55], [.46, 1.565], [.3, 1.66], [.13, 1.79], [.03, 1.86], [.001, 1.865]].map(([x, y]) => new THREE.Vector2(x, y)), 24), straw);
    const dark = inAir(new THREE.MeshLambertMaterial(), { key: 'dark', color: 'diffuseColor.rgb = vec3(.03,.028,.03);' });
    const head = new THREE.Mesh(new THREE.SphereGeometry(.12, 12, 10), dark); head.position.y = 1.57;
    this.body.add(cloak, hat, head);
    for (const s of [-1, 1]) {
      const l = new THREE.Group(), leg = new THREE.Mesh(new THREE.CapsuleGeometry(.05, .42, 3, 8).translate(0, -.27, 0), dark), foot = new THREE.Mesh(new THREE.CapsuleGeometry(.05, .1, 3, 8).rotateX(Math.PI / 2).translate(0, -.54, .05), dark);
      l.position.set(s * .1, .6, 0); l.add(leg, foot); this.legs.push(l); this.body.add(l);
    }
    // Wings of sailcloth: folded away until needed, each rib opening a little after the last.
    const pos: number[] = [], idx: number[] = [], N = 16, M = 5;
    for (const s of [-1, 1]) for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) { pos.push((s * i) / N, 0, j / M);
      if (i && j) { const o = pos.length / 3 - 1; idx.push(o, o - 1, o - M - 2, o, o - M - 2, o - M - 1); } }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); wg.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); wg.setIndex(idx);
    this.wings = new THREE.Mesh(wg, inAir(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
      key: 'wing', uniforms: { uOpen: this.open, uSway: this.sway }, vertexHead: 'uniform float uOpen, uTime; uniform vec4 uSway;',
      vertex: `float s = abs(position.x), sg = sign(position.x), o = clamp(uOpen * 1.7 - s * .7, 0., 1.); float span = 2.9 * o;
        float chord = (.95 - .55 * s * s) * mix(.25, 1., o), sweep = .55 * s * s + .1 * abs(sin(s * 9.42));
        transformed = vec3(sg * s * span, .42 * s * o - .5 * s * s * o + .05 * sin(uTime * 14. - s * 5. + position.z * 4.) * s * uSway.w + (1. - position.z) * position.z * .22, .28 - (position.z * chord + sweep) );`,
      color: 'float rib = smoothstep(.06, .0, abs(fract(abs(vL.x) * 1.65) - .5) ); diffuseColor.rgb = mix(vec3(.74,.23,.07), vec3(.86,.62,.36), smoothstep(-.35, -.5, vL.z - abs(vL.x) * .1)) * (1. - rib * .45);',
      glow: 'glow = diffuseColor.rgb * uSunColor * .05 * cloudShadow(vP) * landShadow(vP);',
    }));
    this.wings.position.y = 1.32; this.wings.frustumCulled = false; this.body.add(this.wings);
    this.group.add(this.body);
    this.group.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    const rg = new THREE.BufferGeometry(), RN = 26;
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RN * 6), 3)); rg.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: RN * 6 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const ri: number[] = []; for (let i = 1; i < RN; i++) { const o = i * 2; ri.push(o - 2, o - 1, o + 1, o - 2, o + 1, o); } rg.setIndex(ri);
    this.ribbon = new THREE.Mesh(rg, inAir(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { key: 'ribbon', color: 'diffuseColor.rgb = vec3(.78,.2,.06);', glow: 'glow = vec3(.78,.2,.06) * uSunColor * .03;' }));
    this.ribbon.frustumCulled = false; this.ribbon.castShadow = true;
    this.trail = Array.from({ length: RN }, () => new THREE.Vector3());
  }

  get streamer() { return this.ribbon; }
  floor(x: number, z: number) { return Math.max(this.land.height(x, z), wade); }

  put(x: number, z: number, heading: number) {
    this.x = x; this.z = z; this.y = this.floor(x, z); this.heading = heading; this.speed = this.vy = 0; this.flying = false; this.leaps = 0;
    this.trail.forEach((p, i) => p.set(x - Math.sin(heading) * i * .1, this.y + 1.5, z - Math.cos(heading) * i * .1));
  }

  private launch(vy: number) { if (!this.flying) { this.flying = true; this.onFly(); } this.vy = Math.max(this.vy, vy); this.speed = Math.max(this.speed, 16); }

  /** `lift` is an updraft under you, in metres a second. */
  update(dt: number, i: Intent, yaw: number, pitch: number, lift: number) {
    const ground = this.floor(this.x, this.z), down = !this.flying && this.y <= ground + 0.02;
    if (i.jump && !this.flying) {
      this.leaps++;
      this.onJump(this.leaps);
      if (this.leaps > JUMPS.length) this.launch(17); else { this.vy = JUMPS[this.leaps - 1]; this.y += 0.05; }
    }
    if (lift > 0) this.launch(0);
    if (this.flying) this.fly(dt, i, yaw, pitch, lift); else this.walk(dt, i, yaw, down && !i.jump);
    this.above = this.y - this.floor(this.x, this.z);
    // Stepping off anything tall enough is also a way to begin.
    if (!this.flying && this.above > 13 && this.vy < -5) this.launch(this.vy * 0.4);
    this.wing += ((this.flying ? 1 : 0) - this.wing) * (1 - Math.exp(-dt * (this.flying ? 5 : 9)));
  }

  private walk(dt: number, i: Intent, yaw: number, down: boolean) {
    const push = Math.min(1, Math.hypot(i.x, i.y)), e = 0.8;
    if (push > 0.1) this.heading += wrap(yaw + Math.atan2(-i.x, i.y) - this.heading) * (1 - Math.exp(-dt * 8));
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), g0 = this.floor(this.x, this.z);
    const rise = (this.floor(this.x + fx * e, this.z + fz * e) - g0) / e, wet = g0 < -0.15 ? 0.62 : 1;
    const top = push * (i.fast ? 15 : 7.6) * wet * (down ? clamp(1 / (1 + Math.max(0, rise) * 1.1) + Math.min(0, rise) * -0.25, 0.3, 1.35) : 1);
    this.speed += (top - this.speed) * (1 - Math.exp(-dt * (down ? 5 : 1.2)));
    let dx = fx * this.speed * dt, dz = fz * this.speed * dt;
    if (down) {
      const sx = (this.floor(this.x + e, this.z) - this.floor(this.x - e, this.z)) / (2 * e), sz = (this.floor(this.x, this.z + e) - this.floor(this.x, this.z - e)) / (2 * e), steep = Math.hypot(sx, sz);
      if (steep > 1.7) { // too steep to stand on: no climbing, and a slide
        const ux = sx / steep, uz = sz / steep, up = dx * ux + dz * uz;
        if (up > 0) { dx -= ux * up; dz -= uz * up; }
        dx -= ux * dt * 7; dz -= uz * dt * 7;
      }
    }
    const nx = this.x + dx, nz = this.z + dz, wall = this.floor(nx, nz) - this.y;
    if (wall < 1.1 + this.speed * dt * 1.8) { this.x = nx; this.z = nz; } else this.speed *= 0.5;
    this.vy -= 17 * dt; this.y += this.vy * dt;
    const g = this.floor(this.x, this.z);
    if (this.y <= g || (down && this.y - g < 0.45 + this.speed * dt && this.vy <= 0)) {
      if (!down) this.onLand(-this.vy);
      this.y = g; this.vy = 0;
      this.rest += dt;
      if (this.rest > 0.55) this.leaps = 0;
      const before = Math.floor(this.phase / Math.PI);
      this.phase += dt * (this.speed < 0.2 ? 0 : 3.4 + this.speed * 0.95);
      if (this.speed > 1 && Math.floor(this.phase / Math.PI) !== before) this.onStep(g < -0.1);
    } else this.rest = 0;
  }

  private fly(dt: number, i: Intent, yaw: number, pitch: number, lift: number) {
    const turn = wrap(yaw - this.heading);
    this.heading += turn * (1 - Math.exp(-dt * 2.6));
    this.bank += (clamp(turn * 1.5 + i.x * 0.35, -1, 1) - this.bank) * (1 - Math.exp(-dt * 4));
    const aim = clamp(-(pitch - 0.1) * 1.15, -1.2, 0.95), cruise = i.y < -0.1 ? 5 : i.fast ? 92 : 38;
    // Dives pay for climbs, but there is always enough to stay up.
    const goal = cruise * (1 - 0.32 * Math.sin(aim)) + Math.max(0, -Math.sin(aim)) * 30;
    this.speed += (goal - this.speed) * (1 - Math.exp(-dt * (goal > this.speed ? 0.75 : 0.5)));
    const climb = Math.sin(aim) * this.speed + (i.hold ? 15 : 0) - (i.y < -0.1 ? 3.5 : 0.8) + lift;
    // The air piles up against a slope and carries you over it, unless you are trying to come down.
    let over = -Infinity;
    if (i.y > -0.1 && aim > -0.3) for (const s of [0.5, 1.1, 2, 3.2]) {
      const d = this.speed * s, need = this.floor(this.x + Math.sin(this.heading) * d, this.z + Math.cos(this.heading) * d) + 14 - this.y;
      over = Math.max(over, need / s);
    }
    this.vy += (Math.max(climb, Math.min(over, 75)) - this.vy) * (1 - Math.exp(-dt * (over > climb ? 5 : 2.4)));
    this.tilt += (clamp(-this.vy / Math.max(this.speed, 14), -1, 1) - this.tilt) * (1 - Math.exp(-dt * 5));
    const c = Math.cos(aim);
    this.x += Math.sin(this.heading) * this.speed * c * dt; this.z += Math.cos(this.heading) * this.speed * c * dt; this.y += this.vy * dt;
    this.y = Math.min(this.y, 2150);
    const g = this.floor(this.x, this.z), e = 6;
    if (this.y < g + 0.05) {
      const rise = (this.floor(this.x + Math.sin(this.heading) * e, this.z + Math.cos(this.heading) * e) - g) / e;
      this.y = g;
      if (rise > 0.9 && this.speed > 10) { this.vy = Math.max(this.vy, this.speed * 0.5); this.speed *= 0.86; this.y = g + 0.3; } // skim up a face
      else if (this.vy < 1) { this.flying = false; this.leaps = 0; this.rest = 0; this.onLand(-this.vy); this.vy = 0; this.speed = Math.min(this.speed, 15); }
    }
  }

  animate(dt: number, origin: THREE.Vector2) {
    const w = this.wing, go = Math.min(1, this.speed / 5) * (1 - w), fast = smooth(6, 15, this.speed) * (1 - w), air0 = !this.flying && this.above > 0.3 ? 1 : 0;
    this.group.position.set(this.x - origin.x, this.y, this.z - origin.y);
    this.group.rotation.y = this.heading;
    const bob = Math.abs(Math.sin(this.phase)) * 0.07 * go;
    this.bank *= this.flying ? 1 : Math.exp(-dt * 6);
    this.body.rotation.set(mix(0.05 * go + fast * 0.22, 1.18 + this.tilt * 0.7, smooth(0, 1, w)), 0, 0);
    this.group.rotation.z = -this.bank * 0.85 * w;
    this.body.position.y = bob + w * 0.25;
    this.legs.forEach((l, k) => { l.rotation.x = Math.sin(this.phase + k * Math.PI) * (0.55 + fast * 0.45) * go * (1 - air0) + air0 * (k ? 0.6 : -0.5) + w * (0.12 + 0.05 * Math.sin(air.uTime.value * 3 + k)); });
    const drag = clamp(this.speed / 15), t = air.uTime.value;
    this.sway.value.set(Math.sin(t * 0.9) * 0.03, mix(-0.3 * drag * (1 - w), -0.05, w) - 0.02, (1 - w) * clamp(-this.vy * 0.04, -0.1, 0.4), 0.25 + drag);
    this.open.value = w; this.wings.visible = w > 0.02;

    // The ribbon follows where you have been.
    const p = this.trail, anchor = new THREE.Vector3(0, 1.62, -0.12).applyEuler(this.body.rotation).applyEuler(this.group.rotation); anchor.y += this.body.position.y;
    p[0].set(this.x + anchor.x, this.y + anchor.y, this.z + anchor.z);
    const seg = 0.13, at = this.ribbon.geometry.getAttribute('position') as THREE.BufferAttribute, d = new THREE.Vector3(), side = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));
    for (let k = 1; k < p.length; k++) {
      p[k].x += (0.9 + Math.sin(t * 2.3 - k * 0.5) * 0.7) * dt * 1.6; p[k].z += (0.36 + Math.cos(t * 1.9 - k * 0.42) * 0.8) * dt * 1.6; p[k].y += (Math.sin(t * 3.1 - k * 0.55) * 0.9 - 0.75) * dt;
      d.subVectors(p[k], p[k - 1]); const l = d.length() || 1; p[k].copy(p[k - 1]).addScaledVector(d, seg / l);
      p[k].y = Math.max(p[k].y, this.y - 40);
    }
    this.ribbon.position.copy(this.group.position);
    for (let k = 0; k < p.length; k++) { const wd = 0.055 * (1 - (k / p.length) * 0.75); at.setXYZ(k * 2, p[k].x - this.x + side.x * wd, p[k].y - this.y + wd * 0.6, p[k].z - this.z + side.z * wd); at.setXYZ(k * 2 + 1, p[k].x - this.x - side.x * wd, p[k].y - this.y - wd * 0.6, p[k].z - this.z - side.z * wd); }
    at.needsUpdate = true;
  }
}
