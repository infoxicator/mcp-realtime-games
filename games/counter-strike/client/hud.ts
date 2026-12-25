import { BOMB_SITES, MAP_BOXES, MAP_HALF, MAP_SIZE, ZONE_DEFS, compassHeading } from "../shared/map";
import { activeModChips } from "../shared/mods";
import { AI_PLAYER_ID, type Snapshot } from "../shared/protocol";
import { WEAPON_SPECS } from "../shared/weapons";

/**
 * Zero-cheat tactical minimap:
 * - Always shows teammates & spawned map gadgets/ramps
 * - Shows ONLY spotted enemies (direct LOS, not occluded by walls or smoke)
 * - Shows fading amber '?' last-seen markers where enemies were recently spotted
 */
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  snap: Snapshot,
  x: number,
  y: number,
  size: number,
) {
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = "rgba(10, 15, 28, 0.86)";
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

  // Map walls & balconies
  for (const b of MAP_BOXES) {
    if (b.minY >= 3.2) continue;
    const p1 = toMap(b.minX, b.minZ);
    const p2 = toMap(b.maxX, b.maxZ);
    ctx.fillStyle =
      b.material === "balcony"
        ? "rgba(250, 204, 21, 0.28)"
        : b.material === "crate" || b.material === "sandbags"
          ? "#7a5c3c"
          : "#9c8563";
    ctx.fillRect(p1.mx, p1.my, Math.max(2, p2.mx - p1.mx), Math.max(2, p2.my - p1.my));
  }

  // Active smoke clouds on radar
  for (const g of snap.grenades) {
    if (!g.detonated || g.smokeLeft <= 0) continue;
    const p = toMap(g.x, g.z);
    ctx.fillStyle = "rgba(203, 213, 225, 0.55)";
    ctx.beginPath();
    ctx.arc(p.mx, p.my, 4.6 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // Spawned live-mod objects
  for (const obj of snap.objects) {
    const p = toMap(obj.x, obj.z);
    ctx.fillStyle =
      obj.kind === "jump_pad"
        ? "#22d3ee"
        : obj.kind === "heal_zone"
          ? "#4ade80"
          : obj.kind === "turret"
            ? "#facc15"
            : obj.kind === "ramp" || obj.kind === "stairs" || obj.kind === "platform"
              ? "#c084fc"
              : obj.kind === "explosive_barrel"
                ? "#ef4444"
                : "#a16207";
    ctx.fillRect(p.mx - 3, p.my - 3, 6, 6);
  }

  // Bombsite A & B markers
  ctx.font = `900 ${Math.round(size * 0.082)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [key, site] of Object.entries(BOMB_SITES) as ["A" | "B", { x: number; z: number }][]) {
    const p = toMap(site.x, site.z);
    ctx.fillStyle = key === "A" ? "rgba(249, 115, 22, 0.24)" : "rgba(56, 189, 248, 0.24)";
    ctx.beginPath();
    ctx.arc(p.mx, p.my, size * 0.072, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = key === "A" ? "#fb923c" : "#38bdf8";
    ctx.fillText(key, p.mx, p.my);
  }

  // Bomb indicator (planted or dropped/allied carrier)
  if (snap.bomb && (snap.bomb.status === "planted" || !snap.bomb.carrierId)) {
    const bp = toMap(snap.bomb.x, snap.bomb.z);
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(bp.mx, bp.my, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Team pings
  for (const ping of snap.pings) {
    const p = toMap(ping.x, ping.z);
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.mx, p.my, 6, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Last-seen enemy markers (fading amber '?')
  for (const ls of snap.lastSeen) {
    const age = Math.max(0, snap.now - ls.at);
    const alpha = Math.max(0.2, 1 - age / 4.5);
    const p = toMap(ls.x, ls.z);
    ctx.fillStyle = `rgba(251, 146, 60, ${alpha.toFixed(2)})`;
    ctx.font = "900 11px system-ui, sans-serif";
    ctx.fillText("?", p.mx, p.my);
  }

  // Players (ZERO CHEAT: enemies only appear when spotted!)
  const me = snap.players.find((p) => p.id === snap.youId);
  for (const p of snap.players) {
    if (!p.alive || p.hidden) continue;
    const isMe = p.id === snap.youId;
    const isAi = p.id === AI_PLAYER_ID;
    const isAlly = me ? p.team === me.team : p.team === "wardens";
    if (!isAlly && !p.spotted) continue;

    const m = toMap(p.x, p.z);
    ctx.fillStyle = isMe ? "#ffffff" : isAi ? "#22d3ee" : isAlly ? "#38bdf8" : "#f97316";
    ctx.beginPath();
    ctx.arc(m.mx, m.my, isMe ? 4.8 : isAi ? 4.4 : 3.5, 0, Math.PI * 2);
    ctx.fill();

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
 * Composite AGENT-1's WebGL 3D camera + ultra-readable zero-cheat Vision HUD onto 1280×720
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
    ctx.fillStyle = "rgba(8, 12, 24, 0.82)";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#67e8f9";
    ctx.font = "900 42px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("BREACHPOINT · CONNECTING TO SUNFALL…", width / 2, height / 2);
    return;
  }

  const ai = snap.players.find((p) => p.id === AI_PLAYER_ID);

  if (ai && ai.flashed > 0.05) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.88, ai.flashed)})`;
    ctx.fillRect(0, 0, width, height);
  }

  // Center tactical crosshair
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

  // Top telemetry header
  ctx.fillStyle = "rgba(8, 13, 24, 0.86)";
  ctx.fillRect(0, 0, width, 54);
  ctx.fillStyle = "#22d3ee";
  ctx.fillRect(0, 52, width, 2);

  ctx.font = "900 21px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#22d3ee";
  ctx.fillText(`YOU: AGENT-1 (${ai?.team.toUpperCase() ?? "WARDENS"})`, 18, 27);

  const mins = Math.floor(snap.timeLeft / 60);
  const secs = String(snap.timeLeft % 60).padStart(2, "0");
  ctx.textAlign = "center";
  ctx.fillStyle = "#38bdf8";
  ctx.fillText(`WARDENS ${snap.scores.wardens}`, width / 2 - 145, 27);
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(`${mins}:${secs}`, width / 2, 27);
  ctx.fillStyle = "#fb923c";
  ctx.fillText(`RAIDERS ${snap.scores.raiders}`, width / 2 + 145, 27);

  const zoneLabel = ai ? ZONE_DEFS[ai.zone].shortLabel : "MID";
  const elev = ai && ai.y > 4.2 ? "ROOF" : ai && ai.y > 1.7 ? "BALCONY" : "GROUND";
  const heading = ai ? compassHeading(ai.yaw) : "N";
  ctx.textAlign = "right";
  ctx.fillStyle = "#fde047";
  ctx.fillText(
    `${zoneLabel} (${elev}) · ${heading} · ${snap.cameraMode === "tactical_drone" ? "DRONE" : "1ST PERSON"}`,
    width - 18,
    27,
  );

  // Zero-cheat minimap
  drawMinimap(ctx, snap, 18, 68, 184);

  // Squad & spotted contacts card below minimap: explicitly separate personal LOS ("EYES ON") from squad radar!
  const allies = snap.players.filter((p) => ai && p.team === ai.team && p.id !== ai.id && p.kind === "human");
  const spottedEnemies = snap.players.filter((p) => ai && p.team !== ai.team && p.alive && p.spotted && !p.hidden);
  const directEyes = spottedEnemies.filter((e) => e.seenDirectly);
  const squadOnly = spottedEnemies.filter((e) => !e.seenDirectly);
  const lines: { text: string; color: string }[] = [];
  for (const h of allies.slice(0, 2)) {
    lines.push({
      text: `ALLY ${h.name}: ${h.alive ? `${h.hp}HP` : "DOWN"} · ${ZONE_DEFS[h.zone].shortLabel}`,
      color: h.hp < 45 ? "#fca5a5" : "#7dd3fc",
    });
  }
  if (directEyes.length > 0) {
    const zones = [...new Set(directEyes.map((e) => ZONE_DEFS[e.zone].shortLabel))].join(", ");
    lines.push({ text: `EYES ON: ${directEyes.length} enemy in ${zones}`, color: "#fb923c" });
  }
  if (squadOnly.length > 0) {
    const zones = [...new Set(squadOnly.map((e) => ZONE_DEFS[e.zone].shortLabel))].join(", ");
    lines.push({ text: `SQUAD RADAR: ${squadOnly.length} in ${zones} (no LOS)`, color: "#facc15" });
  }
  if (directEyes.length === 0 && squadOnly.length === 0) {
    lines.push({ text: "No confirmed contacts", color: "#94a3b8" });
  }
  if (snap.bomb) {
    lines.push({
      text:
        snap.bomb.status === "planted"
          ? `BOMB PLANTED AT ${snap.bomb.site} (${Math.ceil(snap.bomb.timer)}s)`
          : `BOMB: ${snap.bomb.carrierName ? `Carried by ${snap.bomb.carrierName}` : "Dropped"}`,
      color: snap.bomb.status === "planted" ? "#f87171" : "#fde047",
    });
  }

  ctx.fillStyle = "rgba(8, 13, 24, 0.82)";
  ctx.beginPath();
  ctx.roundRect(18, 260, 286, 14 + lines.length * 22, 8);
  ctx.fill();
  ctx.textAlign = "left";
  ctx.font = "800 13px ui-monospace, monospace";
  lines.forEach((l, i) => {
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, 28, 276 + i * 22);
  });

  // Active Live Mods Banner
  const chips = activeModChips(snap.mods);
  if (chips.length > 0) {
    const label = `LIVE MODS: ${chips.slice(0, 5).join(" · ")}`;
    ctx.font = "800 15px ui-monospace, monospace";
    const w = Math.min(680, ctx.measureText(label).width + 30);
    ctx.fillStyle = "rgba(88, 28, 135, 0.88)";
    ctx.beginPath();
    ctx.roundRect((width - w) / 2, 66, w, 32, 8);
    ctx.fill();
    ctx.strokeStyle = "#e879f9";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#fdf4ff";
    ctx.textAlign = "center";
    ctx.fillText(label, width / 2, 82);
  }

  // Latest mod toast
  const latestMod = snap.modFeed[snap.modFeed.length - 1];
  if (latestMod && snap.now - latestMod.at < 7) {
    const text = `⚡ MOD BY ${latestMod.by.toUpperCase()}: ${latestMod.summary}`;
    ctx.font = "800 17px system-ui, sans-serif";
    const w = Math.min(760, ctx.measureText(text).width + 34);
    ctx.fillStyle = "rgba(6, 78, 59, 0.9)";
    ctx.beginPath();
    ctx.roundRect((width - w) / 2, 106, w, 34, 8);
    ctx.fill();
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ecfdf5";
    ctx.textAlign = "center";
    ctx.fillText(text, width / 2, 123);
  }

  // Kill feed
  ctx.textAlign = "right";
  ctx.font = "700 14px system-ui, sans-serif";
  snap.kills.slice(-4).forEach((k, idx) => {
    const ky = 78 + idx * 25;
    const text = `${k.killerName} [${k.weapon.toUpperCase()}${k.headshot ? " HS" : ""}] ${k.victimName}`;
    const kw = ctx.measureText(text).width + 18;
    ctx.fillStyle = "rgba(10, 15, 28, 0.8)";
    ctx.fillRect(width - 18 - kw, ky - 11, kw, 21);
    ctx.fillStyle = k.killerTeam === "wardens" ? "#7dd3fc" : "#fdba74";
    ctx.fillText(text, width - 26, ky);
  });

  // Bottom tactical bar
  ctx.fillStyle = "rgba(8, 13, 24, 0.86)";
  ctx.fillRect(0, height - 60, width, 60);

  if (ai) {
    ctx.textAlign = "left";
    ctx.font = "900 24px system-ui, sans-serif";
    ctx.fillStyle = ai.alive ? (ai.hp > 40 ? "#4ade80" : "#f87171") : "#f87171";
    ctx.fillText(ai.alive ? `HP ${ai.hp}  ARM ${ai.armor}` : `RESPAWNING ${Math.ceil(ai.respawnIn)}s`, 20, height - 30);

    ctx.textAlign = "center";
    ctx.font = "700 17px system-ui, sans-serif";
    ctx.fillStyle = "#67e8f9";
    ctx.fillText(`ORDER: ${ai.aiOrder ?? "Patrolling"}`, width / 2, height - 30);

    ctx.textAlign = "right";
    ctx.font = "900 20px system-ui, sans-serif";
    ctx.fillStyle = "#f8fafc";
    const wSpec = WEAPON_SPECS[ai.weapon];
    const nadeState = ai.grenadeCd > 0 ? `${ai.grenadeCd.toFixed(0)}s` : "RDY";
    ctx.fillText(
      `${wSpec.shortName} ${snap.mods.infiniteAmmo ? "∞" : `${ai.ammo}/${ai.maxAmmo}`} · ${snap.mods.grenadeKey}:${snap.mods.grenadeType.toUpperCase()} (${nadeState})`,
      width - 20,
      height - 30,
    );
  }
}
