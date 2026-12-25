import type { DynamicMapObject, GrenadeEntity, Team, Vec3, ZoneId } from "./protocol";

export interface Box3D {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  material:
    | "sandstone"
    | "plaster"
    | "crate"
    | "container_olive"
    | "container_rust"
    | "concrete"
    | "wood"
    | "arch"
    | "sandbags"
    | "balcony";
  siteMark?: "A" | "B";
  walkableTop?: boolean;
}

/** Oriented walkable ramp or staircase surface. */
export interface RampSurface {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number; // local -Z is low end (y), local +Z is high end (y + h)
  stepped?: boolean;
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
    label: "A Balcony / Catwalk",
    shortLabel: "A BALCONY",
    x: 15,
    z: -8,
    minX: 7,
    maxX: 20,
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
 * SUNFALL v2 — Mediterranean tactical compound with playable balconies, walkable ramps,
 * distinct A-site bell tower & B-site radar landmarks, and balanced 3-lane sightlines.
 */
export const MAP_BOXES: Box3D[] = [
  // Outer fortress perimeter walls
  box("wall-north", 0, -36, 74, 8.5, 2, "sandstone"),
  box("wall-south", 0, 36, 74, 8.5, 2, "sandstone"),
  box("wall-west", -36, 0, 2, 8.5, 74, "sandstone"),
  box("wall-east", 36, 0, 2, 8.5, 74, "sandstone"),

  // Spawn tactical cover
  box("w-spawn-cover-l", -7, -23, 3.2, 1.45, 1.2, "sandbags", { walkableTop: true }),
  box("w-spawn-cover-r", 7, -23, 3.2, 1.45, 1.2, "sandbags", { walkableTop: true }),
  box("r-spawn-cover-l", -7, 23, 3.2, 1.45, 1.2, "sandbags", { walkableTop: true }),
  box("r-spawn-cover-r", 7, 23, 3.2, 1.45, 1.2, "sandbags", { walkableTop: true }),

  // West divider wall (Mid <-> B Site / Tunnels) with 3 wide doorways
  box("div-w-north", -12, -31, 2, 6.2, 8, "sandstone", { walkableTop: true }),
  box("div-w-upper", -12, -15, 2, 6.2, 10, "plaster", { siteMark: "B", walkableTop: true }),
  box("div-w-lower", -12, 6, 2, 6.2, 16, "sandstone", { walkableTop: true }),
  box("div-w-south", -12, 29, 2, 6.2, 12, "sandstone", { walkableTop: true }),
  box("arch-w-mid", -12, -5.5, 2.2, 1.9, 9.2, "arch", { minY: 4.3, walkableTop: true }),

  // East divider wall (Mid <-> A Site / Long A) with 3 wide doorways
  box("div-e-north", 12, -31, 2, 6.2, 8, "sandstone", { walkableTop: true }),
  box("div-e-upper", 12, -16, 2, 6.2, 8, "plaster", { siteMark: "A", walkableTop: true }),
  box("div-e-lower", 12, 6, 2, 6.2, 16, "sandstone", { walkableTop: true }),
  box("div-e-south", 12, 29, 2, 6.2, 12, "sandstone", { walkableTop: true }),
  box("arch-e-cat", 12, -6, 2.2, 1.9, 10.2, "arch", { minY: 4.3, walkableTop: true }),

  // Playable elevated A-Site Balcony & Catwalk platform (y = 2.4m!)
  box("a-balcony-deck", 16.5, -7.2, 6.6, 0.45, 4.4, "balcony", { minY: 1.95, walkableTop: true }),
  box("a-balcony-rail", 19.6, -7.2, 0.35, 1.0, 4.4, "sandstone", { minY: 2.4 }),

  // Playable elevated B-Site Overlook Balcony (y = 2.4m!)
  box("b-balcony-deck", -16.5, -7.2, 6.6, 0.45, 4.4, "balcony", { minY: 1.95, walkableTop: true }),
  box("b-balcony-rail", -19.6, -7.2, 0.35, 1.0, 4.4, "sandstone", { minY: 2.4 }),

  // Mid Courtyard structures (double doors + central fountain cover + crates)
  box("mid-door-l", -5.0, -11.5, 4.8, 5.0, 1.2, "wood"),
  box("mid-door-r", 5.0, -11.5, 4.8, 5.0, 1.2, "wood"),
  box("mid-door-lintel", 0, -11.5, 5.6, 1.4, 1.5, "arch", { minY: 3.6, walkableTop: true }),
  box("mid-fountain", 0, 2, 4.2, 1.35, 4.2, "concrete", { walkableTop: true }),
  box("mid-crate-w", -7.5, 8, 2.2, 2.0, 2.2, "crate", { walkableTop: true }),
  box("mid-crate-e", 7.5, 4, 2.2, 2.0, 2.2, "crate", { walkableTop: true }),
  box("mid-pillar-s", 0, 14, 2.2, 5.4, 2.2, "sandstone", { walkableTop: true }),

  // Bombsite A (East courtyard: x 12..35, z -35..-2)
  box("a-site-wall-s", 20, -2, 12, 5.4, 2, "sandstone", { walkableTop: true }),
  box("a-site-crate-1", 23.5, -15, 2.6, 2.3, 2.6, "crate", { walkableTop: true }),
  box("a-site-crate-2", 26.0, -14.2, 1.6, 1.2, 1.6, "crate", { walkableTop: true }),
  box("a-site-container", 30.0, -25, 4.0, 2.9, 7.6, "container_rust", { walkableTop: true }),
  box("a-site-pillar", 17.5, -23, 2.4, 6.2, 2.4, "plaster", { siteMark: "A", walkableTop: true }),
  box("a-site-sandbags", 21.5, -9, 3.2, 1.3, 1.1, "sandbags", { walkableTop: true }),

  // Long A (East boulevard: x 12..35, z 2..35)
  box("long-a-bunker", 22, 13, 3.2, 3.6, 5.2, "sandstone", { walkableTop: true }),
  box("long-a-crate-1", 30.5, 6, 2.4, 2.1, 2.4, "crate", { walkableTop: true }),
  box("long-a-crate-2", 17.5, 22, 2.4, 1.9, 2.4, "crate", { walkableTop: true }),
  box("long-a-barrier", 29, 21, 3.8, 1.3, 1.1, "concrete", { walkableTop: true }),

  // Bombsite B (West fortress: x -35..-12, z -35..-2)
  box("b-site-wall-s", -20, -2, 12, 5.4, 2, "sandstone", { walkableTop: true }),
  box("b-site-container", -24, -15.5, 3.4, 2.8, 6.8, "container_olive", { walkableTop: true }),
  box("b-site-crate-1", -17.5, -23, 2.5, 2.2, 2.5, "crate", { walkableTop: true }),
  box("b-site-crate-2", -30.5, -25, 2.5, 2.1, 2.5, "crate", { walkableTop: true }),
  box("b-site-sandbags", -30, -10, 3.4, 1.3, 1.1, "sandbags", { walkableTop: true }),
  box("b-site-pillar", -21.5, -9, 2.2, 5.6, 2.2, "plaster", { siteMark: "B", walkableTop: true }),

  // B Tunnels (West lane: x -35..-12, z 2..35)
  box("tunnels-roof", -24, 14, 18, 1.1, 14, "arch", { minY: 4.9, walkableTop: true }),
  box("tunnels-pillar-1", -23, 12, 2.6, 4.9, 2.6, "sandstone"),
  box("tunnels-crate-1", -30.5, 20, 2.2, 2.0, 2.2, "crate", { walkableTop: true }),
  box("tunnels-crate-2", -17.5, 19, 2.2, 1.8, 2.2, "crate", { walkableTop: true }),
  box("tunnels-barrier", -29, 6, 3.2, 1.25, 1.1, "sandbags", { walkableTop: true }),
];

/** Static walkable ramps leading from Mid up onto A Balcony and B Overlook Balcony! */
export const MAP_RAMPS: RampSurface[] = [
  // Mid -> A Balcony (rises from x=7.4 to x=13.2 along +X; rotY = Math.PI/2 maps local +Z to +X)
  { id: "ramp-mid-a", x: 10.3, y: 0, z: -7.2, w: 3.4, h: 2.4, d: 5.8, rotY: Math.PI / 2, stepped: true },
  // Mid -> B Balcony (rises from x=-7.4 to x=-13.2 along -X; rotY = -Math.PI/2 maps local +Z to -X)
  { id: "ramp-mid-b", x: -10.3, y: 0, z: -7.2, w: 3.4, h: 2.4, d: 5.8, rotY: -Math.PI / 2, stepped: true },
];

export function dynamicObjectBoxes(objects: DynamicMapObject[]): Box3D[] {
  const out: Box3D[] = [];
  for (const obj of objects) {
    if (obj.kind === "crate" || obj.kind === "platform") {
      out.push(box(obj.id, obj.x, obj.z, obj.w, obj.h, obj.d, obj.kind === "platform" ? "balcony" : "crate", {
        minY: obj.y,
        walkableTop: true,
      }));
    } else if (obj.kind === "wall") {
      // Axis-aligned footprint for rotated wall
      const c = Math.abs(Math.cos(obj.rotY));
      const s = Math.abs(Math.sin(obj.rotY));
      const aw = obj.w * c + obj.d * s;
      const ad = obj.w * s + obj.d * c;
      out.push(box(obj.id, obj.x, obj.z, aw, obj.h, ad, "concrete", { minY: obj.y, walkableTop: true }));
    } else if (obj.kind === "explosive_barrel") {
      out.push(box(obj.id, obj.x, obj.z, obj.w, obj.h, obj.d, "container_rust", { minY: obj.y }));
    }
  }
  return out;
}

export function dynamicObjectRamps(objects: DynamicMapObject[]): RampSurface[] {
  const out: RampSurface[] = [];
  for (const obj of objects) {
    if (obj.kind === "ramp" || obj.kind === "stairs") {
      out.push({
        id: obj.id,
        x: obj.x,
        y: obj.y,
        z: obj.z,
        w: obj.w,
        h: obj.h,
        d: obj.d,
        rotY: obj.rotY,
        stepped: obj.kind === "stairs",
      });
    }
  }
  return out;
}

export function zoneAt(x: number, z: number): ZoneId {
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
  const deg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
}

/** Evaluate floor height on an oriented ramp surface at world (wx, wz). */
function rampHeightAt(r: RampSurface, wx: number, wz: number, curY: number): number | null {
  const dx = wx - r.x;
  const dz = wz - r.z;
  const cos = Math.cos(-r.rotY);
  const sin = Math.sin(-r.rotY);
  const lx = dx * cos + dz * sin;
  const lz = -dx * sin + dz * cos;
  if (Math.abs(lx) > r.w / 2 + 0.35 || Math.abs(lz) > r.d / 2 + 0.35) return null;
  const t = Math.max(0, Math.min(1, (lz + r.d / 2) / r.d));
  const surfaceY = r.y + t * r.h;
  if (curY >= surfaceY - 1.15) return surfaceY;
  return null;
}

/** Resolve horizontal cylinder vs AABB collisions and compute floor support height (boxes + ramps!). */
export function resolveMovement(
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  extraBoxes: Box3D[] = [],
  extraRamps: RampSurface[] = [],
): { x: number; y: number; z: number; floorY: number; hitWall: boolean } {
  let nx = Math.max(-MAP_HALF + 1.2 + radius, Math.min(MAP_HALF - 1.2 - radius, x));
  let nz = Math.max(-MAP_HALF + 1.2 + radius, Math.min(MAP_HALF - 1.2 - radius, z));
  let floorY = 0;
  let hitWall = false;

  // Check walkable ramps & stairs first so players ascend cleanly onto balconies & roofs!
  const allRamps = extraRamps.length ? [...MAP_RAMPS, ...extraRamps] : MAP_RAMPS;
  for (const r of allRamps) {
    const ry = rampHeightAt(r, nx, nz, y);
    if (ry !== null && ry > floorY) floorY = ry;
  }

  const effY = Math.max(y, floorY);
  const all = extraBoxes.length ? [...MAP_BOXES, ...extraBoxes] : MAP_BOXES;

  for (let pass = 0; pass < 2; pass++) {
    for (const b of all) {
      if (
        b.walkableTop &&
        nx + radius * 0.65 > b.minX &&
        nx - radius * 0.65 < b.maxX &&
        nz + radius * 0.65 > b.minZ &&
        nz - radius * 0.65 < b.maxZ
      ) {
        if (effY >= b.maxY - 0.72) {
          if (b.maxY > floorY) floorY = b.maxY;
          continue;
        }
      }

      if (effY + height <= b.minY + 0.05 || effY >= b.maxY - 0.05) continue;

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

export interface RayHit {
  dist: number;
  point: Vec3;
  normal: Vec3;
  box: Box3D | null;
}

/** Cast a ray against static + dynamic map geometry and ground plane, returning hit point, normal & box! */
export function raycastMapHit(origin: Vec3, dir: Vec3, maxDist: number, extraBoxes: Box3D[] = []): RayHit {
  let closest = maxDist;
  let hitBox: Box3D | null = null;
  let normal: Vec3 = { x: 0, y: 1, z: 0 };

  if (dir.y < -1e-6 && origin.y > 0) {
    const tGround = -origin.y / dir.y;
    if (tGround > 0 && tGround < closest) {
      closest = tGround;
      hitBox = null;
      normal = { x: 0, y: 1, z: 0 };
    }
  }

  const all = extraBoxes.length ? [...MAP_BOXES, ...extraBoxes] : MAP_BOXES;
  for (const b of all) {
    const t = rayBoxDistance(origin, dir, b, closest);
    if (t !== null && t < closest) {
      closest = t;
      hitBox = b;
      const hx = origin.x + dir.x * t;
      const hy = origin.y + dir.y * t;
      const hz = origin.z + dir.z * t;
      const dMinX = Math.abs(hx - b.minX);
      const dMaxX = Math.abs(hx - b.maxX);
      const dMinY = Math.abs(hy - b.minY);
      const dMaxY = Math.abs(hy - b.maxY);
      const dMinZ = Math.abs(hz - b.minZ);
      const dMaxZ = Math.abs(hz - b.maxZ);
      const minD = Math.min(dMinX, dMaxX, dMinY, dMaxY, dMinZ, dMaxZ);
      if (minD === dMinX) normal = { x: -1, y: 0, z: 0 };
      else if (minD === dMaxX) normal = { x: 1, y: 0, z: 0 };
      else if (minD === dMinY) normal = { x: 0, y: -1, z: 0 };
      else if (minD === dMaxY) normal = { x: 0, y: 1, z: 0 };
      else if (minD === dMinZ) normal = { x: 0, y: 0, z: -1 };
      else normal = { x: 0, y: 0, z: 1 };
    }
  }

  return {
    dist: closest,
    point: {
      x: origin.x + dir.x * closest,
      y: origin.y + dir.y * closest,
      z: origin.z + dir.z * closest,
    },
    normal,
    box: hitBox,
  };
}

export function raycastMap(origin: Vec3, dir: Vec3, maxDist: number, extraBoxes: Box3D[] = []): number {
  return raycastMapHit(origin, dir, maxDist, extraBoxes).dist;
}

/** Check whether segment from->to passes through an active volumetric smoke cloud! */
export function isOccludedBySmoke(from: Vec3, to: Vec3, grenades: GrenadeEntity[]): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1e-4) return false;
  const radius = 4.6;
  const rSq = radius * radius;

  for (const g of grenades) {
    if (!g.detonated || g.smokeLeft <= 0) continue;
    const cx = g.x;
    const cy = g.y + 1.2;
    const cz = g.z;
    const t = Math.max(0, Math.min(1, ((cx - from.x) * dx + (cy - from.y) * dy + (cz - from.z) * dz) / lenSq));
    const px = from.x + dx * t;
    const py = from.y + dy * t;
    const pz = from.z + dz * t;
    if ((px - cx) ** 2 + (py - cy) ** 2 + (pz - cz) ** 2 < rSq) return true;
  }
  return false;
}

export function hasLineOfSight(
  from: Vec3,
  to: Vec3,
  extraBoxes: Box3D[] = [],
  grenades: GrenadeEntity[] = [],
): boolean {
  if (grenades.length && isOccludedBySmoke(from, to, grenades)) return false;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const hit = raycastMap(from, { x: dx / dist, y: dy / dist, z: dz / dist }, dist - 0.15, extraBoxes);
  return hit >= dist - 0.2;
}

// --- 2m NavGrid A* Pathfinding ---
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
    if (b.minY >= 1.9) continue; // overhead archways, roofs, balconies are passable under/over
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

export function zoneCenter(zone: ZoneId): { x: number; z: number } {
  const def = ZONE_DEFS[zone];
  const cell = nearestWalkable(worldToCell(def.x, def.z).gx, worldToCell(def.x, def.z).gz);
  return cellToWorld(cell.gx, cell.gz);
}
