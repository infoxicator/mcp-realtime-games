import { DurableObject } from "cloudflare:workers";
import { wakeBrain } from "../shared/bots";
import { Game, type GameState } from "../shared/game";
import { ROOM_IDS } from "../shared/map";
import { CHATGPT, COLORS, type ClientMessage, type Color, type Command, type Outcome, type ServerMessage, type Trace } from "../shared/protocol";
import { randomText, type Env } from "./env";
import { turnServers } from "./turn";

const TICK_MS = 66;
const SAVE_MS = 5000;
/** Without anybody here, the match waits. */
const EMPTY_MS = 30_000;
const EXPIRES_MS = 3 * 60 * 60_000;
const OFFER_TIMEOUT_MS = 9000;
const MAX_SOCKETS = 16;
const MAX_MESSAGE = 64 * 1024;
const MESSAGES_A_SECOND = 80;
/** Everybody sees the result of these. The rest would give away where ChatGPT is, or its role. */
const PUBLIC_TOOLS = new Set(["vote", "send_chat", "call_meeting", "report_body"]);
/** People steer by hand, so the orders that walk are only for ChatGPT. */
const HUMAN_COMMANDS = new Set<Command["do"]>(["kill", "vent_to", "sabotage", "report_body", "call_meeting", "vote", "send_chat"]);

type Attachment = { role: "new" } | { role: "human"; color: Color } | { role: "waiting"; name: string } | { role: "pov" };
interface Socket { who: Attachment; since: number; count: number; voice: boolean }
interface Kept { room: string; seat: string | null; tokens: Partial<Record<Color, string>>; game: string }

const isColor = (value: unknown): value is Color => COLORS.includes(value as Color);
const sameText = (a: string, b: string | null | undefined) => {
  const encoder = new TextEncoder();
  const [left, right] = [encoder.encode(a), encoder.encode(b ?? "")];
  return left.byteLength === right.byteLength && crypto.subtle.timingSafeEqual(left, right);
};

/** What came over a socket. People can change their page, so nothing in it is certain. */
function readCommand(raw: unknown): Command | null {
  const command = raw as Record<string, unknown> | null;
  switch (command?.do) {
    case "kill": case "follow": return isColor(command.color) ? { do: command.do, color: command.color } : null;
    case "vent_to": case "walk_to": return ROOM_IDS.includes(command.room as never) ? { do: command.do, room: command.room as never } : null;
    case "sabotage": return ["lights", "reactor", "o2"].includes(command.system as string) ? { do: "sabotage", system: command.system as never } : null;
    case "vote": return command.target === "skip" || isColor(command.target) ? { do: "vote", target: command.target } : null;
    case "send_chat": return typeof command.text === "string" ? { do: "send_chat", text: command.text.slice(0, 400) } : null;
    case "report_body": case "call_meeting": return { do: command.do };
    default: return null;
  }
}

