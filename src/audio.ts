import { hash } from './gen/noise';

const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
const SCALE = [0, 2, 3, 7, 9, 12, 14, 15, 19]; // a minor with its sixth raised: open, a little uncertain
const FORMS: Record<string, number[]> = { ring: [0, 7, 14, 21], ribs: [0, 1, 7, 12], shard: [12, 19, 24, 31], stair: [0, 3, 7, 12], tree: [0, 4, 7, 11], hanging: [0, 6, 12, 18], watchers: [0, 5, 7, 12] };

/** Wind, a slow chord that belongs to the land you are in, and a voice for every wonder. All of it generated. */
export class Sound {
  muted = false;
  private ctx?: AudioContext;
  private out!: GainNode;
  private verb!: ConvolverNode;
  private noiseBuf!: AudioBuffer;
  private wind!: { gain: GainNode; filter: BiquadFilterNode; whistle: GainNode; high: BiquadFilterNode };
  private voice!: { gain: GainNode; pan: StereoPannerNode; osc: OscillatorNode[] };
  private chordAt = 0;
  private noteAt = 0;
  private voiceOf = '';

  start() {
    if (this.ctx) return void this.ctx.resume();
    const c = (this.ctx = new AudioContext());
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8;
    this.out.connect(c.createDynamicsCompressor()).connect(c.destination);
    const ir = c.createBuffer(2, c.sampleRate * 5, c.sampleRate);
    for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let l = 0; for (let i = 0; i < d.length; i++) { l += (Math.random() * 2 - 1 - l) * 0.45; d[i] = l * (1 - i / d.length) ** 3.2; } }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.6; this.verb.connect(wet).connect(this.out);
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const n = this.noiseBuf.getChannelData(0); for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    const src = () => { const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; s.start(0, Math.random() * 3); return s; };
    const filter = c.createBiquadFilter(), gain = c.createGain(), high = c.createBiquadFilter(), whistle = c.createGain();
    filter.type = 'lowpass'; filter.frequency.value = 300; gain.gain.value = 0; high.type = 'bandpass'; high.Q.value = 7; whistle.gain.value = 0;
    src().connect(filter).connect(gain).connect(this.out); src().connect(high).connect(whistle).connect(this.out);
    this.wind = { gain, filter, whistle, high };
    const vg = c.createGain(), pan = c.createStereoPanner(); vg.gain.value = 0; vg.connect(pan); pan.connect(this.out); pan.connect(this.verb);
    this.voice = { gain: vg, pan, osc: [0, 1, 2, 3].map((k) => { const o = c.createOscillator(), g = c.createGain(); o.type = k ? 'sine' : 'triangle'; o.detune.value = k * 4 - 6; g.gain.value = 0.3 / (k + 1); o.connect(g).connect(vg); o.start(); return o; }) };
    this.chordAt = c.currentTime + 0.3; this.noteAt = c.currentTime + 5;
  }

  toggle() { this.muted = !this.muted; if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.2); return this.muted; }

  update(s: { speed: number; above: number; altitude: number; flying: boolean; region: number; night: number; near: { form: string; key: string; d: number; scale: number; side: number; woken: boolean } | null }) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, gust = 0.7 + 0.3 * Math.sin(t * 0.31) * Math.sin(t * 0.13 + 1), rush = s.flying ? Math.min(1, s.speed / 85) : 0, open = Math.min(1, Math.max(0, s.altitude) / 900);
    this.wind.gain.gain.setTargetAtTime((0.05 + open * 0.06 + rush * 0.3) * gust, t, 0.4);
    this.wind.filter.frequency.setTargetAtTime(230 + open * 260 + rush * 1500, t, 0.3);
    this.wind.whistle.gain.setTargetAtTime((0.006 + open * 0.02 + rush * 0.035) * gust, t, 0.6);
    this.wind.high.frequency.setTargetAtTime(520 + open * 240 + 160 * Math.sin(t * 0.21) + rush * 500, t, 0.8);
    const root = 38 + [0, 3, 5, 7, -2, 2][Math.floor(hash(s.region, 1, 2) * 6)];
    if (t > this.chordAt) { // one long breath at a time, overlapping
      const len = 15, step = [0, 5, 3, 7][Math.floor(Math.random() * 4)] - (Math.random() < 0.3 ? 12 : 0);
      for (const n of [0, 7, 12, 15 + (Math.random() < 0.5 ? -1 : 2)]) this.pad(root + step + n + 12, t, len * 1.5, 0.022 - s.night * 0.006, 420 + open * 900 + Math.random() * 300);
      this.pad(root + step, t, len * 1.5, 0.05, 160);
      this.chordAt = t + len * (0.8 + Math.random() * 0.5);
    }
    if (t > this.noteAt) {
      const k = Math.floor(Math.random() * SCALE.length), run = Math.random() < 0.45 ? 3 : 1;
      for (let i = 0; i < run; i++) this.bell(root + 36 + SCALE[(k + i * 2) % SCALE.length], t + i * (0.35 + Math.random() * 0.1), 0.035 - i * 0.006);
      this.noteAt = t + 3 + Math.random() * 9;
    }
    // The nearest wonder hums, long before you reach it.
    const n = s.near;
    if (n && n.key !== this.voiceOf) { this.voiceOf = n.key; const b = root + 12; this.voice.osc.forEach((o, i) => o.frequency.setTargetAtTime(hz(b + FORMS[n.form][i] - (n.scale > 300 ? 12 : 0)), t, 0.9)); }
    this.voice.gain.gain.setTargetAtTime(n ? Math.max(0, 1 - n.d / 1500) ** 2 * (n.woken ? 0.09 : 0.15) * (0.7 + 0.3 * Math.sin(t * 0.9)) : 0, t, 0.5);
    this.voice.pan.pan.setTargetAtTime(n ? n.side * 0.8 : 0, t, 0.2);
  }

  wake(form: string, region: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, root = 50 + [0, 3, 5, 7, -2, 2][Math.floor(hash(region, 1, 2) * 6)];
    this.thud(1, 1.4);
    FORMS[form].forEach((n, i) => { this.pad(root + n, t + i * 0.5, 13, 0.06, 1800); this.bell(root + n + 24, t + 0.4 + i * 0.5, 0.08); });
    [0, 7, 12, 19, 24, 31].forEach((n, i) => this.bell(root + 24 + n, t + 3 + i * 0.24, 0.045));
  }
  answer(side: number) { if (!this.ctx) return; const t = this.ctx.currentTime; [0, 7, 12].forEach((n, i) => this.pad(62 + n, t + i * 0.8, 9, 0.028, 900, side)); }
  jump(n: number) { if (!this.ctx) return; const t = this.ctx.currentTime; for (let i = 0; i < n; i++) this.bell(62 + [0, 7, 12][Math.min(2, n - 1)] + i * 12, t + i * 0.06, 0.04); this.puff(0.25, 0.06 * n, 500 + n * 250); }
  fly() { if (!this.ctx) return; const t = this.ctx.currentTime; [0, 7, 12, 16, 19].forEach((n, i) => this.bell(62 + n, t + i * 0.07, 0.05)); this.puff(0.9, 0.4, 420); }
  land(hard: number) { this.thud(Math.min(0.5, 0.08 + hard * 0.02), 0.25); }
  step(wet: boolean) { this.puff(wet ? 0.16 : 0.07, wet ? 0.05 : 0.028, wet ? 1500 : 380 + Math.random() * 200); }
  /** A giant's footfall, some distance off. */
  footfall(d: number, size: number) { if (d < 3200) this.thud((1 - d / 3200) ** 2 * (size / 160), 1.6); }

  private env(t: number, a: number, len: number, g: number, wet = true, side = 0) {
    const e = this.ctx!.createGain(), p = this.ctx!.createStereoPanner(); p.pan.value = side;
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.setTargetAtTime(0, t + a, (len - a) / 4);
    e.connect(p); p.connect(this.out); if (wet) p.connect(this.verb); return e;
  }
  private pad(n: number, t: number, len: number, g: number, cut: number, side = 0) {
    const e = this.env(t, len * 0.35, len, g, true, side), f = this.ctx!.createBiquadFilter(); f.frequency.value = cut; f.connect(e);
    for (const d of [-7, 6]) { const o = this.ctx!.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = d; o.connect(f); o.start(t); o.stop(t + len * 1.2); }
  }
  private bell(n: number, t: number, g: number) { for (const [k, a] of [[1, 1], [2.01, 0.35], [3.98, 0.12]]) { const o = this.ctx!.createOscillator(); o.frequency.value = hz(n) * k; o.connect(this.env(t, 0.006, 3 / k, g * a)); o.start(t); o.stop(t + 4); } }
  private thud(g: number, len: number) {
    if (!this.ctx || g < 0.01) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(); o.frequency.setValueAtTime(62, t); o.frequency.exponentialRampToValueAtTime(27, t + len * 0.5);
    o.connect(this.env(t, 0.01, len, g * 0.8)); o.start(t); o.stop(t + len * 1.5);
  }
  private puff(len: number, g: number, freq: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, b = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(); b.buffer = this.noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.7;
    b.connect(f).connect(this.env(t, len * 0.2, len, g, false)); b.start(t, Math.random() * 3); b.stop(t + len * 1.6);
  }
}
