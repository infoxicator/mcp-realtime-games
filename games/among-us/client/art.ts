import {
  EMERGENCY_BUTTON, GRID, MAP_H, MAP_W, PROPS, REPAIRS, ROOMS, CORRIDORS, TASKS, VENTS, castRay, tileAt, type Point, type Prop,
} from "../shared/map";
import { CHATGPT, HEX, type Color, type View } from "../shared/protocol";

/** Pixels for one tile in the prepared picture of the ship. */
const TILE = 40;
const INK = "#0b1020";

export function shade(hex: string, amount: number) {
  const mix = (at: number) => {
    const value = parseInt(hex.slice(at, at + 2), 16);
    return Math.round(amount < 0 ? value * (1 + amount) : value + (255 - value) * amount);
  };
  return `rgb(${mix(1)} ${mix(3)} ${mix(5)})`;
}
export function pill(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = h / 2) {
  context.beginPath();
  context.roundRect(x, y, w, h, r);
}

// ============================================================================
// The ship. It never changes, so it is drawn once.
// ============================================================================

let ship: HTMLCanvasElement | undefined;

function drawProp(c: CanvasRenderingContext2D, { kind, x, y, w, h }: Prop) {
  const box = (fill: string, inset = 0.08, radius = 0.25) => {
    c.fillStyle = "rgb(0 0 0 / .35)"; pill(c, x + inset, y + inset + 0.14, w - inset * 2, h - inset * 2, radius); c.fill();
    c.fillStyle = fill; pill(c, x + inset, y + inset, w - inset * 2, h - inset * 2, radius); c.fill();
    c.strokeStyle = INK; c.lineWidth = 0.09; c.stroke();
  };
  switch (kind) {
    case "table":
      box("#c9d6e8", 0.05, 0.9);
      c.fillStyle = "#e9f0fa"; pill(c, x + 0.3, y + 0.25, w - 0.6, h - 0.6, 0.7); c.fill();
      break;
    case "bed":
      box("#e9f3f5"); c.fillStyle = "#74c6cb"; pill(c, x + 0.7, y + 0.18, w - 0.9, h - 0.36, 0.15); c.fill();
      break;
    case "console": case "desk": case "panel":
      box("#26314f");
      for (let step = 0.4; step < Math.max(w, h) - 0.5; step += 1) {
        const [px, py] = h > w ? [x + 0.35, y + step] : [x + step, y + 0.25];
        c.fillStyle = ["#58e6d9", "#ffcf4a", "#ff7d6b", "#7da2ff"][Math.floor(step) % 4];
        c.fillRect(px, py, 0.62, 0.42);
      }
      break;
    case "core":
      box("#3a2430", 0.02, 1.2);
      for (const [radius, fill] of [[1.15, "#ff8a3d"], [0.75, "#ffc65c"], [0.36, "#fff6d5"]] as const) {
        c.fillStyle = fill; c.beginPath(); c.arc(x + w / 2, y + h / 2, radius, 0, 7); c.fill();
      }
      break;
    case "holo":
      box("#1d3140"); c.strokeStyle = "#5df2c5"; c.lineWidth = 0.06;
      for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(x + w / 2, y + h / 2, 0.3 + i * 0.17, 0, 7); c.stroke(); }
      break;
    case "crates":
      for (let col = 0; col < w; col++) for (let row = 0; row < h; row++) {
        c.fillStyle = (col + row) % 2 ? "#b98a4c" : "#cf9f5d"; pill(c, x + col + 0.05, y + row + 0.05, 0.9, 0.9, 0.12); c.fill();
        c.strokeStyle = INK; c.lineWidth = 0.07; c.stroke();
        c.beginPath(); c.moveTo(x + col + 0.2, y + row + 0.5); c.lineTo(x + col + 0.8, y + row + 0.5); c.stroke();
      }
  }
}

