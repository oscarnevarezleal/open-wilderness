import * as THREE from 'three';
import { resolveCollision } from './world/geometry2d';
import type { World } from './world/world';

const cloth = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.95 });
const jeans = new THREE.MeshStandardMaterial({ color: 0x0e1116, roughness: 1 });
const shoe = new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.8 });
const shade = new THREE.MeshBasicMaterial({ color: 0x020203 });

function part(geo: THREE.BufferGeometry, m: THREE.Material, y = 0, z = 0) {
  const p = new THREE.Mesh(geo, m);
  p.position.set(0, y, z);
  p.castShadow = true;
  return p;
}

interface Limb { root: THREE.Group; joint: THREE.Group }

function limb(r: number, upper: number, lower: number, m: THREE.Material, foot: boolean): Limb {
  const root = new THREE.Group(), joint = new THREE.Group();
  root.add(part(new THREE.CapsuleGeometry(r, upper - r, 4, 10), m, -upper / 2));
  joint.position.y = -upper;
  joint.add(part(new THREE.CapsuleGeometry(r * 0.84, lower - r, 4, 10), m, -lower / 2));
  joint.add(foot
    ? part(new THREE.CapsuleGeometry(0.065, 0.17, 4, 8).rotateX(Math.PI / 2), shoe, -lower - 0.02, 0.07)
    : part(new THREE.SphereGeometry(r * 0.95, 8, 8), cloth, -lower - 0.02));
  root.add(joint);
  return { root, joint };
}

export interface Intent { x: number; y: number; jump: boolean; walk: boolean }

/** The hooded figure. Faceless on purpose: it is you. */
export class Runner {
  readonly group = new THREE.Group();
  readonly pos = this.group.position;
  heading = 0;
  speed = 0;
  /** 0..1, built by not stopping. Everything in the world listens to it. */
  momentum = 0;
  onStep: () => void = () => {};
  private vy = 0;
  private phase = 0;
  private hips = new THREE.Group();
  private chest = new THREE.Group();
  private head = new THREE.Group();
  private legs = [limb(0.08, 0.44, 0.44, jeans, true), limb(0.08, 0.44, 0.44, jeans, true)];
  private arms = [limb(0.058, 0.3, 0.27, cloth, false), limb(0.058, 0.3, 0.27, cloth, false)];

  constructor() {
    this.hips.position.y = 0.93;
    this.group.add(this.hips);
    this.hips.add(part(new THREE.CapsuleGeometry(0.135, 0.06, 4, 12), jeans));
    this.legs.forEach((l, i) => { l.root.position.x = i ? 0.085 : -0.085; this.hips.add(l.root); });

    const torso = new THREE.LatheGeometry(
      [[0.15, -0.08], [0.17, -0.03], [0.155, 0.12], [0.172, 0.32], [0.175, 0.42], [0.15, 0.5], [0.09, 0.56], [0.06, 0.6]].map(([x, y]) => new THREE.Vector2(x, y)), 16);
    torso.scale(1.12, 1, 0.8);
    this.chest.add(part(torso, cloth));
    this.arms.forEach((a, i) => { a.root.position.set(i ? 0.19 : -0.19, 0.44, 0); this.chest.add(a.root); });
    // One yoke of cloth over neck and shoulders, so the arms do not look bolted on.
    this.chest.add(part(new THREE.SphereGeometry(0.2, 16, 10).scale(1.16, 0.55, 0.72), cloth, 0.46));
    this.hips.add(this.chest);

    // Hood: a shell open at the front, darkness inside, slack fabric behind.
    this.head.position.y = 0.7;
    const hood = new THREE.SphereGeometry(0.165, 18, 14, Math.PI * 0.5 + 0.62, Math.PI * 2 - 1.24);
    hood.scale(0.95, 1.16, 1.08);
    const shell = part(hood, new THREE.MeshStandardMaterial({ color: 0x171b21, roughness: 0.95, side: THREE.DoubleSide }));
    const slack = part(new THREE.SphereGeometry(0.155, 14, 10).scale(1.1, 0.75, 1), cloth, -0.13, -0.05);
    this.head.add(shell, slack, part(new THREE.SphereGeometry(0.135, 12, 10).scale(0.9, 1.1, 0.95), shade, -0.005, 0.005));
    this.chest.add(this.head);
  }

