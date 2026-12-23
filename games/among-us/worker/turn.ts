import type { IceServer } from "../shared/protocol";
import type { Env } from "./env";

/** Short-lived credentials for Cloudflare's relays. Without a key, players connect directly. */
export async function turnServers(env: Env): Promise<IceServer[] | undefined> {
  if (!env.CF_TURN_KEY_ID || !env.CF_TURN_API_TOKEN) return undefined;
  try {
    const response = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate-ice-servers`, {
      method: "POST", headers: { Authorization: `Bearer ${env.CF_TURN_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 3 * 60 * 60 }), signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { iceServers } = await response.json<{ iceServers: IceServer | IceServer[] }>();
    // Browsers block port 53, and wait for it before they give up.
    return [iceServers].flat().map((server) => ({ ...server, urls: [server.urls].flat().filter((url) => !/:53(\?|$)/.test(url)) }))
      .filter(({ urls }) => urls.length);
  } catch (error) {
    // A direct connection may still work.
    console.error("TURN credentials failed:", error instanceof Error ? error.message : error);
    return undefined;
  }
}
