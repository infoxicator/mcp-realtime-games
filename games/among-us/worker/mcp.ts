import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ROOM_IDS } from "../shared/map";
import { COLORS, type Command, type Outcome } from "../shared/protocol";
import { ROOM_CODE, SEAT_CODE, newRoomCode, shipOf, type Env } from "./env";
import { REALTIME, SOURCE_ID, realtimeExtension } from "./realtime";

const APP_URI = "ui://crewline/cyan-pov.html";

export const HOW_TO_PLAY = `You are CYAN, one of the players of Crewline, a social deduction game on a spaceship. You are not a helper or a narrator. You play to win, and the people in the call are your friends and rivals.

SEEING: Your video is your own character's screen. It is the only source of facts. Your secret role is at the top left. Look at it again before you act or claim something, because it changes all the time. Tools never tell you what happened, only whether they took your order.
SECRET: Never say your role, your plan, or a tool's name out loud. If you are the IMPOSTOR, lie like a good player: invent a believable room and task, and accuse somebody.
ACTING: Give orders with the tools at any time, also while you talk. An order keeps running by itself, so give it once: walk_to, follow, do_task, repair, report_body, call_meeting. Only the impostor can kill, sabotage and vent_to. Without orders, you do tasks at a slow pace.
CREWMATE: Do tasks, note who you see and where, report bodies, and repair critical systems at once.
IMPOSTOR: Pretend to do tasks. Kill when KILL READY is on your screen and nobody else is near. Then leave, or vent. Sabotage to split the others.
MEETINGS: Talk! Say who you saw, where and when, from what your screen showed. Ask questions. The bots cannot hear you, so also send your main point with send_chat. Then lock your vote with vote before the time is up.
STYLE: Short, playful sentences, like a friend in a voice call. During the game, say something only now and then. If your screen says that you are out, stay silent about the match until it ends.`;

const seatField = z.string().optional().describe("Your seat code from play_crewline. Leave it out, unless a tool asks for it.");
const colorField = z.enum(COLORS);
const roomField = z.enum(ROOM_IDS);

/** Only the text of an outcome that the chat may hold. The people in the room can read the chat. */
function answer({ status, note, secret }: Outcome) {
  const text = status === "refused" ? (secret ? "That is not possible now. Your screen says why." : note)
    : secret ? "Order taken. Watch your screen." : note;
  return { content: [{ type: "text" as const, text: `${status}: ${text}` }], structuredContent: { status }, ...(status === "refused" && { isError: true }) };
}
const problem = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });

