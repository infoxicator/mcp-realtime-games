import { DurableObject } from 'cloudflare:workers';
import {
  ANSWER_TIMEOUT_MS, COMMAND_TTL_MS, MESSAGE_LIMIT, RACE_TTL_MS, actionKey, parsePageMessage,
  type Ack, type BackseatAction, type Command, type IceServer, type ServerMessage,
} from '../shared/protocol';
import { networkSeat, turnServers, type Env } from './env';

export interface Outcome {
  command_id: string;
  applied: boolean;
  detail: string;
  /** From sending the command on the WebSocket to its ACK, measured here. */
  transport_ms: number | null;
  /** The same ID was already handled, so nothing happened a second time. */
  repeated?: true;
}
interface Pending { command: Command; key: string; sentAt: number | null; deadline: number; finish: (outcome: Outcome) => void; outcome: Promise<Outcome> }
interface Attachment { joined: boolean; seat: string; windowStart: number; messages: number }

const MESSAGES_PER_SECOND = 40;
const SOCKET_LIMIT = 6;
const PENDING_LIMIT = 8;
const JOIN_TIMEOUT_MS = 10_000;
const NOBODY = 'The race page is not connected, so nothing happened. Ask the driver to open the race again.';

/**
 * One race. The page of the driver runs the race and has the only truth about it. This object passes the back
 * seat's commands to that page, waits for each ACK, and makes sure that one command ID never fires twice.
 */
