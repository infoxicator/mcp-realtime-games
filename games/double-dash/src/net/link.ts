import type { Ack, Command, IceServer, ServerMessage } from '../../shared/protocol';

export interface Seat { origin: string; race: string; key: string }
export type LinkState = 'offline' | 'connecting' | 'online';
interface Handlers {
  /** Does the command at once, and tells what happened. It is called at most once for each ID. */
  onCommand: (command: Command) => Omit<Ack, 'id'>;
  onSettled: (id: string, rttMs: number) => void;
  onOffer: (offer: { id: string; sdp: string; iceServers?: IceServer[] }) => Promise<string>;
  onState: (state: LinkState, note?: string) => void;
}
const PING_MS = 8000;
const SILENCE_MS = 20_000;
const REMEMBERED = 300;
const LATE: Omit<Ack, 'id'> = { applied: false, detail: 'It arrived too late, so nothing happened.' };

/** The race page's WebSocket to its Durable Object. It reconnects by itself, and never does one command twice. */
export class RaceLink {
  private socket: WebSocket | null = null;
  private readonly done = new Map<string, Omit<Ack, 'id'>>();
  private tries = 0;
  private closed = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private heard = 0;
  private readonly heartbeat: ReturnType<typeof setInterval>;

  constructor(private readonly seat: Seat, private readonly handlers: Handlers, private readonly Socket: typeof WebSocket = WebSocket) {
    this.heartbeat = setInterval(() => this.ping(), PING_MS);
    this.connect();
  }

  private connect() {
    if (this.closed) return;
    this.handlers.onState('connecting');
    const socket = this.socket = new this.Socket(`${this.seat.origin.replace(/^http/, 'ws')}/api/races/${this.seat.race}/ws`);
    this.heard = Date.now();
    socket.onopen = () => socket.send(JSON.stringify({ type: 'join', key: this.seat.key }));
    socket.onmessage = ({ data }) => { this.heard = Date.now(); if (socket === this.socket) this.receive(JSON.parse(String(data)) as ServerMessage); };
    socket.onclose = ({ code }) => {
      if (socket !== this.socket || this.closed) return;
      // Another window took over, the key is wrong, or the race is over. Trying again would not help.
      if (code === 4002 || code === 4003 || code === 4004) return this.stop(code === 4002 ? 'This race continues in another window.' : 'This race has expired. Reload for a new one.');
      this.handlers.onState('connecting');
      this.retry = setTimeout(() => this.connect(), Math.min(8000, 300 * 2 ** this.tries++));
    };
  }

  private receive(message: ServerMessage) {
    switch (message.type) {
      case 'welcome': this.tries = 0; this.handlers.onState('online'); break;
      case 'command': this.obey(message.command); break;
      case 'settled': this.handlers.onSettled(message.id, message.rttMs); break;
      case 'offer':
        this.handlers.onOffer(message).then(
          sdp => this.send({ type: 'answer', id: message.id, sdp }),
          error => this.send({ type: 'answer', id: message.id, error: String(error instanceof Error ? error.message : error).slice(0, 200) }),
        );
        break;
    }
  }

  private obey({ id, ttlMs, ...command }: Command) {
    let result = this.done.get(id);
    if (!result) {
      result = ttlMs > 0 ? this.handlers.onCommand({ id, ttlMs, ...command }) : LATE;
      this.done.set(id, result);
      if (this.done.size > REMEMBERED) this.done.delete(this.done.keys().next().value!);
    }
    // A repeated command gets its first answer again, because that ACK may have been lost.
    this.send({ type: 'ack', id, ...result });
  }

  private send(message: object) { if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(message)); }
  private ping() {
    if (this.socket?.readyState !== 1) return;
    // A connection can die without a word, for example when a laptop sleeps.
    if (Date.now() - this.heard > SILENCE_MS) this.socket.close(4000);
    else this.send({ type: 'ping', at: Date.now() });
  }

  private stop(note?: string) {
    this.closed = true;
    clearTimeout(this.retry); clearInterval(this.heartbeat);
    this.handlers.onState('offline', note);
  }
  close() { if (!this.closed) { this.stop(); this.socket?.close(1000); } }
}
