import { BOMB_SITES, ZONE_DEFS } from "../shared/map";
import { activeModChips } from "../shared/mods";
import {
  AI_PLAYER_ID,
  type BotSkill,
  type GameMode,
  type MapObjectKind,
  type ServerMessage,
  type Snapshot,
  type TeamChoice,
  type Vec3,
  type WeaponId,
  type ZoneId,
} from "../shared/protocol";
import { WEAPON_SPECS } from "../shared/weapons";
import { TacticalAudio } from "./audio";
import { drawMinimap } from "./hud";
import { TraceLog, connectRoom, type Link } from "./net";
import { SunfallRenderer } from "./renderer";
import { createSquadVoice } from "./voice";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>("game-canvas");
const minimap = $<HTMLCanvasElement>("minimap");
const mmCtx = minimap.getContext("2d")!;

let renderer: SunfallRenderer | null = null;
try {
  renderer = new SunfallRenderer(canvas, { width: window.innerWidth, height: window.innerHeight, shadows: true });
} catch (err) {
  console.warn("WebGL initialization failed:", err);
}

const audio = new TacticalAudio();
const traces = new TraceLog();

let roomCode = "";
let link: Link | null = null;
let myId: string | null = null;
let myToken: string | undefined;
let snapshot: Snapshot | null = null;
let deployed = false;

// Local FPS look & key state
let yaw = Math.PI;
let pitch = 0;
let yawSynced = false;
const keys = new Set<string>();
let mouseFire = false;
let mouseFirePressed = false;
let mouseScope = false;
let lastAimPoint: Vec3 | undefined;

let lastShotAudioId = 0;
let lastExpAudioId = 0;
let lastModAudioId = 0;
let lastStepAt = 0;
let lastHp = 100;
let hitmarkerUntil = 0;
let modToastUntil = 0;
let lastModToastId = 0;

const voice = createSquadVoice({
  youId: () => myId,
  send: (msg) => link?.send(msg),
  onChange: renderVoiceButtons,
});

function renderVoiceButtons() {
  $("voice-join-btn").textContent = voice.on
    ? `Leave voice chat (${voice.connected} connected)`
    : "Join voice chat";
  $("voice-mute-btn").hidden = !voice.on;
  $("voice-mute-btn").textContent = voice.muted ? "Unmute mic" : "Mute mic";
  $("voice-ai-btn").hidden = !voice.on;
  $("voice-ai-btn").textContent = voice.bridged ? "Sharing ChatGPT's voice ✓" : "Share ChatGPT's voice";
}

function isAnyModalOpen(): boolean {
  return !$("menu-overlay").hidden || !$("mod-console").hidden || !$("buy-menu").hidden;
}

/** P0 FIX: immediately flush neutral inputs when opening ANY modal so movement/firing never stick! */
function releaseAllInputs() {
  keys.clear();
  mouseFire = false;
  mouseFirePressed = false;
  mouseScope = false;
  if (deployed && link) {
    link.send({
      type: "input",
      input: {
        forward: 0,
        right: 0,
        yaw,
        pitch,
        jump: false,
        crouch: false,
        fire: false,
        firePressed: false,
        reload: false,
        scoped: false,
        interact: false,
        aimPoint: lastAimPoint,
      },
    });
  }
}

/** The same menu opens the game and pauses it; once playing, name and team move out of the way with the match options. */
function setMenuPaused(paused: boolean) {
  $("play-btn").textContent = paused ? "Resume" : "Play";
  $("pause-actions").hidden = !paused;
  if (paused) $("match-options").prepend(...$("identity").children);
  else $("identity").append(...[$("player-name"), $("player-team")].map((field) => field.closest("label")!));
}

function closeSubModals() {
  $("mod-console").hidden = true;
  $("buy-menu").hidden = true;
}

function requestLock() {
  if (isAnyModalOpen()) return;
  try {
    canvas.requestPointerLock?.();
  } catch {
    // Fallback mouse aiming still works
  }
}

