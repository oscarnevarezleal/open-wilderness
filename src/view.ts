import * as THREE from 'three';
import * as mat from './world/materials';

const LAMPS = 8;

interface Pane { el: HTMLElement; body: HTMLElement; target: THREE.WebGLRenderTarget; camera: THREE.PerspectiveCamera; quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; at: number; closed: boolean; open: boolean }

const POST = /* glsl */ `
  uniform sampler2D tMap; uniform float uTime, uWhite, uSpeed, uMain, uAspect, uFade; varying vec2 vUv;
  float hash(vec2 p, float k){ uvec3 v = uvec3(uint(p.x), uint(p.y), uint(k)); v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; return float(v.x) / 4294967295.; }
  vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
  void main(){
    vec2 c = vUv - vec2(.5, .47); float r = length(c * vec2(uAspect, 1.));
    vec3 col = vec3(0.);
    // Asphalt smears past at speed; the middle of the frame stays sharp.
    float smear = uMain * uSpeed * smoothstep(.25, 1., r) * .055, j = hash(gl_FragCoord.xy, uTime * 60.);
    for (int i = 0; i < 7; i++) col += texture2D(tMap, vUv - c * smear * (float(i) + j) / 7.).rgb;
    col /= 7.;
    vec3 night = aces(col * 1.5);
    night = mix(night, night * night * (3. - 2. * night), .35);
    float l = dot(night, vec3(.3,.6,.1));
    night = mix(night + vec3(-.004,.004,.018) * (1. - l), night * vec3(1.06,1.,.9), l);
    night *= 1. - .62 * smoothstep(.35, 1.15, r) * uMain;
    vec3 day = pow(clamp(mix(vec3(dot(col, vec3(.3,.6,.1))), col, .7), 0., 1.), vec3(.95));
    day *= 1. - .1 * smoothstep(.5, 1.2, r) * uMain;
    col = mix(night, day, smoothstep(0., 1., uWhite));
    col = pow(max(col, 0.), vec3(1./2.2));
    col += (hash(gl_FragCoord.xy, uTime * 24. + 7.) - .5) * mix(.075, .035, uWhite);
    gl_FragColor = vec4(col * uFade, 1.);
  }`;

