import * as THREE from 'three';
import { inAir } from './air';
import type { Pool } from '../gen/pool';
import { TEXELS } from '../gen/jobs';

const PATCH = 224, SPAN = 150, BLADES = 42000;

/** Grass, in a square that travels with you. Blades are fixed to the land, not to the square. */
export class Grass {
  readonly mesh: THREE.InstancedMesh;
  private u = {
    tH: { value: null as THREE.DataTexture | null }, tC: { value: null as THREE.DataTexture | null }, tN: { value: null as THREE.DataTexture | null },
    uPatch: { value: new THREE.Vector4(0, 0, PATCH, 0) }, uSpan: { value: SPAN }, uFeet: { value: new THREE.Vector3() },
  };
  private at = { x: Infinity, z: Infinity, busy: false };
  private corner = { x: 0, z: 0 };

  constructor(private pool: Pool) {
    const pos: number[] = [], idx: number[] = [];
    // Three blades to a tuft, each a tapering strip.
    for (let b = 0; b < 3; b++) {
      const a = b * 2.1, c = Math.cos(a), s = Math.sin(a), ox = Math.cos(a * 1.7) * 0.11, oz = Math.sin(a * 1.7) * 0.11, lean = 0.22 + b * 0.09, o = pos.length / 3;
      for (const [y, w] of [[0, .035], [.5, .026], [1, 0]]) for (const e of w ? [-1, 1] : [0]) pos.push(ox + c * w * e + s * lean * y * y, y * (1 - b * .16), oz + s * w * e - c * lean * y * y);
      idx.push(o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    const seeds = new Float32Array(BLADES * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    const m = inAir(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
      key: 'grass', uniforms: this.u,
      vertexHead: `attribute vec4 aSeed; uniform sampler2D tH, tC, tN, tNoise; uniform vec4 uPatch; uniform vec3 uFeet, uEye; uniform vec2 uOrigin; uniform float uSpan, uTime;
        varying vec4 vC; varying vec3 vG;`,
      vertex: `
        vec2 c = uEye.xz, w = aSeed.xy * uSpan; w = w + floor((c - w) / uSpan + .5) * uSpan; // nearest copy of this tuft
        vec2 t = (w - uPatch.xy) / uPatch.z; vec2 tt = (t * ${TEXELS - 1}. + .5) / ${TEXELS}.;
        vec4 cc = texture2D(tC, tt); float inside = step(0., min(t.x, t.y)) * step(max(t.x, t.y), 1.) * uPatch.w;
        float d = length(w - c), keep = step(aSeed.z, cc.a * 1.1) * inside * (1. - smoothstep(uSpan * .3, uSpan * .49, d));
        float tall = (.2 + .42 * aSeed.w * aSeed.w + .34 * texture2D(tNoise, (w + uOrigin) / 128.).g) * keep;
        float an = aSeed.w * 40.; vec3 q = position; q.xz = mat2(cos(an), -sin(an), sin(an), cos(an)) * q.xz;
        float gust = texture2D(tNoise, (w + uOrigin) / 256. - uTime * vec2(.028, .011)).g;
        float bend = q.y * q.y * tall;
        q *= vec3(.9 + tall * .5, tall, .9 + tall * .5) * step(.001, keep);
        q.xz += vec2(.9, .36) * bend * (gust * 1.5 - .35 + .12 * sin(uTime * 3.1 + aSeed.x * 40.));
        vec2 off = w - uFeet.xz; float press = 1. - smoothstep(.2, 1.3, length(off)); q.xz += normalize(off + .001) * press * position.y * .5; q.y *= 1. - press * .6;
        transformed = vec3(w.x, texture2D(tH, tt).r - .03, w.y) + q;
        vec4 nn = texture2D(tN, tt); vG = normalize(vec3(nn.x, max(nn.w, .1), nn.y)); vC = vec4(cc.rgb * cc.rgb, position.y * .75 + gust * .5 * position.y);`,
      head: 'varying vec4 vC; varying vec3 vG;',
      color: 'diffuseColor.rgb = vC.rgb * mix(.62, 1.75, clamp(vC.a, 0., 1.3));',
      normal: 'normal = normalize((viewMatrix * vec4(vG, 0.)).xyz);',
      // Low sun shines through the blades towards you.
      glow: 'glow = vC.rgb * vC.a * uSunColor * .16 * pow(max(dot(normalize(vP - uEye), uSun), 0.), 4.) * cloudShadow(vP) * landShadow(vP);',
    });
    this.mesh = new THREE.InstancedMesh(g, m, BLADES);
    const one = new THREE.Matrix4();
    for (let i = 0; i < BLADES; i++) this.mesh.setMatrixAt(i, one);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
  }

  rebased(origin: THREE.Vector2) { this.u.uPatch.value.x = this.corner.x - origin.x; this.u.uPatch.value.y = this.corner.z - origin.y; }

  update(x: number, z: number, feet: THREE.Vector3, high: number, origin: THREE.Vector2) {
    this.u.uFeet.value.copy(feet);
    this.mesh.visible = high < 90;
    if (this.at.busy || !this.mesh.visible || Math.max(Math.abs(x - this.at.x), Math.abs(z - this.at.z)) < 26) return;
    this.at.busy = true;
    const step = PATCH / (TEXELS - 1), px = Math.round((x - PATCH / 2) / step) * step, pz = Math.round((z - PATCH / 2) / step) * step;
    this.pool.ask({ kind: 'tile', x: px, z: pz, size: PATCH, heights: true }, () => -5, (d) => {
      const tex = (data: Float32Array | Uint8Array | Uint16Array, f: THREE.PixelFormat, t: THREE.TextureDataType, near = false) => {
        const o = new THREE.DataTexture(data as Uint8Array, TEXELS, TEXELS, f, t);
        o.magFilter = o.minFilter = near ? THREE.NearestFilter : THREE.LinearFilter; o.needsUpdate = true;
        return o;
      };
      const { tH, tC, tN, uPatch } = this.u;
      tH.value?.dispose(); tC.value?.dispose(); tN.value?.dispose();
      tH.value = tex(d.heights!, THREE.RedFormat, THREE.FloatType, !linearFloat);
      tC.value = tex(d.colors, THREE.RGBAFormat, THREE.UnsignedByteType);
      tN.value = tex(d.normals, THREE.RGBAFormat, THREE.HalfFloatType);
      this.corner = { x: px, z: pz };
      uPatch.value.set(px - origin.x, pz - origin.y, PATCH, 1);
      this.at = { x, z, busy: false };
    });
  }
}
let linearFloat = false;
export const useLinearFloat = (on: boolean) => { linearFloat = on; };

/** Boulders and trees, for scale: the eye needs something it knows the size of. */
export class Props {
  readonly group = new THREE.Group();
  private cells = new Map<string, { group: THREE.Group; x: number; z: number; dead: boolean }>();
  private rock: THREE.BufferGeometry;
  private tree: THREE.BufferGeometry;
  private rockM = inAir(new THREE.MeshLambertMaterial({ flatShading: true }), { key: 'rock', color: 'diffuseColor.rgb = vec3(.23,.215,.2) * (.65 + .7 * texture2D(tNoise, (vP.xz + uOrigin + vP.y) / 32.).g);' });
  private treeM = inAir(new THREE.MeshLambertMaterial(), {
    key: 'tree', vertexHead: 'attribute float aLeaf; varying float vLeaf; uniform float uTime;',
    vertex: 'vLeaf = aLeaf; transformed.x += sin(uTime * 1.3 + instanceMatrix[3].x) * position.y * position.y * .02;',
    head: 'varying float vLeaf;',
    color: 'diffuseColor.rgb = mix(vec3(.09,.065,.045), vec3(.045,.075,.03) * (.6 + texture2D(tNoise, (vP.xz + uOrigin + vP.y * 2.) / 16.).g), step(.5, vLeaf));',
  });

  constructor(private pool: Pool) {
    const r = new THREE.IcosahedronGeometry(1, 1), p = r.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.78 + 0.3 * Math.sin(x * 5 + y * 3.1) * Math.cos(z * 4.3 + y);
      p.setXYZ(i, x * k * 1.15, y * k * 0.75 + 0.2, z * k);
    }
    r.computeVertexNormals();
    this.rock = r;
    // A slender flame-shaped tree, one unit tall.
    const pos: number[] = [], nor: number[] = [], leaf: number[] = [], idx: number[] = [], S = 8;
    const ring = (rows: number[][], l: number) => rows.forEach(([y, w], j) => {
      const o = pos.length / 3;
      for (let i = 0; i < S; i++) {
        const a = (i / S) * 6.2832, k = l ? w * (0.85 + 0.3 * Math.sin(a * 3 + y * 17)) : w;
        pos.push(Math.cos(a) * k, y + (l ? Math.sin(a * 2 + j) * 0.02 : 0), Math.sin(a) * k); nor.push(Math.cos(a), 0.35, Math.sin(a)); leaf.push(l);
        if (j) { const n = (i + 1) % S; idx.push(o - S + i, o + i, o + n, o - S + i, o + n, o - S + n); }
      }
    });
    ring([[-0.05, 0.025], [0.3, 0.018]], 0);
    ring([[0.14, 0.02], [0.2, 0.11], [0.34, 0.145], [0.55, 0.12], [0.78, 0.07], [1, 0.002]], 1);
    this.tree = new THREE.BufferGeometry();
    this.tree.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); this.tree.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    this.tree.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 1)); this.tree.setIndex(idx);
  }

  rebased(o: THREE.Vector2) { for (const c of this.cells.values()) c.group.position.set(c.x - o.x, 0, c.z - o.y); }

  update(x: number, z: number, origin: THREE.Vector2) {
    const S = 416, R = 3, cx = Math.floor(x / S), cz = Math.floor(z / S);
    for (const [key, c] of this.cells) if (Math.max(Math.abs(c.x / S - cx), Math.abs(c.z / S - cz)) > R + 1) {
      c.dead = true; c.group.children.forEach((m) => (m as THREE.InstancedMesh).dispose()); c.group.removeFromParent(); this.cells.delete(key);
    }
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const key = `${cx + i},${cz + j}`;
      if (this.cells.has(key)) continue;
      const cell = { group: new THREE.Group(), x: (cx + i) * S, z: (cz + j) * S, dead: false }, far = Math.hypot(i, j);
      this.cells.set(key, cell);
      this.pool.ask({ kind: 'props', x: cell.x, z: cell.z, size: S }, () => (cell.dead ? -1 : 1 + far), ({ rocks, trees }) => {
        if (cell.dead) return;
        const make = (d: Float32Array, g: THREE.BufferGeometry, m: THREE.Material, tree: boolean) => {
          if (!d.length) return;
          const mesh = new THREE.InstancedMesh(g, m, d.length / 4), o = new THREE.Object3D();
          for (let k = 0; k < d.length; k += 4) {
            const s = d[k + 3], a = d[k] * 12.9 + d[k + 2] * 7.7;
            o.position.set(d[k], d[k + 1], d[k + 2]); o.rotation.set(tree ? 0 : a, a * 1.7, tree ? 0 : a * 0.6);
            o.scale.set(s * (tree ? 0.8 + 0.5 * ((a * 3.3) % 1 + 1) % 1 : 1), s, s); o.updateMatrix(); mesh.setMatrixAt(k / 4, o.matrix);
          }
          mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere();
          cell.group.add(mesh);
        };
        make(rocks, this.rock, this.rockM, false); make(trees, this.tree, this.treeM, true);
        cell.group.position.set(cell.x - origin.x, 0, cell.z - origin.y);
        this.group.add(cell.group);
      });
    }
  }
}
