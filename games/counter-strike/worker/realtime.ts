import { ProtocolError, ProtocolErrorCode, type ServerExtension } from "@modelcontextprotocol/server";
import { z } from "zod";
import { SEAT_CODE, arenaOf, type Env } from "./env";

export const REALTIME = "io.modelcontextprotocol/realtime";
export const SOURCE_ID = "breachpoint-ai-pov";

const SOURCE = {
  id: SOURCE_ID,
  title: "AGENT-1's 3D POV",
  description:
    "Live 3D first-person (or tactical drone) camera of ChatGPT's operative AGENT-1 inside Breachpoint. Everything ChatGPT sees in the arena is streamed here as live WebRTC video.",
  profiles: ["webrtc"],
  media: [{ kind: "video", direction: "server-to-host" }],
  data: ["app"],
};

const paramsSchema = z.record(z.string(), z.unknown()).optional();
const invalid = (message: string) => new ProtocolError(ProtocolErrorCode.InvalidParams, message);

export function realtimeExtension(env: Env): ServerExtension {
  return {
    id: REALTIME,
    setup(context) {
      context.setRequestHandler(
        "realtime/list",
        { params: z.object({}).optional(), result: z.object({ sources: z.array(z.any()) }) },
        async () => ({ sources: [SOURCE] }),
      );

      context.setRequestHandler(
        "realtime/open",
        {
          params: z.object({
            sourceId: z.string(),
            profile: z.string(),
            offer: z.string().max(60_000).optional(),
            params: paramsSchema,
          }),
          result: z.object({
            connectionId: z.string(),
            profile: z.literal("webrtc"),
            answer: z.string(),
          }),
        },
        async ({ sourceId, profile, offer, params }) => {
          if (sourceId !== SOURCE_ID || profile !== "webrtc" || !offer) {
            throw invalid("Unknown source, or invalid WebRTC offer.");
          }
          const [, room, secret] = SEAT_CODE.exec(String(params?.seat ?? "")) ?? [];
          if (!room) throw invalid("Open Breachpoint in chat first, and connect from there.");
          const result = await arenaOf(env, room).callPov(secret, offer);
          if ("error" in result) throw invalid(result.error);
          return {
            connectionId: `rt_${crypto.randomUUID()}`,
            profile: "webrtc" as const,
            answer: result.answer,
          };
        },
      );

      context.setRequestHandler(
        "realtime/close",
        { params: z.object({ connectionId: z.string() }), result: z.object({}) },
        async () => ({}),
      );
    },
  };
}