/** One room. It runs the match, and gives every player only what they may see. */
export class Ship extends DurableObject<Env> {
  private game: Game | null = null;
  private seat: string | null = null;
  private tokens: Partial<Record<Color, string>> = {};
  private sockets = new Map<WebSocket, Socket>();
  private loop: ReturnType<typeof setInterval> | null = null;
  private savedAt = 0;
  private emptySince = 0;
  private lastTick = 0;
  private ticks = 0;
  private phase = "";
  private traces: Trace[] = [];
  private traceSent = new Map<number, number>();
  private traceId = 1;
  private offers = new Map<string, { resolve: (sdp: string) => void; reject: (error: Error) => void }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const kept = await ctx.storage.get<Kept>("ship");
      if (!kept) return;
      const state = JSON.parse(kept.game) as GameState;
      for (const player of Object.values(state.players)) player.brain = wakeBrain(player.brain);
      this.game = new Game(kept.room, Math.random, state);
      this.seat = kept.seat;
      this.tokens = kept.tokens;
      this.phase = state.phase;
      for (const ws of ctx.getWebSockets())
        this.sockets.set(ws, { who: (ws.deserializeAttachment() as Attachment | null) ?? { role: "new" }, since: Date.now(), count: 0, voice: false });
      const here = new Set([...this.sockets.values()].flatMap(({ who }) => who.role === "human" ? who.color : who.role === "pov" ? CHATGPT : []));
      for (const player of this.game.players) if (player.kind !== "bot") this.game.setConnected(player.color, here.has(player.color));
      this.keepTime();
    });
  }

  private async save() {
    if (!this.game) return;
    this.savedAt = Date.now();
    const kept: Kept = { room: this.game.state.room, seat: this.seat, tokens: this.tokens, game: JSON.stringify(this.game.state) };
    await this.ctx.storage.put("ship", kept);
  }

  // ==========================================================================
  // Called by the Worker
  // ==========================================================================

  /** False if the code is in use. */
  async create(room: string): Promise<boolean> {
    if (this.game) return false;
    this.game = new Game(room);
    this.phase = "lobby";
    await this.save();
    await this.ctx.storage.setAlarm(Date.now() + EXPIRES_MS);
    return true;
  }

  async exists() { return this.game !== null; }

  /** Gives ChatGPT its seat. The same conversation gets the same seat again. */
  async claimSeat(known?: string): Promise<{ seat: string } | { error: string }> {
    const { game } = this;
    if (!game) return { error: "There is no such room. Rooms close three hours after the last match." };
    const secret = known?.split("-")[1];
    if (this.seat) {
      if (secret && sameText(secret, this.seat)) return { seat: `${game.state.room}-${this.seat}` };
      const isRunning = game.state.phase !== "lobby" && game.state.phase !== "over";
      if (isRunning || game.player(CHATGPT)?.connected) return { error: "CYAN already has a ChatGPT in this room. Open another room." };
    }
    this.seat = randomText(12);
    game.addChatGpt().connected = false;
    await this.save();
    this.broadcast();
    return { seat: `${game.state.room}-${this.seat}` };
  }

  /** An MCP tool call. */
  async order(secret: string, tool: string, command: Command, sentAt: number): Promise<Outcome | null> {
    const { game } = this;
    if (!game || !this.seat || !sameText(secret, this.seat)) return null;
    const receivedAt = Date.now();
    const outcome = game.command(CHATGPT, command, tool);
    if (game.state.settings.revealActions && outcome.secret && outcome.status !== "refused") game.say(`ChatGPT · ${game.label(command)}`, CHATGPT);
    const trace: Trace = {
      id: this.traceId++, tool, detail: command.do === "send_chat" ? "" : game.label(command), status: outcome.status,
      hidden: !(PUBLIC_TOOLS.has(tool) && outcome.status === "done"),
      toRoomMs: Math.max(0, receivedAt - sentAt), clients: 0, acks: 0, ackMs: null,
    };
    // The new state goes first, so that an answer proves that the page has the action.
    this.broadcast();
    trace.clients = [...this.sockets.values()].filter(({ who }) => who.role === "human" || who.role === "pov").length;
    this.traces = [...this.traces.slice(-29), trace];
    this.traceSent.set(trace.id, Date.now());
    if (this.traceSent.size > 30) this.traceSent.delete(this.traceSent.keys().next().value!);
    this.sendTrace(trace);
    this.noticePhase();
    return outcome;
  }

  async startMatch(secret: string): Promise<Outcome | null> {
    const { game } = this;
    if (!game || !this.seat || !sameText(secret, this.seat)) return null;
    if (game.state.phase === "over") this.again();
    if (!game.start()) return { status: "refused", note: "A match is already running." };
    this.noticePhase();
    return { status: "done", note: "The match has started. Your role is on your screen." };
  }

  async setPatrol(secret: string, on: boolean): Promise<Outcome | null> {
    const { game } = this;
    if (!game || !this.seat || !sameText(secret, this.seat)) return null;
    game.state.settings.patrol = on;
    this.broadcast();
    return { status: "done", note: on ? "You do tasks between orders." : "You stand still between orders." };
  }

  /** Passes the offer of ChatGPT's page to the MCP App, which answers with its canvas. The media never comes here. */
  async callPov(secret: string, sdp: string): Promise<{ answer: string } | { error: string }> {
    if (!this.game || !this.seat || !sameText(secret, this.seat)) return { error: "Unknown seat. Open the game in the chat first." };
    const target = [...this.sockets].find(([, { who }]) => who.role === "pov")?.[0];
    if (!target) return { error: "ChatGPT's screen is not open. Open the game in the chat, and keep it there." };
    const iceServers = await turnServers(this.env);
    const id = crypto.randomUUID();
    try {
      const answer = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("ChatGPT's screen did not answer in time.")), OFFER_TIMEOUT_MS);
        const settle = <T>(done: (value: T) => void) => (value: T) => { clearTimeout(timer); done(value); };
        this.offers.set(id, { resolve: settle(resolve), reject: settle(reject) });
        this.send(target, { type: "stream-offer", id, sdp, ...(iceServers && { iceServers }) });
      });
      return { answer };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "No answer." };
    } finally {
      this.offers.delete(id);
    }
  }

  /** This object can also remember which seat a ChatGPT conversation has. It is then no room. */
  async remember(seat: string) {
    await this.ctx.storage.put("seat", seat);
    await this.ctx.storage.setAlarm(Date.now() + EXPIRES_MS);
  }
  async recall() { return await this.ctx.storage.get<string>("seat") ?? null; }

  async alarm() {
    if (this.sockets.size) return void await this.ctx.storage.setAlarm(Date.now() + EXPIRES_MS);
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    this.game = null;
    this.seat = null;
    await this.ctx.storage.deleteAll();
  }

  // ==========================================================================
  // Sockets
  // ==========================================================================

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket.", { status: 426 });
    if (!this.game) return new Response("No such room.", { status: 404 });
    if (this.sockets.size >= MAX_SOCKETS) return new Response("The room is full.", { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    this.sockets.set(server, { who: { role: "new" }, since: Date.now(), count: 0, voice: false });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const socket = this.sockets.get(ws);
    if (!socket || !this.game) return ws.close(1011, "Unknown socket");
    const now = Date.now();
    if (now - socket.since > 1000) { socket.since = now; socket.count = 0; }
    if (typeof data !== "string" || data.length > MAX_MESSAGE || ++socket.count > MESSAGES_A_SECOND) return this.drop(ws, 1008, "Too much");
    let message: ClientMessage;
    try { message = JSON.parse(data); } catch { return this.drop(ws, 1007, "Not JSON"); }
    if (message && typeof message === "object") await this.receive(ws, socket, message);
  }
  async webSocketClose(ws: WebSocket) { this.leave(ws); }
  async webSocketError(ws: WebSocket) { this.leave(ws); }

  private drop(ws: WebSocket, code: number, reason: string) { this.leave(ws); ws.close(code, reason); }

  private leave(ws: WebSocket) {
    const socket = this.sockets.get(ws);
    if (!socket) return;
    this.sockets.delete(ws);
    const { who } = socket;
    const color = who.role === "human" ? who.color : who.role === "pov" ? CHATGPT : null;
    // A page that reloads has its new socket already.
    if (color && !this.socketOf(color)) {
      this.game?.setConnected(color, false);
      if (this.game?.state.phase === "lobby" && who.role === "human") setTimeout(() => {
        if (this.game?.state.phase === "lobby" && !this.socketOf(color)) { this.game.remove(color); delete this.tokens[color]; this.broadcast(); }
      }, 8000);
    }
    if (socket.voice) void this.tellVoice();
    this.broadcast();
  }

  private socketOf(color: Color) {
    for (const [ws, { who }] of this.sockets) if (who.role === "human" ? who.color === color : who.role === "pov" && color === CHATGPT) return ws;
    return null;
  }
  private become(ws: WebSocket, socket: Socket, who: Attachment) { socket.who = who; ws.serializeAttachment(who); }

  private async seatHuman(ws: WebSocket, socket: Socket, name: string) {
    const player = this.game!.addHuman(name);
    if (!player) return false;
    const token = this.tokens[player.color] = randomText(24);
    this.become(ws, socket, { role: "human", color: player.color });
    this.send(ws, { type: "welcome", you: player.color, token, host: this.game!.state.host === player.color });
    await this.save();
    return true;
  }

  private async receive(ws: WebSocket, socket: Socket, message: ClientMessage) {
    const game = this.game!;
    const { who } = socket;

    if (who.role === "new" || who.role === "waiting") {
      if (message.type === "join") {
        const name = String(message.name ?? "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 14);
        const color = COLORS.find((id) => id !== CHATGPT && message.token && this.tokens[id] && sameText(message.token, this.tokens[id]));
        if (color && game.player(color)?.kind === "human") {
          const old = this.socketOf(color);
          this.become(ws, socket, { role: "human", color });
          if (old) { this.send(old, { type: "error", message: "You opened the game in another tab.", fatal: true }); this.drop(old, 1000, "Replaced"); }
          game.setConnected(color, true);
          this.send(ws, { type: "welcome", you: color, token: message.token!, host: game.state.host === color });
        } else if (!await this.seatHuman(ws, socket, name)) {
          if (game.state.phase === "lobby") return this.send(ws, { type: "error", message: "All five seats are taken.", fatal: true });
          this.become(ws, socket, { role: "waiting", name });
          this.send(ws, { type: "waiting" });
        }
        this.keepTime();
        this.broadcast();
      } else if (message.type === "pov") {
        const secret = String(message.ticket ?? "").split("-")[1] ?? "";
        if (!this.seat || !sameText(secret, this.seat)) return this.send(ws, { type: "error", message: "This seat is not valid any more. Ask ChatGPT to open the game again.", fatal: true });
        const old = this.socketOf(CHATGPT);
        this.become(ws, socket, { role: "pov" });
        if (old) { this.send(old, { type: "error", message: "ChatGPT's screen is open further down.", fatal: true }); this.drop(old, 1000, "Replaced"); }
        game.addChatGpt();
        game.setConnected(CHATGPT, true);
        this.keepTime();
        this.broadcast();
        for (const trace of this.traces) this.send(ws, { type: "trace", trace: this.traceFor(trace, true) });
      }
      return;
    }

    const color = who.role === "human" ? who.color : CHATGPT;
    const isHost = who.role === "pov" || game.state.host === color;
    switch (message.type) {
      case "ack": {
        const trace = this.traces.find(({ id }) => id === message.id), sent = this.traceSent.get(message.id);
        if (!trace || !sent || trace.acks >= trace.clients) return;
        trace.ackMs = Math.round(((trace.ackMs ?? 0) * trace.acks + Date.now() - sent) / (trace.acks + 1));
        trace.acks++;
        return this.sendTrace(trace);
      }
      case "settings": if (isHost && message.settings) { game.configure(message.settings); this.broadcast(); } return;
      case "start": if (isHost && game.start()) this.noticePhase(); return;
      case "again": if (isHost) this.again(); return;
      case "stream-answer": {
        const offer = who.role === "pov" ? this.offers.get(message.id) : undefined;
        if (typeof message.sdp === "string") offer?.resolve(message.sdp);
        else offer?.reject(new Error(String(message.error ?? "ChatGPT's screen could not start its video.").slice(0, 200)));
        return;
      }
    }
    if (who.role !== "human") return;
    const player = game.player(color)!;
    switch (message.type) {
      case "move": {
        const axis = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
        player.input = { x: axis(message.dx), y: axis(message.dy) };
        return;
      }
      case "act": {
        const command = readCommand(message.command);
        if (!command || !HUMAN_COMMANDS.has(command.do)) return;
        const outcome = game.command(color, command);
        if (outcome.status === "refused") game.tell(player, outcome.note, "bad");
        this.noticePhase();
        return this.broadcast();
      }
      case "task":
        if (["begin", "done", "cancel"].includes(message.step)) game.humanTask(color, String(message.id), message.step);
        this.noticePhase();
        return;
      case "repairing": return game.setRepairing(color, message.on === true);
      case "speaking": {
        const speaker = message.chatgpt === true && isHost ? game.player(CHATGPT) : player;
        if (!speaker || speaker.speaking === (message.on === true)) return;
        speaker.speaking = message.on === true;
        return this.broadcast();
      }
      case "voice":
        socket.voice = message.on === true;
        if (!socket.voice) player.speaking = false;
        return void await this.tellVoice(ws);
      case "rtc": {
        const target = isColor(message.to) ? this.socketOf(message.to) : null;
        if (target && socket.voice && this.sockets.get(target)?.voice) this.send(target, { type: "rtc", from: color, signal: message.signal });
      }
    }
  }

  private async tellVoice(joined?: WebSocket) {
    const colors = [...this.sockets.values()].flatMap(({ who, voice }) => voice && who.role === "human" ? who.color : []);
    const iceServers = joined && this.sockets.get(joined)?.voice ? await turnServers(this.env) : undefined;
    for (const [ws, { who, voice }] of this.sockets) if (who.role === "human" && voice)
      this.send(ws, { type: "voice-peers", colors, ...(ws === joined && iceServers && { iceServers }) });
  }

  private again() {
    if (!this.game!.backToLobby()) return;
    this.traces = [];
    for (const [ws, socket] of this.sockets) if (socket.who.role === "waiting") void this.seatHuman(ws, socket, socket.who.name);
    this.noticePhase();
  }

  // ==========================================================================
  // Time
  // ==========================================================================

  /** Only a match needs a clock. In a lobby, the object can sleep. */
  private keepTime() {
    const runs = this.game && ["playing", "meeting", "result"].includes(this.game.state.phase) && this.sockets.size > 0;
    if (!runs || this.loop) return;
    this.lastTick = Date.now();
    this.emptySince = 0;
    this.loop = setInterval(() => this.tick(), TICK_MS);
  }

  private tick() {
    const game = this.game!;
    const now = Date.now();
    const elapsed = Math.min(250, now - this.lastTick);
    this.lastTick = now;
    if (!this.sockets.size) {
      this.emptySince ||= now;
      if (now - this.emptySince > EMPTY_MS) return this.stopTime();
    } else this.emptySince = 0;
    if (elapsed > 0) game.tick(elapsed);
    this.noticePhase();
    if (game.state.phase === "over") return this.stopTime();
    if (game.state.phase === "playing" || ++this.ticks % 4 === 0) this.broadcast();
    if (now - this.savedAt > SAVE_MS) void this.save();
  }

  private stopTime() {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    void this.save();
  }

  private noticePhase() {
    const { phase } = this.game!.state;
    if (phase === this.phase) return;
    this.phase = phase;
    this.keepTime();
    this.broadcast();
    // The match is over, so what ChatGPT did is no secret any more.
    if (phase === "over") for (const trace of this.traces) this.sendTrace(trace);
    void this.save();
  }

  // ==========================================================================
  // Sending
  // ==========================================================================

  private send(ws: WebSocket, message: ServerMessage) {
    try { ws.send(JSON.stringify(message)); } catch { /* It closes, and that has its own event. */ }
  }

  private broadcast() {
    const { game } = this;
    if (!game) return;
    for (const [ws, { who }] of this.sockets) {
      if (who.role === "new") continue;
      this.send(ws, { type: "view", view: game.view(who.role === "human" ? who.color : who.role === "pov" ? CHATGPT : null) });
    }
  }

  private traceFor(trace: Trace, isOwn: boolean): Trace {
    const isOpen = isOwn || !trace.hidden || this.game!.state.phase === "over" || this.game!.state.settings.revealActions;
    return isOpen ? { ...trace, hidden: false } : { ...trace, tool: "", detail: "", status: "started" };
  }
  private sendTrace(trace: Trace) {
    for (const [ws, { who }] of this.sockets)
      if (who.role === "human" || who.role === "pov") this.send(ws, { type: "trace", trace: this.traceFor(trace, who.role === "pov") });
  }
}
