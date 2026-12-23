import { REPAIRS, ROOMS, slide, taskById, type Point, type RoomId } from "../shared/map";
import { SPEED } from "../shared/game";
import { CHATGPT, HEX, type Color, type Command, type ServerMessage, type Settings, type View } from "../shared/protocol";
import { Motion, drawCrew, drawMap, drawWorld } from "./art";
import { playTask } from "./minigames";
import { TraceLog, connect, type Link } from "./net";
import { createVoice } from "./voice";

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>("world");
const context = canvas.getContext("2d", { alpha: false })!;
const traces = new TraceLog(), motion = new Motion();

let view: View | null = null, link: Link | undefined, room = "", you: Color = "red", name = "", waiting = false;
/** This page moves its own player at once. The server corrects it. */
let own: Point | null = null;
let armed: Color | "skip" | null = null;
let input: Point = { x: 0, y: 0 }, sent: Point = { x: 0, y: 0 }, sentAt = 0, frameAt = 0;
let taskOpen: string | null = null;

const store = {
  get(key: string, area: Storage = sessionStorage) { try { return area.getItem(`crewline:${key}`) ?? ""; } catch { return ""; } },
  set(key: string, value: string, area: Storage = sessionStorage) { try { area.setItem(`crewline:${key}`, value); } catch { /* A private window */ } },
};
const act = (command: Command) => link?.send({ type: "act", command });
const setText = (id: string, text: string) => { const node = element(id); if (node.textContent !== text) node.textContent = text; };
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

// ============================================================================
// Home
// ============================================================================

const [, given] = /^\/room\/([A-Za-z]{4})/.exec(location.pathname) ?? [];
element<HTMLInputElement>("name").value = store.get("name", localStorage);
element("home").hidden = false;
if (given) {
  element("code-row").hidden = true;
  element("pitch").textContent = `You are invited to room ${given.toUpperCase()}. One of the crew is the impostor. It might be ChatGPT.`;
}
element("enter").onsubmit = async (event) => {
  event.preventDefault();
  const error = element("home-error");
  error.textContent = "";
  name = element<HTMLInputElement>("name").value.trim();
  store.set("name", name, localStorage);
  let code = (given ?? element<HTMLInputElement>("code").value.trim()).toUpperCase();
  try {
    const response = await fetch(code ? `/api/rooms/${encodeURIComponent(code)}` : "/api/rooms", { method: code ? "GET" : "POST" });
    const body = await response.json() as { room?: string; error?: string };
    if (!body.room) throw new Error(body.error ?? "There is no such room.");
    code = body.room;
  } catch (cause) { error.textContent = cause instanceof Error ? cause.message : "The ship does not answer. Try again."; return; }
  if (!given) history.replaceState(null, "", `/room/${code}`);
  enter(code);
};
// After a reload, this tab has its seat already.
if (given && store.get(given.toUpperCase())) { name = store.get("name", localStorage); enter(given.toUpperCase()); }

function enter(code: string) {
  room = code;
  element("home").hidden = true;
  link = connect(`${location.origin.replace(/^http/, "ws")}/api/rooms/${room}/ws`, {
    hello: () => ({ type: "join", name, ...(store.get(room) && { token: store.get(room) }) }),
    onMessage: receive,
    onState: (open) => { element("offline").hidden = open; },
  });
}

const voice = createVoice({ you: () => you, send: (message) => link?.send(message), onChange: showVoice });

function receive(message: ServerMessage) {
  switch (message.type) {
    case "welcome": you = message.you; waiting = false; store.set(room, message.token); voice.rejoin(); return;
    case "waiting": waiting = true; return;
    case "view": {
      const before = view;
      view = message.view;
      if (before?.phase !== view.phase) { armed = null; closeMenu(); own = null; if (view.phase !== "playing") { element<HTMLDialogElement>("task").close(); element<HTMLDialogElement>("map").close(); } if (view.phase === "lobby") traces.clear(); }
      reconcile(view);
      voice.update(view);
      show(view);
      return;
    }
    case "trace": traces.add(message.trace); traces.render(element("trace")); return;
    case "voice-peers": case "rtc": voice.receive(message); return;
    case "error":
      if (!message.fatal) return;
      store.set(room, "");
      element("home").hidden = false; element("home-error").textContent = message.message;
      element("lobby").hidden = element("hud").hidden = true;
  }
}