async function ensureRoomCode(): Promise<string> {
  const match = /^\/room\/([A-Za-z]{4})\/?$/.exec(location.pathname);
  if (match) return match[1].toUpperCase();
  const res = await fetch("/api/rooms", { method: "POST" });
  const data = (await res.json()) as { room?: string; error?: string };
  if (!res.ok || !data.room) throw new Error(data.error || "Could not create room");
  history.replaceState(null, "", `/room/${data.room}`);
  return data.room;
}

async function connectToRoom(code: string) {
  roomCode = code;
  $("room-code-display").textContent = code;
  link?.close();
  const wsProto = location.protocol === "https:" ? "wss:" : "ws:";
  link = connectRoom(`${wsProto}//${location.host}/api/rooms/${code}/ws`, {
    onOpen: () => {
      if (deployed) sendJoin();
    },
    onMessage: handleServerMessage,
  });
}

function sendJoin() {
  const name = ($<HTMLInputElement>("player-name").value || "Operator").trim();
  const team = $<HTMLSelectElement>("player-team").value as TeamChoice;
  link?.send({ type: "join", name, team, token: myToken });
}

function handleServerMessage(msg: ServerMessage) {
  voice.receive(msg);

  if (msg.type === "welcome") {
    myId = msg.playerId;
    myToken = msg.token;
    return;
  }

  if (msg.type === "trace") {
    traces.add(msg.trace);
    traces.render($("ai-trace-list"));
    return;
  }

  if (msg.type === "error") {
    $("menu-error").textContent = msg.message;
    $("mod-feedback").textContent = msg.message;
    return;
  }

  if (msg.type === "snapshot") {
    snapshot = msg.snapshot;
    processAudioAndEvents(snapshot);
    updateHud(snapshot);
  }
}

function processAudioAndEvents(snap: Snapshot) {
  const me = snap.players.find((p) => p.id === myId);
  if (me && !yawSynced) {
    yaw = me.yaw;
    pitch = me.pitch;
    yawSynced = true;
  }

  if (me) {
    if (me.hp < lastHp && me.alive) {
      $("damage-vignette").style.opacity = "0.9";
      setTimeout(() => ($("damage-vignette").style.opacity = "0"), 180);
    }
    lastHp = me.hp;

    // Spatial footsteps while running on ground
    const speed = Math.hypot(me.vx, me.vz);
    if (me.alive && speed > 1.8 && Math.abs(me.vy) < 0.2 && performance.now() - lastStepAt > 360) {
      lastStepAt = performance.now();
      audio.playFootstep(0.055);
    }
  }

  for (const s of snap.shots) {
    if (s.id <= lastShotAudioId) continue;
    lastShotAudioId = s.id;
    const isMe = s.shooterId === myId;
    const dist = me ? Math.hypot(s.from.x - me.x, s.from.z - me.z) : 10;
    const vol = isMe ? 0.3 : Math.max(0.03, 0.22 / (1 + dist * 0.08));
    audio.playShot(s.weapon, vol);

    // Apply real recoil kick to local player aim (unless noRecoil mod is enabled!)
    if (isMe && !snap.mods.noRecoil) {
      const spec = WEAPON_SPECS[s.weapon];
      pitch = Math.min(1.38, pitch + spec.recoilPitch * (me?.scoped ? 0.5 : 1.0));
      yaw += (Math.random() - 0.5) * spec.recoilPitch * 0.45;
    }

    if (isMe && s.hitPlayerId) {
      audio.playHit(Boolean(s.headshot));
      hitmarkerUntil = performance.now() + 180;
    } else if (s.hitSurface === "wall" || s.hitSurface === "ground") {
      const impDist = me ? Math.hypot(s.to.x - me.x, s.to.z - me.z) : 20;
      if (impDist < 16) audio.playImpact(0.07 * (1 - impDist / 16));
    }
  }

  for (const exp of snap.explosions) {
    if (exp.id <= lastExpAudioId) continue;
    lastExpAudioId = exp.id;
    if (exp.kind !== "smoke") audio.playExplosion(0.42);
  }

  const latestMod = snap.modFeed[snap.modFeed.length - 1];
  if (latestMod && latestMod.id > lastModAudioId) {
    lastModAudioId = latestMod.id;
    audio.playModChime();
  }
  if (latestMod && latestMod.id > lastModToastId) {
    lastModToastId = latestMod.id;
    $("mod-toast").textContent = `⚡ LIVE MOD (${latestMod.by}): ${latestMod.summary}`;
    $("mod-toast").hidden = false;
    modToastUntil = performance.now() + 5500;
  }
}