function drawShip() {
  const canvas = document.createElement("canvas");
  canvas.width = MAP_W * TILE; canvas.height = MAP_H * TILE;
  const c = canvas.getContext("2d")!;
  c.scale(TILE, TILE);
  // The hull around every floor
  c.fillStyle = "#39466b";
  const hull = (grow: number) => { for (const { x, y, w, h } of [...CORRIDORS, ...Object.values(ROOMS)]) { pill(c, x - grow, y - grow, w + grow * 2, h + grow * 2, 0.5 + grow); c.fill(); } };
  c.fillStyle = "#111a33"; hull(0.85);
  c.fillStyle = "#5a6a99"; hull(0.6);
  c.fillStyle = "#39466b"; hull(0.34);
  for (const { x, y, w, h } of CORRIDORS) { c.fillStyle = "#2a3553"; c.fillRect(x, y, w, h); }
  for (const { x, y, w, h, color } of Object.values(ROOMS)) { c.fillStyle = color; c.fillRect(x, y, w, h); }
  for (let row = 0; row < MAP_H; row++) for (let col = 0; col < MAP_W; col++) {
    if (!GRID[row * MAP_W + col]) continue;
    if ((row + col) % 2) { c.fillStyle = "rgb(255 255 255 / .045)"; c.fillRect(col, row, 1, 1); }
    // The wall above a floor throws a shadow on it.
    if (!tileAt(col, row - 1)) { c.fillStyle = "rgb(5 8 20 / .38)"; c.fillRect(col, row, 1, 0.45); }
  }
  for (const { x, y, w, h, name } of Object.values(ROOMS)) {
    c.fillStyle = "rgb(255 255 255 / .2)"; c.textAlign = "center"; c.textBaseline = "middle";
    c.font = `900 ${Math.min(1.5, (w - 1) / name.length * 1.5)}px system-ui, sans-serif`;
    c.fillText(name.toUpperCase(), x + w / 2, y + h - 1.15);
  }
  for (const { x, y } of VENTS) {
    c.fillStyle = "#1a2238"; pill(c, x - 0.75, y - 0.5, 1.5, 1, 0.2); c.fill();
    c.strokeStyle = "#8a97bd"; c.lineWidth = 0.09; c.stroke();
    for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(x - 0.5, y + i * 0.25); c.lineTo(x + 0.5, y + i * 0.25); c.stroke(); }
  }
  for (const prop of PROPS) drawProp(c, prop);
  for (const { x, y } of TASKS) {
    c.fillStyle = "#1c2542"; pill(c, x - 0.42, y - 0.42, 0.84, 0.84, 0.18); c.fill();
    c.strokeStyle = "#8fa3d6"; c.lineWidth = 0.08; c.stroke();
    c.fillStyle = "#67e0ff"; c.fillRect(x - 0.24, y - 0.24, 0.48, 0.3);
    c.fillStyle = "#ffd166"; c.fillRect(x - 0.24, y + 0.14, 0.2, 0.12);
  }
  const { x, y } = EMERGENCY_BUTTON;
  c.fillStyle = "#f5d90a"; pill(c, x - 0.6, y - 0.85, 1.2, 0.8, 0.2); c.fill(); c.strokeStyle = INK; c.lineWidth = 0.08; c.stroke();
  c.fillStyle = "#ff3344"; c.beginPath(); c.arc(x, y - 0.46, 0.28, 0, 7); c.fill(); c.stroke();
  return canvas;
}

// ============================================================================
// The crew: little robots with a glass dome and a lamp on top
// ============================================================================

export interface Pose { color: Color; left: boolean; moving: boolean; ghost?: boolean; time: number }

/** Stands with its feet at 0, 0, and is about 1.7 high. */
export function drawCrew(c: CanvasRenderingContext2D, { color, left, moving, ghost, time }: Pose) {
  const paint = HEX[color], dark = shade(paint, -0.38), light = shade(paint, 0.4);
  const swing = moving ? Math.sin(time / 65) : 0, bob = moving ? Math.abs(Math.sin(time / 65)) * 0.07 : Math.sin(time / 520) * 0.018;
  c.save();
  if (left) c.scale(-1, 1);
  if (ghost) c.globalAlpha *= 0.5;
  c.lineJoin = "round"; c.lineCap = "round"; c.strokeStyle = INK; c.lineWidth = 0.09;
  if (!ghost) { c.fillStyle = "rgb(0 0 0 / .33)"; c.beginPath(); c.ellipse(0, 0.02, 0.5, 0.16, 0, 0, 7); c.fill(); }
  // Boots
  for (const side of [-1, 1]) {
    c.fillStyle = dark;
    pill(c, side * 0.2 - 0.17 + swing * side * 0.12, -0.24 - Math.max(0, swing * side) * 0.12, 0.36, 0.24, 0.1); c.fill(); c.stroke();
  }
  c.translate(0, -bob);
  // Body, with a belt and a letter for people who mix up colours
  c.fillStyle = paint; pill(c, -0.42, -0.86, 0.84, 0.72, 0.26); c.fill(); c.stroke();
  c.fillStyle = dark; c.fillRect(-0.375, -0.34, 0.75, 0.1);
  c.fillStyle = light; pill(c, 0.27, -0.74 + swing * 0.05, 0.24, 0.42, 0.12); c.fill(); c.stroke();
  // Dome, eyes and lamp
  c.fillStyle = "#dff3ff"; c.beginPath(); c.arc(0.02, -1.08, 0.42, 0, 7); c.fill(); c.stroke();
  c.fillStyle = shade(paint, -0.62); pill(c, -0.23, -1.3, 0.58, 0.4, 0.18); c.fill();
  c.fillStyle = "#fff";
  const blink = time % 3700 < 110 ? 0.03 : 0.15;
  pill(c, -0.05, -1.17, 0.1, blink, 0.05); c.fill(); pill(c, 0.15, -1.17, 0.1, blink, 0.05); c.fill();
  c.fillStyle = "rgb(255 255 255 / .75)"; c.beginPath(); c.ellipse(-0.17, -1.31, 0.13, 0.06, -0.6, 0, 7); c.fill();
  c.beginPath(); c.moveTo(0, -1.5); c.lineTo(0, -1.66); c.stroke();
  c.fillStyle = light; c.beginPath(); c.arc(0, -1.71, 0.085, 0, 7); c.fill(); c.stroke();
  c.scale(left ? -1 : 1, 1);
  c.fillStyle = INK; c.font = "900 .3px system-ui, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(color[0].toUpperCase(), -0.06, -0.49);
  c.restore();
}

