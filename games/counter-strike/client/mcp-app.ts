import { App } from "@modelcontextprotocol/ext-apps";
import type { CameraMode, ServerMessage, Snapshot } from "../shared/protocol";
import { drawAiPovOverlay } from "./hud";
import { TraceLog, connectRoom, type Link } from "./net";
import { BRIEF, createPrompts, type Prompt } from "./prompts";
import { SunfallRenderer } from "./renderer";
import { createStream } from "./stream";

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const outputCanvas = el<HTMLCanvasElement>("pov");
const outCtx = outputCanvas.getContext("2d", { alpha: false })!;

const glCanvas = document.createElement("canvas");
glCanvas.width = 1280;
glCanvas.height = 720;

let renderer: SunfallRenderer | null = null;
try {
  renderer = new SunfallRenderer(glCanvas, { width: 1280, height: 720, shadows: false });
} catch (error) {
  console.warn("WebGL unavailable, using 2D fallback canvas:", error);
}

let snapshot: Snapshot | null = null;
let link: Link | undefined;
let seat = "";
let origin = "";
let room = "";
let drawnAt = 0;
let visionLiveSince: number | null = null;
let cameraOverride: CameraMode | undefined;
const nextPrompt = createPrompts();
const traces = new TraceLog();

function resetToolCheck() {
  const tCheck = el("check-tool");
  tCheck.dataset.ok = "false";
  tCheck.textContent = "2. Tool check: ask Voice to ping Mid";
}

const app = new App({ name: "breachpoint-ai-pov", version: "0.2.0" }, {});

const stream = createStream(outputCanvas, {
  send: (msg) => link?.send(msg),
  onChange(live) {
    link?.send({ type: "vision-live", live });
    const badge = el("live");
    badge.dataset.ok = String(live);
    badge.dataset.live = String(live);
    badge.textContent = live ? "ChatGPT sees AGENT-1's 3D POV" : "ChatGPT does not see this screen yet";

    const vCheck = el("check-vision");
    vCheck.dataset.ok = String(live);
    vCheck.textContent = live ? "1. Vision: Live 15fps" : "1. Vision: Waiting";

    // Require a fresh successful tool execution AFTER the current vision stream connects (reset on disconnect/reconnect!)
    visionLiveSince = live ? Date.now() : null;
    resetToolCheck();

    if (live) say(BRIEF);
  },
});

function say(prompt: Prompt) {
  const sent = stream.say(prompt);
  if (sent && el<HTMLInputElement>("nudge").checked) {
    void app.sendMessage({ role: "user", content: [{ type: "text", text: prompt.text }] }).catch(() => {});
  }
}

function draw(now: number) {
  drawnAt = now;
  if (renderer) {
    renderer.render(snapshot, { cameraMode: cameraOverride ?? snapshot?.cameraMode, nowMs: now });
  } else {
    const fallbackCtx = glCanvas.getContext("2d");
    if (fallbackCtx) {
      fallbackCtx.fillStyle = "#182338";
      fallbackCtx.fillRect(0, 0, 1280, 720);
    }
  }
  drawAiPovOverlay(outCtx, glCanvas, snapshot, 1280, 720);
  stream.show(now);
}

