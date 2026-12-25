/** Messages between the race page and its Durable Object, and the back seat's actions. Used on both sides. */

export type Direction = 'forward' | 'backward';
export type Side = 'left' | 'right';

export type BackseatAction =
  | { tool: 'fire_item'; direction: Direction }
  | { tool: 'drop_defense' }
  | { tool: 'use_boost' }
  | { tool: 'swap_items' }
  | { tool: 'slide_attack'; side: Side }
  /** Lights up the whole controller. It changes nothing in the race. */
  | { tool: 'check_link' };

export type ToolName = BackseatAction['tool'];

export interface Command {
  id: string;
  action: BackseatAction;
  /** How long the page may still apply it. Counted from arrival, because the clocks differ. */
  ttlMs: number;
}

export interface Ack {
  id: string;
  applied: boolean;
  /** What the back seat did, or why it could not. Never what it should do, and never where a rival is. */
  detail: string;
}

export interface IceServer { urls: string | string[]; username?: string; credential?: string }

export type ServerMessage =
  | { type: 'welcome'; race: string }
  | { type: 'refused'; reason: string }
  /** Another page took this race over. */
  | { type: 'replaced' }
  | { type: 'command'; command: Command }
  /** The Durable Object got the ACK. `rttMs` is measured there, from send to ACK. */
  | { type: 'settled'; id: string; rttMs: number }
  | { type: 'offer'; id: string; sdp: string; iceServers?: IceServer[] }
  | { type: 'pong'; at: number };

export type PageMessage =
  | { type: 'join'; key: string }
  | ({ type: 'ack' } & Ack)
  | { type: 'answer'; id: string; sdp?: string; error?: string }
  | { type: 'ping'; at: number };

/** Long enough for a short reconnect, and short enough that an old call cannot surprise the driver. */
export const COMMAND_TTL_MS = 4000;
export const ANSWER_TIMEOUT_MS = 10_000;
export const RACE_TTL_MS = 3 * 60 * 60_000;
export const MESSAGE_LIMIT = 64 * 1024;

export const SOURCE_ID = 'kart-view';

/** No characters that look or sound alike, because people read this code out loud. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRTUVWXY346789';
export const CODE_LENGTH = 6;
export const newRaceCode = () => Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
/** Accepts what a voice model writes down, such as "k7r-2md". */
export function parseRaceCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const code = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === CODE_LENGTH && [...code].every(char => CODE_ALPHABET.includes(char)) ? code : null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export function parsePageMessage(raw: string): PageMessage | null {
  if (raw.length > MESSAGE_LIMIT) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!isRecord(value)) return null;
  const text = (key: string, max = 200) => typeof value[key] === 'string' && (value[key] as string).length <= max ? value[key] as string : null;
  switch (value.type) {
    case 'join': { const key = text('key', 64); return key ? { type: 'join', key } : null; }
    case 'ping': return typeof value.at === 'number' ? { type: 'ping', at: value.at } : null;
    case 'ack': {
      const id = text('id', 64), detail = text('detail', 300);
      return id && detail !== null && typeof value.applied === 'boolean' ? { type: 'ack', id, applied: value.applied, detail } : null;
    }
    case 'answer': {
      const id = text('id', 64);
      if (!id) return null;
      const sdp = text('sdp', MESSAGE_LIMIT), error = text('error', 300);
      return sdp ? { type: 'answer', id, sdp } : error ? { type: 'answer', id, error } : null;
    }
    default: return null;
  }
}

/** Two calls with one ID must ask for the same thing. */
export const actionKey = (action: BackseatAction) =>
  [action.tool, 'direction' in action ? action.direction : 'side' in action ? action.side : ''].join(':');