function drawBody(c: CanvasRenderingContext2D, color: Color) {
  c.save();
  c.strokeStyle = INK; c.lineWidth = 0.09; c.lineJoin = "round";
  c.fillStyle = "rgb(0 0 0 / .35)"; c.beginPath(); c.ellipse(0, 0.05, 0.85, 0.3, 0, 0, 7); c.fill();
  c.fillStyle = HEX[color]; pill(c, -0.7, -0.42, 0.8, 0.5, 0.2); c.fill(); c.stroke();
  c.fillStyle = "#dff3ff"; c.beginPath(); c.arc(0.42, -0.16, 0.34, 0, 7); c.fill(); c.stroke();
  // A cracked dome with switched-off eyes
  c.beginPath(); c.moveTo(0.3, -0.44); c.lineTo(0.44, -0.26); c.lineTo(0.34, -0.14); c.stroke();
  c.lineWidth = 0.06;
  for (const x of [0.36, 0.58]) { c.beginPath(); c.moveTo(x - 0.06, -0.1); c.lineTo(x + 0.06, 0.02); c.moveTo(x + 0.06, -0.1); c.lineTo(x - 0.06, 0.02); c.stroke(); }
  c.restore();
}

function label(c: CanvasRenderingContext2D, text: string, color: Color, y: number, size: number) {
  c.font = `800 ${size}px system-ui, sans-serif`;
  const width = c.measureText(text).width + size * 0.9;
  c.fillStyle = "rgb(8 12 28 / .88)"; pill(c, -width / 2, y - size * 0.75, width, size * 1.5, size * 0.4); c.fill();
  c.strokeStyle = HEX[color]; c.lineWidth = size * 0.14; c.stroke();
  c.fillStyle = shade(HEX[color], 0.35); c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, 0, y + size * 0.05);
}

// ============================================================================
// One frame
// ============================================================================

/** Where the players are drawn. It follows the server smoothly. */
export class Motion {
  private at = new Map<Color, Point & { seen: number }>();
  camera: Point | null = null;
  vision = 8;
  private last = 0;

  update(view: View, now: number, own?: Point | null) {
    const passed = Math.min(100, now - this.last);
    this.last = now;
    const ease = 1 - Math.exp(-passed / 70);
    for (const player of [...view.seen, ...(view.you ? [view.you] : [])]) {
      const known = this.at.get(player.color);
      const target = own && player.color === view.you?.color ? own : player;
      if (!known || now - known.seen > 400 || Math.hypot(known.x - target.x, known.y - target.y) > 3 || target === own) this.at.set(player.color, { x: target.x, y: target.y, seen: now });
      else { known.x += (target.x - known.x) * ease; known.y += (target.y - known.y) * ease; known.seen = now; }
    }
    if (view.you) {
      this.camera = { ...this.of(view.you.color)! };
      this.vision += ((view.you.vision || 30) - this.vision) * (1 - Math.exp(-passed / 220));
    }
  }
  of(color: Color): Point | undefined { return this.at.get(color); }
}

export interface Frame {
  context: CanvasRenderingContext2D; width: number; height: number;
  /** Pixels for one tile. */
  zoom: number;
  view: View; motion: Motion; now: number;
  /** Where the camera looks, if this player is nobody. */
  focus?: Point;
}

