import type { Curve, Vector3 } from 'three';

export interface TrackPoint { x: number; y: number; z: number; heading: number }

/**
 * The road as two numbers: `s`, the distance along the centre line, and `lateral`, the distance from it, with right
 * positive. Shots, boxes and rivals are compared in these, so a corner does not bend a shot off the road.
 */
export class TrackSpace {
  readonly length: number;
  private readonly count: number;
  private readonly step: number;
  private readonly px: Float64Array; private readonly py: Float64Array; private readonly pz: Float64Array;
  private readonly tx: Float64Array; private readonly tz: Float64Array;

  constructor(path: Curve<Vector3>, readonly halfWidth: number) {
    this.length = path.getLength();
    this.count = Math.ceil(this.length);
    this.step = this.length / this.count;
    const make = () => new Float64Array(this.count);
    this.px = make(); this.py = make(); this.pz = make(); this.tx = make(); this.tz = make();
    for (let i = 0; i < this.count; i++) {
      const p = path.getPointAt(i / this.count), t = path.getTangentAt(i / this.count), flat = Math.hypot(t.x, t.z) || 1;
      this.px[i] = p.x; this.py[i] = p.y; this.pz[i] = p.z; this.tx[i] = t.x / flat; this.tz[i] = t.z / flat;
    }
  }

  wrap(s: number) { return ((s % this.length) + this.length) % this.length; }
  /** How far `to` is ahead of `from`, the short way round. Negative is behind. */
  gap(from: number, to: number) {
    const ahead = this.wrap(to - from);
    return ahead > this.length / 2 ? ahead - this.length : ahead;
  }

  /** `near` keeps a kart on its own part of the road where two parts run close together. */
  project(x: number, z: number, near?: number): { s: number; lateral: number } {
    const n = this.count;
    let best = 0, bestD = Infinity;
    const look = (i: number) => {
      const j = ((i % n) + n) % n, dx = x - this.px[j], dz = z - this.pz[j], d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = j; }
    };
    if (near === undefined) for (let i = 0; i < n; i++) look(i);
    else for (let i = Math.floor(near / this.step) - 14; i <= near / this.step + 14; i++) look(i);
    const dx = x - this.px[best], dz = z - this.pz[best];
    const along = dx * this.tx[best] + dz * this.tz[best];
    return { s: this.wrap(best * this.step + along), lateral: -dx * this.tz[best] + dz * this.tx[best] };
  }

  at(s: number, lateral = 0): TrackPoint {
    const f = this.wrap(s) / this.step, i = Math.floor(f) % this.count, j = (i + 1) % this.count, k = f - Math.floor(f);
    const mix = (a: Float64Array) => a[i] + (a[j] - a[i]) * k;
    const tx = mix(this.tx), tz = mix(this.tz);
    return { x: mix(this.px) - tz * lateral, y: mix(this.py), z: mix(this.pz) + tx * lateral, heading: Math.atan2(tx, tz) };
  }
}
