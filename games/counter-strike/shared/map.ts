import type { DynamicMapObject, Team, Vec3, ZoneId } from "./protocol";

export interface Box3D {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  material: "sandstone" | "plaster" | "crate" | "container_olive" | "container_rust" | "concrete" | "wood" | "arch" | "sandbags";
  siteMark?: "A" | "B";
  walkableTop?: boolean;
}

export interface ZoneDef {
  id: ZoneId;
  label: string;
  shortLabel: string;
  x: number;
  z: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const MAP_HALF = 36;
export const MAP_SIZE = MAP_HALF * 2; // 72m x 72m
export const PLAYER_RADIUS = 0.48;
export const PLAYER_HEIGHT = 1.75;
export const EYE_HEIGHT = 1.56;
export const CROUCH_EYE_HEIGHT = 1.12;

export const ZONE_DEFS: Record<ZoneId, ZoneDef> = {
  WARDENS_SPAWN: {
    id: "WARDENS_SPAWN",
    label: "Wardens Spawn",
    shortLabel: "W-SPAWN",
    x: 0,
    z: -29,
    minX: -14,
    maxX: 14,
    minZ: -35,
    maxZ: -21,
  },
  RAIDERS_SPAWN: {
    id: "RAIDERS_SPAWN",
    label: "Raiders Spawn",
    shortLabel: "R-SPAWN",
    x: 0,
    z: 29,
    minX: -14,
    maxX: 14,
    minZ: 21,
    maxZ: 35,
  },
  A_SITE: {
    id: "A_SITE",
    label: "Bombsite A",
    shortLabel: "A SITE",
    x: 23,
    z: -15,
    minX: 12,
    maxX: 35,
    minZ: -35,
    maxZ: -2,
  },
  B_SITE: {
    id: "B_SITE",
    label: "Bombsite B",
    shortLabel: "B SITE",
    x: -23,
    z: -15,
    minX: -35,
    maxX: -12,
    minZ: -35,
    maxZ: -2,
  },
  MID: {
    id: "MID",
    label: "Mid Courtyard",
    shortLabel: "MID",
    x: 0,
    z: 0,
    minX: -12,
    maxX: 12,
    minZ: -21,
    maxZ: 21,
  },
  LONG_A: {
    id: "LONG_A",
    label: "Long A",
    shortLabel: "LONG A",
    x: 24,
    z: 14,
    minX: 12,
    maxX: 35,
    minZ: 2,
    maxZ: 35,
  },
  CATWALK: {
    id: "CATWALK",
    label: "A Short / Catwalk",
    shortLabel: "CATWALK",
    x: 10,
    z: -8,
    minX: 6,
    maxX: 15,
    minZ: -15,
    maxZ: -1,
  },
  TUNNELS: {
    id: "TUNNELS",
    label: "B Tunnels",
    shortLabel: "TUNNELS",
    x: -24,
    z: 14,
    minX: -35,
    maxX: -12,
    minZ: 2,
    maxZ: 35,
  },
};

export const BOMB_SITES: Record<"A" | "B", { x: number; z: number; radius: number }> = {
  A: { x: 24, z: -16, radius: 5.5 },
  B: { x: -24, z: -16, radius: 5.5 },
};

export const TEAM_SPAWNS: Record<Team, Vec3[]> = {
  wardens: [
    { x: -5, y: 0, z: -30 },
    { x: 0, y: 0, z: -31 },
    { x: 5, y: 0, z: -30 },
    { x: -3, y: 0, z: -27 },
    { x: 3, y: 0, z: -27 },
    { x: 0, y: 0, z: -25 },
  ],
  raiders: [
    { x: -5, y: 0, z: 30 },
    { x: 0, y: 0, z: 31 },
    { x: 5, y: 0, z: 30 },
    { x: -3, y: 0, z: 27 },
    { x: 3, y: 0, z: 27 },
    { x: 0, y: 0, z: 25 },
  ],
};

function box(
  id: string,
  cx: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  material: Box3D["material"],
  extra?: Partial<Box3D>,
): Box3D {
  const minY = extra?.minY ?? 0;
  return {
    id,
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minY,
    maxY: minY + h,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    material,
    ...extra,
  };
}

/**
 * SUNFALL — Dust II / Mirage-inspired tactical 3-lane compound.
 * Balanced sightlines, clean A/B bombsites, Mid double-doors, Long A corridor, B Tunnels,
 * plus crates, shipping containers, pillars, and sandbag cover.
 */
export const MAP_BOXES: Box3D[] = [
  // Outer fortress perimeter walls
  box("wall-north", 0, -36, 74, 8.5, 2, "sandstone"),
  box("wall-south", 0, 36, 74, 8.5, 2, "sandstone"),
  box("wall-west", -36, 0, 2, 8.5, 74, "sandstone"),
  box("wall-east", 36, 0, 2, 8.5, 74, "sandstone"),

  // North/South spawn flanking arches & protection cover
  box("w-spawn-cover-l", -7, -23, 3.2, 1.5, 1.2, "sandbags", { walkableTop: true }),
  box("w-spawn-cover-r", 7, -23, 3.2, 1.5, 1.2, "sandbags", { walkableTop: true }),
  box("r-spawn-cover-l", -7, 23, 3.2, 1.5, 1.2, "sandbags", { walkableTop: true }),
  box("r-spawn-cover-r", 7, 23, 3.2, 1.5, 1.2, "sandbags", { walkableTop: true }),

  // Divider wall between B Site / Tunnels and Mid (x = -12) with 3 wide tactical doorways:
  // North connector (-26..-20), Mid-to-B archway (-8..-2), South tunnel entry (+14..+22)
  box("div-w-north", -12, -31, 2, 6.2, 8, "sandstone"),
  box("div-w-upper", -12, -14, 2, 6.2, 12, "plaster", { siteMark: "B" }),
  box("div-w-lower", -12, 6, 2, 6.2, 16, "sandstone"),
  box("div-w-south", -12, 29, 2, 6.2, 12, "sandstone"),
  // Overhead arch lintels on West divider (decorative high geometry, players walk under!)
  box("arch-w-mid", -12, -5, 2.2, 2.2, 6.2, "arch", { minY: 4.0 }),

  // Divider wall between A Site / Long A and Mid (x = +12) with 3 wide tactical doorways:
  // North CT-to-A (-26..-20), Catwalk-to-A (-10..-2), South Long-A entry (+14..+22)
  box("div-e-north", 12, -31, 2, 6.2, 8, "sandstone"),
  box("div-e-upper", 12, -15, 2, 6.2, 10, "plaster", { siteMark: "A" }),
  box("div-e-lower", 12, 6, 2, 6.2, 16, "sandstone"),
  box("div-e-south", 12, 29, 2, 6.2, 12, "sandstone"),
  box("arch-e-cat", 12, -6, 2.2, 2.2, 8.2, "arch", { minY: 4.0 }),

  // Mid Courtyard tactical structures (double doors + central fountain cover + sniper boxes)
  box("mid-door-l", -4.8, -11, 5.2, 5.2, 1.4, "wood"),
  box("mid-door-r", 4.8, -11, 5.2, 5.2, 1.4, "wood"),
  box("mid-door-lintel", 0, -11, 4.8, 1.6, 1.6, "arch", { minY: 3.6 }),
  box("mid-fountain", 0, 2, 4.4, 1.45, 4.4, "concrete", { walkableTop: true }),
  box("mid-crate-w", -7.5, 8, 2.2, 2.1, 2.2, "crate", { walkableTop: true }),
  box("mid-crate-e", 7.5, -2, 2.2, 2.1, 2.2, "crate", { walkableTop: true }),
  box("mid-pillar-s", 0, 14, 2.2, 5.4, 2.2, "sandstone"),

  // Bombsite A (East courtyard: x 12..35, z -35..-2)
  box("a-site-wall-s", 20, -2, 12, 5.5, 2, "sandstone"), // separates Long A from A Site (wide entry x: 26..35)
  box("a-site-crate-1", 23, -15, 2.6, 2.4, 2.6, "crate", { walkableTop: true }),
  box("a-site-crate-2", 25.4, -14.2, 1.6, 1.25, 1.6, "crate", { walkableTop: true }),
  box("a-site-container", 29.5, -25, 4.2, 3.0, 7.6, "container_rust", { walkableTop: true }),
  box("a-site-pillar", 17.5, -22, 2.4, 6.0, 2.4, "plaster", { siteMark: "A" }),
  box("a-site-sandbags", 18, -9, 3.4, 1.35, 1.2, "sandbags", { walkableTop: true }),

  // Long A (East boulevard: x 12..35, z 2..35)
  box("long-a-bunker", 22, 13, 3.2, 3.6, 5.2, "sandstone"),
  box("long-a-crate-1", 30.5, 6, 2.4, 2.2, 2.4, "crate", { walkableTop: true }),
  box("long-a-crate-2", 17.5, 22, 2.4, 2.0, 2.4, "crate", { walkableTop: true }),
  box("long-a-barrier", 29, 21, 3.8, 1.35, 1.1, "concrete", { walkableTop: true }),

  // Bombsite B (West fortress: x -35..-12, z -35..-2)
  box("b-site-wall-s", -20, -2, 12, 5.5, 2, "sandstone"), // separates Tunnels from B Site (wide entry x: -35..-26)
  box("b-site-container", -24, -15, 3.4, 2.9, 6.8, "container_olive", { walkableTop: true }),
  box("b-site-crate-1", -17.5, -23, 2.5, 2.3, 2.5, "crate", { walkableTop: true }),
  box("b-site-crate-2", -30.5, -25, 2.5, 2.2, 2.5, "crate", { walkableTop: true }),
  box("b-site-sandbags", -30, -10, 3.4, 1.35, 1.2, "sandbags", { walkableTop: true }),
  box("b-site-pillar", -18, -9, 2.2, 5.6, 2.2, "plaster", { siteMark: "B" }),

  // B Tunnels (West lane: x -35..-12, z 2..35)
  box("tunnels-roof", -24, 14, 18, 1.2, 14, "arch", { minY: 4.8 }),
  box("tunnels-pillar-1", -23, 12, 2.6, 4.8, 2.6, "sandstone"),
  box("tunnels-crate-1", -30.5, 20, 2.2, 2.1, 2.2, "crate", { walkableTop: true }),
  box("tunnels-crate-2", -17.5, 19, 2.2, 1.8, 2.2, "crate", { walkableTop: true }),
  box("tunnels-barrier", -29, 6, 3.2, 1.3, 1.1, "sandbags", { walkableTop: true }),
];

/** Dynamic objects that physically block movement/shots. */
export function dynamicObjectBoxes(objects: DynamicMapObject[]): Box3D[] {
  const out: Box3D[] = [];
  for (const obj of objects) {
    if (obj.kind === "crate") {
      out.push(box(obj.id, obj.x, obj.z, 2.2, 2.1, 2.2, "crate", { minY: obj.y, walkableTop: true }));
    } else if (obj.kind === "wall") {
      out.push(box(obj.id, obj.x, obj.z, 4.4, 2.8, 0.9, "concrete", { minY: obj.y, walkableTop: true }));
    } else if (obj.kind === "explosive_barrel") {
      out.push(box(obj.id, obj.x, obj.z, 1.0, 1.4, 1.0, "container_rust", { minY: obj.y }));
    }
  }
  return out;
}

export function zoneAt(x: number, z: number): ZoneId {
  // Check Catwalk specifically first since it overlaps Mid/A edge
  const cat = ZONE_DEFS.CATWALK;
  if (x >= cat.minX && x <= cat.maxX && z >= cat.minZ && z <= cat.maxZ) return "CATWALK";
  for (const id of Object.keys(ZONE_DEFS) as ZoneId[]) {
    if (id === "CATWALK") continue;
    const def = ZONE_DEFS[id];
    if (x >= def.minX && x <= def.maxX && z >= def.minZ && z <= def.maxZ) return id;
  }
  return "MID";
}

export function compassHeading(yaw: number): string {
  // yaw = 0 faces -Z (North), positive yaw rotates left (CCW)
  const deg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
}

/** Resolve horizontal cylinder vs AABB collisions and compute floor support height. */
export function resolveMovement(
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  extraBoxes: Box3D[] = [],
): { x: number; y: number; z: number; floorY: number; hitWall: boolean } {
  let nx = Math.max(-MAP_HALF + 1.2 + radius, Math.min(MAP_HALF - 1.2 - radius, x));
  let nz = Math.max(-MAP_HALF + 1.2 + radius, Math.min(MAP_HALF - 1.2 - radius, z));
  let floorY = 0;
  let hitWall = false;

  const all = extraBoxes.length ? [...MAP_BOXES, ...extraBoxes] : MAP_BOXES;

  for (let pass = 0; pass < 2; pass++) {
    for (const b of all) {
      // Check if standing on top of walkable box
      if (
        b.walkableTop &&
        nx + radius * 0.6 > b.minX &&
        nx - radius * 0.6 < b.maxX &&
        nz + radius * 0.6 > b.minZ &&
        nz - radius * 0.6 < b.maxZ
      ) {
        if (y >= b.maxY - 0.55) {
          if (b.maxY > floorY) floorY = b.maxY;
          continue;
        }
      }

      // Skip if vertically disjoint from player body
      if (y + height <= b.minY + 0.05 || y >= b.maxY - 0.05) continue;

      const closestX = Math.max(b.minX, Math.min(nx, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(nz, b.maxZ));
      const dx = nx - closestX;
      const dz = nz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        hitWall = true;
        const dist = Math.sqrt(distSq);
        if (dist > 1e-5) {
          const push = radius - dist;
          nx += (dx / dist) * push;
          nz += (dz / dist) * push;
        } else {
          // Inside box: push out along shallowest axis
          const penL = Math.abs(nx - b.minX);
          const penR = Math.abs(b.maxX - nx);
          const penF = Math.abs(nz - b.minZ);
          const penB = Math.abs(b.maxZ - nz);
          const minPen = Math.min(penL, penR, penF, penB);
          if (minPen === penL) nx = b.minX - radius;
          else if (minPen === penR) nx = b.maxX + radius;
          else if (minPen === penF) nz = b.minZ - radius;
          else nz = b.maxZ + radius;
        }
      }
    }
  }

  return { x: nx, y: Math.max(y, floorY), z: nz, floorY, hitWall };
}

/** Ray-vs-AABB slab intersection; returns hit distance t in [0, maxDist] or null. */
export function rayBoxDistance(origin: Vec3, dir: Vec3, b: Box3D, maxDist: number): number | null {
  let tmin = 0;
  let tmax = maxDist;

  const axes: [number, number, number, number][] = [
    [origin.x, dir.x, b.minX, b.maxX],
    [origin.y, dir.y, b.minY, b.maxY],
    [origin.z, dir.z, b.minZ, b.maxZ],
  ];

  for (const [o, d, minB, maxB] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < minB || o > maxB) return null;
    } else {
      let t1 = (minB - o) / d;
      let t2 = (maxB - o) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

/** Cast a ray against all static + dynamic map geometry and ground plane (y = 0). */
export function raycastMap(origin: Vec3, dir: Vec3, maxDist: number, extraBoxes: Box3D[] = []): number {
  let closest = maxDist;
  if (dir.y < -1e-6 && origin.y > 0) {
    const tGround = -origin.y / dir.y;
    if (tGround > 0 && tGround < closest) closest = tGround;
  }
  const all = extraBoxes.length ? [...MAP_BOXES, ...extraBoxes] : MAP_BOXES;
  for (const b of all) {
    const t = rayBoxDistance(origin, dir, b, closest);
    if (t !== null && t < closest) closest = t;
  }
  return closest;
}

export function hasLineOfSight(from: Vec3, to: Vec3, extraBoxes: Box3D[] = []): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const hit = raycastMap(from, { x: dx / dist, y: dy / dist, z: dz / dist }, dist - 0.15, extraBoxes);
  return hit >= dist - 0.2;
}

// --- 2m NavGrid A* Pathfinding for Bots & AI Teammate ---
const CELL = 2;
const GRID_W = MAP_SIZE / CELL; // 36
const walkableGrid = new Uint8Array(GRID_W * GRID_W);

function cellToWorld(gx: number, gz: number): { x: number; z: number } {
  return {
    x: -MAP_HALF + (gx + 0.5) * CELL,
    z: -MAP_HALF + (gz + 0.5) * CELL,
  };
}

function worldToCell(x: number, z: number): { gx: number; gz: number } {
  return {
    gx: Math.max(0, Math.min(GRID_W - 1, Math.floor((x + MAP_HALF) / CELL))),
    gz: Math.max(0, Math.min(GRID_W - 1, Math.floor((z + MAP_HALF) / CELL))),
  };
}

function isBlockedStatic(x: number, z: number): boolean {
  const pad = 0.65;
  for (const b of MAP_BOXES) {
    if (b.minY >= 2.2) continue; // overhead archways & tunnel roofs are walkable under!
    if (x + pad > b.minX && x - pad < b.maxX && z + pad > b.minZ && z - pad < b.maxZ) {
      return true;
    }
  }
  return false;
}

for (let gz = 0; gz < GRID_W; gz++) {
  for (let gx = 0; gx < GRID_W; gx++) {
    const { x, z } = cellToWorld(gx, gz);
    walkableGrid[gz * GRID_W + gx] = isBlockedStatic(x, z) ? 0 : 1;
  }
}

function nearestWalkable(gx: number, gz: number): { gx: number; gz: number } {
  if (walkableGrid[gz * GRID_W + gx]) return { gx, gz };
  for (let r = 1; r <= 6; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx >= 0 && nx < GRID_W && nz >= 0 && nz < GRID_W && walkableGrid[nz * GRID_W + nx]) {
          return { gx: nx, gz: nz };
        }
      }
    }
  }
  return { gx, gz };
}