const STARS = Array.from({ length: 140 }, (_, i) => ({ x: (i * 137.5) % 1000 / 1000, y: (i * 73.3) % 1000 / 1000, size: 0.6 + (i % 5) * 0.35 }));

export function drawWorld({ context: c, width, height, zoom, view, motion, now, focus }: Frame) {
  ship ??= drawShip();
  const { you } = view;
  const camera = motion.camera ?? focus ?? { x: 38, y: 8.5 };
  c.fillStyle = "#070b1a"; c.fillRect(0, 0, width, height);
  c.fillStyle = "#c9d8ff";
  for (const star of STARS) {
    const x = ((star.x * width * 1.3 - camera.x * zoom * 0.08) % (width * 1.3) + width * 1.3) % (width * 1.3), y = ((star.y * height * 1.3 - camera.y * zoom * 0.08) % (height * 1.3) + height * 1.3) % (height * 1.3);
    c.fillRect(x, y, star.size, star.size);
  }
  c.save();
  c.translate(width / 2, height / 2); c.scale(zoom, zoom); c.translate(-camera.x, -camera.y + 0.5);
  c.imageSmoothingQuality = "high";
  c.drawImage(ship, 0, 0, MAP_W, MAP_H);

  if (you && view.phase === "playing") {
    // Open tasks glow, only for their owner.
    const pulse = 0.5 + Math.sin(now / 260) * 0.5;
    for (const { id, done } of you.tasks) {
      const spot = done ? undefined : TASKS.find((task) => task.id === id);
      if (!spot) continue;
      c.strokeStyle = `rgb(255 214 74 / ${0.55 + pulse * 0.45})`; c.lineWidth = 0.13;
      pill(c, spot.x - 0.55 - pulse * 0.06, spot.y - 0.55 - pulse * 0.06, 1.1 + pulse * 0.12, 1.1 + pulse * 0.12, 0.24); c.stroke();
    }
    if (view.sabotage) {
      const site = REPAIRS[view.sabotage.system];
      c.strokeStyle = `rgb(255 70 70 / ${0.6 + pulse * 0.4})`; c.lineWidth = 0.2; c.beginPath(); c.arc(site.x, site.y, 0.9 + pulse * 0.25, 0, 7); c.stroke();
    }
    if (you.route.length) {
      c.setLineDash([0.32, 0.3]); c.lineDashOffset = -now / 260; c.strokeStyle = "rgb(37 230 234 / .85)"; c.lineWidth = 0.13;
      const from = motion.of(you.color) ?? you;
      c.beginPath(); c.moveTo(from.x, from.y); for (const { x, y } of you.route) c.lineTo(x, y); c.stroke(); c.setLineDash([]);
      const end = you.route.at(-1)!;
      c.beginPath(); c.arc(end.x, end.y, 0.35, 0, 7); c.stroke();
    }
  }
  for (const body of view.bodies) { c.save(); c.translate(body.x, body.y); drawBody(c, body.color); label(c, "BODY", body.color, -0.95, 0.36); c.restore(); }

  const everyone = [...view.seen.map((player) => ({ ...player, mine: false })),
    ...(you ? [{ color: you.color, left: you.left, moving: you.moving, busy: you.doing !== null, ghost: !you.alive, mine: true }] : [])]
    .map((player) => ({ ...player, at: motion.of(player.color) ?? { x: 0, y: 0 } })).sort((a, b) => a.at.y - b.at.y);
  for (const { color, left, moving, busy, ghost, at } of everyone) {
    const entry = view.roster.find((other) => other.color === color);
    c.save(); c.translate(at.x, at.y);
    if (color === CHATGPT && entry?.kind === "chatgpt") {
      const glow = c.createRadialGradient(0, -0.7, 0.2, 0, -0.7, 1.35);
      glow.addColorStop(0, "rgb(37 230 234 / .5)"); glow.addColorStop(1, "rgb(37 230 234 / 0)");
      c.fillStyle = glow; c.beginPath(); c.arc(0, -0.7, 1.35, 0, 7); c.fill();
    }
    c.scale(1.15, 1.15);
    drawCrew(c, { color, left, moving, ghost, time: now + color.length * 431 });
    label(c, color === CHATGPT && entry?.kind === "chatgpt" ? "CYAN · ChatGPT" : entry?.kind === "human" && entry.name.toUpperCase() !== color.toUpperCase() ? `${color.toUpperCase()} · ${entry.name}` : color.toUpperCase(), color, -2.08, 0.34);
    if (busy) {
      c.strokeStyle = "#ffd64a"; c.lineWidth = 0.1; c.beginPath(); c.arc(0.62, -1.3, 0.17, now / 240, now / 240 + 4.4); c.stroke();
    }
    if (entry?.speaking) {
      c.fillStyle = "#7dff9b"; for (let bar = 0; bar < 3; bar++) { const tall = 0.14 + Math.abs(Math.sin(now / 110 + bar)) * 0.26; c.fillRect(-0.9 + bar * 0.13, -1.1 - tall / 2, 0.08, tall); }
    }
    c.restore();
  }
  for (const { kind, x, y, color } of view.effects) {
    c.save(); c.translate(x, y - 0.6);
    const beat = (now % 500) / 500;
    c.strokeStyle = kind === "kill" ? "#ff3344" : kind === "vent" ? "#c7d2f2" : "#7dff9b"; c.lineWidth = 0.14 * (1 - beat) + 0.03;
    c.beginPath(); c.arc(0, 0, 0.4 + beat * 1.3, 0, 7); c.stroke();
    label(c, kind === "kill" ? "ELIMINATED!" : kind === "vent" ? "VENT!" : "DONE", color, -1.9 - beat * 0.2, 0.4);
    c.restore();
  }
  c.restore();

  if (you && view.phase === "playing" && you.vision) drawFog(c, width, height, zoom, camera, motion.vision);
}

