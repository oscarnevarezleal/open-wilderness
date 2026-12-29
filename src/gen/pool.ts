import Generator from './worker?worker&inline';
import { Land } from './land';
import { run, type Job, type Result } from './jobs';

interface Task { id: number; job: Job; rank: () => number; done: (r: never) => void }

/** Spreads generation over spare cores, nearest work first. Falls back to one job a frame without workers. */
export class Pool {
  private idle: Worker[] = [];
  private queue: Task[] = [];
  private running = new Map<number, Task>();
  private next = 0;
  private local: Land;
  private size = 0;

  constructor(readonly seed: number) {
    this.local = new Land(seed);
    const n = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    try { for (let i = 0; i < n; i++) this.add(new Generator()); } catch { this.size = 0; }
    this.fallback();
  }

  private add(w: Worker) {
    this.size++;
    this.idle.push(w);
    let task = 0;
    const post = w.postMessage.bind(w);
    w.postMessage = (m: { id: number }) => { task = m.id; post(m); };
    w.onmessage = (e: MessageEvent<{ id: number; data: never }>) => {
      const t = this.running.get(e.data.id);
      this.running.delete(e.data.id);
      this.idle.push(w);
      this.pump();
      t?.done(e.data.data);
    };
    w.onerror = () => { // blocked or broken: put its work back
      const t = this.running.get(task);
      if (t) { this.running.delete(task); this.queue.push(t); }
      this.idle = this.idle.filter((o) => o !== w);
      this.size--;
      w.terminate();
      this.fallback();
    };
  }

  private fallback() {
    if (this.size > 0) return;
    const step = () => {
      const t = this.take();
      if (t) t.done(run(this.local, t.job) as never);
      setTimeout(step, t ? 0 : 30);
    };
    step();
  }

  get waiting() { return this.queue.length + this.running.size; }

  ask<J extends Job>(job: J, rank: () => number, done: (r: Result<J>) => void) {
    this.queue.push({ id: this.next++, job, rank, done: done as (r: never) => void });
    this.pump();
  }

  private take(): Task | undefined {
    let best = -1, low = Infinity;
    for (let i = 0; i < this.queue.length; i++) { const r = this.queue[i].rank(); if (r < low) { low = r; best = i; } }
    return best < 0 ? undefined : this.queue.splice(best, 1)[0];
  }

  private pump() {
    while (this.idle.length && this.queue.length) {
      const t = this.take()!, w = this.idle.pop()!;
      this.running.set(t.id, t);
      w.postMessage({ id: t.id, seed: this.seed, job: t.job });
    }
  }
}