// ============================================================================
// Moving
// ============================================================================

const keys = new Set<string>();
const DIRECTIONS: Record<string, Point> = {
  KeyW: { x: 0, y: -1 }, ArrowUp: { x: 0, y: -1 }, KeyS: { x: 0, y: 1 }, ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 }, ArrowLeft: { x: -1, y: 0 }, KeyD: { x: 1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};
const isTyping = () => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "") || Boolean(document.querySelector("dialog[open]"));
addEventListener("keydown", (event) => {
  if (isTyping() || view?.phase !== "playing") return;
  if (DIRECTIONS[event.code]) { keys.add(event.code); event.preventDefault(); return; }
  const button = { KeyE: "act-use", Space: "act-use", KeyQ: "act-kill", KeyR: "act-report", KeyV: "act-vent", KeyM: "act-map" }[event.code];
  if (button && !event.repeat && !event.ctrlKey && !event.metaKey) { event.preventDefault(); element<HTMLButtonElement>(button).click(); }
});
addEventListener("keyup", ({ code }) => keys.delete(code));
addEventListener("blur", () => keys.clear());

let touch: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
canvas.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" || touch || event.clientX > innerWidth * 0.62) return;
  canvas.setPointerCapture(event.pointerId);
  touch = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
});
canvas.addEventListener("pointermove", (event) => {
  if (touch?.id !== event.pointerId) return;
  const dx = (event.clientX - touch.x) / 46, dy = (event.clientY - touch.y) / 46, length = Math.max(1, Math.hypot(dx, dy));
  touch.dx = dx / length; touch.dy = dy / length;
  (element("stick").firstElementChild as HTMLElement).style.transform = `translate(${touch.dx * 38}px,${touch.dy * 38}px)`;
});
const release = ({ pointerId }: PointerEvent) => { if (touch?.id === pointerId) { touch = null; (element("stick").firstElementChild as HTMLElement).style.transform = ""; } };
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);

function readInput(): Point {
  if (view?.phase !== "playing" || document.querySelector("dialog[open]")) return { x: 0, y: 0 };
  if (touch) return { x: touch.dx, y: touch.dy };
  let x = 0, y = 0;
  for (const code of keys) { x += DIRECTIONS[code].x; y += DIRECTIONS[code].y; }
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
}

function reconcile({ phase, you: self }: View) {
  if (!self || phase !== "playing") { own = null; return; }
  if (!own) { own = { x: self.x, y: self.y }; return; }
  const gap = Math.hypot(self.x - own.x, self.y - own.y);
  if (gap > 1.6) own = { x: self.x, y: self.y };
  else { const pull = input.x || input.y ? 0.06 : 0.3; own.x += (self.x - own.x) * pull; own.y += (self.y - own.y) * pull; }
}

