import * as THREE from 'three';

export const NIGHT = new THREE.Color(0x0b121d);
export const VOID = new THREE.Color(0xe9e9e6);
export const FOG = NIGHT.clone();
export const time = { value: 0 };
/** 0 is the sodium-lit night, 1 the white void that running hard enough breaks into. */
export const white = { value: 0 };

const NOISE = /* glsl */ `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<4;i++){ s += a*vn(p); p = p*2.03+17.; a *= .5; } return s; }
`;

// Houses keep a trace of tone in the void, like a pencil drawing; the ground goes blank.
const PAPER = `
  float lum = dot(diffuseColor.rgb, vec3(.3, .6, .1));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72 + .22 * smoothstep(0., .4, lum)), uWhite);
  rough = mix(rough, 1., uWhite); glow *= 1. - uWhite;
`;

/** Patch a standard material's albedo (and roughness) with GLSL that can see world position and uv. */
function surface(params: THREE.MeshStandardMaterialParameters, body: string, seeded = false) {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = (s) => {
    s.uniforms.uWhite = white;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec2 vS; ${seeded ? 'attribute float aSeed; varying float vSeed;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvW = (modelMatrix * vec4(position,1.)).xyz; vS = uv; ${seeded ? 'vSeed = aSeed;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWhite; varying vec3 vW; varying vec2 vS; ${seeded ? 'varying float vSeed;' : ''}\n${NOISE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat rough = roughness; vec3 glow = vec3(0.);\n' + body + PAPER)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow;');
  };
  m.customProgramCacheKey = () => body;
  return m;
}

export const ground = surface({ color: 0xffffff, roughness: 1 }, /* glsl */ `
  float n = fbm(vW.xz * .09), d = fbm(vW.xz * 1.7);
  diffuseColor.rgb = mix(vec3(.115,.12,.062), vec3(.25,.205,.12), smoothstep(.25,.7,n)) * (.55 + d * .9);
`);

export const sidewalk = surface({ color: 0xffffff, depthWrite: false }, /* glsl */ `
  float slab = smoothstep(.0,.03, abs(fract(vS.y / 1.6) - .5) - .47);
  diffuseColor.rgb = vec3(.33,.31,.28) * (.75 + .4 * fbm(vW.xz * 1.3)) * (1. - slab * .35);
  rough = .85;
`);

export const road = surface({ color: 0xffffff, depthWrite: false }, /* glsl */ `
  float puddle = smoothstep(.47,.62, fbm(vW.xz * .16 + 9.));
  float grit = vn(vW.xz * 14.);
  diffuseColor.rgb = vec3(.085,.083,.085) * (.75 + .5 * grit) * mix(1.2, .55, puddle);
  float dash = step(abs(vS.x), .07) * step(fract(vS.y / 9.), .36) * (.5 + .5 * grit);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.5,.45,.33), dash * .7);
  rough = mix(.72, .1, puddle);
`);

export const path = surface({ color: 0xffffff, depthWrite: false }, /* glsl */ `
  diffuseColor.rgb = vec3(.29,.25,.2) * (.6 + .7 * fbm(vW.xz * 1.1));
  rough = .95;
`);

export const wall = surface({ color: 0xffffff, side: THREE.DoubleSide }, /* glsl */ `
  float s = floor(vSeed * 255. + .5) / 255.; // interpolation jitter would speckle the hashes below
  vec3 paint = s < .3 ? vec3(.5,.47,.41) : s < .55 ? vec3(.34,.35,.35) : s < .8 ? vec3(.27,.2,.165) : vec3(.4,.38,.28);
  float boards = .88 + .12 * smoothstep(.0,.12, fract(vS.y * 4.));
  diffuseColor.rgb = paint * boards * (.7 + .5 * fbm(vS * .6 + s * 50.));
  vec2 cell = vec2(vS.x / 3.1, vS.y / 2.9), id = floor(cell), f = fract(cell);
  float frame = step(.24, f.x) * step(f.x, .76) * step(.3, f.y) * step(f.y, .82);
  float pane = step(.28, f.x) * step(f.x, .72) * step(.34, f.y) * step(f.y, .78) * step(.025, abs(f.x - .5));
  float r = h21(id * .37 + floor(s * 255.) * 1.7);
  frame *= step(.22, r); pane *= step(.22, r);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.55,.53,.48), frame);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.03,.035,.04), pane);
  rough = mix(.9, .12, pane);
  glow = vec3(1.,.58,.22) * pane * step(.84, r) * (.5 + .9 * f.y);
`, true);

export const roof = surface({ color: 0xffffff, side: THREE.DoubleSide }, /* glsl */ `
  float shingle = .8 + .2 * h21(floor(vec2(vS.x * 3., vS.y * 5.)));
  diffuseColor.rgb = mix(vec3(.13,.12,.12), vec3(.19,.13,.1), step(.6, vSeed)) * shingle * (.7 + .6 * fbm(vW.xz * .8));
  rough = .8;
`, true);

export const pole = new THREE.MeshStandardMaterial({ color: 0x2b241e, roughness: 1 });
export const lampGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.2, 1.1) });
export const wire = new THREE.LineBasicMaterial({ color: 0x1b1a1a, transparent: true, opacity: 0.7 });

