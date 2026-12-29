import * as THREE from 'three';
import { clamp, hash, mix, smooth } from '../gen/noise';

/** Everything that decides what light does between a thing and your eye. Shared by every material. */
export const air = {
  tSky: { value: null as THREE.Texture | null },
  tNoise: { value: null as THREE.Texture | null },
  tFar: { value: null as THREE.Texture | null },
  uFar: { value: new THREE.Vector4(0, 0, 1, 0) }, // scene x, z, size, ready
  uOrigin: { value: new THREE.Vector2() },
  uEye: { value: new THREE.Vector3() },
  uSun: { value: new THREE.Vector3(0, 1, 0) }, // whichever of sun or moon is lighting the ground
  uTrueSun: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uMist: { value: 1 },
  uCover: { value: 0.5 },
  uCloudLight: { value: new THREE.Color() },
  uCloudShade: { value: new THREE.Color() },
};
/** Scene coordinates move with the player in whole steps of this, so floats stay precise anywhere. */
export const REBASE = 4096;
export const PERIOD = 16384;
const PLANET = 800000; // metres; a small world, so the horizon falls away sooner

// Everything drawn by any material bends over the horizon.
THREE.ShaderChunk.project_vertex = THREE.ShaderChunk.project_vertex.replace(
  'gl_Position = projectionMatrix * mvPosition;',
  `mvPosition.xyz -= (viewMatrix * vec4(0., dot(mvPosition.xyz, mvPosition.xyz) / ${(PLANET * 2).toFixed(1)}, 0., 0.)).xyz;
  gl_Position = projectionMatrix * mvPosition;`);

export const AIR = /* glsl */ `
uniform sampler2D tSky, tNoise, tFar; uniform vec4 uFar; uniform vec2 uOrigin; uniform vec3 uEye, uSun, uTrueSun, uSunColor, uCloudLight, uCloudShade;
uniform float uTime, uMist, uCover, uNight;
const float CLOUDS = 2300.;
vec3 skyLight(vec3 d){ return texture2D(tSky, vec2(atan(d.z, d.x) / 6.2831853 + .5, sqrt(clamp(d.y, 0., 1.)) * .992 + .004)).rgb; }
float cloudAt(vec2 p){
  vec2 w = vec2(uTime * 7., uTime * 2.6);
  float a = texture2D(tNoise, (p + w) / 16384.).r, b = texture2D(tNoise, (p + w * 1.4) / 5461.333).g, c = texture2D(tNoise, (p + w * 2.) / 1638.4).r;
  return smoothstep(0., .22, a * .62 + b * .27 + c * .13 - mix(.72, .36, uCover));
}
float cloudShadow(vec3 p){
  vec2 q = p.xz + uOrigin + uSun.xz / max(uSun.y, .16) * (CLOUDS - p.y);
  return 1. - .8 * cloudAt(q) * smoothstep(0., .12, uSun.y);
}
/* Walks towards the sun over a coarse map of the country: mountains throw shadows many kilometres long. */
float landShadow(vec3 p){
  if (uFar.w < .5) return 1.;
  float s = 1., t = 110., l = max(length(uSun.xz), .001); vec2 dir = uSun.xz / l; float rise = uSun.y / l;
  for (int i = 0; i < 14; i++) {
    vec2 q = (p.xz + dir * t - uFar.xy) / uFar.z;
    if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) break;
    float gap = p.y + 14. + rise * t - texture2D(tFar, q).r;
    s = min(s, .5 + gap / (t * .075));
    if (s < 0.) return 0.;
    t *= 1.36;
  }
  return smoothstep(0., 1., s);
}
vec3 throughAir(vec3 col, vec3 p){
  vec3 v = p - uEye; float d = length(v); vec3 dir = v / max(d, .001);
  vec3 T = exp(-d * vec3(3.4e-5, 5.0e-5, 7.8e-5));
  vec3 sky = skyLight(normalize(vec3(dir.x, max(dir.y, .015), dir.z)));
  col = col * T + sky * (1. - T);
  float k = v.y / 95., low = uMist * .00021 * d * exp(-max(uEye.y, 0.) / 95.) * (abs(k) < .001 ? 1. : (1. - exp(-k)) / k);
  float m = 1. - exp(-min(low, 3.));
  return mix(col, sky * 1.04, m * .9);
}
`;

