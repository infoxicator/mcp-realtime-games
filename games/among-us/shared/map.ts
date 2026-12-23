/** The ship. One unit is one tile. The server, the browsers and the tests all use this same map. */
export const MAP_W = 64;
export const MAP_H = 40;

export const ROOM_IDS = ["cafeteria", "medbay", "electrical", "security", "reactor", "navigation", "admin", "storage"] as const;
export type RoomId = (typeof ROOM_IDS)[number];

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Room extends Rect { id: RoomId; name: string; color: string }

export const ROOMS: Record<RoomId, Room> = {
  cafeteria: { id: "cafeteria", name: "Cafeteria", x: 30, y: 2, w: 16, h: 12, color: "#3d5a80" },
  medbay: { id: "medbay", name: "MedBay", x: 16, y: 3, w: 11, h: 8, color: "#2f6f73" },
  electrical: { id: "electrical", name: "Electrical", x: 16, y: 28, w: 11, h: 9, color: "#7a5c2e" },
  security: { id: "security", name: "Security", x: 16, y: 16, w: 9, h: 7, color: "#6b3a4a" },
  reactor: { id: "reactor", name: "Reactor", x: 2, y: 14, w: 10, h: 11, color: "#7a3b2e" },
  navigation: { id: "navigation", name: "Navigation", x: 51, y: 14, w: 11, h: 11, color: "#334f8d" },
  admin: { id: "admin", name: "Admin", x: 32, y: 18, w: 12, h: 6, color: "#4d6b3a" },
  storage: { id: "storage", name: "Storage", x: 31, y: 28, w: 13, h: 10, color: "#5b4b7a" },
};

/** Every corridor is three tiles wide, so that two players can pass each other. */
export const CORRIDORS: Rect[] = [
  { x: 27, y: 6, w: 3, h: 3 }, // MedBay – Cafeteria
  { x: 37, y: 14, w: 3, h: 4 }, // Cafeteria – Admin
  { x: 37, y: 24, w: 3, h: 4 }, // Admin – Storage
  { x: 27, y: 32, w: 4, h: 3 }, // Electrical – Storage
  { x: 12, y: 18, w: 4, h: 3 }, // Reactor – Security
  { x: 19, y: 11, w: 3, h: 5 }, // MedBay – Security
  { x: 19, y: 23, w: 3, h: 5 }, // Security – Electrical
  { x: 25, y: 19, w: 7, h: 3 }, // Security – Admin
  { x: 44, y: 19, w: 7, h: 3 }, // Admin – Navigation
  { x: 5, y: 6, w: 11, h: 3 }, { x: 5, y: 9, w: 3, h: 5 }, // Reactor – MedBay
  { x: 5, y: 25, w: 3, h: 10 }, { x: 8, y: 32, w: 8, h: 3 }, // Reactor – Electrical
  { x: 46, y: 6, w: 12, h: 3 }, { x: 55, y: 9, w: 3, h: 5 }, // Cafeteria – Navigation
  { x: 55, y: 25, w: 3, h: 10 }, { x: 44, y: 32, w: 11, h: 3 }, // Navigation – Storage
];

export type PropKind = "table" | "bed" | "console" | "core" | "crates" | "desk" | "panel" | "holo";
export interface Prop extends Rect { kind: PropKind }

/** Furniture. It blocks walking, but nobody can hide behind it. */
export const PROPS: Prop[] = [
  { kind: "table", x: 36, y: 7, w: 4, h: 3 },
  { kind: "table", x: 31, y: 11, w: 2, h: 2 }, { kind: "table", x: 43, y: 11, w: 2, h: 2 },
  { kind: "bed", x: 17, y: 4, w: 2, h: 1 }, { kind: "bed", x: 17, y: 9, w: 2, h: 1 }, { kind: "bed", x: 24, y: 9, w: 2, h: 1 },
  { kind: "panel", x: 18, y: 28, w: 7, h: 1 }, { kind: "crates", x: 23, y: 35, w: 3, h: 2 },
  { kind: "desk", x: 17, y: 16, w: 5, h: 1 },
  { kind: "core", x: 4, y: 18, w: 3, h: 3 },
  { kind: "console", x: 60, y: 16, w: 2, h: 7 },
  { kind: "holo", x: 35, y: 20, w: 5, h: 2 },
  { kind: "crates", x: 33, y: 30, w: 3, h: 2 }, { kind: "crates", x: 41, y: 35, w: 3, h: 2 }, { kind: "crates", x: 36, y: 36, w: 2, h: 2 },
];

