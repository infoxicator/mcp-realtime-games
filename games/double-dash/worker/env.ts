import type { IceServer } from '../shared/protocol';
import type { RaceRoom, SeatBook } from './race-room';

export interface Env {
  ASSETS: Fetcher;
  RACES: DurableObjectNamespace<RaceRoom>;
  SEATS: DurableObjectNamespace<SeatBook>;
  NEW_RACES: RateLimit;
  /** Guards the short race codes against guessing. */
  COMMANDS: RateLimit;
  /** A Cloudflare TURN key, for a driver and a voice host that cannot reach each other directly. Optional. */
  CF_TURN_KEY_ID?: string;
  CF_TURN_API_TOKEN?: string;
}

async function hashed(kind: string, value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${kind}:${value}`));
  return `${kind}:` + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export const address = (headers: Headers) => headers.get('CF-Connecting-IP') ?? 'local';

/** The polyfill and the race run in one browser, so both come from one network. For IPv6 that is a /64. */
export function networkSeat(headers: Headers) {
  const ip = address(headers);
  if (!ip.includes(':') || ip.includes('.')) return hashed('network', ip);
  const [head, tail = ''] = ip.split('::'), left = head.split(':').filter(Boolean), right = tail.split(':').filter(Boolean);
  const groups = ip.includes('::') ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return hashed('network', groups.slice(0, 4).map(group => parseInt(group, 16).toString(16)).join(':'));
}

/** ChatGPT sends an anonymous ID of the chat or the person with each tool call. */
export function chatSeats(meta: Record<string, unknown> | undefined) {
  return Promise.all((['openai/session', 'openai/subject'] as const).flatMap(key => {
    const value = meta?.[key];
    return typeof value === 'string' && value ? [hashed(key, value.slice(0, 500))] : [];
  }));
}

export async function turnServers(env: Env): Promise<IceServer[] | undefined> {
  if (!env.CF_TURN_KEY_ID || !env.CF_TURN_API_TOKEN) return undefined;
  try {
    const response = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate-ice-servers`, {
      method: 'POST', headers: { Authorization: `Bearer ${env.CF_TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 4 * 60 * 60 }), signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { iceServers } = await response.json<{ iceServers: IceServer | IceServer[] }>();
    // Browsers block port 53, and wait for it before they give up.
    return [iceServers].flat().map(server => ({ ...server, urls: [server.urls].flat().filter(url => !/:53(\?|$)/.test(url)) })).filter(({ urls }) => urls.length);
  } catch (error) {
    // A direct connection may still work.
    console.error('TURN credentials failed:', error instanceof Error ? error.message : error);
    return undefined;
  }
}
