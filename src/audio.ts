/** A small generative score. Original material: momentum adds layers rather than starting a track. */
const CHORDS = [[50, 57, 62, 65], [46, 53, 62, 65], [53, 60, 64, 69], [48, 55, 62, 64]]; // Dm, Bb, Fmaj7, Csus2
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
const TEMPO = 132, STEP = 60 / TEMPO / 2;

export class Score {
  muted = false;
  private ctx?: AudioContext;
  private out!: GainNode;
  private verb!: ConvolverNode;
  private noise!: AudioBuffer;
  private next = 0;
  private step = 0;

  start() {
    if (this.ctx) return void this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 0.7;
    const comp = ctx.createDynamicsCompressor();
    this.out.connect(comp).connect(ctx.destination);
    const ir = ctx.createBuffer(2, ctx.sampleRate * 2.8, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    }
    this.verb = ctx.createConvolver();
    this.verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    this.verb.connect(wet).connect(this.out);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    this.next = ctx.currentTime + 0.2;
  }

  toggle() {
    this.muted = !this.muted;
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.1);
    return this.muted;
  }

  update(momentum: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.05; // tab was asleep
    for (; this.next < ctx.currentTime + 0.18; this.next += STEP, this.step++) {
      const s = this.step % 16, chord = CHORDS[Math.floor(this.step / 16) % 4], t = this.next, m = momentum;
      if (s === 0) for (const n of chord) this.tone(n + 12, t, STEP * 17, 0.012 + m * 0.022, 'sawtooth', 350 + m * 1700, 0.9);
      if (m > 0.04) this.piano(chord[[3, 2, 3, 1][s % 4]] + (s % 8 === 6 ? 12 : 0), t, 0.05 + m * 0.09);
      else if (s % 8 === 0) this.piano(chord[s ? 2 : 3] + 12, t, 0.05);
      if (m > 0.22 && s % 2 === 0) this.tone(chord[0] - 12, t, STEP * 1.6, 0.13 * m + 0.05, 'triangle', 420, 0.01);
      if (m > 0.4 && s % 4 === 0) this.kick(t, 0.3 + m * 0.35);
      if (m > 0.55 && s % 8 === 4) this.hiss(t, 0.16, 0.2 * m, 1700);
      if (m > 0.7) this.hiss(t, 0.04, 0.05 * m, 7500);
      if (m > 0.8 && s % 4 === 0) this.piano(chord[(s / 4) % 4] + 24, t, 0.07);
    }
  }

  footstep(speed: number) {
    if (this.ctx) this.hiss(this.ctx.currentTime, 0.05, 0.03 + speed * 0.004, 500 + Math.random() * 250);
  }
  wings() {
    if (this.ctx) for (let i = 0; i < 14; i++) this.hiss(this.ctx.currentTime + i * 0.055 + Math.random() * 0.03, 0.05, 0.11 * (1 - i / 14), 900 + Math.random() * 900);
  }
  whistle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(1250, t); o.frequency.exponentialRampToValueAtTime(2100, t + 0.16); o.frequency.exponentialRampToValueAtTime(1500, t + 0.45);
    o.connect(this.env(t, 0.03, 0.45, 0.06)); o.start(t); o.stop(t + 0.5);
  }
  rumble() {
    if (this.ctx) this.hiss(this.ctx.currentTime, 0.7, 0.22, 110);
  }

  private env(t: number, attack: number, len: number, gain: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.connect(this.out); g.connect(this.verb);
    return g;
  }
  private tone(n: number, t: number, len: number, gain: number, type: OscillatorType, cutoff: number, attack: number) {
    const o = this.ctx!.createOscillator(), f = this.ctx!.createBiquadFilter();
    o.type = type; o.frequency.value = hz(n); o.detune.value = Math.random() * 10 - 5; f.frequency.value = cutoff;
    o.connect(f).connect(this.env(t, attack, len, gain)); o.start(t); o.stop(t + len);
  }
  private piano(n: number, t: number, gain: number) {
    this.tone(n, t, 1.1, gain, 'triangle', 1500 + gain * 9000, 0.004);
    this.tone(n + 12, t, 0.5, gain * 0.3, 'sine', 5000, 0.003);
  }
  private kick(t: number, gain: number) {
    const o = this.ctx!.createOscillator();
    o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    o.connect(this.env(t, 0.003, 0.28, gain)); o.start(t); o.stop(t + 0.3);
  }
  private hiss(t: number, len: number, gain: number, freq: number) {
    const b = this.ctx!.createBufferSource(), f = this.ctx!.createBiquadFilter();
    b.buffer = this.noise; b.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    b.connect(f).connect(this.env(t, 0.003, len, gain)); b.start(t, Math.random() * 0.5); b.stop(t + len);
  }
}
