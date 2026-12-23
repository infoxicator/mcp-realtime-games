import { describe, expect, it } from "vitest";
import { EMERGENCY_BUTTON, REPAIRS, ROOMS, ROOM_IDS, TASKS, VENTS, canSee, distance, findPath, fits, pathLength, roomAt, spotIn, ventIn } from "../shared/map";
import { USE_RANGE } from "../shared/game";
import { seeded } from "./helpers";

const middle = (id: (typeof ROOM_IDS)[number]) => spotIn(id, seeded(7));
/** Follows a path in small steps, as a player does. */
function staysOnFloor(from: { x: number; y: number }, path: { x: number; y: number }[]) {
  let at = from;
  for (const next of path) {
    const steps = Math.ceil(distance(at, next) / 0.1);
    for (let step = 0; step <= steps; step++) {
      const part = steps ? step / steps : 0;
      if (!fits(at.x + (next.x - at.x) * part, at.y + (next.y - at.y) * part)) return false;
    }
    at = next;
  }
  return true;
}

describe("the ship", () => {
  it("has a walkable path between all 56 pairs of rooms", () => {
    for (const from of ROOM_IDS) for (const to of ROOM_IDS) {
      if (from === to) continue;
      const start = middle(from), goal = middle(to), path = findPath(start, goal);
      expect(path.length, `${from} to ${to}`).toBeGreaterThan(0);
      expect(distance(path.at(-1)!, goal)).toBeLessThan(0.01);
      expect(staysOnFloor(start, path), `${from} to ${to}`).toBe(true);
      expect(pathLength(start, path)).toBeLessThan(110);
    }
  });

  it("lets a player reach every task, vent, repair and the button", () => {
    const start = middle("cafeteria");
    for (const spot of [...TASKS, ...VENTS, ...Object.values(REPAIRS), EMERGENCY_BUTTON]) {
      const path = findPath(start, spot);
      expect(path.length).toBeGreaterThan(0);
      expect(distance(path.at(-1)!, spot), JSON.stringify(spot)).toBeLessThanOrEqual(USE_RANGE);
      if ("room" in spot) expect(roomAt(spot)).toBe(spot.room);
    }
  });

  it("links vents in both directions", () => {
    for (const vent of VENTS) for (const link of vent.links) expect(ventIn(link)!.links).toContain(vent.room);
  });

  it("blocks sight with walls, and not with distance alone", () => {
    expect(canSee({ x: 38, y: 5 }, { x: 44, y: 5 }, 8)).toBe(true);
    expect(canSee({ x: 38, y: 5 }, { x: 47.5, y: 5 }, 8)).toBe(false);
    // MedBay and Security are close, with a wall between them.
    expect(canSee({ x: 17.5, y: 10.5 }, { x: 17.5, y: 17.5 }, 20)).toBe(false);
    expect(Object.keys(ROOMS)).toHaveLength(8);
  });
});
