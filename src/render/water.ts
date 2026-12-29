import * as THREE from 'three';
import { AIR, air } from './air';

/** One sheet of water to the horizon, in rings that widen with distance. */
export function makeWater(): THREE.Mesh {
  const pos: number[] = [], idx: number[] = [], S = 96, R = 60;
  for (let j = 0; j <= R; j++) { const r = j ? 8 * Math.pow(26000 / 8, (j - 1) / (R - 1)) : 0;
    for (let i = 0; i < S; i++) { const a = (i / S) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      if (j) { const n = (i + 1) % S, o = j * S; idx.push(o - S + i, o - S + n, o + n, o - S + i, o + n, o + i); } } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    transparent: true, uniforms: air, side: THREE.DoubleSide,
    vertexShader: `varying vec3 vP; void main(){ vec3 transformed = position;
      #include <project_vertex>
      vP = (modelMatrix * vec4(position, 1.)).xyz; }`,
    fragmentShader: `varying vec3 vP; ${AIR}
      void main(){
        vec3 v = vP - uEye; float d = length(v); v /= d; vec2 w = vP.xz + uOrigin;
        vec2 e = vec2(1. / 256., 0.), a = w / 64. + uTime * vec2(.012, .007), b = w / 16. - uTime * vec2(.02, .031), c = w / 1024. + uTime * .0012;
        float calm = .12 + .88 * smoothstep(.42, .62, texture2D(tNoise, c).r), fade = exp(-d / 1400.);
        vec2 s = vec2(texture2D(tNoise, a + e).g - texture2D(tNoise, a - e).g, texture2D(tNoise, a + e.yx).g - texture2D(tNoise, a - e.yx).g) * .9
          + vec2(texture2D(tNoise, b + e).b - texture2D(tNoise, b - e).b, texture2D(tNoise, b + e.yx).b - texture2D(tNoise, b - e.yx).b) * .35 * exp(-d / 120.);
        vec3 n = normalize(vec3(-s.x * calm * fade, 1., -s.y * calm * fade)), r = reflect(v, n); r.y = abs(r.y);
        float f = .02 + .98 * pow(1. - max(dot(-v, n), 0.), 5.), sh = cloudShadow(vP) * landShadow(vP);
        vec3 sky = skyLight(r);
        float t = (CLOUDS - vP.y) / max(r.y, .06), cl = cloudAt(w + r.xz * t);
        sky = mix(sky, uCloudShade + uCloudLight * .6, cl * .75 * smoothstep(.02, .2, r.y));
        vec3 deep = vec3(.012, .045, .055) * (uSunColor * .16 * sh * max(uSun.y, .05) + skyLight(vec3(0., 1., 0.)) * 1.6);
        float rough = mix(.0009, .012, calm) + (1. - fade) * .012, g = max(dot(r, uSun), 0.);
        vec3 col = mix(deep, sky, f) + uSunColor * sh * f * exp((g - 1.) / rough) * .55 / (1. + rough * 200.);
        gl_FragColor = vec4(throughAir(col, vP), mix(.62, 1., smoothstep(.02, .4, f)) );
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = 5;
  return mesh;
}