function updateHud(snap: Snapshot) {
  $("score-wardens").textContent = String(snap.scores.wardens);
  $("score-raiders").textContent = String(snap.scores.raiders);
  const mins = Math.floor(snap.timeLeft / 60);
  const secs = String(snap.timeLeft % 60).padStart(2, "0");
  $("match-clock").textContent = `${mins}:${secs}`;
  $("match-meta").textContent =
    snap.phase === "match_over"
      ? `${snap.winner?.toUpperCase() ?? "DRAW"} WIN`
      : `SUNFALL · ${snap.mode === "tdm" ? `TDM TO ${snap.targetKills}` : `BREACH R${snap.round}`}`;

  const chips = activeModChips(snap.mods);
  const chipsEl = $("mod-chips");
  chipsEl.innerHTML = "";
  for (const c of chips) {
    const span = document.createElement("span");
    span.textContent = c;
    chipsEl.append(span);
  }

  if (performance.now() > modToastUntil) $("mod-toast").hidden = true;

  const me = snap.players.find((p) => p.id === myId);
  const ai = snap.players.find((p) => p.id === AI_PLAYER_ID);

  // Bomb HUD + interactive plant/defuse prompt
  const bombBanner = $("bomb-banner");
  const interactEl = $("interact-prompt");
  interactEl.hidden = true;

  if (snap.bomb) {
    if (snap.bomb.status === "planted") {
      bombBanner.hidden = false;
      bombBanner.textContent = `⚠ CHARGE PLANTED AT SITE ${snap.bomb.site} · ${Math.ceil(snap.bomb.timer)}s ${
        snap.bomb.defuseProgress > 0 ? `(DEFUSING ${Math.round(snap.bomb.defuseProgress * 100)}%)` : ""
      }`;
      if (me?.alive && me.team === "wardens" && Math.hypot(me.x - snap.bomb.x, me.z - snap.bomb.z) < 3.0) {
        interactEl.hidden = false;
        interactEl.textContent = "HOLD [E] TO DEFUSE CHARGE";
      }
    } else if (snap.bomb.status === "carried") {
      bombBanner.hidden = false;
      bombBanner.textContent = snap.bomb.carrierId === myId
        ? "YOU CARRY THE CHARGE — PUSH SITE A OR B TO PLANT"
        : snap.bomb.carrierName
          ? `CHARGE CARRIER: ${snap.bomb.carrierName}`
          : "CHARGE DROPPED — RECOVER IT";
      if (me?.alive && snap.bomb.carrierId === myId) {
        for (const [k, s] of Object.entries(BOMB_SITES)) {
          if (Math.hypot(me.x - s.x, me.z - s.z) <= s.radius) {
            interactEl.hidden = false;
            interactEl.textContent = `PRESS [E] TO PLANT AT BOMBSITE ${k}`;
          }
        }
      }
    } else {
      bombBanner.hidden = true;
    }
  } else {
    bombBanner.hidden = true;
  }

  // Directional damage indicator arc
  const arc = $("damage-arc");
  if (snap.damageFlash > 0.08 && snap.damageFromYaw !== null && me?.alive) {
    const relRad = yaw - snap.damageFromYaw;
    arc.hidden = false;
    arc.style.opacity = String(Math.min(1, snap.damageFlash));
    arc.style.transform = `rotate(${(relRad * 180) / Math.PI}deg)`;
  } else {
    arc.hidden = true;
  }

  if (me) {
    $("hud-hp").textContent = String(me.hp);
    $("hud-armor").textContent = String(me.armor);
    const elev = me.y > 4.2 ? " · ROOF" : me.y > 1.7 ? " · BALCONY" : "";
    $("hud-zone").textContent = `${ZONE_DEFS[me.zone].label.toUpperCase()}${elev}`;
    $("hud-weapon").textContent = WEAPON_SPECS[me.weapon].name.toUpperCase();
    $("hud-ammo").textContent =
      me.weapon === "laser_blade"
        ? "ENERGY"
        : me.reloading > 0
          ? `RELOADING ${me.reloading.toFixed(1)}s`
          : snap.mods.infiniteAmmo
            ? "∞ / ∞"
            : `${me.ammo} / ${me.maxAmmo}`;

    $("hud-nade-key").textContent = snap.mods.grenadeKey;
    $("hud-nade-type").textContent = snap.mods.grenadeType.toUpperCase();
    $("hud-nade-cd").textContent = !snap.mods.grenadesEnabled
      ? "OFF"
      : me.grenadeCd > 0
        ? `${me.grenadeCd.toFixed(1)}s`
        : "RDY";

    $("flash-overlay").style.opacity = String(Math.min(0.92, me.flashed));
    $("scope-overlay").hidden = !me.scoped || !me.alive;
    $("crosshair").hidden = me.scoped || !me.alive;
    $("hitmarker").hidden = performance.now() > hitmarkerUntil;

    const respawnEl = $("respawn-banner");
    if (!me.alive && snap.phase === "playing") {
      const spectatee = snap.players.find((p) => p.team === me.team && p.alive && p.id !== me.id);
      respawnEl.hidden = false;
      respawnEl.textContent =
        snap.mode === "tdm"
          ? `Respawning in ${Math.ceil(me.respawnIn)}…`
          : spectatee
            ? `Eliminated · Spectating ${spectatee.name}`
            : "Eliminated · Waiting for round end…";
    } else {
      respawnEl.hidden = true;
    }
  }

  if (ai) {
    const tag = snap.aiVisionLive ? "LIVE VISION" : snap.aiConnected ? "APP OPEN" : "AUTOPILOT";
    if (me && ai.team === me.team) {
      $("hud-ai-status").textContent = `AGENT-1 [${tag}] (${ZONE_DEFS[ai.zone].shortLabel}): ${ai.aiOrder ?? "Active"}${
        ai.speaking ? " 🎙" : ""
      }`;
    } else {
      $("hud-ai-status").textContent = `OPPONENT AI: AGENT-1 [${tag}]`;
    }
  }

  // Kill feed
  const kf = $("kill-feed");
  kf.innerHTML = "";
  for (const k of snap.kills.slice(-5)) {
    const li = document.createElement("li");
    li.innerHTML = `<span class="${k.killerTeam}-text">${escapeHtml(k.killerName)}</span> <span class="hs-tag">[${k.weapon.toUpperCase()}${
      k.headshot ? " ✦HS" : ""
    }]</span> <span class="${k.victimTeam}-text">${escapeHtml(k.victimName)}</span>`;
    kf.append(li);
  }

  // Team-scoped Radio feed
  const rf = $("radio-feed");
  rf.innerHTML = "";
  for (const r of snap.radio.slice(-4)) {
    const li = document.createElement("li");
    li.innerHTML = `<strong>${escapeHtml(r.fromName)}:</strong> ${escapeHtml(r.text)}`;
    rf.append(li);
  }

  // Mod history list inside Mod Console
  const histEl = $("mod-history-list");
  histEl.innerHTML = "";
  if (snap.modHistory.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No changes yet.";
    histEl.append(li);
  } else {
    for (const h of [...snap.modHistory].reverse()) {
      const li = document.createElement("li");
      li.innerHTML = `<b>${escapeHtml(h.by)}:</b> ${escapeHtml(h.summary)}`;
      histEl.append(li);
    }
  }

  if (!$("scoreboard").hidden) {
    for (const team of ["wardens", "raiders"] as const) {
      const tbody = $(team === "wardens" ? "sb-wardens" : "sb-raiders");
      tbody.innerHTML = "";
      const list = snap.players.filter((p) => p.team === team).sort((a, b) => b.kills - a.kills);
      for (const p of list) {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${escapeHtml(p.name)}${p.speaking ? " 🎙" : ""}${!p.alive ? " ☠" : ""}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.assists}</td>`;
        tbody.append(tr);
      }
    }
  }

  drawMinimap(mmCtx, snap, 0, 0, 184);
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

// --- Input & Controls ---
window.addEventListener("resize", () => renderer?.resize(window.innerWidth, window.innerHeight));

canvas.addEventListener("click", () => {
  audio.unlock();
  if (deployed && !isAnyModalOpen()) requestLock();
});

window.addEventListener("mousedown", (e) => {
  if (!deployed || isAnyModalOpen()) return;
  audio.unlock();
  if (e.button === 0) {
    mouseFire = true;
    mouseFirePressed = true;
  }
  if (e.button === 2) mouseScope = true;
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 0) mouseFire = false;
  if (e.button === 2) mouseScope = false;
});

window.addEventListener("contextmenu", (e) => {
  if (deployed && !isAnyModalOpen()) e.preventDefault();
});

window.addEventListener("mousemove", (e) => {
  if (!deployed || isAnyModalOpen()) return;
  if (document.pointerLockElement === canvas) {
    const sens = mouseScope ? 0.0012 : 0.0024;
    yaw -= e.movementX * sens;
    pitch = Math.max(-1.38, Math.min(1.38, pitch - e.movementY * sens));
  } else if (e.buttons & 1) {
    yaw -= e.movementX * 0.004;
    pitch = Math.max(-1.38, Math.min(1.38, pitch - e.movementY * 0.004));
  }
});

window.addEventListener("keydown", (e) => {
  if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLSelectElement) {
    if (e.key === "Escape") {
      closeSubModals();
      (document.activeElement as HTMLElement).blur();
    }
    return;
  }

  const key = e.key.toLowerCase();
  keys.add(key);

  if (e.key === "Tab") {
    e.preventDefault();
    if (deployed) $("scoreboard").hidden = false;
    return;
  }

  if (e.key === "Escape") {
    if (!$("mod-console").hidden || !$("buy-menu").hidden) {
      closeSubModals();
    } else if (deployed) {
      const opening = $("menu-overlay").hidden;
      $("menu-overlay").hidden = !opening;
      if (opening) {
        releaseAllInputs();
        document.exitPointerLock?.();
      }
    }
    return;
  }

  if (!deployed) return;

  if (key === "m") {
    e.preventDefault();
    const opening = $("mod-console").hidden;
    closeSubModals();
    $("menu-overlay").hidden = true;
    $("mod-console").hidden = !opening;
    if (opening) {
      lastAimPoint = renderer?.getCrosshairAimPoint() ?? lastAimPoint;
      releaseAllInputs();
      document.exitPointerLock?.();
      setTimeout(() => $<HTMLInputElement>("mod-input").focus(), 20);
    } else {
      requestLock();
    }
    return;
  }

  if (key === "b") {
    e.preventDefault();
    const opening = $("buy-menu").hidden;
    closeSubModals();
    $("menu-overlay").hidden = true;
    $("buy-menu").hidden = !opening;
    if (opening) {
      releaseAllInputs();
      document.exitPointerLock?.();
    } else {
      requestLock();
    }
    return;
  }

  if (isAnyModalOpen()) return;

  const grenadeKey = (snapshot?.mods.grenadeKey ?? "G").toLowerCase();
  if (key === grenadeKey) {
    link?.send({ type: "grenade" });
    return;
  }
  if (key === "f") {
    link?.send({ type: "grenade", kind: "smoke" });
    return;
  }

  if (key === "v") {
    const pt = renderer?.getCrosshairAimPoint();
    link?.send({ type: "ping", label: "Contact ahead!", x: pt?.x, z: pt?.z });
    return;
  }

  const weaponMap: Record<string, WeaponId> = {
    "1": "rifle",
    "2": "carbine",
    "3": "sniper",
    "4": "shotgun",
    "5": "deagle",
    "6": "rocket_launcher",
    "7": "laser_blade",
  };
  if (weaponMap[key]) link?.send({ type: "weapon", weapon: weaponMap[key] });
});

window.addEventListener("keyup", (e) => {
  keys.delete(e.key.toLowerCase());
  if (e.key === "Tab") $("scoreboard").hidden = true;
});

window.addEventListener("blur", releaseAllInputs);

// Send inputs + crosshair aim point at 30 Hz
setInterval(() => {
  if (!deployed || !link || isAnyModalOpen()) return;
  lastAimPoint = renderer?.getCrosshairAimPoint() ?? lastAimPoint;
  const forward = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0);
  const right = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
  link.send({
    type: "input",
    input: {
      forward,
      right,
      yaw,
      pitch,
      jump: keys.has(" "),
      crouch: keys.has("shift") || keys.has("control"),
      fire: mouseFire,
      firePressed: mouseFirePressed,
      reload: keys.has("r"),
      scoped: mouseScope,
      interact: keys.has("e"),
      aimPoint: lastAimPoint,
    },
  });
  mouseFirePressed = false;
}, 33);

// --- UI Button Wiring ---
$("play-btn").onclick = () => {
  audio.unlock();
  $("menu-error").textContent = "";
  const firstDeploy = !deployed;
  deployed = true;
  sendJoin();

  // P0 FIX: NEVER restart an already-playing match when a new friend joins! Only start if lobby or match_over!
  const mode = $<HTMLSelectElement>("setting-mode").value as GameMode;
  const botsPerTeam = Number($<HTMLSelectElement>("setting-bots").value);
  const botSkill = $<HTMLSelectElement>("setting-skill").value as BotSkill;
  if (snapshot && (snapshot.phase === "lobby" || snapshot.phase === "match_over")) {
    link?.send({ type: "start", mode, botsPerTeam, botSkill });
  } else if (!snapshot && firstDeploy) {
    // Wait briefly for initial snapshot; if room is still in lobby, start it automatically
    setTimeout(() => {
      if (snapshot?.phase === "lobby") link?.send({ type: "start", mode, botsPerTeam, botSkill });
    }, 350);
  }

  $("menu-overlay").hidden = true;
  $("hud").hidden = false;
  setMenuPaused(true);
  requestLock();
};

$("restart-btn").onclick = () => {
  const mode = $<HTMLSelectElement>("setting-mode").value as GameMode;
  const botsPerTeam = Number($<HTMLSelectElement>("setting-bots").value);
  const botSkill = $<HTMLSelectElement>("setting-skill").value as BotSkill;
  link?.send({ type: "start", mode, botsPerTeam, botSkill });
  $("menu-overlay").hidden = true;
  requestLock();
};

$("open-mod-btn").onclick = () => {
  lastAimPoint = renderer?.getCrosshairAimPoint() ?? lastAimPoint;
  releaseAllInputs();
  $("menu-overlay").hidden = true;
  $("mod-console").hidden = false;
  setTimeout(() => $<HTMLInputElement>("mod-input").focus(), 20);
};

$("close-mod").onclick = () => {
  $("mod-console").hidden = true;
  if (deployed) requestLock();
  else $("menu-overlay").hidden = false;
};

$("close-buy").onclick = () => {
  $("buy-menu").hidden = true;
  if (deployed) requestLock();
};

$<HTMLFormElement>("mod-form").onsubmit = (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>("mod-input");
  const text = input.value.trim();
  if (!text) return;
  $("mod-feedback").textContent = "";
  link?.send({ type: "mod_text", text, aimPoint: lastAimPoint });
  input.value = "";
};

const tabs = document.querySelectorAll<HTMLButtonElement>("[data-tab]");
for (const tab of tabs) {
  tab.onclick = () => {
    for (const t of tabs) {
      t.setAttribute("aria-selected", String(t === tab));
      $(`tab-${t.dataset.tab}`).hidden = t !== tab;
    }
  };
}

document.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((btn) => {
  btn.onclick = () => {
    $("mod-feedback").textContent = "";
    link?.send({ type: "apply_preset", preset: btn.dataset.preset! });
  };
});

document.querySelectorAll<HTMLButtonElement>("[data-atmo]").forEach((btn) => {
  btn.onclick = () => {
    const atmosphere = btn.dataset.atmo as Snapshot["mods"]["atmosphere"];
    link?.send({
      type: "mod_patch",
      patch: { atmosphere },
      summary: `Atmosphere: ${atmosphere.replace("_", " ").toUpperCase()}`,
    });
  };
});

document.querySelectorAll<HTMLButtonElement>("[data-spawn]").forEach((btn) => {
  btn.onclick = () => {
    const kind = btn.dataset.spawn as MapObjectKind;
    const sel = $<HTMLSelectElement>("spawn-zone").value;
    const spec =
      sel === "CROSSHAIR"
        ? { kind, atCrosshair: true }
        : { kind, zone: sel as ZoneId };
    link?.send({ type: "spawn_object", spec });
  };
});

$("undo-mod-btn").onclick = () => link?.send({ type: "undo_mod" });
$("reset-mods-btn").onclick = () => link?.send({ type: "reset_mods" });

document.querySelectorAll<HTMLButtonElement>("[data-weapon]").forEach((btn) => {
  btn.onclick = () => {
    link?.send({ type: "weapon", weapon: btn.dataset.weapon as WeaponId });
    $("buy-menu").hidden = true;
    requestLock();
  };
});

$("copy-invite-btn").onclick = async () => {
  const url = `${location.origin}/room/${roomCode}`;
  try {
    await navigator.clipboard.writeText(url);
    $("copy-invite-btn").textContent = "Copied!";
    setTimeout(() => ($("copy-invite-btn").textContent = "Copy invite link"), 1600);
  } catch {
    $("menu-error").textContent = `Invite URL: ${url}`;
  }
};

$("new-room-btn").onclick = async () => {
  const res = await fetch("/api/rooms", { method: "POST" });
  const data = (await res.json()) as { room?: string };
  if (data.room) {
    history.replaceState(null, "", `/room/${data.room}`);
    deployed = false;
    yawSynced = false;
    setMenuPaused(false);
    $("hud").hidden = true;
    await connectToRoom(data.room);
  }
};

$("voice-join-btn").onclick = async () => {
  try {
    if (voice.on) voice.leave();
    else await voice.join();
  } catch (err) {
    $("menu-error").textContent = err instanceof Error ? err.message : String(err);
  }
};
$("voice-mute-btn").onclick = () => voice.toggleMute();
$("voice-ai-btn").onclick = async () => {
  try {
    await voice.shareAiVoice();
  } catch (err) {
    $("menu-error").textContent = err instanceof Error ? err.message : String(err);
  }
};

$<HTMLInputElement>("toggle-ai-log").onchange = (e) => {
  $("ai-trace-panel").hidden = !(e.target as HTMLInputElement).checked;
};
$<HTMLInputElement>("toggle-sfx").onchange = (e) => {
  audio.setMuted(!(e.target as HTMLInputElement).checked);
};

// Render loop (with real teammate spectating when dead in Breach mode!)
function frame(now: number) {
  const me = snapshot?.players.find((p) => p.id === myId);
  const spectateId =
    me && !me.alive && snapshot?.mode === "breach"
      ? snapshot.players.find((p) => p.team === me.team && p.alive && p.id !== me.id)?.id ?? null
      : null;

  renderer?.render(snapshot, {
    localYaw: deployed ? yaw : undefined,
    localPitch: deployed ? pitch : undefined,
    cameraMode: "first_person",
    nowMs: now,
    spectatePlayerId: spectateId,
  });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

void ensureRoomCode()
  .then(connectToRoom)
  .catch((err) => {
    $("menu-error").textContent = err instanceof Error ? err.message : String(err);
  });
