import * as THREE from 'three';
import { letter, time } from './world/materials';
import { rng } from './world/geometry2d';
import { Growth } from './world/trees';

export type Stroke = [x: number, y: number][]; // 0..1 across the card, y down
export interface Letter { strokes: Stroke[]; x: number; z: number; heading: number }

const INK = new THREE.Color(0x3a2f26), LEAF = new THREE.Color(0x2c3a22);
const W = 7, H = 4.4, LIFT = 2.3;

/** Handwriting becomes wood: strokes grow in the order they were drawn, and put out twigs. */
function letterMesh(l: Letter, birth: number): THREE.InstancedMesh {
  const g = new Growth(), rand = rng(Math.round(l.x * 31 + l.z * 17));
  const total = l.strokes.reduce((n, s) => n + s.length, 0) || 1;
  let done = 0;
  for (const s of l.strokes) {
    const pts = s.map(([x, y]) => new THREE.Vector3((0.5 - x) * W, LIFT + (1 - y) * H, 0));
    if (pts.length < 2) { done += s.length; continue; }
    const t0 = (done / total) * 0.75, t1 = ((done + s.length) / total) * 0.75;
    g.tube(pts, 0.075, 0.05, t0, t1, INK, 5);
    for (let i = 2; i < pts.length - 1; i += 3) {
      if (rand() > 0.6) continue;
      const t = t0 + ((t1 - t0) * i) / pts.length, dir = new THREE.Vector3(rand() - 0.5, rand() * 0.9, (rand() - 0.5) * 1.6).normalize();
      const tip = pts[i].clone().addScaledVector(dir, 0.3 + rand() * 0.55), mid = pts[i].clone().lerp(tip, 0.5);
      mid.y += 0.07;
      g.tube([pts[i], mid, tip], 0.03, 0.008, t + 0.05, t + 0.16, INK, 3);
      for (let k = 0; k < 2; k++) g.leaf(tip.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.2)), tip, 0.22, dir, LEAF, t + 0.2, rand);
    }
    done += s.length;
  }
  // Two rooted stems hold it up.
  for (const x of [-W * 0.32, W * 0.32])
    g.tube([0, 0.8, 1.7, LIFT + 0.5].map((y) => new THREE.Vector3(x + Math.sin(y * 3) * 0.08, y - 0.1, 0)), 0.09, 0.03, 0, 0.2, INK, 5);
  const geo = g.geometry();
  geo.setAttribute('aBirth', new THREE.InstancedBufferAttribute(new Float32Array([birth]), 1));
  const m = new THREE.InstancedMesh(geo, letter, 1);
  m.setMatrixAt(0, new THREE.Matrix4().makeRotationY(l.heading).setPosition(l.x, 0, l.z));
  m.frustumCulled = false;
  m.castShadow = false;
  return m;
}

/** Letters stay where they were left, in this browser only. */
export class Letters {
  readonly group = new THREE.Group();
  private list: Letter[] = [];
  private key: string;

  constructor(worldKey: string) {
    this.key = `letters:${worldKey}`;
    try { this.list = JSON.parse(localStorage.getItem(this.key) ?? '[]'); } catch { /* start fresh */ }
    for (const l of this.list) this.group.add(letterMesh(l, -100));
  }

  plant(strokes: Stroke[], x: number, z: number, heading: number) {
    const l: Letter = {
      strokes: strokes.map(simplify), x: x + Math.sin(heading) * 11, z: z + Math.cos(heading) * 11,
      heading, // seen from where the writer stands
    };
    this.list.push(l);
    this.group.add(letterMesh(l, time.value + 0.4));
    try { localStorage.setItem(this.key, JSON.stringify(this.list)); } catch { /* it still stands this visit */ }
  }
}

function simplify(s: Stroke): Stroke {
  const out: Stroke = [s[0]];
  for (const p of s) {
    const [x, y] = out[out.length - 1];
    if (Math.hypot((p[0] - x) * W, (p[1] - y) * H) > 0.13) out.push([+p[0].toFixed(3), +p[1].toFixed(3)]);
  }
  return out;
}
