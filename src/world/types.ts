/** World units are metres. +x is east, +z is south, home is the origin. */
export type Pt = [x: number, z: number];

export interface Building {
  footprint: Pt[];
  height: number;
  seed: number;
}

/** A road, or the part of one that falls in a chunk. Normals are kept so split pieces still join. */
export interface Road {
  pts: Pt[];
  normals: Pt[];
  width: number;
  /** Distance along the original road at the first point, so markings line up across pieces. */
  start: number;
  kind: 'street' | 'path';
}

export interface Seed {
  x: number;
  z: number;
  scale: number;
  rot: number;
  proto: number;
}

export interface RawChunk {
  roads: Road[];
  buildings: Building[];
  /** 0..1 chance that a planting cell holds a seed at a point. */
  density: (x: number, z: number) => number;
}

export interface WorldSource {
  readonly key: string;
  raw(cx: number, cz: number): Promise<RawChunk>;
}

export const CHUNK = 160;
export const PROTOS = 4;
export const chunkOf = (v: number) => Math.floor(v / CHUNK);
export const chunkKey = (cx: number, cz: number) => `${cx},${cz}`;
