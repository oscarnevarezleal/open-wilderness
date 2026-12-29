import type { Stroke } from '../letters';

/** The card you write on. Resolves with the strokes, or null if it was put away. */
export function writeLetter(root: HTMLElement): Promise<Stroke[] | null> {
  root.hidden = false;
  const canvas = root.querySelector('canvas')!, ctx = canvas.getContext('2d')!;
  const b = canvas.getBoundingClientRect(), k = devicePixelRatio;
  canvas.width = b.width * k; canvas.height = b.height * k;
  ctx.scale(k, k);
  Object.assign(ctx, { lineCap: 'round', lineJoin: 'round', strokeStyle: '#1d1a17', lineWidth: 2.6 });
  const strokes: Stroke[] = [];
  let cur: Stroke | null = null;
  const stop = new AbortController(), on = { signal: stop.signal };
  const at = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); cur = [at(e)]; strokes.push(cur); }, on);
  canvas.addEventListener('pointermove', (e) => {
    if (!cur) return;
    const p = at(e), q = cur[cur.length - 1];
    ctx.beginPath(); ctx.moveTo(q[0] * b.width, q[1] * b.height); ctx.lineTo(p[0] * b.width, p[1] * b.height); ctx.stroke();
    cur.push(p);
  }, on);
  canvas.addEventListener('pointerup', () => { cur = null; }, on);
  canvas.addEventListener('pointercancel', () => { cur = null; }, on);

  return new Promise((resolve) => {
    const done = (v: Stroke[] | null) => { stop.abort(); root.hidden = true; resolve(v); };
    const plant = () => { const s = strokes.filter((x) => x.length > 1); done(s.length ? s : null); };
    root.querySelector<HTMLButtonElement>('[data-plant]')!.addEventListener('click', plant, on);
    root.querySelector('[data-cancel]')!.addEventListener('click', () => done(null), on);
    addEventListener('keydown', (e) => { if (e.code === 'Escape') done(null); if (e.code === 'Enter') { e.preventDefault(); plant(); } }, on);
  });
}
