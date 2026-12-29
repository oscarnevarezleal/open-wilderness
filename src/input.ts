import type { Intent } from './traveller';

/** Keyboard and mouse, or two thumbs. Dragging looks around wherever the pointer cannot be captured. */
export class Input {
  enabled = false;
  readonly touch = matchMedia('(pointer: coarse)').matches;
  onKey: (code: string) => void = () => {};
  onLook: (dx: number, dy: number) => void = () => {};
  /** Seconds since anything was pressed or moved. */
  still = 0;
  private keys = new Set<string>();
  private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private look: { id: number; x: number; y: number } | null = null;
  private leap = false;
  private held = false;

  constructor(surface: HTMLElement, jump: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) { if (e.code === 'Space') this.leap = true; this.onKey(e.code); }
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    jump.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.leap = this.held = true; });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) jump.addEventListener(n, () => { this.held = false; });
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType !== 'mouse' && e.clientX < innerWidth / 2 && !this.stick) { this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; return; }
      this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
      if (e.pointerType === 'mouse') void Promise.resolve(surface.requestPointerLock?.()).catch(() => {});
    });
    addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement === surface) this.turn(e.movementX * 0.0022, e.movementY * 0.0018);
      else if (this.stick?.id === e.pointerId) { this.stick.dx = clamp((e.clientX - this.stick.x) / 55); this.stick.dy = clamp((e.clientY - this.stick.y) / 55); }
      else if (this.look?.id === e.pointerId) { this.turn((e.clientX - this.look.x) * 0.005, (e.clientY - this.look.y) * 0.004); this.look.x = e.clientX; this.look.y = e.clientY; }
    });
    for (const n of ['pointerup', 'pointercancel'] as const) addEventListener(n, (e) => { if (this.stick?.id === e.pointerId) this.stick = null; if (this.look?.id === e.pointerId) this.look = null; });
  }

  private turn(dx: number, dy: number) { this.still = 0; this.onLook(dx, dy); }

  read(dt: number): Intent {
    const on = (...c: string[]) => (this.enabled && c.some((k) => this.keys.has(k)) ? 1 : 0);
    const jump = this.leap && this.enabled;
    this.leap = false;
    const i = {
      x: this.stick?.dx ?? on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), y: this.stick ? -this.stick.dy : on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'),
      jump, hold: !!on('Space') || this.held, fast: !!on('ShiftLeft', 'ShiftRight') || (!!this.stick && this.stick.dy < -0.95),
    };
    this.still = i.x || i.y || i.jump || i.hold ? 0 : this.still + dt;
    return i;
  }
  get resting() { return this.enabled && this.keys.has('KeyR'); }
}
const clamp = (v: number) => Math.max(-1, Math.min(1, v));
