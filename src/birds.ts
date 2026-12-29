import * as THREE from 'three';
import { time } from './world/materials';

const FLOCKS = 4, PER = 60, COUNT = FLOCKS * PER;

/** Flocks that settle on the street ahead, then scatter as you run through. */
export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private p = new Float32Array(COUNT * 3);
  private v = new Float32Array(COUNT * 3);
  private flap = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 2), 2);
  private flocks = Array.from({ length: FLOCKS }, () => ({ perched: false, until: 0, cx: 0, cz: 0 }));
  private called = 0;
  private dummy = new THREE.Object3D();
  onScatter: () => void = () => {};
  /** Middle of the first airborne flock, for the bird's camera. */
  readonly focus = new THREE.Vector3(0, 20, 0);

  constructor() {
    const g = new THREE.BufferGeometry();
    // Body diamond, then two wings of two triangles each. +z is forward.
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, .32, -.05, .02, 0, .05, .02, 0, -.05, .02, 0, 0, 0, -.34, .05, .02, 0,
      -.04, .02, .12, -.34, .02, .1, -.04, .02, -.12, -.34, .02, .1, -.66, .02, -.12, -.04, .02, -.12,
      .04, .02, .12, .04, .02, -.12, .34, .02, .1, .34, .02, .1, .04, .02, -.12, .66, .02, -.12], 3));
    g.setAttribute('aFlap', this.flap);
    const m = new THREE.MeshBasicMaterial({ color: 0x050608, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = time;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aFlap; uniform float uTime;')
        .replace('#include <begin_vertex>', `vec3 transformed = position;
          float w = abs(position.x), beat = sin(uTime * 13. + aFlap.x);
          transformed.x *= mix(.22, 1. - .2 * abs(beat), aFlap.y);
          transformed.y += w * beat * .85 * aFlap.y;`);
    };
    this.mesh = new THREE.InstancedMesh(g, m, COUNT);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < COUNT; i++) this.flap.setXY(i, Math.random() * 6.28, 1);
  }

  reset(x: number, z: number, heading: number) {
    this.flocks.forEach((f, k) => {
      f.perched = k < 2; f.until = time.value + 60;
      const d = 30 + k * 32;
      f.cx = x + Math.sin(heading) * d; f.cz = z + Math.cos(heading) * d;
      for (let i = k * PER; i < (k + 1) * PER; i++) this.place(i, f.cx, f.perched ? 0 : 16, f.cz);
    });
  }

  private place(i: number, x: number, y: number, z: number) {
    const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 7;
    this.p.set([x + Math.cos(a) * r, y ? y + Math.random() * 6 : 0.12, z + Math.sin(a) * r], i * 3);
    this.v.set([Math.cos(a) * 3, 0, Math.sin(a) * 3], i * 3);
  }

  /** Whistle: every flock comes to you. */
  call() {
    this.called = time.value + 9;
    this.flocks.forEach((f) => { f.perched = false; f.until = time.value + 12; });
  }

  update(dt: number, at: THREE.Vector3, heading: number, speed: number) {
    const { p, v } = this, t = time.value;
    this.flocks.forEach((f, k) => {
      const s = k * PER, e = s + PER;
      if (f.perched) {
        if (Math.hypot(at.x - f.cx, at.z - f.cz) < 9 + speed * 0.7) {
          f.perched = false; f.until = t + 9 + Math.random() * 10;
          for (let i = s; i < e; i++) {
            const dx = p[i * 3] - at.x, dz = p[i * 3 + 2] - at.z, d = Math.hypot(dx, dz) || 1;
            v.set([(dx / d) * 5 + (Math.random() - 0.5) * 4, 5 + Math.random() * 5, (dz / d) * 5 + (Math.random() - 0.5) * 4], i * 3);
          }
          this.onScatter();
        } else if (Math.hypot(at.x - f.cx, at.z - f.cz) > 140) { f.perched = false; f.until = t; }
      } else if (t > f.until && t > this.called) {
        // Settle somewhere ahead, close to the way you are already going.
        const a = heading + (Math.random() - 0.5) * 0.5, d = 45 + Math.random() * 45;
        f.cx = at.x + Math.sin(a) * d; f.cz = at.z + Math.cos(a) * d; f.perched = true;
      }
      const near = t < this.called, orbit = t * (near ? 0.9 : 0.22) + k * 1.7, R = near ? 7 : 24 + k * 6;
      const tx = f.perched ? f.cx : at.x + Math.cos(orbit) * R + Math.sin(heading) * speed * 1.6;
      const tz = f.perched ? f.cz : at.z + Math.sin(orbit) * R + Math.cos(heading) * speed * 1.6;
      const ty = f.perched ? 0 : near ? 4 + k : 13 + k * 4 + Math.sin(t * 0.3 + k) * 4;

      let mx = 0, my = 0, mz = 0, ax = 0, ay = 0, az = 0;
      for (let i = s; i < e; i++) { mx += p[i * 3]; my += p[i * 3 + 1]; mz += p[i * 3 + 2]; ax += v[i * 3]; ay += v[i * 3 + 1]; az += v[i * 3 + 2]; }
      mx /= PER; my /= PER; mz /= PER; ax /= PER; ay /= PER; az /= PER;
      if (k === 2) this.focus.lerp(this.dummy.position.set(mx, Math.max(7, my), mz), 1 - Math.exp(-dt * 2));

      for (let i = s; i < e; i++) {
        const o = i * 3;
        // Each bird aims at its own spot, so a settled flock spreads out.
        const sx = tx + Math.cos(i * 2.4) * Math.sqrt(i - s) * 0.9, sz = tz + Math.sin(i * 2.4) * Math.sqrt(i - s) * 0.9;
        const dx = sx - p[o], dy = ty + 0.12 - p[o + 1], dz = sz - p[o + 2], dist = Math.hypot(dx, dy, dz);
        if (f.perched && dist < 0.6) {
          v[o] *= 0.8; v[o + 1] = 0; v[o + 2] *= 0.8; p[o + 1] = 0.12;
          this.flap.setY(i, Math.max(0, this.flap.getY(i) - dt * 4));
        } else {
          let fx = (dx / dist) * 9, fy = (dy / dist) * 9, fz = (dz / dist) * 9;
          if (!f.perched) {
            fx += (ax - v[o]) * 0.7 + (mx - p[o]) * 0.12; fy += (ay - v[o + 1]) * 0.7; fz += (az - v[o + 2]) * 0.7 + (mz - p[o + 2]) * 0.12;
            for (let j = s; j < e; j++) {
              const qx = p[o] - p[j * 3], qy = p[o + 1] - p[j * 3 + 1], qz = p[o + 2] - p[j * 3 + 2], q = qx * qx + qy * qy + qz * qz;
              if (q > 0.0001 && q < 3) { fx += (qx / q) * 2.2; fy += (qy / q) * 2.2; fz += (qz / q) * 2.2; }
            }
          }
          v[o] += fx * dt; v[o + 1] += fy * dt; v[o + 2] += fz * dt;
          const sp = Math.hypot(v[o], v[o + 1], v[o + 2]) || 1, max = f.perched ? Math.min(15, 1.5 + dist * 1.4) : 11 + speed * 0.6;
          const c = sp > max ? max / sp : sp < 4 && !f.perched ? 4 / sp : 1;
          v[o] *= c; v[o + 1] *= c; v[o + 2] *= c;
          this.flap.setY(i, Math.min(1, this.flap.getY(i) + dt * 6));
        }
        p[o] += v[o] * dt; p[o + 1] = Math.max(0.12, p[o + 1] + v[o + 1] * dt); p[o + 2] += v[o + 2] * dt;
        const d = this.dummy;
        d.position.set(p[o], p[o + 1], p[o + 2]);
        d.rotation.set(0, Math.atan2(v[o], v[o + 2]), 0);
        d.scale.setScalar(0.9 + (i % 5) * 0.1);
        d.updateMatrix();
        this.mesh.setMatrixAt(i, d.matrix);
      }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.flap.needsUpdate = true;
  }
}