function animate(now: number) {
  requestAnimationFrame(animate);
  const passed = Math.min(60, now - frameAt);
  frameAt = now;
  const ratio = Math.min(2, devicePixelRatio || 1), width = Math.round(innerWidth * ratio), height = Math.round(innerHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  input = readInput();
  const isNew = input.x !== sent.x || input.y !== sent.y;
  if (isNew && now - sentAt > 33 || (input.x || input.y) && now - sentAt > 400 || !input.x && !input.y && isNew) {
    link?.send({ type: "move", dx: input.x, dy: input.y }); sent = input; sentAt = now;
  }
  if (own && (input.x || input.y)) {
    const step = SPEED * passed / 1000;
    own = slide(own, input.x * step, input.y * step);
  }
  const demo: View = view ?? {
    phase: "lobby", room: "", settings: {} as Settings, roster: [], you: null, seen: [], bodies: [], effects: [], progress: 0, sabotage: null, meeting: null, result: null, over: null, feed: [],
  };
  // This page knows first that its own player moves.
  if (own && demo.you && demo.phase === "playing") { demo.you.moving ||= Boolean(input.x || input.y); if (input.x) demo.you.left = input.x < 0; }
  motion.update(demo, now, own);
  const zoom = Math.max(26 * ratio, Math.min(width / 21, height / 13.5));
  drawWorld({ context, width, height, zoom, view: demo, motion, now, focus: { x: 38 + Math.sin(now / 9000) * 14, y: 14 + Math.cos(now / 7000) * 7 } });
  const map = element<HTMLDialogElement>("map");
  if (map.open && view) {
    const target = element<HTMLCanvasElement>("map-canvas"), paint = target.getContext("2d")!;
    paint.fillStyle = "#0b1020"; paint.fillRect(0, 0, target.width, target.height); drawMap(paint, view, motion, 0, 10, target.width, now);
  }
}
requestAnimationFrame(animate);

// ============================================================================
// Buttons
// ============================================================================

function closeMenu() { element("menu").hidden = true; }
function openMenu(items: [string, () => void][]) {
  const menu = element("menu");
  menu.replaceChildren(...items.map(([text, run]) => Object.assign(document.createElement("button"), { type: "button", textContent: text, onclick: () => { closeMenu(); run(); } })));
  menu.hidden = !menu.hidden;
  (menu.firstElementChild as HTMLElement | null)?.focus();
}
element("act-kill").onclick = () => { const color = view?.you?.can.kill; if (color) act({ do: "kill", color }); };
element("act-report").onclick = () => act({ do: "report_body" });
element("act-map").onclick = () => element<HTMLDialogElement>("map").showModal();
element("map").querySelector("button")!.onclick = () => element<HTMLDialogElement>("map").close();
element("act-sabotage").onclick = () => openMenu((["lights", "reactor", "o2"] as const).map((system) => [system === "o2" ? "Oxygen" : capital(system), () => act({ do: "sabotage", system })]));
element("act-vent").onclick = () => openMenu((view?.you?.can.vent ?? []).map((id: RoomId) => [ROOMS[id].name, () => act({ do: "vent_to", room: id })]));
element("act-use").onclick = () => {
  const can = view?.you?.can;
  if (!can) return;
  if (can.repair) return link?.send({ type: "repairing", on: view!.you!.doing?.kind !== "repair" });
  if (can.task) return openTask(can.task);
  if (can.meeting) act({ do: "call_meeting" });
};
function openTask(id: string) {
  const spot = taskById.get(id)!;
  taskOpen = id;
  link?.send({ type: "task", id, step: "begin" });
  playTask(element<HTMLDialogElement>("task"), spot.name, spot.kind, (done) => {
    if (taskOpen === id) link?.send({ type: "task", id, step: done ? "done" : "cancel" });
    taskOpen = null;
  });
}
element("invite").onclick = async () => {
  const url = `${location.origin}/room/${room}`;
  element("invite").textContent = await navigator.clipboard.writeText(url).then(() => "Copied", () => url);
  setTimeout(() => { element("invite").textContent = "Copy invite link"; }, 1800);
};
element("start").onclick = () => link?.send({ type: "start" });
element("again").onclick = () => link?.send({ type: "again" });
element("settings").onchange = ({ target }) => {
  const field = target as HTMLInputElement, key = field.dataset.setting as keyof Settings;
  const value = field.type === "checkbox" ? field.checked : /^\d+$/.test(field.value) ? Number(field.value) : field.value;
  link?.send({ type: "settings", settings: { [key]: value } });
};
element("say").onsubmit = (event) => {
  event.preventDefault();
  const field = element<HTMLInputElement>("say-text");
  if (field.value.trim()) act({ do: "send_chat", text: field.value });
  field.value = "";
};
element("trace-toggle").onclick = () => {
  const isOpen = element("trace").hidden;
  element("trace").hidden = !isOpen; element("trace-toggle").setAttribute("aria-pressed", String(isOpen)); traces.render(element("trace"));
};

element("voice").onclick = () => voice.on ? voice.leave() : voice.join().catch(() => notice("The browser did not allow the microphone."));
element("mute").onclick = () => voice.mute();
element("bridge").onclick = () => voice.shareChatGpt().catch((error: Error) => notice(error.name === "NotAllowedError" ? "Nothing is shared." : error.message));
function notice(text: string) { const toast = element("toast"); element("hud").hidden = false; toast.textContent = text; toast.dataset.until = String(performance.now() + 6000); }
function showVoice() {
  element("voice").textContent = voice.on ? `Leave voice (${voice.connected + 1})` : "Join voice";
  element("mute").hidden = !voice.on; element("mute").textContent = voice.muted ? "Unmute" : "Mute";
  const isHost = view?.roster.find(({ color }) => color === you)?.host;
  element("bridge").hidden = !voice.on || !isHost || voice.bridged || !("getDisplayMedia" in (navigator.mediaDevices ?? {}));
}

// ============================================================================
// Around the ship
// ============================================================================

const nameFor = (color: Color, data: View) => {
  const entry = data.roster.find((other) => other.color === color);
  return entry?.kind === "chatgpt" ? "Cyan · ChatGPT" : entry?.kind === "human" ? `${capital(color)} · ${entry.name}` : capital(color);
};
const portraits = new Map<Color, HTMLCanvasElement>();
function portrait(color: Color, target = document.createElement("canvas"), size = 58, width = 88, height = 116) {
  target.width = width; target.height = height;
  const c = target.getContext("2d")!;
  c.translate(width / 2, height - 6); c.scale(size, size); drawCrew(c, { color, left: false, moving: false, time: 900 });
  return target;
}
/** Leaves the page alone if nothing changed, so that focus and clicks survive 15 updates a second. */
const shown = new Map<string, string>();
function changed(id: string, state: unknown) {
  const next = JSON.stringify(state);
  if (shown.get(id) === next) return false;
  shown.set(id, next);
  return true;
}

function show(data: View) {
  const self = data.you;
  const isWatching = waiting || !self;
  element("lobby").hidden = data.phase !== "lobby";
  element("hud").hidden = !(data.phase === "playing" || Number(element("toast").dataset.until ?? 0) > performance.now());
  element("meeting").hidden = data.phase !== "meeting";
  element("ending").hidden = data.phase !== "result" && data.phase !== "over";
  if (data.phase === "lobby") showLobby(data);
  if (self) showHud(data);
  if (data.phase === "meeting") showMeeting(data);
  if (data.phase === "result" || data.phase === "over") showEnding(data);
  if (isWatching && data.phase !== "lobby") { element("hud").hidden = false; setText("role", "You join the next match"); element("role").style.setProperty("--role", "#ffd64a"); element("tasks").hidden = element("actions").hidden = element("stick").hidden = true; }
  else element("tasks").hidden = element("actions").hidden = element("stick").hidden = data.phase !== "playing";
  if (changed("feed", data.feed)) element("feed").replaceChildren(...data.feed.slice(-3).map(({ text, color }) => {
    const row = Object.assign(document.createElement("li"), { textContent: text });
    if (color) row.style.setProperty("--who", HEX[color]);
    return row;
  }));
  if (changed("voice", [data.phase, data.roster])) showVoice();
}

function showLobby(data: View) {
  if (!changed("lobby", [data.roster, data.settings])) return;
  setText("lobby-code", data.room);
  element("crew").replaceChildren(...data.roster.map(({ color, kind, host, connected, speaking }) => {
    const row = document.createElement("li"), dot = document.createElement("i");
    row.style.setProperty("--who", HEX[color]);
    row.append(dot, nameFor(color, data) + (color === you ? " (you)" : "") + (speaking ? " 🔊" : ""),
      Object.assign(document.createElement("small"), { textContent: kind === "chatgpt" ? connected ? "ready" : "joining…" : host ? "host" : connected ? "" : "away" }));
    return row;
  }));
  setText("chatgpt-hint", data.roster.some(({ color }) => color === CHATGPT) ? "Bots take the empty seats." : `ChatGPT is not here yet. Tell it: “Play Crewline with me in room ${data.room}.” Until then, a bot plays Cyan.`);
  const isHost = data.roster.some(({ color, host }) => color === you && host);
  element<HTMLFieldSetElement>("settings").disabled = !isHost;
  element("start").hidden = !isHost; element("lobby-wait").hidden = isHost;
  for (const field of element("settings").querySelectorAll<HTMLInputElement>("[data-setting]")) {
    const value = data.settings[field.dataset.setting as keyof Settings];
    if (field.type === "checkbox") field.checked = Boolean(value); else if (field !== document.activeElement) field.value = String(value);
  }
}

function showHud(data: View) {
  const self = data.you!, isImpostor = self.role === "impostor";
  setText("role", !self.alive ? "Ghost" : isImpostor ? "Impostor" : "Crewmate");
  element("role").style.setProperty("--role", !self.alive ? "#aab6da" : isImpostor ? "#ff4d5e" : "#3ecf6b");
  element<HTMLProgressElement>("progress").value = data.progress;
  if (changed("tasks", self.tasks)) element("task-list").replaceChildren(...self.tasks.map(({ id, done }) => {
    const spot = taskById.get(id)!;
    return Object.assign(document.createElement("li"), { textContent: `${ROOMS[spot.room].name}: ${spot.name}`, className: done ? "done" : "" });
  }));
  const { can } = self;
  const button = (id: string, enabled: boolean, text: string, visible = true) => {
    const node = element<HTMLButtonElement>(id);
    node.hidden = !visible; node.disabled = !enabled;
    if (changed(id, text)) { const key = node.querySelector("kbd"); node.replaceChildren(text, ...(key ? [" ", key] : [])); }
  };
  button("act-kill", Boolean(can.kill), self.killIn ? `Kill ${self.killIn}` : can.kill ? `Kill ${capital(can.kill)}` : "Kill", isImpostor && self.alive);
  button("act-sabotage", !data.sabotage && !self.sabotageIn, self.sabotageIn ? `Sabotage ${self.sabotageIn}` : "Sabotage", isImpostor);
  button("act-vent", can.vent.length > 0, "Vent", isImpostor && self.alive);
  button("act-report", Boolean(can.report), "Report", self.alive);
  button("act-use", Boolean(can.repair || can.task || can.meeting), can.repair ? `Repair ${Math.round((data.sabotage?.repaired ?? 0) * 100)}%` : can.task ? "Do task" : can.meeting ? "Meeting" : "Use");
  const alarm = element("alarm");
  alarm.hidden = !data.sabotage;
  if (data.sabotage) setText("alarm", data.sabotage.system === "lights" ? `Lights out! Repair them in ${ROOMS[REPAIRS.lights.room].name}`
    : `${data.sabotage.system === "o2" ? "Oxygen" : "Reactor"} fails in ${data.sabotage.endsIn} s! Go to ${ROOMS[REPAIRS[data.sabotage.system].room].name}`);
  const toast = element("toast");
  if (Number(toast.dataset.until ?? 0) < performance.now()) { setText("toast", !self.alive && !self.toast ? `${self.killedBy ? `${capital(self.killedBy)} got you. ` : ""}You are a ghost. You can still do tasks.` : self.toast?.text ?? ""); toast.dataset.tone = self.toast?.tone ?? "info"; }
}

function showMeeting(data: View) {
  const meeting = data.meeting!, self = data.you;
  setText("meeting-time", String(meeting.endsIn));
  if (!changed("meeting", [meeting.votes, meeting.lines, data.roster, armed, self?.alive])) return;
  setText("meeting-title", meeting.body ? `${capital(meeting.by)} found ${capital(meeting.body)}'s body` : `${capital(meeting.by)} called a meeting`);
  setText("meeting-where", meeting.bodyRoom ? `In ${meeting.bodyRoom}. Who did it?` : "Who is the impostor?");
  const mine = meeting.votes[you], canVote = Boolean(self?.alive) && !mine;
  const choose = (target: Color | "skip") => { if (armed === target) { act({ do: "vote", target }); armed = null; } else armed = target; showMeeting(data); };
  const cards = data.roster.map(({ color, alive, speaking }) => {
    const card = document.createElement("button"), vote = meeting.votes[color];
    card.type = "button"; card.disabled = !alive || !canVote || color === you;
    card.className = `${alive ? "" : "out"} ${color === you ? "mine" : ""} ${armed === color ? "armed" : ""} ${speaking ? "talks" : ""}`;
    card.style.setProperty("--who", HEX[color]);
    if (!portraits.has(color)) portraits.set(color, portrait(color));
    const state = Object.assign(document.createElement("small"), { textContent: !alive ? "Out" : armed === color ? "Tap again to lock" : vote ? `Voted ${vote === "skip" ? "skip" : capital(vote)}` : "Thinking…", className: vote ? "voted" : "" });
    if (vote) state.style.setProperty("--target", vote === "skip" ? "#c4cfef" : HEX[vote]);
    card.append(portraits.get(color)!, Object.assign(document.createElement("b"), { textContent: nameFor(color, data) }), state);
    card.onclick = () => choose(color);
    return card;
  });
  const skip = Object.assign(document.createElement("button"), { type: "button", textContent: armed === "skip" ? "Tap again to skip" : "Skip vote", className: `skip ${armed === "skip" ? "armed" : ""}`, disabled: !canVote, onclick: () => choose("skip") });
  skip.style.setProperty("--who", "#8d97b5");
  element("ballot").replaceChildren(...cards, skip);
  if (changed("lines", meeting.lines)) {
    const list = element("lines");
    list.replaceChildren(...meeting.lines.map(({ color, text }) => {
      const row = document.createElement("li"), who = Object.assign(document.createElement("b"), { textContent: `${nameFor(color, data)}: ` });
      row.style.setProperty("--who", HEX[color]); row.append(who, text);
      return row;
    }));
    list.scrollTop = list.scrollHeight;
  }
  element("say").hidden = !self?.alive;
  setText("vote-state", !self?.alive ? "Ghosts cannot talk or vote." : mine ? `Your vote is locked: ${capital(mine)}.` : "Talk first. Then choose a player, and tap again to lock your vote.");
}

function showEnding(data: View) {
  if (!changed("ending", [data.phase, data.result?.ejected, data.over])) return;
  const { result, over } = data;
  const color = over?.impostor ?? result?.ejected ?? null;
  const picture = element<HTMLCanvasElement>("ending-crew");
  picture.hidden = !color;
  if (color) portrait(color, picture, 128, 260, 260);
  setText("ending-title", over ? over.winner === "crew" ? "The crew wins" : "The impostor wins" : result!.ejected ? `${nameFor(result!.ejected, data)} was ejected` : "Nobody was ejected");
  setText("ending-text", over ? `${over.reason} The impostor was ${nameFor(over.impostor, data)}.` : result!.ejected ? result!.wasImpostor ? "They were the impostor." : "They were not the impostor." : result!.tie ? "The vote was a tie." : "Most players skipped.");
  element("again").hidden = !over || !data.roster.some(({ color: id, host }) => id === you && host);
}
