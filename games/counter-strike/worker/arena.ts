import { DurableObject } from "cloudflare:workers";
import { BreachpointGame } from "../shared/game";
import {
  AI_PLAYER_ID,
  type AiCommand,
  type AiOutcome,
  type BotSkill,
  type ClientMessage,
  type GameMode,
  type ServerMessage,
  type Team,
  type Trace,
} from "../shared/protocol";
import { randomText, type Env } from "./env";
import { turnServers } from "./turn";

const TICK_MS = 50; // 20 Hz simulation
const OFFER_TIMEOUT_MS = 9000;
const MAX_SOCKETS = 24;
const MAX_MESSAGE = 64 * 1024;
const MESSAGES_A_SECOND = 90;

/** Only public live-mod actions are visible to opposing players; tactical orders stay strictly squad-private. */
const PUBLIC_TRACE_TOOLS = new Set([
  "apply_live_mod",
  "modify_game_rules",
  "modify_player",
  "spawn_map_object",
  "clear_map_objects",
  "set_atmosphere",
  "apply_mod_preset",
  "undo_last_mod",
  "reset_mods",
]);

type SocketRole = { role: "new" } | { role: "human"; playerId: string; token: string } | { role: "pov" };
interface SocketState {
  who: SocketRole;
  since: number;
  count: number;
  voice: boolean;
}

const sameText = (a: string, b: string | null | undefined) => {
  const encoder = new TextEncoder();
  const [left, right] = [encoder.encode(a), encoder.encode(b ?? "")];
  return left.byteLength === right.byteLength && crypto.subtle.timingSafeEqual(left, right);
};

