import { describe, expect, it } from "vitest";
import {
  TEAM_SPAWNS,
  ZONE_DEFS,
  compassHeading,
  findPath,
  hasLineOfSight,
  resolveMovement,
  zoneAt,
  zoneCenter,
} from "../shared/map";

describe("Sunfall map geometry & A* pathfinding", () => {
  it("keeps all team spawns inside the map and collision-free", () => {
    for (const team of ["wardens", "raiders"] as const) {
      for (const sp of TEAM_SPAWNS[team]) {
        const res = resolveMovement(sp.x, sp.y, sp.z, 0.48, 1.75);
        expect(Math.hypot(res.x - sp.x, res.z - sp.z)).toBeLessThan(0.5);
        expect(res.floorY).toBe(0);
      }
    }
  });

  it("finds walkable A* paths across all tactical zones", () => {
    const start = zoneCenter("WARDENS_SPAWN");
    for (const target of ["A_SITE", "B_SITE", "MID", "LONG_A", "CATWALK", "TUNNELS", "RAIDERS_SPAWN"] as const) {
      const dest = zoneCenter(target);
      const path = findPath(start.x, start.z, dest.x, dest.z);
      expect(path.length).toBeGreaterThan(2);
      const end = path[path.length - 1];
      expect(Math.hypot(end.x - dest.x, end.z - dest.z)).toBeLessThan(2.5);
    }
  });

  it("blocks line of sight through solid sandstone dividers and allows open sightlines", () => {
    // Across solid east divider wall at x=12, z=6
    expect(hasLineOfSight({ x: 8, y: 1.5, z: 6 }, { x: 16, y: 1.5, z: 6 })).toBe(false);
    // Through open doorway in east divider at x=12, z=-6 (arch lintel starts at y=4.0)
    expect(hasLineOfSight({ x: 8, y: 1.5, z: -6 }, { x: 16, y: 1.5, z: -6 })).toBe(true);
  });

  it("maps coordinates to zones and compass headings", () => {
    expect(zoneAt(ZONE_DEFS.A_SITE.x, ZONE_DEFS.A_SITE.z)).toBe("A_SITE");
    expect(zoneAt(ZONE_DEFS.B_SITE.x, ZONE_DEFS.B_SITE.z)).toBe("B_SITE");
    expect(zoneAt(0, 0)).toBe("MID");
    expect(compassHeading(0)).toBe("N");
    expect(compassHeading(Math.PI)).toBe("S");
  });
});
