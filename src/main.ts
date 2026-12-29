import * as THREE from 'three';
import { air } from './render/air';
import { Terrain } from './render/terrain';
import { Grass, Props } from './render/cover';
import { makeWater } from './render/water';
import { View } from './render/view';
import { Pool } from './gen/pool';
import { Land, type Kind } from './gen/land';
import { Wonders, placeName, wrap } from './gen/wonders';
import { smooth } from './gen/noise';
import { Colossi } from './colossi';
import { Striders } from './striders';
import { Traveller } from './traveller';
import { Input } from './input';
import { Sound } from './audio';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/* ---------- memory ---------- */
interface Save { seed: number; x: number; z: number; yaw: number; hour: number; woken: string[] }
const KEY = 'open-wilderness:1';
function recall(): Save | null {
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Save | null; return s && Number.isFinite(s.seed + s.x + s.z) && Array.isArray(s.woken) ? s : null; } catch { return null; }
}
const past = recall();
const asked = Number(new URLSearchParams(location.search).get('world'));
let fresh = !past;
const seed = asked || past?.seed || Math.floor(Math.random() * 1e6) + 1;
if (asked && asked !== past?.seed) fresh = true;

/* ---------- the world ---------- */
const land = new Land(seed), plan = new Wonders(land), pool = new Pool(seed);
const view = new View($<HTMLCanvasElement>('world')), terrain = new Terrain(pool), grass = new Grass(pool), props = new Props(pool), water = makeWater();
const you = new Traveller(land), sound = new Sound(), input = new Input($('world'), $('leap'));
const colossi = new Colossi(plan, (x, z) => land.height(x, z, 4), fresh ? [] : past!.woken), striders = new Striders(land);
view.scene.add(terrain.group, grass.mesh, props.group, water, colossi.group, striders.group, you.group, you.streamer);

const stars = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNight: air.uNight, uTime: air.uTime },
  vertexShader: 'uniform float uTime; varying float vB; void main(){ vec4 mvPosition = viewMatrix * vec4(position + cameraPosition, 1.); gl_Position = projectionMatrix * mvPosition; vB = .8 + .2 * sin(uTime * 2. + position.x); gl_PointSize = 16.; }',
  fragmentShader: 'uniform float uNight; varying float vB; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(1.,.9,.72) * vB * (exp(-r * r * 22.) * 2.4 + exp(-r * 4.) * .3 * (1. - r)) * (.02 + .5 * uNight), 1.); }',
}));
stars.frustumCulled = false; stars.renderOrder = -90;
view.scene.add(stars);
/** Each wonder you wake becomes a star, set in the direction it lies from where you began. */
function chart() {
  const p = [...colossi.woken].flatMap((k) => { const [a, b] = k.split(',').map(Number), w = plan.at(a, b); if (!w) return []; const t = Math.atan2(w.z - start.z, w.x - start.x), up = 0.35 + (w.seed % 100) / 130; return new THREE.Vector3(Math.cos(t), up, Math.sin(t)).normalize().multiplyScalar(5000).toArray(); });
  stars.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
}

const start = plan.vantage();
if (fresh) { you.put(start.x, start.z, start.yaw); view.yaw = start.yaw; }
else { you.put(past!.x, past!.z, past!.yaw); view.yaw = past!.yaw; view.sky.hour = past!.hour; }
if (fresh) {
  // Begin with the low sun off to one side of the view: long shadows, and shape to everything.
  const morning = Math.sin(start.yaw) > 0;
  view.sky.hour = Math.abs(Math.sin(start.yaw)) > 0.93 ? (morning ? 17.1 : 6.9) : morning ? 6.75 : 17.25;
}
chart();
const origin = terrain.origin;
function rebase() {
  if (!terrain.rebase(you.x, you.z)) return;
  grass.rebased(origin); props.rebased(origin); colossi.rebased(origin);
}
rebase();

