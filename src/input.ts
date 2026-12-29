import type { Intent } from './runner';

/** Keyboard and mouse, or two thumbs. */
export class Input {
  enabled = false;
  readonly touch = matchMedia('(pointer: coarse)').matches;
  onKey: (key: string) => void = () => {};
  onLook: (dx: number, dy: number) => void = () => {};
  private keys = new Set<string>();
  private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private look: { id: number; x: number; y: number } | null = null;
  private hop = false;

  constructor(private surface: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.onKey(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse') {
        this.look = { id: e.pointerId, x: e.clientX, y: e.clientY }; // dragging works where capture is refused
        void Promise.resolve(surface.requestPointerLock?.()).catch(() => {});
        return;
      }
      if (e.clientX < innerWidth / 2 && !this.stick) this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
      else this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement === surface) this.onLook(e.movementX * 0.0024, e.movementY * 0.0018); else if (this.stick?.id === e.pointerId) {
        this.stick.dx = clamp((e.clientX - this.stick.x) / 55); this.stick.dy = clamp((e.clientY - this.stick.y) / 55);
      } else if (this.look?.id === e.pointerId) {
        this.onLook((e.clientX - this.look.x) * 0.006, (e.clientY - this.look.y) * 0.004);
        this.look.x = e.clientX; this.look.y = e.clientY;
      }
    });
    const up = (e: PointerEvent) => {
      if (this.stick?.id === e.pointerId) this.stick = null;
      if (this.look?.id === e.pointerId) this.look = null;
    };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  jump() { this.hop = true; }
  release() {
    this.keys.clear(); this.stick = this.look = null;
    if (document.pointerLockElement === this.surface) document.exitPointerLock();
  }

  intent(): Intent {
    if (!this.enabled) return { x: 0, y: 0, jump: false, walk: false };
    const on = (...c: string[]) => (c.some((k) => this.keys.has(k)) ? 1 : 0);
    const jump = this.hop || !!on('Space');
    this.hop = false;
    return {
      x: this.stick?.dx ?? on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'),
      y: this.stick ? -this.stick.dy : on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'),
      jump, walk: !!on('ShiftLeft', 'ShiftRight'),
    };
  }
}
const clamp = (v: number) => Math.max(-1, Math.min(1, v));