const SCATTER = /* glsl */ `
const vec3 RAY = vec3(5.8e-6, 13.5e-6, 33.1e-6), OZO = vec3(1.3e-6, 3.9e-6, .17e-6); const float MIE = 6e-6; const float RG = 6371e3, RT = 6451e3;
float exitOf(vec3 o, vec3 d, float r){ float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c; return h < 0. ? -1. : -b + sqrt(h); }
vec3 scatter(vec3 d, vec3 sun, float E){
  vec3 o = vec3(0., RG + 300., 0.); float end = exitOf(o, d, RT), ds = end / 18.;
  vec2 depth = vec2(0.); vec3 R = vec3(0.), M = vec3(0.); float t = 0.;
  for (int i = 0; i < 18; i++) {
    float a = float(i) / 18., b = float(i + 1) / 18.; a *= a; b *= b; // finer steps where the air is thick
    ds = (b - a) * end; vec3 p = o + d * (a + b) * .5 * end;
    float h = length(p) - RG; vec2 rho = exp(-max(h, 0.) / vec2(8000., 1500.)) * ds; depth += rho;
    float up = dot(p, sun), miss = length(p - up * sun);
    float lit = up > 0. ? 1. : smoothstep(RG - 14000., RG + 22000., miss);
    float ls = exitOf(p, sun, RT) / 6.; vec2 ld = vec2(0.);
    for (int j = 0; j < 6; j++) { float q = length(p + sun * (float(j) + .5) * ls) - RG; ld += exp(-max(q, 0.) / vec2(8000., 1500.)) * ls; }
    vec3 tau = (RAY + OZO) * (depth.x + ld.x) + MIE * 1.1 * (depth.y + ld.y);
    vec3 at = exp(-tau) * lit; R += at * rho.x; M += at * rho.y;
  }
  float mu = dot(d, sun), g = .78;
  float pr = .0596831 * (1. + mu * mu), pm = .1193662 * (1. - g * g) * (1. + mu * mu) / ((2. + g * g) * pow(1. + g * g - 2. * g * mu, 1.5));
  return E * (R * RAY * pr + M * MIE * pm);
}`;

const FULL = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
export const E_SUN = 22;

export function fullscreen(fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  const m = new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  q.frustumCulled = false;
  const s = new THREE.Scene();
  s.add(q);
  return { scene: s, material: m };
}

