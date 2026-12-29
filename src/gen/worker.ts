import { Land } from './land';
import { run, type Job } from './jobs';

let land: Land | null = null;
self.onmessage = (e: MessageEvent<{ id: number; seed: number; job: Job }>) => {
  const { id, seed, job } = e.data;
  if (land?.seed !== seed) land = new Land(seed);
  const data = run(land, job);
  const views = data instanceof Uint16Array ? [data] : Object.values(data).filter((v) => ArrayBuffer.isView(v));
  (self as unknown as Worker).postMessage({ id, data }, views.map((v) => v.buffer as ArrayBuffer));
};
