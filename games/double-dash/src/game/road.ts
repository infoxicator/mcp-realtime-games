import { CatmullRomCurve3, Vector3 } from 'three';
import { TrackSpace } from './track-space';

/** Half of the asphalt, and where the bumper rail stands. */
export const HALF_WIDTH = 7;
export const RAIL = 10.2;
export const RAMP = { length: 5.5, height: 1.9 };
export const PAD_LENGTH = 6;

/** The loop around the island. */
const LOOP: Array<[number, number, number]> = [
  [-122, 8, 14], [-116, 10, -48], [-78, 14, -98], [-14, 22, -100], [42, 29, -66], [92, 17, -76], [134, 8, -36],
  [122, 4, 30], [74, 7, 54], [40, 15, 24], [-2, 18, 28], [-10, 12, 74], [-60, 3.4, 98], [-108, 4, 66],
];

export interface Layout { reversed: boolean; ramps: number[]; pads: number[] }

/** The road with everything a wheel can touch. Ramps and pads are given as a share of the lap. */
export class Road {
  readonly curve: CatmullRomCurve3;
  readonly space: TrackSpace;
  readonly ramps: number[];
  readonly pads: number[];

  constructor({ reversed, ramps, pads }: Layout) {
    const points = LOOP.map(point => new Vector3(...point));
    // Both ways start at the same line.
    if (reversed) points.push(...points.splice(1).reverse());
    this.curve = new CatmullRomCurve3(points, true, 'centripetal');
    this.space = new TrackSpace(this.curve, HALF_WIDTH);
    this.ramps = ramps.map(t => t * this.space.length);
    this.pads = pads.map(t => t * this.space.length);
  }

  /** How high the ramp under this place is. It ends in a lip, so a fast kart flies. */
  lift(s: number, lateral: number) {
    if (Math.abs(lateral) > HALF_WIDTH - .5) return 0;
    for (const ramp of this.ramps) {
      const along = this.space.gap(ramp, s);
      if (along >= 0 && along < RAMP.length) return RAMP.height * (along / RAMP.length) ** 1.5;
    }
    return 0;
  }
  ground(s: number, lateral: number) { return this.space.at(s).y + this.lift(s, lateral); }
  onPad(s: number, lateral: number) { return Math.abs(lateral) < 3 && this.pads.some(pad => Math.abs(this.space.gap(pad, s)) < PAD_LENGTH / 2); }
}