/* ---------- words ---------- */
const lines: { text: string; sub: string; hold: number }[] = [];
let lineFor = 0;
function say(text: string, sub = '', hold = 5) { lines.push({ text, sub, hold }); }
function words(dt: number) {
  lineFor -= dt;
  if (lineFor < 0) $('line').classList.remove('on');
  if (lineFor < -1.2 && lines.length) { const l = lines.shift()!; $('line').querySelector('b')!.textContent = l.text; $('line').querySelector('span')!.textContent = l.sub; $('line').classList.add('on'); lineFor = l.hold; }
}
const SAID: Record<Kind, string[]> = {
  steppe: ['where the wind keeps its name', 'grass, and the memory of roads', 'a country that never closes its eyes'],
  peaks: ['the bones the land was hung on', 'older than the rain', 'where the valleys are always late to morning'],
  dunes: ['a sea that forgot how to be water', 'it moves when no one is counting', 'every footprint a rumour'],
  stonewood: ['a forest that decided to last', 'the trees went first, then the stone', 'pillars holding up nothing you can see'],
  mesas: ['a staircase for something larger', 'cut by a river that has since moved on', 'tables laid, and no one came'],
  drowned: ['a plain the sea never gave back', 'the sky lives here too', 'shallow as a thought'],
};
let country = -1;
const known = new Set<number>();
function whereAmI() {
  const r = land.regionAt(you.x, you.z);
  if (r.id === country) return;
  country = r.id;
  if (!known.has(r.id) && playing) say(placeName(r.id), SAID[r.kind][r.id % 3]);
  known.add(r.id);
}

/* ---------- play ---------- */
let playing = false, last = performance.now(), slowClock = 0, region = 0, flew = false, quiet = 0, intro = 1, draft = 0, time = Math.random() * 500;
you.onJump = (n) => { sound.jump(n); if (n === 2 && !flew) { lines.length = 0; say('Once more', '', 1.6); } };
you.onFly = () => { sound.fly(); if (!flew) { flew = true; lines.length = 0; say('Look where you want to go', input.touch ? 'Hold Leap to climb. Pull back to slow and land.' : 'Space climbs, Shift hurries, S slows you down to land', 8); } };
you.onLand = (v) => { sound.land(v); view.shake += Math.min(0.12, v * 0.004); };
you.onStep = (wet) => sound.step(wet);
striders.onStep = (at, size) => { const d = Math.hypot(at.x - you.x, at.z - you.z); sound.footfall(d, size); if (you.above < 30) view.shake += 0.3 * Math.max(0, 1 - d / 900) ** 2; };
input.onLook = (dx, dy) => { view.yaw -= dx; view.pitch = Math.max(-1.25, Math.min(1.35, view.pitch + dy)); };
input.onKey = (k) => { if (k === 'KeyM') say(sound.toggle() ? 'Silence' : 'Sound', '', 1.2); };