const RAYS = 240;
let fog: HTMLCanvasElement | undefined;
/** Everything outside this player's sight goes dark. The server has not sent anybody who is there. */
function drawFog(c: CanvasRenderingContext2D, width: number, height: number, zoom: number, eye: Point, vision: number) {
  // Half the size, because its edges are soft.
  fog ??= document.createElement("canvas");
  const w = Math.ceil(width / 2), h = Math.ceil(height / 2), scale = zoom / 2;
  if (fog.width !== w || fog.height !== h) { fog.width = w; fog.height = h; }
  const f = fog.getContext("2d")!;
  f.globalCompositeOperation = "source-over"; f.clearRect(0, 0, w, h); f.fillStyle = "rgb(4 7 18 / .86)"; f.fillRect(0, 0, w, h);
  f.globalCompositeOperation = "destination-out";
  const cx = w / 2, cy = h / 2 + scale * 0.5;
  const light = f.createRadialGradient(cx, cy, vision * scale * 0.72, cx, cy, vision * scale);
  light.addColorStop(0, "#000"); light.addColorStop(1, "transparent");
  f.fillStyle = light; f.beginPath();
  for (let ray = 0; ray < RAYS; ray++) {
    const angle = (ray / RAYS) * Math.PI * 2, dx = Math.cos(angle), dy = Math.sin(angle);
    // A little of the wall stays visible.
    const reach = Math.min(vision, castRay(eye, dx, dy, vision) + (dy < 0 ? 0.55 : 0.3)) * scale;
    f.lineTo(cx + dx * reach, cy + dy * reach);
  }
  f.closePath(); f.fill();
  c.drawImage(fog, 0, 0, width, height);
}

/** The ship as a map, with this player and the open tasks. */
export function drawMap(c: CanvasRenderingContext2D, view: View, motion: Motion, x: number, y: number, w: number, now: number) {
  const scale = w / MAP_W;
  c.save(); c.translate(x, y); c.scale(scale, scale);
  for (const { x: rx, y: ry, w: rw, h: rh } of CORRIDORS) { c.fillStyle = "#4a5a88"; c.fillRect(rx, ry, rw, rh); }
  for (const room of Object.values(ROOMS)) {
    const isBroken = view.sabotage && REPAIRS[view.sabotage.system].room === room.id && now % 700 < 400;
    c.fillStyle = isBroken ? "#ff4455" : shade(room.color, 0.12); pill(c, room.x, room.y, room.w, room.h, 1); c.fill();
    c.fillStyle = "#fff"; c.font = "800 2.05px system-ui, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(room.name === "Navigation" ? "Navig." : room.name, room.x + room.w / 2, room.y + room.h / 2);
  }
  if (view.you) {
    for (const { id, done } of view.you.tasks) {
      const spot = done ? undefined : TASKS.find((task) => task.id === id);
      if (spot) { c.fillStyle = "#ffd64a"; c.strokeStyle = INK; c.lineWidth = 0.3; c.beginPath(); c.arc(spot.x, spot.y, 1.05, 0, 7); c.fill(); c.stroke(); }
    }
    const at = motion.of(view.you.color) ?? view.you;
    c.fillStyle = HEX[view.you.color]; c.strokeStyle = "#fff"; c.lineWidth = 0.5; c.beginPath(); c.arc(at.x, at.y, 1.5, 0, 7); c.fill(); c.stroke();
  }
  c.restore();
}