/** Renders the world, plus a few browser windows that are really live cameras. */
export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.1, 900);
  yaw = 0;
  pitch = 0.12;
  fade = 0;
  windowsOn = true;
  private target: THREE.WebGLRenderTarget;
  private flat = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private screen = new THREE.Scene();
  private main: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private panes: Pane[] = [];
  private turn = 0;
  private moon = new THREE.DirectionalLight(0x8fa9d8, 0.55);
  private sky = new THREE.HemisphereLight(0x3a5078, 0x1a1410, 1.0);
  private lamps = Array.from({ length: LAMPS }, () => new THREE.PointLight(0xff9a3c, 0, 34, 1.7));
  private skyDome = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 16), mat.sky);
  private scale = Math.min(devicePixelRatio, 1.5);
  private slow = 0;
  private boom = 5;

  constructor(canvas: HTMLCanvasElement, holder: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.main = this.quad(this.target, 1);
    this.screen.add(this.main);

    this.scene.fog = new THREE.FogExp2(0, 0.0075);
    this.scene.fog.color = mat.FOG;
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    Object.assign(this.moon.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 220 });
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.05;
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = 10;
    this.scene.add(this.moon, this.moon.target, this.sky, this.skyDome, ...this.lamps);

    const spec: [string, number, string][] = [
      ['above', 0.12, 'left:2.5vw;top:13vh;width:21vw;height:30vh'],
      ['the runner', 0.32, 'right:2.5vw;top:11vh;width:25vw;height:25vh'],
      ['flock', 0.55, 'right:5vw;bottom:15vh;width:20vw;height:27vh'],
    ];
    for (const [title, at, css] of spec) {
      const el = document.createElement('div');
      el.className = 'pane';
      el.style.cssText = css;
      el.innerHTML = `<header><span>${title}</span><button aria-label="Close the ${title} window">×</button></header><div></div>`;
      holder.append(el);
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });
      const quad = this.quad(target, 0);
      quad.visible = false;
      this.screen.add(quad);
      const pane: Pane = { el, body: el.lastElementChild as HTMLElement, target, camera: new THREE.PerspectiveCamera(50, 1, 0.1, 900), quad, at, closed: false, open: false };
      el.querySelector('button')!.onclick = () => { pane.closed = true; };
      drag(el);
      this.panes.push(pane);
    }
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  private quad(t: THREE.WebGLRenderTarget, main: number) {
    const m = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, fragmentShader: POST,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      uniforms: { tMap: { value: t.texture }, uTime: mat.time, uWhite: mat.white, uSpeed: { value: 0 }, uMain: { value: main }, uAspect: { value: 1 }, uFade: { value: 1 } },
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0), m);
    q.renderOrder = main ? 0 : 1;
    q.frustumCulled = false;
    return q;
  }

  private resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.scale);
    this.renderer.setSize(w, h, false);
    this.target.setSize(Math.ceil(w * this.scale), Math.ceil(h * this.scale));
    this.camera.aspect = w / h;
    this.main.material.uniforms.uAspect.value = w / h;
    this.main.scale.set(w, h, 1);
    this.flat.right = w; this.flat.top = h;
    this.flat.updateProjectionMatrix();
    mat.halo.uniforms.uScale.value = h * this.scale;
  }

  reopen() { for (const p of this.panes) p.closed = false; }

  /** Hold a steady frame rate by trading resolution. */
  private pace(dt: number) {
    this.slow = this.slow * 0.97 + dt * 0.03;
    if (this.slow > 1 / 38 && this.scale > 0.6) { this.scale *= 0.85; this.slow = 1 / 60; this.resize(); }
  }

  update(dt: number, at: THREE.Vector3, heading: number, speed: number, momentum: number, flock: THREE.Vector3,
    near: { p: THREE.Vector3; d: number }[], blocked: (x: number, z: number) => boolean) {
    const w = mat.white.value, t = mat.time.value;
    mat.FOG.lerpColors(mat.NIGHT, mat.VOID, w);
    this.moon.color.set(0x8fa9d8).lerp(new THREE.Color(0xffffff), w);
    this.moon.intensity = 0.55 + w * 1.3;
    this.sky.intensity = 1.0 + w * 1.4;
    this.sky.color.set(0x3a5078).lerp(new THREE.Color(0xffffff), w);
    this.sky.groundColor.set(0x1a1410).lerp(new THREE.Color(0xd8d8d4), w);
    const far = near.length === LAMPS ? near[LAMPS - 1].d : 130;
    this.lamps.forEach((l, i) => {
      const n = near[i];
      // Fade at the edge of the set, so a lamp never snaps on or off.
      l.intensity = n ? 95 * (1 - w) * THREE.MathUtils.clamp((far - n.d) / 14 + (near.length < LAMPS ? 1 : 0), 0, 1) : 0;
      if (n) l.position.copy(n.p);
    });
    this.moon.target.position.copy(at);
    this.moon.position.set(at.x - 45, 85, at.z + 38);

    // The camera hangs low behind the shoulder and drops back as you speed up.
    const rate = Math.min(1, speed / 11), cp = Math.cos(this.pitch), sway = Math.sin(t * 5) * 0.02 * rate;
    const dir = new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    let reach = 3.6 + rate * 2.2;
    for (let d = 0.6; d < reach; d += 0.4) if (blocked(at.x + dir.x * d, at.z + dir.z * d)) { reach = Math.max(0.9, d - 0.5); break; }
    this.boom += (reach - this.boom) * (reach < this.boom ? 1 : 1 - Math.exp(-dt * 2.5));
    const eye = at.clone().add(new THREE.Vector3(0, 1.45, 0));
    this.camera.position.copy(eye).addScaledVector(dir, this.boom);
    this.camera.position.y = Math.max(0.35, this.camera.position.y + sway);
    this.camera.lookAt(eye.x + Math.sin(this.yaw) * 3, eye.y - this.pitch * 2 + 0.1, eye.z + Math.cos(this.yaw) * 3);
    this.camera.fov += (56 + rate * 14 - this.camera.fov) * (1 - Math.exp(-dt * 3));
    this.camera.updateProjectionMatrix();

    const [above, face, birds] = this.panes.map((p) => p.camera);
    above.position.set(at.x, 62 + Math.sin(t * 0.2) * 8, at.z);
    above.up.set(Math.sin(heading), 0, Math.cos(heading));
    above.lookAt(at.x, 0, at.z);
    const a = heading + Math.sin(t * 0.25) * 0.5;
    face.position.set(at.x + Math.sin(a) * 2.6, 0.75 + at.y, at.z + Math.cos(a) * 2.6);
    face.lookAt(at.x, at.y + 1.25, at.z);
    birds.position.copy(flock).add(new THREE.Vector3(-Math.sin(heading) * 9, 5, -Math.cos(heading) * 9));
    birds.lookAt(at.x + Math.sin(heading) * 12, 0, at.z + Math.cos(heading) * 12);

    for (const p of this.panes) {
      // A window closes only after a real slowdown, so it never flickers at its threshold.
      p.open = this.windowsOn && !p.closed && momentum > (p.open ? p.at * 0.5 : p.at);
      p.el.classList.toggle('open', p.open);
    }
    this.main.material.uniforms.uSpeed.value = rate * rate;
    this.main.material.uniforms.uFade.value = this.fade;
    this.pace(dt);
  }

  render() {
    const r = this.renderer;
    r.shadowMap.needsUpdate = true;
    this.shoot(this.target, this.camera);
    // One window per frame: they are glimpses, and need not run at full rate.
    const open = this.panes.filter((p) => p.open);
    if (open.length) {
      const p = open[this.turn++ % open.length], b = p.body.getBoundingClientRect();
      const w = Math.max(1, Math.round(b.width * this.scale)), h = Math.max(1, Math.round(b.height * this.scale));
      if (p.target.width !== w || p.target.height !== h) p.target.setSize(w, h);
      p.camera.aspect = w / h;
      p.camera.updateProjectionMatrix();
      this.shoot(p.target, p.camera);
    }
    for (const p of this.panes) {
      p.quad.visible = p.open && p.target.width > 1;
      if (!p.quad.visible) continue;
      const b = p.body.getBoundingClientRect();
      p.quad.position.set(b.left, innerHeight - b.bottom, 0);
      p.quad.scale.set(b.width, b.height, 1);
      p.quad.material.uniforms.uFade.value = this.fade;
    }
    r.setRenderTarget(null);
    r.clear();
    r.render(this.screen, this.flat);
  }

  private shoot(target: THREE.WebGLRenderTarget, camera: THREE.Camera) {
    this.skyDome.position.copy(camera.position);
    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    this.renderer.render(this.scene, camera);
  }
}

function drag(el: HTMLElement) {
  const bar = el.querySelector('header')!;
  bar.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).tagName === 'BUTTON') return;
    const b = el.getBoundingClientRect(), ox = e.clientX - b.left, oy = e.clientY - b.top;
    bar.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => Object.assign(el.style, { left: `${m.clientX - ox}px`, top: `${m.clientY - oy}px`, right: 'auto', bottom: 'auto', width: `${b.width}px`, height: `${b.height}px` });
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', () => bar.removeEventListener('pointermove', move), { once: true });
  });
}
