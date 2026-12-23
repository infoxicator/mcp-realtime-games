import { App } from "@modelcontextprotocol/ext-apps";
import type { ServerMessage, View } from "../shared/protocol";
import { Motion, drawCrew } from "./art";
import { TraceLog, connect, type Link } from "./net";
import { POV, drawPov } from "./pov";
import { BRIEF, createPrompts, type Prompt } from "./prompts";
import { createStream } from "./stream";

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>("pov");
Object.assign(canvas, POV);
const context = canvas.getContext("2d", { alpha: false })!;

let view: View | null = null;
let link: Link | undefined;
let seat = "", origin = "", room = "";
let covered = true, drawnAt = 0;
let nextPrompt = createPrompts();
const motion = new Motion();
const traces = new TraceLog();

const app = new App({ name: "crewline-pov", version: "0.1.0" }, {});

const stream = createStream(canvas, {
  send: (message) => link?.send(message),
  onChange(live) {
    element("live").dataset.live = String(live);
    element("live").textContent = live ? "ChatGPT sees this screen" : "ChatGPT does not see this screen yet";
    if (live) say(BRIEF);
  },
});

function say(prompt: Prompt) {
  const isSent = stream.say(prompt);
  // Without the extension's own permission to speak first, the App can ask the host. Both would say it twice.
  if (isSent && element<HTMLInputElement>("nudge").checked)
    void app.sendMessage({ role: "user", content: [{ type: "text", text: prompt.text }] }).catch(() => {});
}

function draw(now: number) {
  drawnAt = now;
  drawPov(context, view, motion, now);
  stream.show(now);
}
function animate(now: number) {
  if (now - drawnAt > 28) draw(now);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

/** In a hidden tab there are no animation frames. Messages from the room still arrive, and so do a worker's. */
const keepDrawing = () => { const now = performance.now(); if (now - drawnAt > 55) draw(now); };
setInterval(keepDrawing, 1000);
try {
  const clock = new Worker(URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),66)"], { type: "text/javascript" })));
  clock.onmessage = keepDrawing;
} catch { /* The host's policy can forbid it. */ }

function setCovered(next: boolean) {
  covered = next;
  element("cover").hidden = !covered;
  element("hide").textContent = covered ? "Show ChatGPT's secret screen" : "Hide ChatGPT's secret screen";
  element("hide").setAttribute("aria-pressed", String(covered));
  traces.render(element("trace"), covered);
}

/**
 * ChatGPT has no `realtime` support. A Chrome extension adds it, and offers to connect this screen to Voice. The seat code
 * opens CYAN's screen, so only ChatGPT's own page may read it.
 */
function offerScreen() {
  // Extension 0.2 and later: its hook in this frame knows the source from the tool result.
  window.parent.postMessage({ __mcpRealtime: true, type: "realtime/ready" }, "*");
  // Extension 0.1
  window.top?.postMessage({ __mcpRealtime: true, type: "realtime/request-open", relay: false, serverUrl: `${origin}/mcp`, channelId: "crewline-cyan-pov", params: { seat } }, "https://chatgpt.com");
}

function receive(message: ServerMessage) {
  if (message.type === "view") {
    const before = view;
    view = message.view;
    const prompt = nextPrompt(view, performance.now());
    if (prompt) say(prompt);
    if (!before) offerScreen();
    if (before?.phase !== view.phase || before.roster.length !== view.roster.length) showState();
    keepDrawing();
  } else if (message.type === "stream-offer") void stream.answer(message);
  else if (message.type === "trace") { traces.add(message.trace); traces.render(element("trace"), covered); }
  else if (message.type === "error") { element("status").textContent = message.message; if (message.fatal) stream.hangUp(); }
}

function showState() {
  if (!view) return;
  const people = view.roster.filter(({ kind }) => kind === "human").length;
  element("status").textContent = {
    lobby: people ? `Lobby: ${people} ${people === 1 ? "person" : "people"} and ChatGPT. Bots take the other seats.` : "Lobby. Open the room in a new tab to play.",
    playing: "The match is on.", meeting: "Emergency meeting!", result: "The votes are in.", over: "The match is over.",
  }[view.phase];
  element("start").hidden = view.phase !== "lobby" && view.phase !== "over";
  element("start").textContent = view.phase === "over" ? "New lobby" : "Start the match";
}

function join(meta: Record<string, unknown> | undefined) {
  const next = meta?.seat, from = meta?.origin;
  if (typeof next !== "string" || typeof from !== "string" || next === seat) return;
  seat = next;
  origin = new URL(from).origin;
  room = seat.split("-")[0];
  view = null;
  nextPrompt = createPrompts();
  traces.clear();
  element("room").textContent = room;
  link?.close();
  stream.hangUp();
  link = connect(`${origin.replace(/^http/, "ws")}/api/rooms/${room}/ws`, {
    hello: () => ({ type: "pov", ticket: seat }), onMessage: receive,
    onState: (open) => { if (!open) element("status").textContent = "Connecting to the ship…"; else showState(); },
  });
}
const roomLink = () => `${origin}/room/${room}`;

app.addEventListener("toolresult", (result) => join(result._meta));
element("hide").onclick = () => setCovered(!covered);
element("start").onclick = () => link?.send({ type: view?.phase === "over" ? "again" : "start" });
element("open").onclick = () => void app.openLink({ url: roomLink() });
element("copy").onclick = async () => {
  const button = element("copy");
  const isCopied = await navigator.clipboard.writeText(roomLink()).then(() => true, () => false);
  button.textContent = isCopied ? "Copied" : roomLink();
  if (isCopied) setTimeout(() => { button.textContent = "Copy link"; }, 1500);
};
element("large").onclick = () => void app.requestDisplayMode({ mode: app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen" }).catch(() => {});
element("show-trace").onchange = ({ target }) => { element("trace").hidden = !(target as HTMLInputElement).checked; };

{
  const mascot = element<HTMLCanvasElement>("mascot"), c = mascot.getContext("2d")!;
  c.translate(110, 200); c.scale(100, 100);
  drawCrew(c, { color: "cyan", left: false, moving: false, time: 900 });
}
setCovered(true);
// For the tests, which look at the frames that ChatGPT would get.
Object.assign(window, { crewline: { get frames() { return stream.frames; }, get live() { return stream.live; } } });
await app.connect();
join((window as { openai?: { toolResponseMetadata?: Record<string, unknown> } }).openai?.toolResponseMetadata);