function animate(now: number) {
  if (now - drawnAt > 55) draw(now);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

const keepDrawing = () => {
  const now = performance.now();
  if (now - drawnAt > 60) draw(now);
};
setInterval(keepDrawing, 500);
try {
  const clock = new Worker(
    URL.createObjectURL(new Blob(["setInterval(() => postMessage(0), 66)"], { type: "text/javascript" })),
  );
  clock.onmessage = keepDrawing;
} catch {
  // CSP may disallow Worker blob
}

function offerScreen() {
  window.parent.postMessage({ __mcpRealtime: true, type: "realtime/ready" }, "*");
  window.top?.postMessage(
    {
      __mcpRealtime: true,
      type: "realtime/request-open",
      relay: false,
      serverUrl: `${origin}/mcp`,
      channelId: "breachpoint-ai-pov",
      params: { seat },
    },
    "https://chatgpt.com",
  );
}

function updateStatus() {
  if (!snapshot) return;
  const humans = snapshot.players.filter((p) => p.kind === "human").length;
  el("status").textContent = {
    lobby:
      humans > 0
        ? `Lobby · ${humans} human${humans === 1 ? "" : "s"} + AGENT-1 + bots ready.`
        : "Lobby · Click 'Play in a new tab' to join AGENT-1's squad.",
    playing: `Live on Sunfall · Wardens ${snapshot.scores.wardens} – ${snapshot.scores.raiders} Raiders`,
    round_end: `Round ${snapshot.round} complete · Preparing next round…`,
    match_over: `Match over · ${snapshot.winner?.toUpperCase() ?? "DRAW"} win!`,
  }[snapshot.phase];
  el("start").textContent = snapshot.phase === "playing" ? "Restart match" : "Start match";
}

function receive(msg: ServerMessage) {
  if (msg.type === "snapshot") {
    const first = !snapshot;
    snapshot = msg.snapshot;
    const prompt = nextPrompt(snapshot, performance.now());
    if (prompt) say(prompt);
    if (first) offerScreen();
    updateStatus();
    keepDrawing();
  } else if (msg.type === "stream-offer") {
    void stream.answer(msg);
  } else if (msg.type === "trace") {
    traces.add(msg.trace);
    traces.render(el("trace"));
    if (stream.live && visionLiveSince !== null && msg.trace.status === "ok" && msg.trace.at >= visionLiveSince) {
      const tCheck = el("check-tool");
      tCheck.dataset.ok = "true";
      tCheck.textContent = `2. Tool verified: ${msg.trace.tool} (${msg.trace.latencyMs}ms)`;
    }
  } else if (msg.type === "error") {
    el("status").textContent = msg.message;
    if (msg.fatal) stream.hangUp();
  }
}

function joinSeat(meta: Record<string, unknown> | undefined) {
  const nextSeat = meta?.seat;
  const nextOrigin = meta?.origin;
  if (typeof nextSeat !== "string" || typeof nextOrigin !== "string" || nextSeat === seat) return;
  seat = nextSeat;
  origin = nextOrigin;
  room = seat.slice(0, 4);
  visionLiveSince = null;
  resetToolCheck();
  el("room").textContent = `ROOM ${room}`;
  link?.close();
  const wsOrigin = origin.replace(/^http/, "ws");
  link = connectRoom(`${wsOrigin}/api/rooms/${room}/ws`, {
    onOpen: () => {
      link?.send({ type: "pov", seat });
      if (stream.live) link?.send({ type: "vision-live", live: true });
    },
    onMessage: receive,
  });
}

el("start").onclick = () => link?.send({ type: "start" });
el("open").onclick = () => {
  if (!room || !origin) return;
  const url = `${origin}/room/${room}`;
  void app.openLink({ url }).catch(() => window.open(url, "_blank", "noopener"));
};
el("copy").onclick = async () => {
  if (!room || !origin) return;
  const url = `${origin}/room/${room}`;
  try {
    await navigator.clipboard.writeText(url);
    el("copy").textContent = "Copied!";
    setTimeout(() => (el("copy").textContent = "Copy room link"), 1500);
  } catch {
    el("status").textContent = `Share link: ${url}`;
  }
};
el("cam").onclick = () => {
  const cur = cameraOverride ?? snapshot?.cameraMode ?? "first_person";
  cameraOverride = cur === "first_person" ? "tactical_drone" : "first_person";
  el("cam").textContent = cameraOverride === "tactical_drone" ? "Switch to 1st Person" : "Toggle Drone Cam";
};
el("large").onclick = () => {
  void app.requestDisplayMode({ mode: "fullscreen" }).catch(() => outputCanvas.requestFullscreen?.().catch(() => {}));
};
el<HTMLInputElement>("show-trace").onchange = (e) => {
  el("trace").hidden = !(e.target as HTMLInputElement).checked;
};

app.ontoolresult = (result) => {
  joinSeat(result._meta as Record<string, unknown> | undefined);
};

const params = new URLSearchParams(location.search);
if (params.get("seat")) {
  joinSeat({ seat: params.get("seat")!, origin: params.get("origin") || location.origin });
}

void app.connect().catch(() => {});