  update(dt: number, want: Intent, camYaw: number, world: World) {
    const push = Math.min(1, Math.hypot(want.x, want.y));
    if (push > 0.1) {
      const goal = camYaw + Math.atan2(-want.x, want.y);
      const turn = Math.atan2(Math.sin(goal - this.heading), Math.cos(goal - this.heading));
      this.heading += turn * (1 - Math.exp(-dt * 9));
    }
    const top = push * (want.walk ? 1.8 : 5.6 + this.momentum * 6.2);
    this.speed += (top - this.speed) * (1 - Math.exp(-dt * (top > this.speed ? 3.2 : 6)));

    const nx = this.pos.x + Math.sin(this.heading) * this.speed * dt, nz = this.pos.z + Math.cos(this.heading) * this.speed * dt;
    const [x, z] = resolveCollision(nx, nz, 0.45, world.buildingsNear(nx, nz));
    const moved = Math.hypot(x - this.pos.x, z - this.pos.z) / Math.max(dt, 1e-4);
    if (moved < this.speed * 0.4) this.speed = Math.max(moved, this.speed * Math.exp(-dt * 8)); // ran into a wall
    this.pos.x = x; this.pos.z = z;

    const running = this.speed > 4;
    this.momentum = THREE.MathUtils.clamp(this.momentum + dt * (running ? 1 / 32 : -1 / 7), 0, 1);

    const grounded = this.pos.y <= 0;
    if (grounded && want.jump) this.vy = 5.4 + this.momentum * 1.6;
    this.vy -= 14 * dt;
    this.pos.y = Math.max(0, this.pos.y + this.vy * dt);
    if (this.pos.y === 0) this.vy = Math.max(0, this.vy);
    this.animate(dt, grounded);
  }

  private animate(dt: number, grounded: boolean) {
    const run = THREE.MathUtils.smoothstep(this.speed, 1.5, 6), go = Math.min(1, this.speed / 1.5);
    const before = Math.floor(this.phase / Math.PI);
    if (grounded) this.phase += dt * (this.speed < 0.2 ? 0 : 5.2 + this.speed * 0.72);
    if (grounded && go > 0.5 && Math.floor(this.phase / Math.PI) !== before) this.onStep();
    const p = this.phase, breathe = Math.sin(performance.now() / 700) * 0.012;
    this.legs.forEach((l, i) => {
      const s = Math.sin(p + i * Math.PI), c = Math.cos(p + i * Math.PI);
      l.root.rotation.x = -s * (0.45 + run * 0.5) * go - run * 0.22;
      l.joint.rotation.x = (0.12 + Math.max(0, c) * (0.7 + run * 1.15)) * go + 0.03;
      if (!grounded) { l.root.rotation.x = i ? -0.9 : 0.35; l.joint.rotation.x = i ? 1.1 : 0.7; }
    });
    this.arms.forEach((a, i) => {
      const s = Math.sin(p + (1 - i) * Math.PI);
      a.root.rotation.x = -s * (0.35 + run * 0.6) * go + run * 0.12;
      a.root.rotation.z = (i ? 1 : -1) * (0.1 + run * 0.06);
      a.joint.rotation.x = -(0.15 + run * 1.35) * (0.4 + 0.6 * go);
    });
    this.hips.position.y = 0.93 + Math.abs(Math.sin(p)) * 0.055 * go * (0.4 + run) - 0.03 * run;
    this.hips.rotation.y = Math.sin(p) * 0.1 * go;
    this.chest.rotation.set(0.07 + run * 0.17 + breathe, -Math.sin(p) * 0.2 * go, 0);
    this.head.rotation.x = 0.16 * (1 - run) - run * 0.1;
    this.group.rotation.y = this.heading;
  }
}
