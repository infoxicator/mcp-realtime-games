import { BOMB_SITES, MAP_BOXES, MAP_HALF, MAP_SIZE, ZONE_DEFS, compassHeading } from "../shared/map";
import { activeModChips } from "../shared/mods";
import { AI_PLAYER_ID, type Snapshot } from "../shared/protocol";
import { WEAPON_SPECS } from "../shared/weapons";

/** Draw crisp CS-style tactical radar/minimap on any 2D canvas context. */
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  snap: Snapshot,
  x: number,
  y: number,
  size: number,
) {
  ctx.save();
  ctx.translate(x, y);

  // Panel background
  ctx.fillStyle = "rgba(10, 15, 28, 0.84)";
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const scale = (size - 12) / MAP_SIZE;
  const toMap = (wx: number, wz: number) => ({
    mx: 6 + (wx + MAP_HALF) * scale,
    my: 6 + (wz + MAP_HALF) * scale,
  });

  // Map walls & cover
  for (const b of MAP_BOXES) {
    if (b.minY >= 2.5) continue; // skip overhead arches
    const p1 = toMap(b.minX, b.minZ);
    const p2 = toMap(b.maxX, b.maxZ);
    ctx.fillStyle = b.material === "crate" || b.material === "sandbags" ? "#7a5c3c" : "#9c8563";
    ctx.fillRect(p1.mx, p1.my, Math.max(2, p2.mx - p1.mx), Math.max(2, p2.my - p1.my));
  }

  // Dynamic mod objects on radar
  for (const obj of snap.objects) {
    const p = toMap(obj.x, obj.z);
    ctx.fillStyle =
      obj.kind === "jump_pad"
        ? "#22d3ee"
        : obj.kind === "heal_zone"
          ? "#4ade80"
          : obj.kind === "turret"
            ? "#facc15"
            : obj.kind === "explosive_barrel"
              ? "#ef4444"
              : "#a16207";
    ctx.beginPath();
    ctx.arc(p.mx, p.my, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bombsite A & B markers
  ctx.font = `900 ${Math.round(size * 0.085)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [key, site] of Object.entries(BOMB_SITES) as ["A" | "B", { x: number; z: number }][]) {
    const p = toMap(site.x, site.z);
    ctx.fillStyle = key === "A" ? "rgba(249, 115, 22, 0.25)" : "rgba(56, 189, 248, 0.25)";
    ctx.beginPath();
    ctx.arc(p.mx, p.my, size * 0.075, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = key === "A" ? "#fb923c" : "#38bdf8";
    ctx.fillText(key, p.mx, p.my);
  }

  // Pings
  for (const ping of snap.pings) {
    const p = toMap(ping.x, ping.z);
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.mx, p.my, 6, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Players
  const me = snap.players.find((p) => p.id === snap.youId);
  for (const p of snap.players) {
    if (!p.alive) continue;
    const m = toMap(p.x, p.z);
    const isMe = p.id === snap.youId;
    const isAi = p.id === AI_PLAYER_ID;
    const isAlly = me ? p.team === me.team : p.team === "wardens";

    ctx.fillStyle = isMe ? "#ffffff" : isAi ? "#22d3ee" : isAlly ? "#38bdf8" : "#f97316";
    ctx.beginPath();
    ctx.arc(m.mx, m.my, isMe ? 4.8 : isAi ? 4.4 : 3.4, 0, Math.PI * 2);
    ctx.fill();

    // Facing wedge for self & AI
    if (isMe || isAi) {
      ctx.strokeStyle = isMe ? "#ffffff" : "#22d3ee";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(m.mx, m.my);
      ctx.lineTo(m.mx - Math.sin(p.yaw) * 10, m.my - Math.cos(p.yaw) * 10);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/**
 * Composite AGENT-1's WebGL 3D camera + ultra-readable tactical Vision HUD onto a 1280×720 canvas
 * for WebRTC streaming into ChatGPT Voice.
 */
export function drawAiPovOverlay(
  ctx: CanvasRenderingContext2D,
  webglCanvas: HTMLCanvasElement,
  snap: Snapshot | null,
  width = 1280,
  height = 720,
) {
  ctx.drawImage(webglCanvas, 0, 0, width, height);

  if (!snap) {
    ctx.fillStyle = "rgba(8, 12, 24, 0.78)";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#67e8f9";
    ctx.font = "900 42px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("BREACHPOINT · CONNECTING TO SUNFALL…", width / 2, height / 2);
    return;
  }

  const ai = snap.players.find((p) => p.id === AI_PLAYER_ID);

  // Flashbang whiteout
  if (ai && ai.flashed > 0.05) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.88, ai.flashed)})`;
    ctx.fillRect(0, 0, width, height);
  }

  // Center tactical crosshair (in first-person mode)
  if (snap.cameraMode === "first_person" && ai?.alive) {
    const cx = width / 2;
    const cy = height / 2;
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy);
    ctx.lineTo(cx - 4, cy);
    ctx.moveTo(cx + 4, cy);
    ctx.lineTo(cx + 12, cy);
    ctx.moveTo(cx, cy - 12);
    ctx.lineTo(cx, cy - 4);
    ctx.moveTo(cx, cy + 4);
    ctx.lineTo(cx, cy + 12);
    ctx.stroke();
  }

  // Top tactical telemetry bar (high-contrast for Vision models!)
  ctx.fillStyle = "rgba(8, 13, 24, 0.84)";
  ctx.fillRect(0, 0, width, 54);
  ctx.fillStyle = "#22d3ee";
  ctx.fillRect(0, 52, width, 2);

  // Left: AI identity + Team
  ctx.font = "900 22px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#22d3ee";
  ctx.fillText(`YOU: AGENT-1 (${ai?.team.toUpperCase() ?? "WARDENS"})`, 18, 27);

  // Center: Scoreboard + Clock + Zone + Compass
  const mins = Math.floor(snap.timeLeft / 60);
  const secs = String(snap.timeLeft % 60).padStart(2, "0");
  ctx.textAlign = "center";
  ctx.fillStyle = "#38bdf8";
  ctx.fillText(`WARDENS ${snap.scores.wardens}`, width / 2 - 140, 27);
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(`${mins}:${secs}`, width / 2, 27);
  ctx.fillStyle = "#fb923c";
  ctx.fillText(`RAIDERS ${snap.scores.raiders}`, width / 2 + 140, 27);

  // Right: Current Zone + Compass Heading
  const zoneLabel = ai ? ZONE_DEFS[ai.zone].shortLabel : "MID";
  const heading = ai ? compassHeading(ai.yaw) : "N";
  ctx.textAlign = "right";
  ctx.fillStyle = "#fde047";
  ctx.fillText(`${zoneLabel} · ${heading} · ${snap.cameraMode === "tactical_drone" ? "DRONE CAM" : "1ST PERSON"}`, width - 18, 27);

  // Minimap (top-left under header)
  drawMinimap(ctx, snap, 18, 68, 184);

  // Active Live Mods Banner (top-center under header)
  const chips = activeModChips(snap.mods);
  if (chips.length > 0) {
    const label = `LIVE MODS: ${chips.slice(0, 5).join(" · ")}`;
    ctx.font = "800 16px ui-monospace, monospace";
    const w = Math.min(680, ctx.measureText(label).width + 32);
    ctx.fillStyle = "rgba(88, 28, 135, 0.88)";
    ctx.beginPath();
    ctx.roundRect((width - w) / 2, 66, w, 34, 8);
    ctx.fill();
    ctx.strokeStyle = "#e879f9";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#fdf4ff";
    ctx.textAlign = "center";
    ctx.fillText(label, width / 2, 83);
  }

  // Latest live mod toast
  const latestMod = snap.modFeed[snap.modFeed.length - 1];
  if (latestMod && snap.now - latestMod.at < 7) {
    const text = `⚡ MOD BY ${latestMod.by.toUpperCase()}: ${latestMod.summary}`;
    ctx.font = "800 18px system-ui, sans-serif";
    const w = Math.min(760, ctx.measureText(text).width + 36);
    ctx.fillStyle = "rgba(6, 78, 59, 0.9)";
    ctx.beginPath();
    ctx.roundRect((width - w) / 2, 108, w, 36, 8);
    ctx.fill();
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ecfdf5";
    ctx.textAlign = "center";
    ctx.fillText(text, width / 2, 126);
  }

  // Kill feed (top-right)
  ctx.textAlign = "right";
  ctx.font = "700 15px system-ui, sans-serif";
  const recentKills = snap.kills.slice(-4);
  recentKills.forEach((k, idx) => {
    const ky = 78 + idx * 26;
    const text = `${k.killerName} [${k.weapon.toUpperCase()}${k.headshot ? " HS" : ""}] ${k.victimName}`;
    const kw = ctx.measureText(text).width + 20;
    ctx.fillStyle = "rgba(10, 15, 28, 0.78)";
    ctx.fillRect(width - 18 - kw, ky - 11, kw, 22);
    ctx.fillStyle = k.killerTeam === "wardens" ? "#7dd3fc" : "#fdba74";
    ctx.fillText(text, width - 28, ky);
  });

  // Bottom bar: HP, Weapon, Order, Squad Radio
  ctx.fillStyle = "rgba(8, 13, 24, 0.84)";
  ctx.fillRect(0, height - 62, width, 62);

  if (ai) {
    ctx.textAlign = "left";
    ctx.font = "900 26px system-ui, sans-serif";
    ctx.fillStyle = ai.alive ? (ai.hp > 40 ? "#4ade80" : "#f87171") : "#f87171";
    ctx.fillText(ai.alive ? `HP ${ai.hp}  ARM ${ai.armor}` : `RESPAWNING ${Math.ceil(ai.respawnIn)}s`, 20, height - 31);

    ctx.textAlign = "center";
    ctx.font = "700 18px system-ui, sans-serif";
    ctx.fillStyle = "#67e8f9";
    ctx.fillText(`ORDER: ${ai.aiOrder ?? "Patrolling"}`, width / 2, height - 31);

    ctx.textAlign = "right";
    ctx.font = "900 22px system-ui, sans-serif";
    ctx.fillStyle = "#f8fafc";
    const wSpec = WEAPON_SPECS[ai.weapon];
    ctx.fillText(
      `${wSpec.shortName} ${snap.mods.infiniteAmmo ? "∞" : `${ai.ammo}/${ai.maxAmmo}`}  ·  ${snap.mods.grenadeKey}: ${snap.mods.grenadeType.toUpperCase()}`,
      width - 20,
      height - 31,
    );
  }
}
