import { MathUtils } from 'three';
import type { TrackSpace } from './track-space';

const { clamp, lerp, smoothstep: smooth } = MathUtils;
export const SIZE = 420;
const N = 351, CELL = SIZE / (N - 1);
/** The lagoon at the foot of the waterfall. */
export const LAGOON = { x: -72, z: -10, radius: 13, level: 9.2 };
export const PEAK = { x: 20, z: -18 };
export const FALLS = { x: -45, z: -40 };

const wave = (x: number, z: number) => Math.sin(x * .041 + 1) * Math.cos(z * .037) + .5 * Math.sin(x * .083 + z * .06);
/** Cuts a slope into steps, like the rocks of a canyon. */
const terrace = (h: number, step: number) => { const k = h / step, floor = Math.floor(k); return (floor + smooth(k - floor, .5, .94)) * step; };

/** The height of the island, and how far each place is from the road. Both are worked out once and then looked up. */
export class Terrain {
  readonly heights = new Float32Array(N * N);
  private readonly away = new Float32Array(N * N);
  readonly count = N;

  constructor(space: TrackSpace) {
    const road: Array<{ x: number; y: number; z: number }> = [];
    for (let s = 0; s < space.length; s += 3) road.push(space.at(s));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i * CELL - SIZE / 2, z = j * CELL - SIZE / 2;
      let near = 1e9, sum = 0, weights = 0;
      for (const p of road) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < near) near = d;
        if (d < 1600) { const w = 1 / (d * d * d + 60); weights += w; sum += w * p.y; }
      }
      near = Math.sqrt(near);
      const level = weights ? sum / weights : 0, wild = this.wild(x, z, near);
      this.away[j * N + i] = near;
      // Under the road it is a little lower, so that it never shows through.
      this.heights[j * N + i] = lerp(level - 1.1, wild, smooth(near, 12, 27));
    }
  }

  private wild(x: number, z: number, near: number) {
    const turn = Math.atan2(z, x), r = Math.hypot(x / 1.12, z), coast = 143 + 8 * Math.sin(turn * 3 + 1) + 5 * Math.sin(turn * 5);
    const base = lerp(-7, 6.5 + 3 * wave(x, z), smooth(coast - r, -12, 16));
    const hill = (cx: number, cz: number, height: number, wide: number) => height * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / wide);
    const peaks = hill(PEAK.x, PEAK.z, 46, 640) + hill(FALLS.x, FALLS.z, 38, 430);
    const h = base + terrace(peaks + .8 * wave(x * 2.4, z * 2.4) * smooth(peaks, 3, 9), 7.5) * smooth(peaks, 2, 7) + peaks * (1 - smooth(peaks, 2, 7));
    const pool = Math.hypot(x - LAGOON.x, z - LAGOON.z);
    return near > 14 ? lerp(LAGOON.level - 2.2, h, smooth(pool, LAGOON.radius - 4, LAGOON.radius + 3)) : h;
  }

  private read(grid: Float32Array, x: number, z: number) {
    const i = clamp((x + SIZE / 2) / CELL, 0, N - 1.001), j = clamp((z + SIZE / 2) / CELL, 0, N - 1.001), a = Math.floor(i), b = Math.floor(j), u = i - a, v = j - b, at = b * N + a;
    return lerp(lerp(grid[at], grid[at + 1], u), lerp(grid[at + N], grid[at + N + 1], u), v);
  }
  height(x: number, z: number) { return this.read(this.heights, x, z); }
  fromRoad(x: number, z: number) { return this.read(this.away, x, z); }
  slope(x: number, z: number) { const h = this.height(x, z); return Math.hypot(this.height(x + 1.5, z) - h, this.height(x, z + 1.5) - h) / 1.5; }
}
