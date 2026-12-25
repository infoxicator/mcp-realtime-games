import { Driver, Kart, type Character } from './kart';
import { Race } from './race';
import { Road, type Layout } from './road';

export type CourseId = 'island' | 'sunset';
export const isCourse = (value: unknown): value is CourseId => value === 'island' || value === 'sunset';

interface Course extends Layout {
  name: string;
  mood: string;
  laps: number;
  /** Rows of item boxes, as a share of the lap. */
  boxRows: number[];
  /** The shortcut over the cove. */
  gate: { from: number; to: number; lateral: number };
}
export const COURSES: Record<CourseId, Course> = {
  island: { name: 'Comet Cove', mood: 'Bright island day', reversed: false, laps: 3, ramps: [.345, .955], pads: [.045, .49, .885], boxRows: [.07, .22, .45, .575, .81], gate: { from: .645, to: .775, lateral: 4.4 } },
  sunset: { name: 'Sundown Run', mood: 'Reversed, at dusk', reversed: true, laps: 3, ramps: [.77, .035], pads: [.12, .5, .94], boxRows: [.075, .19, .43, .56, .72, .9], gate: { from: .225, to: .355, lateral: -4.4 } },
};

export const AMBER = 0xffa31a, CYAN = 0x25e0ff;
export const PLAYER: Character = { name: 'You', model: 'ooli', color: AMBER, helmet: 0xffb340, stripe: 0xffffff, speed: 2, handling: 3 };
/** No amber and no cyan, because those two colours are the player's own seats. */
export const RIVALS: Character[] = [
  { name: 'Ruby', model: 'oozi', color: 0xff5a4d, helmet: 0xff6f61, stripe: 0xfff0dc, speed: 2, handling: 2 },
  { name: 'Moss', model: 'oopi', color: 0x4cc764, helmet: 0x7fe08a, stripe: 0x1d6b3a, speed: 1, handling: 3 },
  { name: 'Plum', model: 'oobi', color: 0x8b6bff, helmet: 0xb59bff, stripe: 0x3b2a8c, speed: 3, handling: 1 },
  { name: 'Coral', model: 'oodi', color: 0xff6fae, helmet: 0xff9cc8, stripe: 0xffffff, speed: 1, handling: 3 },
  { name: 'Dune', model: 'oozi', color: 0xf1e4cf, helmet: 0xffffff, stripe: 0x5b4636, speed: 2, handling: 2 },
];

export interface Grid { race: Race; karts: Kart[]; road: Road }

/** Puts six karts on the grid. */
export function makeRace(id: CourseId, options: { laps?: number; random?: () => number } = {}): Grid {
  const course = COURSES[id], road = new Road(course), { length } = road.space;
  // The player starts fourth, so there is somebody to hit from the first corner, and somebody behind.
  const order: Array<Character | null> = [RIVALS[0], RIVALS[1], RIVALS[2], null, RIVALS[3], RIVALS[4]];
  const karts = order.map((character, slot) => new Kart(road, character ?? PLAYER, !character, -(5 + Math.floor(slot / 2) * 6 + (slot % 2) * 3), slot % 2 ? 2.8 : -2.8));
  const race = new Race({
    road, karts, drivers: karts.map((kart, index) => new Driver(kart, index)), laps: options.laps ?? course.laps, random: options.random,
    gate: { from: course.gate.from * length, to: course.gate.to * length, lateral: course.gate.lateral },
    boxes: course.boxRows.flatMap(t => [-4.6, -1.55, 1.55, 4.6].map(lateral => ({ s: t * length, lateral }))),
  });
  return { race, karts, road };
}