/** Tileable layered noise: four channels, coarse to fine. */
function noiseTexture(): THREE.DataTexture {
  const n = 256, d = new Uint8Array(n * n * 4);
  const layer = (x: number, y: number, cells: number, s: number) => {
    const u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
    const a = fx * fx * (3 - 2 * fx), b = fy * fy * (3 - 2 * fy), at = (p: number, q: number) => hash(p % cells, q % cells, s);
    return mix(mix(at(i, j), at(i + 1, j), a), mix(at(i, j + 1), at(i + 1, j + 1), a), b);
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) [4, 9, 24, 64].forEach((base, c) => {
    let v = 0, amp = 0.5, cells = base, sum = 0;
    for (let o = 0; o < 5 && cells <= 128; o++) { v += amp * layer(x, y, cells, 7 + c * 10 + o); sum += amp; amp *= 0.5; cells *= 2; }
    d[(y * n + x) * 4 + c] = clamp((v / sum - 0.5) * 1.35 + 0.5) * 255;
  });
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/* The same air on the CPU, just enough of it to colour the lights. */
const RAY = [7.1e-6, 17.4e-6, 33.3e-6]; // ozone folded in
export function sunThrough(y: number): [number, number, number] {
  const RG = 6371e3, p = [0, RG + 300], c = Math.sqrt(Math.max(0, 1 - y * y)), b = p[1] * y;
  const end = -b + Math.sqrt(Math.max(0, b * b - p[1] * p[1] + 6451e3 ** 2));
  let r = 0, m = 0;
  for (let i = 0; i < 24; i++) {
    const a0 = (i / 24) ** 2, a1 = ((i + 1) / 24) ** 2, t = ((a0 + a1) / 2) * end, h = Math.hypot(c * t, p[1] + y * t) - RG;
    r += Math.exp(-Math.max(h, 0) / 8000) * (a1 - a0) * end; m += Math.exp(-Math.max(h, 0) / 1500) * (a1 - a0) * end;
  }
  return RAY.map((k) => Math.exp(-k * r - 6.6e-6 * m)) as [number, number, number];
}

const NIGHT_SKY = 'vec3(.0065,.0125,.029)';

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  readonly fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  exposure = 1;
  /** 0 to 24. */
  hour = 6.4;
  private lut = new THREE.WebGLRenderTarget(256, 96, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
  private pass = fullscreen(`varying vec2 vUv; uniform vec3 uTrueSun; uniform float uNight; ${SCATTER}
    void main(){ float a = (vUv.x - .5) * 6.2831853, y = clamp((vUv.y - .004) / .992, 0., 1.); y *= y; float c = sqrt(max(0., 1. - y * y));
      vec3 col = scatter(vec3(cos(a) * c, y, sin(a) * c), uTrueSun, ${E_SUN.toFixed(1)});
      gl_FragColor = vec4(col + ${NIGHT_SKY} * uNight * (1.25 - .7 * y), 1.); }`, { uTrueSun: air.uTrueSun, uNight: air.uNight });
  private lastSun = new THREE.Vector3();
  private view = { uCam: { value: new THREE.Matrix4() }, uTan: { value: new THREE.Vector2() }, uRing: { value: new THREE.Vector3(0.38, 0.52, -0.76).normalize() } };

  constructor() {
    air.tNoise.value = noiseTexture();
    air.tSky.value = this.lut.texture;
    const m = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { ...air, ...this.view },
      vertexShader: 'varying vec2 vN; void main(){ vN = position.xy; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 vN; uniform mat4 uCam; uniform vec2 uTan; uniform vec3 uRing; ${AIR}
        float h31(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        void main(){
          vec3 d = normalize(mat3(uCam) * vec3(vN * uTan, -1.));
          vec3 col = skyLight(d); float mu = dot(d, uTrueSun), up = smoothstep(-.02, .06, d.y);
          // Stars
          vec3 g = d * 190., id = floor(g); float r = h31(id);
          if (r > .982) { vec3 c = id + .5 + (vec3(h31(id + 7.), h31(id + 13.), h31(id + 29.)) - .5) * .6; float q = length(g - c);
            col += (r > .9975 ? 1.6 : .45) * smoothstep(.34, .0, q) * mix(vec3(1., .82, .66), vec3(.7, .84, 1.), h31(id + 3.)) * uNight * up * .5; }
          // The band: this world once had another moon.
          float b = dot(d, uRing) + .16, w = .085; float in1 = smoothstep(w, w - .004, abs(b));
          if (in1 > 0.) { float t = b / w; float lines = .35 + .65 * texture2D(tNoise, vec2(t * .43 + .2, .37)).b * (.5 + texture2D(tNoise, vec2(t * 1.9, .81)).a);
            lines *= smoothstep(.02, .07, abs(t - .28)) * smoothstep(1., .75, abs(t));
            float day = .035 + .02 * max(uTrueSun.y, 0.);
            col += in1 * lines * mix(vec3(1., .93, .84) * day * 5., vec3(.72, .74, .8) * .2, uNight) * smoothstep(0., .3, d.y); }
          // Sun
          vec3 st = exp(-vec3(.12, .3, .72) / max(d.y + .02, .02));
          col += st * (smoothstep(.99985, .99993, mu) * 260. + pow(max(mu, 0.), 900.) * 1.6) * smoothstep(-.012, .004, d.y);
          // Clouds, on a shell that curves down to the horizon
          if (d.y > .004) {
            float R = ${PLANET.toFixed(1)}, hh = CLOUDS - uEye.y, bq = R * d.y, t = -bq + sqrt(bq * bq + 2. * R * hh);
            vec2 p = uEye.xz + d.xz * t + uOrigin; float c = cloudAt(p);
            if (c > .002) {
              float ahead = cloudAt(p + uSun.xz / max(uSun.y, .2) * 200.);
              float lit = exp(-ahead * 1.5) * .75 + .25; float rim = pow(max(dot(d, uSun), 0.), 10.) * (1. - c) * 2.4;
              vec3 cc = uCloudShade + uCloudLight * (lit * (.55 + .45 * (1. - c)) + rim);
              vec3 T = exp(-t * vec3(1.9e-5, 2.7e-5, 4.2e-5)); cc = cc * T + col * (1. - T);
              col = mix(col, cc, c * .93 * smoothstep(.004, .05, d.y));
            }
          }
          gl_FragColor = vec4(col, 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 10, far: 1700 });
    this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.3;
  }

  update(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, focus: THREE.Vector3) {
    // The sun rises in the east (+x) and leans south.
    const a = ((this.hour - 6) / 12) * Math.PI, s = air.uTrueSun.value.set(Math.cos(a), Math.sin(a) * 0.86, Math.sin(a) * 0.5 + 0.12).normalize();
    const night = 1 - smooth(-0.16, 0.03, s.y);
    air.uNight.value = night;
    const [r, g, b] = sunThrough(Math.max(s.y, -0.02)), up = smooth(-0.045, 0.03, s.y);
    const light = air.uSun.value;
    if (s.y > -0.05) light.copy(s); else light.set(-s.x * 0.8, Math.max(0.35, -s.y), 0.35 - s.z).normalize(); // moonlight
    light.y = Math.max(light.y, 0.012);
    const col = air.uSunColor.value;
    if (s.y > -0.05) col.setRGB(r * up, g * up, b * up).multiplyScalar(E_SUN * 0.82);
    else col.setRGB(0.2, 0.28, 0.46).multiplyScalar(smooth(-0.05, -0.2, s.y));
    this.sun.color.copy(col); this.sun.intensity = 1;

    const day = smooth(-0.13, 0.35, s.y), warm = smooth(0.3, 0.02, s.y) * (1 - night);
    this.fill.color.setRGB(mix(0.05, 1.5, day) + warm * 0.55, mix(0.075, 2.15, day) + warm * 0.3, mix(0.15, 3.3, day) + warm * 0.28);
    this.fill.groundColor.setRGB(mix(0.02, 0.95, day) + warm * 0.2, mix(0.026, 0.8, day) + warm * 0.1, mix(0.045, 0.6, day));
    air.uCloudLight.value.copy(col).multiplyScalar(0.105);
    air.uCloudShade.value.copy(this.fill.color).multiplyScalar(0.16);
    this.exposure = mix(2.1, mix(0.8, 0.62, smooth(0.03, 0.4, s.y)), smooth(-0.17, 0.06, s.y));

    this.sun.target.position.copy(focus); this.sun.target.updateMatrixWorld();
    this.sun.position.copy(focus).addScaledVector(light, 800);
    this.view.uCam.value.copy(camera.matrixWorld);
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    this.view.uTan.value.set(tan * camera.aspect, tan);
    if (this.lastSun.distanceToSquared(s) > 2e-6) {
      this.lastSun.copy(s);
      const old = renderer.getRenderTarget();
      renderer.setRenderTarget(this.lut);
      renderer.render(this.pass.scene, camera);
      renderer.setRenderTarget(old);
    }
  }
}

interface Patch { key: string; vertex?: string; vertexHead?: string; head?: string; color?: string; normal?: string; glow?: string; uniforms?: Record<string, THREE.IUniform>; far?: boolean }

/** Put a standard lit material into this world's air: cloud and mountain shadow, haze, and custom surface code. */
export function inAir<M extends THREE.MeshLambertMaterial>(m: M, p: Patch): M {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, air, p.uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vP; varying vec3 vL;\n${p.vertexHead ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${p.vertex ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vP = (modelMatrix * wp).xyz; vL = transformed;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vP; varying vec3 vL;\n${AIR}\n${p.head ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 glow = vec3(0.);\n${p.color ?? ''}`)
      .replace('#include <normal_fragment_maps>', p.normal ?? '')
      .replace('#include <emissivemap_fragment>', `${p.glow ?? ''}\ntotalEmissiveRadiance += glow;`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= cloudShadow(vP) * landShadow(vP);'))
      .replace('#include <opaque_fragment>', 'outgoingLight = throughAir(outgoingLight, vP);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => p.key;
  return m;
}
