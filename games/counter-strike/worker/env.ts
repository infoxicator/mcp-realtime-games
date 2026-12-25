import type { Arena } from "./arena";

export interface Env {
  ASSETS: Fetcher;
  ARENAS: DurableObjectNamespace<Arena>;
  ROOM_CREATION: RateLimit;
  CF_TURN_KEY_ID?: string;
  CF_TURN_API_TOKEN?: string;
}

export const arenaOf = (env: Env, room: string) => env.ARENAS.get(env.ARENAS.idFromName(`room:${room}`));

const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const KEY = "abcdefghijkmnpqrstuvwxyz23456789";

export function randomText(length: number, alphabet = KEY): string {
  const limit = 256 - (256 % alphabet.length);
  let text = "";
  while (text.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      if (byte < limit && text.length < length) text += alphabet[byte % alphabet.length];
    }
  }
  return text;
}

export const newRoomCode = () => randomText(4, LETTERS);
export const ROOM_CODE = /^[A-Z]{4}$/;
export const SEAT_CODE = /^([A-Z]{4})-([a-z0-9]{12})$/;
