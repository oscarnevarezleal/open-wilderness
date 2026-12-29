import * as THREE from 'three';
import * as mat from './world/materials';
import { Birds } from './birds';
import { Herd } from './animals';
import { Input } from './input';
import { Letters } from './letters';
import { OsmWorld, geocode } from './world/osm';
import { ProceduralWorld } from './world/procedural';
import { Runner } from './runner';
import { Score } from './audio';
import { Shards } from './world/trees';
import { View } from './view';
import { World } from './world/world';
import { inside } from './world/geometry2d';
import { writeLetter } from './ui/card';
import type { WorldSource } from './world/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = $<HTMLCanvasElement>('world');
const view = new View(canvas, $('panes'));
const input = new Input(canvas);
const runner = new Runner(), birds = new Birds(), herd = new Herd(), shards = new Shards(), score = new Score();
view.scene.add(runner.group, birds.mesh, herd.group, shards.mesh);

let world: World;
let letters: Letters | null = null;
let playing = false, arrived = false, broke = false, met = false, lastUpdate = 0;

/* ---------- words on screen ---------- */
let captionTimer = 0;
function say(text: string, seconds = 5) {
  const el = $('caption');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(captionTimer);
  captionTimer = window.setTimeout(() => el.classList.remove('on'), seconds * 1000);
}

/* ---------- entering a world ---------- */
function enter(source: WorldSource): World {
  world?.group.removeFromParent();
  letters?.group.removeFromParent();
  world = new World(source);
  world.onWake = (s, at) => shards.burst(s, at);
  letters = new Letters(source.key);
  view.scene.add(world.group, letters.group);
  return world;
}

function place(distance: number) {
  const p = world.streetPoint(distance) ?? { x: 0, z: 0, heading: 0 };
  runner.pos.set(p.x, 0, p.z);
  runner.heading = view.yaw = p.heading;
  runner.speed = runner.momentum = 0;
  birds.reset(p.x, p.z, p.heading);
}

async function begin(source: WorldSource) {
  const w = enter(source);
  let trouble = '';
  w.onTrouble = (m) => { trouble = m; };
  await w.prepare(0, 0);
  if (!w.loaded) throw new Error(`The map did not load (${trouble || 'no answer'}). Try again in a minute.`);
  if (w.empty) throw new Error('OpenStreetMap has no streets here yet. Try somewhere nearby.');
  w.onTrouble = () => say('The map ahead is slow to arrive. It will keep trying.');
  place(260);
  playing = true;
  arrived = broke = met = false;
  input.enabled = true;
  $('start').classList.add('gone');
  $('start').inert = true;
  $('hud').hidden = false;
  $('credit').hidden = !(source instanceof OsmWorld);
  canvas.focus();
  say(input.touch ? 'Left thumb runs, right thumb looks. Don’t stop.' : 'W to run. Click, then move or drag the mouse to look. Don’t stop.', 8);
}

async function attempt(job: () => Promise<void>) {
  const controls = $('start').querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button');
  score.start(); // needs the click that got us here
  controls.forEach((c) => { c.disabled = true; });
  try {
    await job();
  } catch (e) {
    $('status').textContent = e instanceof Error ? e.message : String(e);
    enter(new ProceduralWorld(2010));
    place(60);
  } finally {
    controls.forEach((c) => { c.disabled = false; });
  }
}

$('start').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $<HTMLInputElement>('address').value.trim();
  if (!q) { $('status').textContent = 'Type an address first.'; return; }
  void attempt(async () => {
    $('status').textContent = 'Looking for the street…';
    const found = await geocode(q).catch(() => { throw new Error('The address search did not answer. Try again in a minute.'); });
    if (!found) throw new Error('No such place found. Try a street and a town.');
    $('status').textContent = `Building ${found.name}…`;
    await begin(new OsmWorld(found));
  });
});
$('anywhere').addEventListener('click', () => void attempt(() => begin(new ProceduralWorld(Math.floor(Math.random() * 1e6)))));

/* ---------- playing ---------- */
input.onLook = (dx, dy) => {
  view.yaw -= dx;
  view.pitch = THREE.MathUtils.clamp(view.pitch + dy, -0.25, 1.1);
};