/** Trees and letters share this: vertices collapse onto their branch until growth reaches them. */
function growVertex(s: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }) {
  s.uniforms.uTime = time;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', `#include <common>
      attribute vec3 aCenter; attribute float aT; attribute float aBirth; uniform float uTime;`)
    .replace('#include <begin_vertex>', `
      float g = clamp((uTime - aBirth) / 5.5, 0., 1.); g = 1. - pow(1. - g, 2.6);
      float k = clamp((g * 1.32 - aT) / .32, 0., 1.);
      k = k * (1. + 1.1 * (1. - k) * k * 2.); // overshoot slightly, like something bursting
      vec3 transformed = mix(aCenter, position, k);
      float ph = instanceMatrix[3].x * .3 + instanceMatrix[3].z * .2;
      float sway = position.y * position.y * .0011 + aT * .02;
      transformed.x += sin(uTime * 1.1 + ph) * sway;
      transformed.z += cos(uTime * .9 + ph + position.x) * sway;`);
}

export const tree = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
tree.onBeforeCompile = growVertex;
/** Letters glow like lamplight at night, and turn to ink in the void. */
export const letter = tree.clone();
letter.emissive.set(0xff9a3c);
letter.onBeforeCompile = growVertex;
export const treeDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
treeDepth.onBeforeCompile = growVertex;

export const sky = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uTime: time, uFog: { value: FOG }, uWhite: white },
  vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position = p.xyww; }`,
  fragmentShader: `uniform float uTime, uWhite; uniform vec3 uFog; varying vec3 vD; ${NOISE}
    void main(){
      vec3 d = normalize(vD); float y = max(d.y, 0.);
      vec2 p = d.xz / (y + .18);
      float cl = fbm(p * 1.1 + uTime * .008), cl2 = fbm(p * 2.6 - uTime * .012 + cl);
      vec3 c = mix(uFog, vec3(.010,.018,.036), smoothstep(0., .5, y));
      // Low cloud catching the town's sodium light.
      c += vec3(.20,.105,.035) * smoothstep(.35,.8,cl) * smoothstep(.0,.12,y) * (1. - smoothstep(.12,.65,y)) * .6;
      c += vec3(.03,.045,.07) * smoothstep(.45,.8,cl2) * smoothstep(.1,.5,y);
      vec3 v = mix(uFog, vec3(1.), smoothstep(0., .4, y));
      gl_FragColor = vec4(mix(c, v, uWhite), 1.);
    }`,
});

/** Soft halo round each street lamp. */
export const halo = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uWhite: white, uScale: { value: 900 } },
  vertexShader: `uniform float uScale; varying float vF; void main(){
    vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m;
    gl_PointSize = min(uScale * 5.5 / -m.z, 420.); vF = exp(m.z * .006); }`,
  fragmentShader: `uniform float uWhite; varying float vF; void main(){
    float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard;
    float a = pow(1. - r, 3.) * .5 + pow(1. - r, 14.) * 2.;
    gl_FragColor = vec4(vec3(1.,.55,.18) * a * vF * (1. - uWhite), 1.); }`,
});

/** Paper-like pieces of ground thrown up as a tree breaks through. */
export const shard = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 1 });
shard.onBeforeCompile = (s) => {
  s.uniforms.uTime = time; s.uniforms.uWhite = white;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aVel; uniform float uTime;')
    .replace('#include <begin_vertex>', `
      float age = uTime - aVel.w, life = age < 0. || age > 4. ? 0. : 1. - smoothstep(3., 4., age);
      vec3 transformed = position * life; float q = age * (3. + aVel.x);
      transformed.yz = mat2(cos(q), -sin(q), sin(q), cos(q)) * transformed.yz;
      transformed += vec3(aVel.x * age, max(.03, aVel.y * age - 4.9 * age * age), aVel.z * age);`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uWhite;')
    .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vec3(.12,.1,.09), vec3(.8), uWhite);');
};