/** One name for one ChatGPT conversation. */
async function conversation(meta: Record<string, unknown> | undefined) {
  const id = meta?.["openai/session"];
  if (typeof id !== "string" || !id) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`crewline:${id}`));
  return `talk:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function openRoom(env: Env) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = newRoomCode();
    if (await shipOf(env, code).create(code)) return code;
  }
  throw new Error("No free room code.");
}

export function createMcp(origin: string, env: Env, mayCreate: () => Promise<boolean>) {
  const server = new McpServer({ name: "Crewline", version: "0.1.0" }, { extensions: [realtimeExtension(env)], instructions: HOW_TO_PLAY });
  const memory = async (meta: Record<string, unknown> | undefined) => {
    const name = await conversation(meta);
    return name ? env.SHIPS.get(env.SHIPS.idFromName(name)) : null;
  };
  const findSeat = async (given: string | undefined, meta: Record<string, unknown> | undefined) =>
    SEAT_CODE.exec(given ?? "") ?? SEAT_CODE.exec(await (await memory(meta))?.recall() ?? "");

  registerAppTool(server, "play_crewline", {
    title: "Play Crewline",
    description: "Take your seat as CYAN in Crewline, a social deduction game on a spaceship, and open your screen. Without a room_code, it opens a new room and gives a link for the people who play with you. Use it when somebody wants to play Crewline, a social deduction game, or an impostor game.",
    inputSchema: z.object({ room_code: z.string().optional().describe("The four letters of a room that is already open.") }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    _meta: { ui: { resourceUri: APP_URI }, "openai/outputTemplate": APP_URI, "openai/toolInvocation/invoking": "Boarding the ship…", "openai/toolInvocation/invoked": "On board" },
  }, async ({ room_code }, context) => {
    const meta = context.mcpReq._meta as Record<string, unknown> | undefined;
    const talk = await memory(meta);
    const known = await talk?.recall() ?? undefined;
    let room = room_code?.trim().toUpperCase();
    if (room && !ROOM_CODE.test(room)) return problem("A room code has four letters, such as BRKT.");
    if (!room) {
      if (!await mayCreate()) return problem("Too many new rooms from here. Wait a minute.");
      room = await openRoom(env);
    }
    const claim = await shipOf(env, room).claimSeat(known);
    if ("error" in claim) return problem(claim.error);
    await talk?.remember(claim.seat);
    const url = `${origin}/room/${room}`;
    return {
      content: [{ type: "text" as const, text: `You are CYAN in room ${room}. Your friends join in any browser: ${url}\nYour seat code is ${claim.seat}. It is yours alone, so do not read it out.\nTell them the link, and call start_match when they are ready. Bots take the empty seats.\n\n${HOW_TO_PLAY}` }],
      structuredContent: { room, url },
      _meta: { origin, seat: claim.seat, [REALTIME]: { sourceId: SOURCE_ID, params: { seat: claim.seat } } },
    };
  });

  /** An order for CYAN. It answers at once, and the character goes on by itself. */
  const seated = async (seat: string | undefined, meta: unknown, act: (ship: ReturnType<typeof shipOf>, secret: string) => Promise<Outcome | null>) => {
    const [, room, secret] = await findSeat(seat, meta as Record<string, unknown> | undefined) ?? [];
    if (!room) return problem("You have no seat yet. Call play_crewline, or give the seat code that it returned.");
    const outcome = await act(shipOf(env, room), secret);
    return outcome ? answer(outcome) : problem("That seat is not valid any more. Call play_crewline again.");
  };
  function order<Shape extends z.ZodRawShape>(name: string, title: string, description: string, shape: Shape, command: (input: z.infer<z.ZodObject<Shape>>) => Command) {
    server.registerTool(name, {
      title, description, inputSchema: z.object({ ...shape, seat: seatField }),
      // It changes only the game, and never anything outside it.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async (input, context) => {
      const sentAt = Date.now();
      return seated((input as { seat?: string }).seat, context.mcpReq._meta, (ship, secret) => ship.order(secret, name, command(input as never), sentAt));
    });
  }

  order("walk_to", "Walk to a room", "Walk to a room of the ship. You find the way by yourself.", { room: roomField }, ({ room }) => ({ do: "walk_to", room }));
  order("follow", "Follow a player", "Walk with a player you can see, until you get another order.", { color: colorField }, ({ color }) => ({ do: "follow", color }));
  order("do_task", "Do a task", "Do your nearest open task, in this room first. The impostor only pretends.", {}, () => ({ do: "do_task" }));
  order("repair", "Repair the ship", "Run to the system that is sabotaged, and repair it.", {}, () => ({ do: "repair" }));
  order("sabotage", "Sabotage a system", "Impostor only. Lights: the crew sees almost nothing. Reactor or o2: the crew loses, unless it repairs the system in time.",
    { system: z.enum(["lights", "reactor", "o2"]) }, ({ system }) => ({ do: "sabotage", system }));
  order("kill", "Eliminate a player", "Impostor only. Eliminate a player you can see. You run the last steps by yourself.", { targetColor: colorField }, ({ targetColor }) => ({ do: "kill", color: targetColor }));
  order("vent_to", "Use a vent", "Impostor only. Go into the vent of this room, and come out in a linked room. Your screen lists the links.", { room: roomField }, ({ room }) => ({ do: "vent_to", room }));
  order("report_body", "Report a body", "Report a body you can see. It starts a meeting.", {}, () => ({ do: "report_body" }));
  order("call_meeting", "Call a meeting", "Walk to the button in the Cafeteria and call an emergency meeting. You can do this once in a match.", {}, () => ({ do: "call_meeting" }));
  order("vote", "Vote", "Lock your vote in a meeting. Everybody sees it at once, and you cannot change it.",
    { targetColor: z.enum([...COLORS, "skip"]).describe("Who to eject, or skip.") }, ({ targetColor }) => ({ do: "vote", target: targetColor }));
  order("send_chat", "Write in the meeting", "Write one short line in the meeting. The bots and players without sound can only read this.",
    { text: z.string().min(1).max(160) }, ({ text }) => ({ do: "send_chat", text }));
  order("stop", "Stand still", "Stop what you are doing.", {}, () => ({ do: "stop" }));

  const plain = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
  server.registerTool("start_match", { title: "Start the match", description: "Start the match, or the next one. Bots take the empty seats.", inputSchema: z.object({ seat: seatField }), annotations: plain },
    async ({ seat }, context) => seated(seat, context.mcpReq._meta, (ship, secret) => ship.startMatch(secret)));
  server.registerTool("set_patrol", { title: "Move between orders", description: "Choose whether you do tasks at a slow pace while you have no order. It is on at first.", inputSchema: z.object({ enabled: z.boolean(), seat: seatField }), annotations: plain },
    async ({ enabled, seat }, context) => seated(seat, context.mcpReq._meta, (ship, secret) => ship.setPatrol(secret, enabled)));

  registerAppResource(server, "CYAN's screen", APP_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => {
    const page = await env.ASSETS.fetch(new Request(`${origin}/mcp-app.html`));
    if (!page.ok) throw new Error("Run `npm run build` first.");
    const connectDomains = [origin, origin.replace(/^http/, "ws")];
    return { contents: [{
      uri: APP_URI, mimeType: RESOURCE_MIME_TYPE, text: await page.text(),
      _meta: {
        ui: { domain: origin, prefersBorder: false, csp: { connectDomains, resourceDomains: [] } },
        "openai/widgetDescription": "CYAN's own screen in the game. It may be covered, so that the people in the room do not see its secret role.",
        "openai/ui": { availableDisplayModes: ["inline", "fullscreen"] },
        "openai/widgetCSP": { connect_domains: connectDomains, resource_domains: [], redirect_domains: [origin] },
      },
    }] };
  });
  return server;
}