export class RaceRoom extends DurableObject<Env> {
  private readonly pending = new Map<string, Pending>();
  private readonly calls = new Map<string, { resolve: (sdp: string) => void; reject: (error: Error) => void }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS commands (id TEXT PRIMARY KEY, action TEXT NOT NULL, outcome TEXT NOT NULL)');
  }

  // --- Called by the Worker --------------------------------------------------------------------------------------

  /** Gives nothing if this code is already a race. */
  async create(): Promise<{ key: string } | null> {
    if (await this.ctx.storage.get('key')) return null;
    const key = crypto.randomUUID();
    await this.ctx.storage.put('key', key);
    await this.ctx.storage.setAlarm(Date.now() + RACE_TTL_MS);
    return { key };
  }

  async exists() { return (await this.ctx.storage.get('key')) !== undefined; }
  async connected() { return this.driver() !== undefined; }

  async act(action: BackseatAction, commandId?: string): Promise<Outcome> {
    const id = commandId ?? 'c-' + crypto.randomUUID().slice(0, 8), key = actionKey(action);
    const clash = (): Outcome => ({ command_id: id, applied: false, detail: 'This command_id was already used for a different action. Use a new one.', transport_ms: null });
    const waiting = this.pending.get(id);
    if (waiting) return waiting.key === key ? { ...await waiting.outcome, repeated: true } : clash();
    const saved = this.ctx.storage.sql.exec<{ action: string; outcome: string }>('SELECT action, outcome FROM commands WHERE id = ?', id).toArray()[0];
    if (saved) return saved.action === key ? { ...JSON.parse(saved.outcome) as Outcome, repeated: true } : clash();
    if (!await this.exists()) return { command_id: id, applied: false, detail: 'This race is over. Open a new one.', transport_ms: null };
    if (this.pending.size >= PENDING_LIMIT) return { command_id: id, applied: false, detail: 'Too many commands at once.', transport_ms: null };

    let finish!: (outcome: Outcome) => void;
    const outcome = new Promise<Outcome>(resolve => { finish = resolve; });
    const entry: Pending = { command: { id, action, ttlMs: COMMAND_TTL_MS }, key, sentAt: null, deadline: Date.now() + COMMAND_TTL_MS, finish, outcome };
    this.pending.set(id, entry);
    this.deliver(entry);
    // A short grace period, because the page may apply it at the last moment and the ACK still has to travel.
    const timer = setTimeout(() => this.settle(id, {
      command_id: id, applied: false, transport_ms: null,
      detail: entry.sentAt === null ? NOBODY : 'The race page did not confirm it in time. Look at the video to see whether it happened.',
    }), COMMAND_TTL_MS + 500);
    try { return await outcome; } finally { clearTimeout(timer); }
  }

  /** Passes a WebRTC offer to the driver's page, and returns its answer. The video never comes through here. */
  async call(sdp: string, key?: string): Promise<{ answer: string } | { error: string }> {
    if (key !== undefined && key !== await this.ctx.storage.get('key')) return { error: 'Invalid race seat.' };
    const driver = this.driver();
    if (!driver) return { error: 'Nobody is driving now. Open the race first, and keep its page visible.' };
    const id = crypto.randomUUID(), iceServers = await turnServers(this.env);
    const answer = new Promise<string>((resolve, reject) => { this.calls.set(id, { resolve, reject }); });
    const timer = setTimeout(() => this.calls.get(id)?.reject(new Error('The race page did not answer. Keep it visible and try again.')), ANSWER_TIMEOUT_MS);
    this.send(driver, { type: 'offer', id, sdp, ...(iceServers ? { iceServers } : {}) });
    try { return { answer: await answer }; }
    catch (error) { return { error: error instanceof Error ? error.message : 'The race page did not answer.' }; }
    finally { clearTimeout(timer); this.calls.delete(id); }
  }

  // --- The driver's page -----------------------------------------------------------------------------------------

  override async fetch(request: Request): Promise<Response> {
    if (!await this.exists()) return Response.json({ error: 'This race is over.' }, { status: 404 });
    if (this.ctx.getWebSockets().length >= SOCKET_LIMIT) return Response.json({ error: 'Too many connections.' }, { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    this.save(server, { joined: false, seat: await networkSeat(request.headers), windowStart: Date.now(), messages: 0 });
    setTimeout(() => { if (server.readyState === WebSocket.OPEN && !this.read(server).joined) server.close(4001, 'join first'); }, JOIN_TIMEOUT_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const attachment = this.read(ws), now = Date.now();
    if (now - attachment.windowStart > 1000) { attachment.windowStart = now; attachment.messages = 0; }
    attachment.messages++;
    this.save(ws, attachment);
    if (attachment.messages > MESSAGES_PER_SECOND) return ws.close(4008, 'too many messages');
    const message = typeof raw === 'string' && raw.length <= MESSAGE_LIMIT ? parsePageMessage(raw) : null;
    if (!message) return ws.close(4000, 'unknown message');

    if (message.type === 'join') {
      if (message.key !== await this.ctx.storage.get('key')) {
        this.send(ws, { type: 'refused', reason: 'This is not the driver\'s key.' });
        return ws.close(4003, 'wrong key');
      }
      // One driver. A reload or a second window takes over.
      for (const other of this.ctx.getWebSockets()) if (other !== ws && this.read(other).joined) {
        this.save(other, { ...this.read(other), joined: false });
        this.send(other, { type: 'replaced' });
        other.close(4002, 'replaced');
      }
      this.save(ws, { ...attachment, joined: true });
      this.send(ws, { type: 'welcome', race: this.ctx.id.name ?? '' });
      // Lets a voice host find the race that the same person drives in another window.
      if (this.ctx.id.name) await this.env.SEATS.get(this.env.SEATS.idFromName(attachment.seat)).take(this.ctx.id.name);
      for (const entry of this.pending.values()) if (entry.deadline > Date.now()) this.deliver(entry);
      return;
    }
    if (!attachment.joined) return ws.close(4003, 'join first');
    if (message.type === 'ping') return this.send(ws, { type: 'pong', at: message.at });
    if (message.type === 'answer') {
      const call = this.calls.get(message.id);
      if (message.sdp) call?.resolve(message.sdp); else call?.reject(new Error(message.error ?? 'The race page could not start its video.'));
      return;
    }
    this.acknowledge(ws, message);
  }

  override async webSocketClose(ws: WebSocket, code: number) {
    // 1005 and 1006 only describe a close. They cannot be sent.
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* Already closed. */ }
  }

  override async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4004, 'race expired');
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  // --- Inside ----------------------------------------------------------------------------------------------------

  private deliver(entry: Pending) {
    const driver = this.driver();
    if (!driver) return;
    entry.sentAt = Date.now();
    this.send(driver, { type: 'command', command: { ...entry.command, ttlMs: Math.max(0, entry.deadline - entry.sentAt) } });
  }

  private acknowledge(ws: WebSocket, { id, applied, detail }: Ack) {
    const entry = this.pending.get(id);
    if (!entry || entry.sentAt === null) return;
    const rttMs = Math.max(0, Date.now() - entry.sentAt);
    this.settle(id, { command_id: id, applied, detail, transport_ms: rttMs });
    this.send(ws, { type: 'settled', id, rttMs });
  }

  private settle(id: string, outcome: Outcome) {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    // Also for a command that nobody confirmed. A retry with the same ID must not fire late.
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO commands (id, action, outcome) VALUES (?, ?, ?)', id, entry.key, JSON.stringify(outcome));
    entry.finish(outcome);
  }

  private driver() { return this.ctx.getWebSockets().find(ws => ws.readyState === WebSocket.OPEN && this.read(ws).joined); }
  private read(ws: WebSocket) { return ws.deserializeAttachment() as Attachment; }
  private save(ws: WebSocket, attachment: Attachment) { ws.serializeAttachment(attachment); }
  private send(ws: WebSocket, message: ServerMessage) { try { ws.send(JSON.stringify(message)); } catch { /* It has just closed. */ } }
}

/** Remembers which race a chat, or a home network, is playing now. */
export class SeatBook extends DurableObject<Env> {
  async take(race: string) {
    await this.ctx.storage.put('race', race);
    await this.ctx.storage.setAlarm(Date.now() + RACE_TTL_MS);
  }
  async race() { return await this.ctx.storage.get<string>('race') ?? null; }
  override async alarm() { await this.ctx.storage.deleteAll(); }
}

export type { IceServer };