export class Arena extends DurableObject<Env> {
  private game: BreachpointGame | null = null;
  private seat: string | null = null;
  private tokens = new Map<string, string>();
  private sockets = new Map<WebSocket, SocketState>();
  private loop: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private traces: Trace[] = [];
  private traceId = 1;
  private offers = new Map<string, { resolve: (sdp: string) => void; reject: (error: Error) => void }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const meta = await ctx.storage.get<{ room: string; seat: string | null }>("meta");
      if (meta) {
        this.game = new BreachpointGame(meta.room);
        this.seat = meta.seat;
      }
      for (const ws of ctx.getWebSockets()) {
        const who = (ws.deserializeAttachment() as SocketRole | null) ?? { role: "new" };
        this.sockets.set(ws, { who, since: Date.now(), count: 0, voice: false });
      }
      this.ensureLoop();
    });
  }

  private async saveMeta() {
    if (!this.game) return;
    await this.ctx.storage.put("meta", { room: this.game.room, seat: this.seat });
  }

  async remember(seatCode: string): Promise<void> {
    await this.ctx.storage.put("seatMemory", seatCode);
  }

  async recall(): Promise<string | null> {
    return (await this.ctx.storage.get<string>("seatMemory")) ?? null;
  }

  async create(room: string): Promise<boolean> {
    if (this.game) return false;
    this.game = new BreachpointGame(room);
    await this.saveMeta();
    return true;
  }

  async exists(): Promise<boolean> {
    return this.game !== null;
  }

  async claimSeat(known?: string): Promise<{ seat: string } | { error: string }> {
    if (!this.game) return { error: "That room does not exist." };
    if (this.seat) {
      if (known && sameText(known, `${this.game.room}-${this.seat}`)) {
        return { seat: `${this.game.room}-${this.seat}` };
      }
      const hasPov = [...this.sockets.values()].some((s) => s.who.role === "pov");
      if (hasPov) return { error: "An AI teammate is already connected to this room." };
    }
    this.seat = randomText(12);
    await this.saveMeta();
    return { seat: `${this.game.room}-${this.seat}` };
  }

  async startMatch(
    secret: string,
    options?: { mode?: GameMode; botsPerTeam?: number; botSkill?: BotSkill },
  ): Promise<AiOutcome | null> {
    if (!this.game || !sameText(secret, this.seat)) return null;
    this.game.startMatch(options);
    this.broadcastSnapshots();
    return {
      status: "ok",
      note: `Match started in ${this.game.mode === "tdm" ? "Team Deathmatch" : "Breach Defusal"} mode.`,
    };
  }

  private maySeeTrace(state: SocketState, trace: Trace): boolean {
    if (state.who.role === "pov") return true;
    if (PUBLIC_TRACE_TOOLS.has(trace.tool)) return true;
    if (state.who.role === "human" && this.game) {
      const p = this.game.players.get(state.who.playerId);
      const ai = this.game.players.get(AI_PLAYER_ID);
      return Boolean(p && ai && p.team === ai.team);
    }
    return false;
  }

  async order(secret: string, toolName: string, command: AiCommand, sentAt: number): Promise<AiOutcome | null> {
    if (!this.game || !sameText(secret, this.seat)) return null;
    const outcome = this.game.executeAiCommand(command);
    const trace: Trace = {
      id: this.traceId++,
      tool: toolName,
      summary: outcome.note,
      status: outcome.status,
      latencyMs: Math.max(1, Date.now() - sentAt),
      at: Date.now(),
    };
    this.traces.push(trace);
    if (this.traces.length > 30) this.traces.shift();
    for (const [ws, s] of this.sockets) {
      if (this.maySeeTrace(s, trace)) this.send(ws, { type: "trace", trace });
    }
    this.broadcastSnapshots();
    return outcome;
  }

  async callPov(secret: string, offerSdp: string): Promise<{ answer: string } | { error: string }> {
    if (!this.game || !sameText(secret, this.seat)) {
      return { error: "Seat code is invalid. Call play_breachpoint again." };
    }
    const povSocket = [...this.sockets.entries()].find(([, s]) => s.who.role === "pov")?.[0];
    if (!povSocket) {
      return { error: "AGENT-1's screen is not open yet. Wait a second for the App to finish loading, then connect again." };
    }
    const id = crypto.randomUUID();
    const iceServers = await turnServers(this.env);
    return await new Promise<{ answer: string } | { error: string }>((resolve) => {
      const timer = setTimeout(() => {
        this.offers.delete(id);
        resolve({ error: "Timed out waiting for AGENT-1's screen to answer WebRTC." });
      }, OFFER_TIMEOUT_MS);
      this.offers.set(id, {
        resolve: (sdp) => {
          clearTimeout(timer);
          resolve({ answer: sdp });
        },
        reject: (err) => {
          clearTimeout(timer);
          resolve({ error: err.message });
        },
      });
      this.send(povSocket, { type: "stream-offer", id, sdp: offerSdp, iceServers });
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    if (!this.game) return new Response("Room not found", { status: 404 });
    if (this.sockets.size >= MAX_SOCKETS) return new Response("Room is full", { status: 503 });

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const role: SocketRole = { role: "new" };
    server.serializeAttachment(role);
    this.sockets.set(server, { who: role, since: Date.now(), count: 0, voice: false });
    this.ensureLoop();
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const state = this.sockets.get(ws);
    if (!state || !this.game) return;
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    if (text.length > MAX_MESSAGE) return;

    const now = Date.now();
    if (now - state.since >= 1000) {
      state.since = now;
      state.count = 0;
    }
    if (++state.count > MESSAGES_A_SECOND) return;

    let msg: ClientMessage;
    try {
      msg = JSON.parse(text) as ClientMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case "join": {
        let playerId: string;
        let token: string;
        if (msg.token && this.tokens.has(msg.token)) {
          token = msg.token;
          playerId = this.tokens.get(token)!;
        } else {
          playerId = `p-${randomText(6)}`;
          token = randomText(16);
          this.tokens.set(token, playerId);
        }
        const player = this.game.joinHuman(playerId, msg.name, msg.team ?? "squad");
        state.who = { role: "human", playerId: player.id, token };
        ws.serializeAttachment(state.who);
        this.send(ws, { type: "welcome", playerId: player.id, token, room: this.game.room, team: player.team });
        for (const trace of this.traces.slice(-10)) {
          if (this.maySeeTrace(state, trace)) this.send(ws, { type: "trace", trace });
        }
        this.send(ws, { type: "snapshot", snapshot: this.game.snapshot(player.id) });
        this.broadcastSnapshots();
        break;
      }

      case "pov": {
        const [, , secret] = /^([A-Z]{4})-([a-z0-9]{12})$/.exec(msg.seat) ?? [];
        if (!secret || !sameText(secret, this.seat)) {
          this.send(ws, { type: "error", message: "Invalid seat code.", fatal: true });
          ws.close(4001, "Invalid seat");
          return;
        }
        for (const [otherWs, other] of this.sockets) {
          if (otherWs !== ws && other.who.role === "pov") {
            otherWs.close(4002, "Replaced by new screen");
            this.sockets.delete(otherWs);
          }
        }
        state.who = { role: "pov" };
        ws.serializeAttachment(state.who);
        // Always reset vision-live when a new/replacement POV takes ownership until its own WebRTC stream goes live!
        this.game.setAiVisionLive(false);
        this.game.setAiConnected(true);
        for (const trace of this.traces.slice(-10)) this.send(ws, { type: "trace", trace });
        this.broadcastSnapshots();
        break;
      }

      case "stream-answer": {
        if (state.who.role !== "pov") return;
        const pending = this.offers.get(msg.id);
        if (!pending) return;
        this.offers.delete(msg.id);
        if (msg.error || !msg.sdp) pending.reject(new Error(msg.error || "No SDP answer"));
        else pending.resolve(msg.sdp);
        break;
      }

      case "vision-live": {
        if (state.who.role !== "pov") return;
        this.game.setAiVisionLive(Boolean(msg.live));
        this.broadcastSnapshots();
        break;
      }

      case "input": {
        if (state.who.role !== "human") return;
        this.game.setInput(state.who.playerId, msg.input);
        break;
      }

      case "weapon": {
        if (state.who.role !== "human") return;
        this.game.selectWeapon(state.who.playerId, msg.weapon);
        break;
      }

      case "grenade": {
        if (state.who.role !== "human") return;
        this.game.throwGrenade(state.who.playerId, msg.kind);
        break;
      }

      case "ping": {
        if (state.who.role !== "human") return;
        const p = this.game.players.get(state.who.playerId);
        const ping = this.game.ping(state.who.playerId, undefined, msg.label || "Enemy spotted!", msg.x, msg.z);
        if (ping && p) {
          this.game.pushRadio(p.name, p.team, `[PING ${ping.zone.replace("_", " ")}] ${ping.label}`, p.id);
        }
        break;
      }

      case "radio": {
        if (state.who.role !== "human") return;
        const player = this.game.players.get(state.who.playerId);
        if (player && msg.text.trim()) {
          this.game.pushRadio(player.name, msg.all ? "all" : player.team, msg.text, player.id);
        }
        break;
      }

      case "mod_text": {
        const actor = state.who.role === "human" ? this.game.players.get(state.who.playerId) : null;
        const res = this.game.applyModText(actor?.name ?? "Host", actor?.id ?? null, msg.text, msg.aimPoint);
        if (!res.ok) this.send(ws, { type: "error", message: res.note });
        else this.broadcastSnapshots();
        break;
      }

      case "mod_patch": {
        const actor = state.who.role === "human" ? this.game.players.get(state.who.playerId) : null;
        this.game.applyModPatch(actor?.name ?? "Host", msg.patch, msg.summary);
        this.broadcastSnapshots();
        break;
      }

      case "spawn_object": {
        const actor = state.who.role === "human" ? this.game.players.get(state.who.playerId) : null;
        this.game.spawnObject(actor?.name ?? "Host", actor?.team, msg.spec, actor);
        this.broadcastSnapshots();
        break;
      }

      case "apply_preset": {
        const actor = state.who.role === "human" ? this.game.players.get(state.who.playerId) : null;
        const res = this.game.applyPreset(actor?.name ?? "Host", msg.preset);
        if (!res.ok) this.send(ws, { type: "error", message: res.note });
        else this.broadcastSnapshots();
        break;
      }

      case "undo_mod": {
        const actor = state.who.role === "human" ? this.game.players.get(state.who.playerId) : null;
        const res = this.game.undoLastMod(actor?.name ?? "Host");
        if (!res.ok) this.send(ws, { type: "error", message: res.note });
        else this.broadcastSnapshots();
        break;
      }

      case "reset_mods": {
        const actor = state.who.role === "human" ? this.game.players.get(state.who.playerId) : null;
        this.game.resetMods(actor?.name ?? "Host");
        this.broadcastSnapshots();
        break;
      }

      case "start": {
        this.game.startMatch({ mode: msg.mode, botsPerTeam: msg.botsPerTeam, botSkill: msg.botSkill });
        this.broadcastSnapshots();
        break;
      }

      case "switch_team": {
        if (state.who.role !== "human") return;
        this.game.switchTeam(state.who.playerId, msg.team);
        void this.broadcastVoicePeers();
        this.broadcastSnapshots();
        break;
      }

      case "voice": {
        if (state.who.role !== "human") return;
        state.voice = Boolean(msg.on);
        void this.broadcastVoicePeers();
        break;
      }

      case "speaking": {
        if (state.who.role !== "human") return;
        this.game.setSpeaking(msg.ai ? AI_PLAYER_ID : state.who.playerId, Boolean(msg.on));
        break;
      }

      case "rtc": {
        if (state.who.role !== "human") return;
        const sender = this.game.players.get(state.who.playerId);
        const recipient = this.game.players.get(msg.to);
        // Team-scoped squad voice only!
        if (!sender || !recipient || sender.team !== recipient.team) return;
        for (const [peerWs, peer] of this.sockets) {
          if (peer.who.role === "human" && peer.who.playerId === msg.to) {
            this.send(peerWs, { type: "rtc", from: state.who.playerId, signal: msg.signal });
            break;
          }
        }
        break;
      }
    }
  }

  webSocketClose(ws: WebSocket) {
    this.dropSocket(ws);
  }

  webSocketError(ws: WebSocket) {
    this.dropSocket(ws);
  }

  private dropSocket(ws: WebSocket) {
    const state = this.sockets.get(ws);
    if (!state) return;
    this.sockets.delete(ws);

    if (state.who.role === "human" && this.game) {
      this.game.leaveHuman(state.who.playerId);
      if (state.voice) void this.broadcastVoicePeers();
    } else if (state.who.role === "pov" && this.game) {
      this.game.setAiConnected(false);
    }

    if (this.sockets.size === 0 && this.loop) {
      clearInterval(this.loop);
      this.loop = null;
    }
  }

  /** Team-scoped squad voice peer lists — opponents never hear your tactical comms. */
  private async broadcastVoicePeers() {
    if (!this.game) return;
    const byTeam: Record<Team, string[]> = { wardens: [], raiders: [] };
    for (const s of this.sockets.values()) {
      if (s.voice && s.who.role === "human") {
        const p = this.game.players.get(s.who.playerId);
        if (p) byTeam[p.team].push(p.id);
      }
    }
    const needIce = byTeam.wardens.length > 1 || byTeam.raiders.length > 1;
    const iceServers = needIce ? await turnServers(this.env) : undefined;
    for (const [ws, s] of this.sockets) {
      if (s.who.role === "human") {
        const p = this.game.players.get(s.who.playerId);
        if (p) this.send(ws, { type: "voice-peers", ids: byTeam[p.team], iceServers });
      }
    }
  }

  private tickAcc = 0;

  private ensureLoop() {
    if (this.loop || !this.game || this.sockets.size === 0) return;
    this.lastTick = Date.now();
    this.tickAcc = 0;
    const fixedDt = TICK_MS / 1000;
    this.loop = setInterval(() => {
      if (!this.game || this.sockets.size === 0) {
        if (this.loop) clearInterval(this.loop);
        this.loop = null;
        return;
      }
      const now = Date.now();
      const elapsed = Math.min(0.15, Math.max(0.005, (now - this.lastTick) / 1000));
      this.lastTick = now;
      this.tickAcc += elapsed;
      let stepped = false;
      while (this.tickAcc >= fixedDt) {
        this.game.step(fixedDt);
        this.tickAcc -= fixedDt;
        stepped = true;
      }
      if (stepped) this.broadcastSnapshots();
    }, TICK_MS);
  }

  private broadcastSnapshots() {
    if (!this.game) return;
    for (const [ws, s] of this.sockets) {
      if (s.who.role === "human") {
        this.send(ws, { type: "snapshot", snapshot: this.game.snapshot(s.who.playerId) });
      } else if (s.who.role === "pov") {
        this.send(ws, { type: "snapshot", snapshot: this.game.snapshot(AI_PLAYER_ID) });
      }
    }
  }

  private send(ws: WebSocket, message: ServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // closed
    }
  }
}