async function write() {
  input.enabled = false;
  input.release();
  const strokes = await writeLetter($('card'));
  input.enabled = true;
  if (!strokes) return;
  letters!.plant(strokes, runner.pos.x, runner.pos.z, runner.heading);
  score.rumble();
}

input.onKey = (code) => {
  if (code === 'KeyE') void write();
  else if (code === 'KeyF') { birds.call(); score.whistle(); }
  else if (code === 'KeyV') { view.windowsOn = !view.windowsOn; if (view.windowsOn) view.reopen(); }
  else if (code === 'KeyM') say(score.toggle() ? 'Sound off' : 'Sound on', 1.5);
  else if (code === 'KeyH') place(260);
};
$('touch').addEventListener('click', (e) => {
  const code = (e.target as HTMLElement).dataset.do;
  if (code === 'Space') input.jump(); else if (code) input.onKey(code);
});

runner.onStep = () => score.footstep(runner.speed);
birds.onScatter = () => score.wings();
herd.onAppear = (name) => {
  score.rumble();
  if (!met) { met = true; say(`A ${name} comes together beside you.`, 4); }
};

function play(dt: number) {
  const { pos, momentum, speed } = runner;
  if (momentum > 0.18 && speed > 4) {
    const n = world.wake(pos.x, pos.z, 9 + momentum * 34);
    if (n > 2) score.rumble();
  }
  // The night breaks near the top of a long run, and returns once you let it go.
  const goal = broke ? (momentum > 0.35 ? 1 : 0) : momentum > 0.68 ? 1 : 0;
  if (goal && !broke) broke = true;
  if (!goal && mat.white.value < 0.02) broke = false;
  mat.white.value += Math.sign(goal - mat.white.value) * Math.min(Math.abs(goal - mat.white.value), dt / (calm ? 12 : 5));
  document.body.classList.toggle('white', mat.white.value > 0.5);

  const d = Math.hypot(pos.x, pos.z);
  if (d < 22 && !arrived) {
    arrived = met = true;
    world.wake(0, 0, 150, 0.045);
    birds.call(); herd.summon(); score.rumble();
    say('You’re home. Keep going, or press E to leave a letter.', 9);
  } else if (d > 220) arrived = false;

  if (mat.time.value - lastUpdate > 0.25) {
    lastUpdate = mat.time.value;
    world.update(pos.x, pos.z);
    const turn = Math.atan2(-pos.x, -pos.z) - view.yaw;
    $('home').innerHTML = `<i style="transform:rotate(${-turn}rad)">↑</i>${d < 22 ? 'Home' : `Home, ${Math.round(d)} m`}`;
    $('count').textContent = `${world.woken.toLocaleString()} trees woken`;
  }
}

let last = performance.now();
function tick(dt: number) {
  mat.time.value += dt;
  mat.letter.emissiveIntensity = 0.55 * (1 - mat.white.value);
  runner.update(dt, input.intent(), view.yaw, world);
  if (playing) play(dt);
  else view.yaw += dt * 0.025;
  score.update(runner.momentum);
  birds.update(dt, runner.pos, runner.heading, runner.speed);
  herd.update(dt, runner.momentum, runner.pos, runner.heading, runner.speed, world);
  view.fade = Math.min(1, view.fade + dt / 2);
  const near = world.buildingsNear(runner.pos.x, runner.pos.z);
  view.update(dt, runner.pos, runner.heading, runner.speed, runner.momentum, birds.focus, world.lampsNear(runner.pos.x, runner.pos.z, 8),
    (x, z) => near.some((b) => inside(x, z, b.footprint)));
}
function frame(now: number) {
  tick(Math.min(0.05, (now - last) / 1000));
  last = now;
  view.render();
  requestAnimationFrame(frame);
}

enter(new ProceduralWorld(2010));
void world!.prepare(0, 0).then(() => { place(60); requestAnimationFrame((t) => { last = t; frame(t); }); });
setInterval(() => world.save(), 4000);
addEventListener('pagehide', () => world.save());

if (import.meta.env.DEV) Object.assign(window, { wild: { runner, view, herd, birds, mat, tick, get world() { return world; } } });
