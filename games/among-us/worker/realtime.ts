import { ProtocolError, ProtocolErrorCode, type ServerExtension } from "@modelcontextprotocol/server";
import { z } from "zod";
import { SEAT_CODE, shipOf, type Env } from "./env";

/**
 * The MCP `realtime` extension, for one source: what CYAN sees. It is an experiment, and its contract is in
 * github.com/infoxicator/mcp-ext-realtime, `proposals/realtime/contract.md`.
 */
export const REALTIME = "io.modelcontextprotocol/realtime";
export const SOURCE_ID = "crewline-cyan-pov";

/**
 * There are no `observations`, and no resource with the state. ChatGPT has to look, like everybody else.
 * `app` carries the short messages that invite it to speak.
 */
const SOURCE = {
  id: SOURCE_ID, title: "CYAN's screen",
  description: "What ChatGPT's own character sees in the game, as live video. Everything it may know is in the picture.",
  profiles: ["webrtc"], media: [{ kind: "video", direction: "server-to-host" }], data: ["app"],
};

const params = z.record(z.string(), z.unknown()).optional();
const invalid = (message: string) => new ProtocolError(ProtocolErrorCode.InvalidParams, message);

export function realtimeExtension(env: Env): ServerExtension {
  return {
    id: REALTIME,
    setup(context) {
      context.setRequestHandler("realtime/list", { params: z.object({}).optional(), result: z.object({ sources: z.array(z.any()) }) },
        async () => ({ sources: [SOURCE] }));
      context.setRequestHandler("realtime/open", {
        params: z.object({ sourceId: z.string(), profile: z.string(), offer: z.string().max(60_000).optional(), params }),
        result: z.object({ connectionId: z.string(), profile: z.literal("webrtc"), answer: z.string() }),
      }, async ({ sourceId, profile, offer, params: given }) => {
        if (sourceId !== SOURCE_ID || profile !== "webrtc" || !offer) throw invalid("Unknown source, or no access to it.");
        const [, room, secret] = SEAT_CODE.exec(String(given?.seat ?? "")) ?? [];
        if (!room) throw invalid("Open the game in the chat first, and connect from there.");
        const result = await shipOf(env, room).callPov(secret, offer);
        if ("error" in result) throw invalid(result.error);
        return { connectionId: `rt_${crypto.randomUUID()}`, profile: "webrtc" as const, answer: result.answer };
      });
      // The host closes its own end too, and the MCP App follows that.
      context.setRequestHandler("realtime/close", { params: z.object({ connectionId: z.string() }), result: z.object({}) }, async () => ({}));
    },
  };
}
