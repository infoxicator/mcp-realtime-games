import type { Ship } from "./ship";

export interface Env {
  ASSETS: Fetcher;
  SHIPS: DurableObjectNamespace<Ship>;
  ROOM_CREATION: RateLimit;
  /** Optional. A Cloudflare TURN key, for players whose networks block direct connections. */
  CF_TURN_KEY_ID?: string;
  CF_TURN_API_TOKEN?: string;
}
export const shipOf = (env: Env, room: string) => env.SHIPS.get(env.SHIPS.idFromName(`room:${room}`));

const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const KEY = "abcdefghijkmnpqrstuvwxyz23456789";
export function randomText(length: number, alphabet = KEY) {
  // Bytes above the last full round would make the first characters more likely.
  const limit = 256 - (256 % alphabet.length);
  let text = "";
  while (text.length < length) for (const byte of crypto.getRandomValues(new Uint8Array(length)))
    if (byte < limit && text.length < length) text += alphabet[byte % alphabet.length];
  return text;
}
export const newRoomCode = () => randomText(4, LETTERS);
export const ROOM_CODE = /^[A-Z]{4}$/;
/** ChatGPT's key to its seat: the room, and a secret. */
export const SEAT_CODE = /^([A-Z]{4})-([a-z0-9]{12})$/;
