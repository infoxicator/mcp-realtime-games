import { ZONE_DEFS } from "../shared/map";
import { activeModChips } from "../shared/mods";
import {
  AI_PLAYER_ID,
  type BotSkill,
  type GameMode,
  type MapObjectKind,
  type ServerMessage,
  type Snapshot,
  type Team,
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
let mouseScope = false;

let lastShotAudioId = 0;
let lastExpAudioId = 0;
let lastModAudioId = 0;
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
    ? `Leave Voice (${voice.connected} connected)`
    : "Join Squad Voice";
  $("voice-mute-btn").hidden = !voice.on;
  $("voice-mute-btn").textContent = voice.muted ? "Unmute Mic" : "Mute Mic";
  $("voice-ai-btn").hidden = !voice.on;
  $("voice-ai-btn").textContent = voice.bridged ? "Sharing ChatGPT's Voice ✓" : "Share ChatGPT's Voice";
}

function isAnyModalOpen(): boolean {
  return (
    !$("menu-overlay").hidden ||
    !$("mod-console").hidden ||
    !$("buy-menu").hidden
  );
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
    // Fallback mouse aiming still works if pointer lock is blocked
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
  const team = $<HTMLSelectElement>("player-team").value as Team | "auto";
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
  }

  for (const s of snap.shots) {
    if (s.id <= lastShotAudioId) continue;
    lastShotAudioId = s.id;
    const isMe = s.shooterId === myId;
    audio.playShot(s.weapon, isMe ? 0.3 : 0.1);
    if (isMe && s.hitPlayerId) {
      audio.playHit(Boolean(s.headshot));
      hitmarkerUntil = performance.now() + 180;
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

  // Mod chips
  const chips = activeModChips(snap.mods);
  const chipsEl = $("mod-chips");
  chipsEl.innerHTML = "";
  for (const c of chips) {
    const span = document.createElement("span");
    span.textContent = c;
    chipsEl.append(span);
  }

  if (performance.now() > modToastUntil) $("mod-toast").hidden = true;

  // Bomb status banner
  const bombBanner = $("bomb-banner");
  if (snap.bomb && snap.bomb.status === "planted") {
    bombBanner.hidden = false;
    bombBanner.textContent = `⚠ CHARGE PLANTED AT SITE ${snap.bomb.site} · ${Math.ceil(snap.bomb.timer)}s ${
      snap.bomb.defuseProgress > 0 ? `(DEFUSING ${Math.round(snap.bomb.defuseProgress * 100)}%)` : ""
    }`;
  } else {
    bombBanner.hidden = true;
  }

  const me = snap.players.find((p) => p.id === myId);
  const ai = snap.players.find((p) => p.id === AI_PLAYER_ID);

  if (me) {
    $("hud-hp").textContent = String(me.hp);
    $("hud-armor").textContent = String(me.armor);
    $("hud-zone").textContent = ZONE_DEFS[me.zone].label.toUpperCase();
    $("hud-weapon").textContent = WEAPON_SPECS[me.weapon].name.toUpperCase();
    $("hud-ammo").textContent =
      me.reloading > 0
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
      respawnEl.hidden = false;
      respawnEl.textContent =
        snap.mode === "tdm" ? `Respawning in ${Math.ceil(me.respawnIn)}…` : "Eliminated — spectating round…";
    } else {
      respawnEl.hidden = true;
    }
  }

  if (ai) {
    $("hud-ai-status").textContent = `${ai.name} (${ZONE_DEFS[ai.zone].shortLabel}): ${ai.aiOrder ?? "Active"}${
      ai.speaking ? " 🎙" : ""
    }`;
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

  // Radio feed
  const rf = $("radio-feed");
  rf.innerHTML = "";
  for (const r of snap.radio.slice(-4)) {
    const li = document.createElement("li");
    li.innerHTML = `<strong>${escapeHtml(r.fromName)}:</strong> ${escapeHtml(r.text)}`;
    rf.append(li);
  }

  // Scoreboard
  if (!$("scoreboard").hidden) {
    for (const team of ["wardens", "raiders"] as const) {
      const tbody = $(team === "wardens" ? "sb-wardens" : "sb-raiders");
      tbody.innerHTML = "";
      const list = snap.players.filter((p) => p.team === team).sort((a, b) => b.kills - a.kills);
      for (const p of list) {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${escapeHtml(p.name)}${p.speaking ? " 🎙" : ""}${!p.alive ? " ☠" : ""}</td><td>${
          ZONE_DEFS[p.zone].shortLabel
        }</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.assists}</td>`;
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
  if (e.button === 0) mouseFire = true;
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
      $("menu-overlay").hidden = !$("menu-overlay").hidden;
      if (!$("menu-overlay").hidden) document.exitPointerLock?.();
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
    if (opening) document.exitPointerLock?.();
    else requestLock();
    return;
  }

  if (isAnyModalOpen()) return;

  // Dynamic grenade key (default G — modifiable live!)
  const grenadeKey = (snapshot?.mods.grenadeKey ?? "G").toLowerCase();
  if (key === grenadeKey) {
    link?.send({ type: "grenade" });
    return;
  }

  if (key === "v") {
    link?.send({ type: "ping", label: "Contact ahead!" });
    return;
  }

  // Quick weapon hotkeys 1-5
  const weaponMap: Record<string, WeaponId> = {
    "1": "rifle",
    "2": "carbine",
    "3": "sniper",
    "4": "shotgun",
    "5": "deagle",
  };
  if (weaponMap[key]) link?.send({ type: "weapon", weapon: weaponMap[key] });
});

window.addEventListener("keyup", (e) => {
  keys.delete(e.key.toLowerCase());
  if (e.key === "Tab") $("scoreboard").hidden = true;
});

// Send inputs at 30 Hz
setInterval(() => {
  if (!deployed || !link || isAnyModalOpen()) return;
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
      reload: keys.has("r"),
      scoped: mouseScope,
      interact: keys.has("e"),
    },
  });
}, 33);

// --- UI Button Wiring ---
$("play-btn").onclick = () => {
  audio.unlock();
  $("menu-error").textContent = "";
  const firstDeploy = !deployed;
  deployed = true;
  sendJoin();
  const mode = $<HTMLSelectElement>("setting-mode").value as GameMode;
  const botsPerTeam = Number($<HTMLSelectElement>("setting-bots").value);
  const botSkill = $<HTMLSelectElement>("setting-skill").value as BotSkill;
  if (firstDeploy || snapshot?.phase === "lobby" || snapshot?.phase === "match_over") {
    link?.send({ type: "start", mode, botsPerTeam, botSkill });
  }
  $("menu-overlay").hidden = true;
  $("hud").hidden = false;
  $("play-btn").textContent = "RESUME MATCH";
  $("restart-btn").hidden = false;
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
  link?.send({ type: "mod_text", text });
  input.value = "";
};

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
    const zone = $<HTMLSelectElement>("spawn-zone").value as ZoneId;
    link?.send({ type: "spawn_object", kind, zone });
  };
});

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
    setTimeout(() => ($("copy-invite-btn").textContent = "Copy Invite Link"), 1600);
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

// Render loop
function frame(now: number) {
  renderer?.render(snapshot, {
    localYaw: deployed ? yaw : undefined,
    localPitch: deployed ? pitch : undefined,
    cameraMode: "first_person",
    nowMs: now,
  });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Boot
void ensureRoomCode()
  .then(connectToRoom)
  .catch((err) => {
    $("menu-error").textContent = err instanceof Error ? err.message : String(err);
  });