/** Find a walkable 2D path between two world positions using A*. */
export function findPath(fromX: number, fromZ: number, toX: number, toZ: number): { x: number; z: number }[] {
  const start = nearestWalkable(worldToCell(fromX, fromZ).gx, worldToCell(fromX, fromZ).gz);
  const goal = nearestWalkable(worldToCell(toX, toZ).gx, worldToCell(toX, toZ).gz);
  if (start.gx === goal.gx && start.gz === goal.gz) return [{ x: toX, z: toZ }];

  const total = GRID_W * GRID_W;
  const gScore = new Float32Array(total).fill(Infinity);
  const fScore = new Float32Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  const startIdx = start.gz * GRID_W + start.gx;
  const goalIdx = goal.gz * GRID_W + goal.gx;
  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(goal.gx - start.gx, goal.gz - start.gz);
  const open: number[] = [startIdx];
  inOpen[startIdx] = 1;

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [-1, 1, 1.414],
    [1, -1, 1.414],
    [-1, -1, 1.414],
  ];

  while (open.length > 0) {
    let bestI = 0;
    for (let i = 1; i < open.length; i++) {
      if (fScore[open[i]] < fScore[open[bestI]]) bestI = i;
    }
    const current = open[bestI];
    open[bestI] = open[open.length - 1];
    open.pop();
    inOpen[current] = 0;
    closed[current] = 1;

    if (current === goalIdx) {
      const path: { x: number; z: number }[] = [];
      let cur = current;
      while (cur !== -1 && cur !== startIdx) {
        const cx = cur % GRID_W;
        const cz = (cur / GRID_W) | 0;
        path.push(cellToWorld(cx, cz));
        cur = cameFrom[cur];
      }
      path.reverse();
      return path;
    }

    const cx = current % GRID_W;
    const cz = (current / GRID_W) | 0;

    for (const [dx, dz, cost] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_W) continue;
      const nIdx = nz * GRID_W + nx;
      if (closed[nIdx] || !walkableGrid[nIdx]) continue;
      // Prevent corner cutting across diagonal blocked cells
      if (dx !== 0 && dz !== 0) {
        if (!walkableGrid[cz * GRID_W + nx] || !walkableGrid[nz * GRID_W + cx]) continue;
      }
      const tentative = gScore[current] + cost;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + Math.hypot(goal.gx - nx, goal.gz - nz);
        if (!inOpen[nIdx]) {
          open.push(nIdx);
          inOpen[nIdx] = 1;
        }
      }
    }
  }

  return [{ x: toX, z: toZ }];
}

/** Find a clean nearby open coordinate in a zone (used for spawning objects & AI waypoints). */
export function zoneCenter(zone: ZoneId): { x: number; z: number } {
  const def = ZONE_DEFS[zone];
  const cell = nearestWalkable(worldToCell(def.x, def.z).gx, worldToCell(def.x, def.z).gz);
  return cellToWorld(cell.gx, cell.gz);
}