export const TASK_KINDS = ["wires", "keypad", "align", "hold", "targets"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export interface TaskSpot extends Point { id: string; room: RoomId; name: string; kind: TaskKind }

const task = (id: string, room: RoomId, name: string, kind: TaskKind, x: number, y: number): TaskSpot => ({ id, room, name, kind, x, y });
export const TASKS: TaskSpot[] = [
  task("caf-garbage", "cafeteria", "Jettison garbage", "hold", 44.5, 3),
  task("caf-order", "cafeteria", "Enter meal codes", "keypad", 31.5, 3),
  task("med-scan", "medbay", "Calibrate scanner", "align", 21.5, 4),
  task("med-samples", "medbay", "Sort samples", "targets", 25.5, 4),
  task("elec-wires", "electrical", "Fix wiring", "wires", 20, 29.7),
  task("elec-breaker", "electrical", "Hold breaker", "hold", 24.5, 29.7),
  task("sec-cameras", "security", "Realign cameras", "align", 18, 17.7),
  task("sec-codes", "security", "Reset door codes", "keypad", 23.5, 21.5),
  task("rea-coolant", "reactor", "Vent coolant", "hold", 3, 15.5),
  task("rea-rods", "reactor", "Balance fuel rods", "align", 10.5, 23.5),
  task("nav-course", "navigation", "Chart course", "align", 58.8, 18.5),
  task("nav-debris", "navigation", "Clear debris", "targets", 58.8, 21.5),
  task("adm-badge", "admin", "Scan badge", "keypad", 42.5, 22.5),
  task("adm-wires", "admin", "Patch comms", "wires", 33, 19),
  task("sto-fuel", "storage", "Load fuel", "hold", 32.5, 36.5),
  task("sto-wires", "storage", "Repair cargo lift", "wires", 42.5, 29.5),
];
export const taskById = new Map(TASKS.map((spot) => [spot.id, spot]));

export const EMERGENCY_BUTTON: Point = { x: 38, y: 10.6 };

export interface Vent extends Point { room: RoomId; links: RoomId[] }
export const VENTS: Vent[] = [
  { room: "medbay", x: 25.5, y: 6, links: ["electrical", "security"] },
  { room: "electrical", x: 17.5, y: 35.5, links: ["medbay", "security"] },
  { room: "security", x: 17.5, y: 21.5, links: ["medbay", "electrical"] },
  { room: "cafeteria", x: 31.5, y: 8, links: ["admin", "navigation"] },
  { room: "admin", x: 42.5, y: 19.5, links: ["cafeteria", "navigation"] },
  { room: "navigation", x: 53, y: 23.5, links: ["cafeteria", "admin"] },
  { room: "reactor", x: 10.5, y: 15.5, links: ["storage"] },
  { room: "storage", x: 38.5, y: 34, links: ["reactor"] },
];
export const ventIn = (room: RoomId | null) => VENTS.find((vent) => vent.room === room);

export type Sabotage = "lights" | "reactor" | "o2";
/** Where the crew repairs each system. */
export const REPAIRS: Record<Sabotage, Point & { room: RoomId; name: string }> = {
  lights: { x: 22, y: 29.7, room: "electrical", name: "Restore the lights" },
  reactor: { x: 8.5, y: 19.5, room: "reactor", name: "Stabilise the reactor" },
  o2: { x: 36, y: 22.7, room: "admin", name: "Restart the oxygen" },
};

const inside = ({ x, y, w, h }: Rect, px: number, py: number) => px >= x && px < x + w && py >= y && py < y + h;

/** 0 is hull, 1 is floor, 2 is furniture on the floor. */
export const GRID = new Uint8Array(MAP_W * MAP_H);
for (const { x, y, w, h } of [...Object.values(ROOMS), ...CORRIDORS])
  for (let row = y; row < y + h; row++) GRID.fill(1, row * MAP_W + x, row * MAP_W + x + w);
for (const { x, y, w, h } of PROPS)
  for (let row = y; row < y + h; row++) GRID.fill(2, row * MAP_W + x, row * MAP_W + x + w);

export const tileAt = (x: number, y: number) =>
  x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? 0 : GRID[Math.floor(y) * MAP_W + Math.floor(x)];
export const isFloor = (x: number, y: number) => tileAt(x, y) === 1;

export function roomAt({ x, y }: Point): RoomId | null {
  for (const room of Object.values(ROOMS)) if (inside(room, x, y)) return room.id;
  return null;
}
export const placeName = (at: Point) => { const room = roomAt(at); return room ? ROOMS[room].name : "a corridor"; };

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** How far a ray travels before it meets the hull. */
export function castRay(from: Point, dx: number, dy: number, max: number) {
  let col = Math.floor(from.x), row = Math.floor(from.y);
  const stepX = Math.sign(dx), stepY = Math.sign(dy);
  const perX = dx ? Math.abs(1 / dx) : Infinity, perY = dy ? Math.abs(1 / dy) : Infinity;
  let nextX = dx ? (stepX > 0 ? col + 1 - from.x : from.x - col) * perX : Infinity;
  let nextY = dy ? (stepY > 0 ? row + 1 - from.y : from.y - row) * perY : Infinity;
  for (;;) {
    const travelled = Math.min(nextX, nextY);
    if (travelled >= max) return max;
    if (nextX < nextY) { col += stepX; nextX += perX; } else { row += stepY; nextY += perY; }
    if (tileAt(col, row) === 0) return travelled;
  }
}

export function canSee(from: Point, to: Point, radius: number) {
  const length = distance(from, to);
  if (length > radius) return false;
  return length < 0.01 || castRay(from, (to.x - from.x) / length, (to.y - from.y) / length, length) >= length;
}

/** Half the width of a player's feet. */
export const BODY = 0.32;
export const fits = (x: number, y: number) =>
  isFloor(x - BODY, y - BODY) && isFloor(x + BODY, y - BODY) && isFloor(x - BODY, y + BODY) && isFloor(x + BODY, y + BODY);

/** Moves along each axis on its own, so that players slide along walls. */
export function slide(at: Point, dx: number, dy: number): Point {
  let { x, y } = at;
  if (dx && fits(x + dx, y)) x += dx;
  if (dy && fits(x, y + dy)) y += dy;
  return { x, y };
}

// ============================================================================
// A* over the tiles
// ============================================================================

const centre = (index: number): Point => ({ x: (index % MAP_W) + 0.5, y: Math.floor(index / MAP_W) + 0.5 });

/** The nearest floor tile, because a task or a target can be right next to furniture. */
function nearestFloor(at: Point) {
  const col = Math.floor(at.x), row = Math.floor(at.y);
  let best = -1, bestDistance = Infinity;
  for (let r = Math.max(0, row - 3); r <= Math.min(MAP_H - 1, row + 3); r++)
    for (let c = Math.max(0, col - 3); c <= Math.min(MAP_W - 1, col + 3); c++) {
      const index = r * MAP_W + c;
      const away = distance(at, centre(index));
      if (GRID[index] === 1 && away < bestDistance) { best = index; bestDistance = away; }
    }
  return best;
}

/** A player can walk straight between these two points. */
function clearWalk(from: Point, to: Point) {
  const steps = Math.ceil(distance(from, to) / 0.2);
  for (let step = 0; step <= steps; step++) {
    const part = steps ? step / steps : 0;
    if (!fits(from.x + (to.x - from.x) * part, from.y + (to.y - from.y) * part)) return false;
  }
  return true;
}

/** The points to walk through, without the start. Empty if there is no way, or nothing to walk. */
export function findPath(from: Point, to: Point): Point[] {
  const start = nearestFloor(from), goal = nearestFloor(to);
  if (start < 0 || goal < 0) return [];
  const cost = new Float64Array(MAP_W * MAP_H).fill(Infinity);
  const cameFrom = new Int32Array(MAP_W * MAP_H).fill(-1);
  const closed = new Uint8Array(MAP_W * MAP_H);
  const open = new Set([start]);
  const rank = new Float64Array(MAP_W * MAP_H);
  const target = centre(goal);
  const guess = (index: number) => {
    const at = centre(index), dx = Math.abs(at.x - target.x), dy = Math.abs(at.y - target.y);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  cost[start] = 0;
  rank[start] = guess(start);
  while (open.size) {
    let current = -1;
    for (const index of open) if (current < 0 || rank[index] < rank[current]) current = index;
    if (current === goal) break;
    open.delete(current);
    closed[current] = 1;
    const col = current % MAP_W, row = Math.floor(current / MAP_W);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy || !isFloor(col + dx, row + dy)) continue;
      // Do not cut a corner.
      if (dx && dy && !(isFloor(col + dx, row) && isFloor(col, row + dy))) continue;
      const next = (row + dy) * MAP_W + col + dx;
      if (closed[next]) continue;
      const total = cost[current] + Math.hypot(dx, dy);
      if (total >= cost[next]) continue;
      cost[next] = total;
      cameFrom[next] = current;
      rank[next] = total + guess(next);
      open.add(next);
    }
  }
  if (goal !== start && cameFrom[goal] < 0) return [];
  const tiles: Point[] = [];
  for (let index = goal; index >= 0; index = cameFrom[index]) tiles.push(centre(index));
  tiles.reverse();
  if (fits(to.x, to.y)) tiles.push(to);
  // Leave out the points between which a player can walk straight.
  const path: Point[] = [];
  let at = from, index = 0;
  while (index < tiles.length) {
    let furthest = index;
    for (let ahead = tiles.length - 1; ahead > index; ahead--) if (clearWalk(at, tiles[ahead])) { furthest = ahead; break; }
    path.push(tiles[furthest]);
    at = tiles[furthest];
    index = furthest + 1;
  }
  return path;
}

export function pathLength(from: Point, path: Point[]) {
  let total = 0, at = from;
  for (const point of path) { total += distance(at, point); at = point; }
  return total;
}

/** Somewhere to stand in a room, away from the furniture. */
export function spotIn(room: RoomId, random: () => number): Point {
  const { x, y, w, h } = ROOMS[room];
  for (let attempt = 0; attempt < 60; attempt++) {
    const spot = { x: x + 1 + random() * (w - 2), y: y + 1 + random() * (h - 2) };
    if (fits(spot.x, spot.y)) return spot;
  }
  return centre(nearestFloor({ x: x + w / 2, y: y + h / 2 }));
}