const scenePos = new THREE.Vector3();
function tick(dt: number) {
  time += dt; air.uTime.value = time;
  const i = input.read(dt);
  if (you.flying && Math.abs(i.x) > 0.05) view.yaw -= i.x * dt * 1.1;
  // A day lasts about twenty minutes. Holding R, resting, lets it pour past.
  view.sky.hour = (view.sky.hour + dt * (input.resting ? 0.9 : playing ? 0.02 : 0.004)) % 24;

  const n = colossi.nearest(you.x, you.z);
  draft = Math.max(0, draft - dt);
  const lift = n && draft > 0 && n.d < 90 && you.y < n.c.w.y + 260 ? 42 : 0;
  for (let left = dt; left > 1e-5; left -= 1 / 60) { you.update(Math.min(left, 1 / 60), i, view.yaw, view.pitch, lift); i.jump = false; }
  rebase();
  scenePos.set(you.x - origin.x, you.y, you.z - origin.y);

  if (playing && n && !colossi.woken.has(n.c.w.key) && n.d < Math.max(45, n.c.w.scale * 0.2) && you.above < n.c.w.scale * 0.5) {
    const next = colossi.wake(n.c);
    sound.wake(n.c.w.form, region); view.shake += 0.3; chart(); remember();
    say(n.c.w.name, colossi.woken.size === 1 ? 'It was not asleep. It was waiting.' : `${colossi.woken.size} now know you were here`, 6);
    draft = 12;
    if (next) { setTimeout(() => sound.answer(Math.sin(wrap(Math.atan2(next.w.x - you.x, next.w.z - you.z) - view.yaw)) * -0.8), 7000); say('Far off, something answers', '', 6); }
  }

  slowClock -= dt;
  if (slowClock < 0) {
    slowClock = 0.25;
    whereAmI(); region = country;
    const r = land.regionAt(you.x, you.z), dawn = smooth(9.5, 5.5, view.sky.hour) * smooth(3, 5, view.sky.hour) + smooth(16.5, 19, view.sky.hour) * 0.6;
    air.uMist.value += (r.palette.mist * (0.45 + dawn * 1.5) - air.uMist.value) * 0.06;
    air.uCover.value += (0.42 + 0.3 * Math.sin(time * 0.006 + (r.id % 7)) - air.uCover.value) * 0.03;
  }
  terrain.update(you.x, you.z);
  grass.update(you.x, you.z, scenePos, you.above, origin); props.update(you.x, you.z, origin);
  colossi.update(dt, you.x, you.z, origin, open ? 1 : 6); striders.update(time, you.x, you.z, origin);
  you.animate(dt, origin);
  quiet += ((playing && !you.flying && input.still > 6 ? 1 : 0) - quiet) * (1 - Math.exp(-dt * (input.still > 6 ? 0.35 : 2.5)));
  intro += ((playing ? 0 : 1) - intro) * (1 - Math.exp(-dt * 0.9));
  view.follow(dt, scenePos, { speed: you.speed, flying: you.wing, quiet, intro, floor: (x, z) => you.floor(x + origin.x, z + origin.y) });
  water.position.set(view.camera.position.x, 0, view.camera.position.z);
  const near = n ? { form: n.c.w.form, key: n.c.w.key, d: n.d, scale: n.c.w.scale, woken: n.c.target > 0, side: -Math.sin(wrap(Math.atan2(n.c.w.x - you.x, n.c.w.z - you.z) - view.yaw)) } : null;
  sound.update({ speed: you.speed, above: you.above, altitude: you.y, flying: you.flying, region, night: air.uNight.value, near });
  words(dt);
}

function remember() {
  if (!playing) return;
  try { localStorage.setItem(KEY, JSON.stringify({ seed, x: you.x, z: you.z, yaw: view.yaw, hour: view.sky.hour, woken: [...colossi.woken] } satisfies Save)); } catch { /* storage blocked: the walk still happens */ }
}
setInterval(remember, 5000); addEventListener('pagehide', remember);

let most = 1;
const opened = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  tick(dt);
  if (open) view.render(scenePos); // nothing to see before that, and drawing would only slow the loading
  if (!open) { // hold the curtain until the horizon is there
    most = Math.max(most, pool.waiting);
    $('load').style.transform = `scaleX(${Math.min(1, 1 - pool.waiting / most)})`;
    if ((terrain.settled || pool.waiting < most * 0.08) && !colossi.building || now - opened > 25000) { open = true; terrain.budget = 3; $('title').classList.add('ready'); }
  } else view.fade = Math.min(1, view.fade + dt / 2.5);
  requestAnimationFrame(frame);
}
let open = false;

function begin() {
  if (playing) return;
  sound.start(); playing = true; input.enabled = true; input.still = 0;
  $('title').classList.add('gone'); $('title').inert = true; $('play').hidden = false;
  $('world').focus();
  known.add(land.regionAt(you.x, you.z).id);
  if (fresh) { say(input.touch ? 'Left thumb walks, right thumb looks' : 'W to walk, mouse to look', 'Go towards whatever you like', 6); say(input.touch ? 'Leap, and leap again' : 'Space to leap, and leap again', '', 5); }
  else say(placeName(country), 'You left your footprints here', 4);
}
$('begin').textContent = fresh ? 'Begin' : 'Go on';
$('begin').addEventListener('click', begin);
$('other').hidden = fresh;
$('other').addEventListener('click', () => { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } location.reload(); });
$('place').textContent = placeName(land.regionAt(you.x, you.z).id);
requestAnimationFrame((t) => { last = t; frame(t); });

if (import.meta.env.DEV) Object.assign(window, { wild: { THREE, you, view, land, plan, colossi, striders, terrain, pool, air, tick, input, start, get open() { return open; } } });
