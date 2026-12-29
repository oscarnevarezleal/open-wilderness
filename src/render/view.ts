import * as THREE from 'three';
import { Sky, air, fullscreen } from './air';
import { useLinearFloat } from './cover';
import { clamp, mix } from '../gen/noise';

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 42000);
  readonly sky = new Sky();
  yaw = 0; pitch = 0.08;
  fade = 0;
  /** Metres of ground shake, from anything heavy. */
  shake = 0;
  private target!: THREE.WebGLRenderTarget;
  private small = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
  private scale = Math.min(devicePixelRatio, 1.5);
  private slow = 1 / 60;
  private boom = 6;
  private lift = 1.9;
  private eye = new THREE.Vector3();
  private bright = fullscreen('varying vec2 vUv; uniform sampler2D tMap; uniform float uExp; void main(){ vec3 c = min(texture2D(tMap, vUv).rgb * uExp, 40.); float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(1.1, 3.2, l), 1.); }', { tMap: { value: null }, uExp: { value: 1 } });
  private shafts = fullscreen(`varying vec2 vUv; uniform sampler2D tMap; uniform vec3 uAt; uniform vec2 uPx;
    void main(){ vec3 c = vec3(0.); for (int i = -4; i <= 4; i++) for (int j = -4; j <= 4; j++) { float w = exp(-float(i * i + j * j) * .13); c += min(texture2D(tMap, vUv + vec2(i, j) * uPx * 1.7).rgb, 6.) * w * .02; }
      vec2 d = (uAt.xy - vUv) / 22.; vec2 p = vUv; vec3 s = vec3(0.); float k = 1.; for (int i = 0; i < 22; i++) { p += d; s += min(texture2D(tMap, p).rgb, 9.) * k; k *= .93; }
      gl_FragColor = vec4(c + s * uAt.z * .016, 1.); }`, { tMap: { value: null }, uAt: { value: new THREE.Vector3() }, uPx: { value: new THREE.Vector2() } });
  private grade = fullscreen(`varying vec2 vUv; uniform sampler2D tMap, tGlow; uniform float uExp, uFade, uTime, uAspect, uNight, uRush;
    float h(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
    vec3 film(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
    void main(){ vec2 c = vUv - .5; vec3 col = vec3(0.); float sm = uRush * dot(c, c) * .05;
      if (sm > .0004) { for (int i = 0; i < 6; i++) col += texture2D(tMap, vUv - c * sm * float(i) / 6.).rgb; col /= 6.; } else col = texture2D(tMap, vUv).rgb;
      col = col * uExp + texture2D(tGlow, vUv).rgb * .85; 
      // Very bright light washes out to a warm white instead of clipping to a flat colour.
      float pk = max(col.r, max(col.g, col.b)); col = mix(col, vec3(1., .93, .82) * dot(col, vec3(.35, .5, .15)) * 1.15, smoothstep(.7, 5., pk) * .72); col = film(col * .92);
      float dim = dot(col, vec3(.2, .6, .2)); col = mix(col, vec3(.62, .8, 1.22) * dim, uNight * .55 * (1. - smoothstep(.1, .5, dim))); // eyes lose colour in the dark
      float l = dot(col, vec3(.3, .6, .1)); col = mix(vec3(l), col, 1.12); col += (vec3(-.012, .0, .022) * (1. - l) + vec3(.018, .006, -.016) * l) * (1. - uNight * .5);
      col *= 1. - .34 * smoothstep(.35, 1.05, length(c * vec2(uAspect, 1.) * .8)); col = pow(max(col, 0.), vec3(1. / 2.2));
      col += (h(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * .018; gl_FragColor = vec4(col * uFade, 1.); }`,
    { tMap: { value: null }, tGlow: { value: null }, uExp: { value: 1 }, uFade: { value: 0 }, uTime: air.uTime, uAspect: { value: 1 }, uNight: air.uNight, uRush: { value: 0 } });

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping; this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    useLinearFloat(this.renderer.extensions.has('OES_texture_float_linear'));
    this.scene.add(this.sky.mesh, this.sky.sun, this.sky.sun.target, this.sky.fill);
    this.scene.matrixWorldAutoUpdate = true;
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize() {
    const w = innerWidth, h = innerHeight, W = Math.max(2, Math.ceil(w * this.scale)), H = Math.max(2, Math.ceil(h * this.scale));
    this.renderer.setPixelRatio(this.scale); this.renderer.setSize(w, h, false);
    this.target?.depthTexture?.dispose(); this.target?.dispose();
    // A float depth buffer, reversed, keeps a pebble at the feet and a peak at twenty kilometres both exact.
    this.target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: this.scale > 1.2 ? 2 : 4, depthTexture: new THREE.DepthTexture(W, H, THREE.FloatType) });
    for (const s of this.small) s.setSize(Math.ceil(W / 4), Math.ceil(H / 4));
    this.shafts.material.uniforms.uPx.value.set(4 / W, 4 / H);
    this.grade.material.uniforms.uAspect.value = w / h;
    this.camera.aspect = w / h;
  }

  private pace(dt: number) {
    this.slow = this.slow * 0.97 + dt * 0.03;
    if (this.slow > 1 / 40 && this.scale > 0.6) { this.scale *= 0.86; this.slow = 1 / 60; this.resize(); }
  }

  /** Follow the traveller. `quiet` is 0..1: how long they have stood still, looking. */
  follow(dt: number, at: THREE.Vector3, s: { speed: number; flying: number; quiet: number; floor: (x: number, z: number) => number; intro: number }) {
    const f = s.flying, rush = clamp((s.speed - 30) / 60) * f, t = air.uTime.value;
    const want = mix(mix(5.4, 7.4, clamp(s.speed / 15)), 8.5 + rush * 4, f) + s.quiet * 9 + s.intro * 7;
    this.boom += (want - this.boom) * (1 - Math.exp(-dt * 1.6));
    this.lift += (mix(1.95, 3.1, f) + s.quiet * 1.6 + s.intro - this.lift) * (1 - Math.exp(-dt * 2));
    const cp = Math.cos(this.pitch), look = new THREE.Vector3(Math.sin(this.yaw) * cp, -Math.sin(this.pitch), Math.cos(this.yaw) * cp), over = 0.75 * (1 - f);
    const e = this.eye.copy(at); e.y += this.lift; e.addScaledVector(look, -this.boom);
    e.x -= Math.cos(this.yaw) * over; e.z += Math.sin(this.yaw) * over;
    e.y = Math.max(e.y, s.floor(e.x, e.z) + 0.7);
    this.shake *= Math.exp(-dt * 2.6);
    const q = Math.min(0.35, this.shake) + rush * 0.012;
    this.camera.position.set(e.x + Math.sin(t * 37) * q * 0.5, e.y + Math.sin(t * 43) * q, e.z + Math.cos(t * 31) * q * 0.5);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(e.x + look.x, e.y + look.y, e.z + look.z);
    this.camera.fov += (60 + rush * 18 - s.quiet * 5 - this.camera.fov) * (1 - Math.exp(-dt * 1.8));
    this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
    air.uEye.value.copy(this.camera.position);
    this.grade.material.uniforms.uRush.value = rush;
    this.pace(dt);
  }

  render(focus: THREE.Vector3) {
    const r = this.renderer, c = this.camera;
    this.sky.update(r, c, focus);
    r.setRenderTarget(this.target); r.clear(); r.render(this.scene, c);
    const pass = (p: ReturnType<typeof fullscreen>, to: THREE.WebGLRenderTarget | null) => { r.setRenderTarget(to); r.render(p.scene, c); };
    this.bright.material.uniforms.tMap.value = this.target.texture; this.bright.material.uniforms.uExp.value = this.sky.exposure;
    pass(this.bright, this.small[0]);
    const sun = air.uTrueSun.value, ahead = sun.dot(c.getWorldDirection(new THREE.Vector3()));
    const at = c.position.clone().addScaledVector(sun, 1000).project(c);
    this.shafts.material.uniforms.uAt.value.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5, clamp((ahead - 0.2) * 1.6) * clamp(sun.y * 20 + 0.6));
    this.shafts.material.uniforms.tMap.value = this.small[0].texture;
    pass(this.shafts, this.small[1]);
    const u = this.grade.material.uniforms; u.tMap.value = this.target.texture; u.tGlow.value = this.small[1].texture; u.uExp.value = this.sky.exposure; u.uFade.value = this.fade;
    pass(this.grade, null);
  }
}
