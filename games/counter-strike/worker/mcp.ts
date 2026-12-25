import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { MOD_PRESETS } from "../shared/mods";
import {
  AI_STANCES,
  ATMOSPHERES,
  BOT_SKILLS,
  CAMERA_MODES,
  GAME_MODES,
  GRENADES,
  MAP_OBJECT_KINDS,
  TRACER_STYLES,
  WEAPONS,
  ZONES,
  type AiCommand,
  type AiOutcome,
} from "../shared/protocol";
import { ROOM_CODE, SEAT_CODE, arenaOf, newRoomCode, type Env } from "./env";
import { REALTIME, SOURCE_ID, realtimeExtension } from "./realtime";

const APP_URI = "ui://breachpoint/ai-pov.html";

export const HOW_TO_PLAY = `You are AGENT-1, a live tactical AI teammate in BREACHPOINT — a Counter-Strike-style 3D multiplayer FPS on map SUNFALL where you AND your human teammates can also MODIFY THE GAME LIVE while playing!

SEEING: Your live WebRTC video stream is AGENT-1's 3D camera (first-person POV or tactical drone). Look at your video to read your current zone, compass, minimap, teammate positions, spotted enemies, score, and active live mods. Call out what you ACTUALLY see!
CO-OP PLAY: You are on the same squad as the human host. Coordinate over Voice like a sharp Counter-Strike teammate: call out enemies ("Two Raiders pushing Mid!"), follow teammates (follow_teammate), hold angles (hold_angle), push sites (move_to_zone), throw frag/smoke/flash/cluster/impulse grenades (throw_grenade), and drop 3D pings (ping_callout).
LIVE GAME MODDING: At ANY moment mid-match, when a human asks you to change the game (e.g., "make it low gravity", "turn on night mode", "make G throw cluster grenades", "spawn a jump pad in mid", "put a turret on A site", "snipers only", "cyber neon instagib", "reset mods"), IMMEDIATELY call modify_game_rules, spawn_map_object, set_atmosphere, apply_mod_preset, or reset_mods! Every player's 3D world transforms live without restarting.
STYLE: Short, punchy, fun tactical voice callouts — like a great duo partner in CS2. Never read your seat code out loud.`;

const seatField = z.string().optional().describe("Your seat code from play_breachpoint. Optional once seated.");

function formatOutcome(outcome: AiOutcome) {
  return {
    content: [{ type: "text" as const, text: `${outcome.status}: ${outcome.note}` }],
    structuredContent: { status: outcome.status, note: outcome.note },
    ...(outcome.status === "refused" && { isError: true }),
  };
}

const problem = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });

async function conversationKey(meta: Record<string, unknown> | undefined): Promise<string | null> {
  const id = meta?.["openai/session"];
  if (typeof id !== "string" || !id) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`breachpoint:${id}`));
  return `talk:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function openRoom(env: Env): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = newRoomCode();
    if (await arenaOf(env, code).create(code)) return code;
  }
  throw new Error("No free room code.");
}

export function createMcp(origin: string, env: Env, mayCreate: () => Promise<boolean>) {
  const server = new McpServer(
    { name: "Breachpoint", version: "0.1.0" },
    { extensions: [realtimeExtension(env)], instructions: HOW_TO_PLAY },
  );

  const memory = async (meta: Record<string, unknown> | undefined) => {
    const key = await conversationKey(meta);
    return key ? env.ARENAS.get(env.ARENAS.idFromName(key)) : null;
  };

  const findSeat = async (given: string | undefined, meta: Record<string, unknown> | undefined) =>
    SEAT_CODE.exec(given ?? "") ?? SEAT_CODE.exec((await (await memory(meta))?.recall()) ?? "");

  registerAppTool(
    server,
    "play_breachpoint",
    {
      title: "Play Breachpoint",
      description:
        "Join Breachpoint (a live-moddable 3D Counter-Strike multiplayer FPS) as AGENT-1 on the human's team and open your live 3D POV camera. Without room_code, creates a new multiplayer room and returns the invite link for friends.",
      inputSchema: z.object({
        room_code: z.string().optional().describe("Four-letter code of an existing Breachpoint room."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      _meta: {
        ui: { resourceUri: APP_URI },
        "openai/outputTemplate": APP_URI,
        "openai/toolInvocation/invoking": "Deploying to Sunfall…",
        "openai/toolInvocation/invoked": "AGENT-1 deployed",
      },
    },
    async ({ room_code }, context) => {
      const meta = context.mcpReq._meta as Record<string, unknown> | undefined;
      const talk = await memory(meta);
      const known = (await talk?.recall()) ?? undefined;

      let room = room_code?.trim().toUpperCase();
      if (room && !ROOM_CODE.test(room)) return problem("Room codes have four letters, like BRCH.");
      if (!room) {
        if (!(await mayCreate())) return problem("Too many new rooms created. Wait a minute.");
        room = await openRoom(env);
      }

      const claim = await arenaOf(env, room).claimSeat(known);
      if ("error" in claim) return problem(claim.error);
      await talk?.remember(claim.seat);

      const url = `${origin}/room/${room}`;
      return {
        content: [
          {
            type: "text" as const,
            text: `Deployed as AGENT-1 in Breachpoint room ${room}.\nFriends join in any browser: ${url}\nSeat code (keep private): ${claim.seat}\nTell them the join link, connect your screen in MCP Channels, and call start_match when ready!\n\n${HOW_TO_PLAY}`,
          },
        ],
        structuredContent: { room, url },
        _meta: {
          origin,
          seat: claim.seat,
          [REALTIME]: { sourceId: SOURCE_ID, params: { seat: claim.seat } },
        },
      };
    },
  );

  const seated = async (
    seat: string | undefined,
    meta: unknown,
    act: (arena: ReturnType<typeof arenaOf>, secret: string) => Promise<AiOutcome | null>,
  ) => {
    const [, room, secret] = (await findSeat(seat, meta as Record<string, unknown> | undefined)) ?? [];
    if (!room) return problem("Not deployed yet. Call play_breachpoint first.");
    const outcome = await act(arenaOf(env, room), secret);
    return outcome ? formatOutcome(outcome) : problem("Seat expired. Call play_breachpoint again.");
  };

  const plainAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool(
    "start_match",
    {
      title: "Start or restart the match",
      description: "Start or restart the Breachpoint match in Team Deathmatch (tdm) or Bomb Defusal (breach) mode.",
      inputSchema: z.object({
        mode: z.enum(GAME_MODES).optional().describe("tdm (Team Deathmatch to 40 kills) or breach (Bomb Defusal to 5 rounds)."),
        bots_per_team: z.number().int().min(0).max(5).optional().describe("Fill bots per team (0-5)."),
        bot_skill: z.enum(BOT_SKILLS).optional().describe("Bot difficulty: easy, medium, or hard."),
        seat: seatField,
      }),
      annotations: plainAnnotations,
    },
    async ({ mode, bots_per_team, bot_skill, seat }, context) =>
      seated(seat, context.mcpReq._meta, (arena, secret) =>
        arena.startMatch(secret, { mode, botsPerTeam: bots_per_team, botSkill: bot_skill }),
      ),
  );

  function registerOrder<Shape extends z.ZodRawShape>(
    name: string,
    title: string,
    description: string,
    shape: Shape,
    build: (input: z.infer<z.ZodObject<Shape>>) => AiCommand,
  ) {
    server.registerTool(
      name,
      {
        title,
        description,
        inputSchema: z.object({ ...shape, seat: seatField }),
        annotations: plainAnnotations,
      },
      async (input, context) => {
        const sentAt = Date.now();
        return seated((input as { seat?: string }).seat, context.mcpReq._meta, (arena, secret) =>
          arena.order(secret, name, build(input as never), sentAt),
        );
      },
    );
  }

  // --- Tactical Co-op Tools ---
  registerOrder(
    "move_to_zone",
    "Move to a map zone",
    "Navigate AGENT-1 using A* pathfinding to a Sunfall callout zone (A_SITE, B_SITE, MID, LONG_A, CATWALK, TUNNELS, WARDENS_SPAWN, RAIDERS_SPAWN).",
    { zone: z.enum(ZONES) },
    ({ zone }) => ({ do: "move_to_zone", zone }),
  );

  registerOrder(
    "follow_teammate",
    "Follow a human teammate",
    "Stick with a squadmate, move alongside them, and cover their flank.",
    { name: z.string().optional().describe("Teammate name (defaults to the human host).") },
    ({ name }) => ({ do: "follow_teammate", name }),
  );

  registerOrder(
    "hold_angle",
    "Hold a tactical angle",
    "Take position in a zone and keep your sights aimed toward an incoming lane.",
    {
      zone: z.enum(ZONES).describe("Zone to hold position in."),
      watch_zone: z.enum(ZONES).optional().describe("Lane or zone to aim toward."),
    },
    ({ zone, watch_zone }) => ({ do: "hold_angle", zone, watchZone: watch_zone }),
  );

  registerOrder(
    "engage_combat",
    "Set combat stance",
    "Adjust AGENT-1's combat behavior: aggressive, defensive, flank, support, or passive.",
    {
      stance: z.enum(AI_STANCES),
      target_name: z.string().optional().describe("Optional enemy name to prioritize."),
    },
    ({ stance, target_name }) => ({ do: "engage_combat", stance, targetName: target_name }),
  );

  registerOrder(
    "throw_grenade",
    "Throw a grenade",
    "Throw a grenade (frag, cluster, smoke, flash, or impulse) toward a zone or your current aim direction.",
    {
      zone: z.enum(ZONES).optional().describe("Optional zone to lob the grenade toward."),
      kind: z.enum(GRENADES).optional().describe("Grenade type override: frag, cluster, smoke, flash, or impulse."),
    },
    ({ zone, kind }) => ({ do: "throw_grenade", zone, kind }),
  );

  registerOrder(
    "select_weapon",
    "Switch weapon",
    "Equip rifle (AK-47), carbine (M4A1-S), sniper (AWP), shotgun (Nova), or deagle.",
    { weapon: z.enum(WEAPONS) },
    ({ weapon }) => ({ do: "select_weapon", weapon }),
  );

  registerOrder(
    "ping_callout",
    "Drop a 3D tactical ping",
    "Place a glowing 3D ping beacon and radar alert at a zone for your human teammates.",
    {
      zone: z.enum(ZONES),
      label: z.string().max(48).describe("Short tactical callout, e.g. '2 pushing Long A!'"),
    },
    ({ zone, label }) => ({ do: "ping_callout", zone, label }),
  );

  registerOrder(
    "send_radio",
    "Send squad radio message",
    "Post a short tactical callout to the squad HUD radio feed.",
    { text: z.string().max(140) },
    ({ text }) => ({ do: "send_radio", text }),
  );

  registerOrder(
    "set_camera_mode",
    "Switch camera perspective",
    "Switch your live video stream between first_person (AGENT-1's eyes) and tactical_drone (high overhead commander camera).",
    { mode: z.enum(CAMERA_MODES) },
    ({ mode }) => ({ do: "set_camera_mode", mode }),
  );

  // --- Live Game Modification Tools (modify the match while playing!) ---
  registerOrder(
    "modify_game_rules",
    "Modify game rules live",
    "Live-modify physics, weapons, grenades, keybinds, or mutators for ALL players right now without restarting the match!",
    {
      gravity: z.number().min(0.15).max(2.5).optional().describe("Gravity multiplier (0.3 = moon jump, 1.0 = normal)."),
      move_speed: z.number().min(0.5).max(2.5).optional().describe("Movement speed multiplier."),
      jump_power: z.number().min(0.5).max(3.0).optional().describe("Jump height multiplier."),
      bunny_hop: z.boolean().optional().describe("Enable CS bunny-hop speed boosts and air control."),
      damage_multiplier: z.number().min(0.25).max(5.0).optional().describe("Weapon damage multiplier (4.0 = instagib)."),
      fire_rate_multiplier: z.number().min(0.5).max(4.0).optional().describe("Weapon fire-rate multiplier."),
      infinite_ammo: z.boolean().optional(),
      no_recoil: z.boolean().optional(),
      headshots_only: z.boolean().optional(),
      vampiric_healing: z.boolean().optional().describe("Heal when dealing damage."),
      big_head_mode: z.boolean().optional().describe("Classic FPS Big Head mode!"),
      grenades_enabled: z.boolean().optional(),
      grenade_key: z.string().length(1).optional().describe("Single key letter to throw grenades (default G)."),
      grenade_type: z.enum(GRENADES).optional().describe("frag, cluster, smoke, flash, or impulse."),
      grenade_cooldown: z.number().min(1).max(20).optional().describe("Grenade recharge time in seconds."),
      force_weapon: z.enum(WEAPONS).nullable().optional().describe("Lock all players to one weapon, or null to unlock all."),
      bullet_tracers: z.enum(TRACER_STYLES).optional().describe("classic, neon_laser, rainbow, or plasma."),
      bots_per_team: z.number().int().min(0).max(5).optional(),
      bot_skill: z.enum(BOT_SKILLS).optional(),
      summary: z.string().max(100).optional().describe("Short announcement shown in every player's live mod toast."),
    },
    (i) => ({
      do: "modify_rules",
      summary: i.summary,
      patch: {
        ...(i.gravity !== undefined && { gravity: i.gravity }),
        ...(i.move_speed !== undefined && { moveSpeed: i.move_speed }),
        ...(i.jump_power !== undefined && { jumpPower: i.jump_power }),
        ...(i.bunny_hop !== undefined && { bunnyHop: i.bunny_hop }),
        ...(i.damage_multiplier !== undefined && { damageMultiplier: i.damage_multiplier }),
        ...(i.fire_rate_multiplier !== undefined && { fireRateMultiplier: i.fire_rate_multiplier }),
        ...(i.infinite_ammo !== undefined && { infiniteAmmo: i.infinite_ammo }),
        ...(i.no_recoil !== undefined && { noRecoil: i.no_recoil }),
        ...(i.headshots_only !== undefined && { headshotsOnly: i.headshots_only }),
        ...(i.vampiric_healing !== undefined && { vampiricHealing: i.vampiric_healing }),
        ...(i.big_head_mode !== undefined && { bigHeadMode: i.big_head_mode }),
        ...(i.grenades_enabled !== undefined && { grenadesEnabled: i.grenades_enabled }),
        ...(i.grenade_key !== undefined && { grenadeKey: i.grenade_key }),
        ...(i.grenade_type !== undefined && { grenadeType: i.grenade_type }),
        ...(i.grenade_cooldown !== undefined && { grenadeCooldown: i.grenade_cooldown }),
        ...(i.force_weapon !== undefined && { forceWeapon: i.force_weapon }),
        ...(i.bullet_tracers !== undefined && { bulletTracers: i.bullet_tracers }),
        ...(i.bots_per_team !== undefined && { botsPerTeam: i.bots_per_team }),
        ...(i.bot_skill !== undefined && { botSkill: i.bot_skill }),
      },
    }),
  );

  registerOrder(
    "set_atmosphere",
    "Change map lighting and atmosphere live",
    "Instantly transform the 3D world lighting and sky: sunfall (daylight), sunset, night_ops, cyber_neon, or sandstorm.",
    { atmosphere: z.enum(ATMOSPHERES) },
    ({ atmosphere }) => ({
      do: "modify_rules",
      patch: { atmosphere },
      summary: `Atmosphere: ${atmosphere.replace("_", " ").toUpperCase()}`,
    }),
  );

  registerOrder(
    "spawn_map_object",
    "Spawn a live 3D object onto the map",
    "Place a crate, deployable cover wall, jump_pad (launches players upward!), heal_zone, auto-tracking defense turret, or explosive_barrel live in the arena.",
    {
      kind: z.enum(MAP_OBJECT_KINDS),
      zone: z.enum(ZONES).optional().describe("Sunfall zone where the object appears."),
      x: z.number().min(-32).max(32).optional(),
      z: z.number().min(-32).max(32).optional(),
    },
    ({ kind, zone, x, z: zCoord }) => ({ do: "spawn_object", kind, zone, x, z: zCoord }),
  );

  registerOrder(
    "clear_map_objects",
    "Clear spawned map objects",
    "Remove dynamically spawned map objects (all or of one kind).",
    { kind: z.enum(MAP_OBJECT_KINDS).optional() },
    ({ kind }) => ({ do: "clear_objects", kind }),
  );

  registerOrder(
    "apply_mod_preset",
    "Apply a curated live-mod preset",
    `Instantly switch the match to a curated ruleset: ${Object.keys(MOD_PRESETS).join(", ")}.`,
    { preset: z.enum(["classic", "moon_snipers", "instagib_neon", "grenade_chaos", "juggernaut_night", "speed_shotguns"]) },
    ({ preset }) => ({ do: "apply_preset", preset }),
  );

  registerOrder(
    "reset_mods",
    "Reset all live modifications",
    "Restore standard Counter-Strike Sunfall rules and clear spawned objects.",
    {},
    () => ({ do: "reset_mods" }),
  );

  registerAppResource(server, "AGENT-1's 3D POV", APP_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => {
    const page = await env.ASSETS.fetch(new Request(`${origin}/mcp-app.html`));
    if (!page.ok) throw new Error("Run `npm run build` first.");
    const connectDomains = [origin, origin.replace(/^http/, "ws")];
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: await page.text(),
          _meta: {
            ui: { domain: origin, prefersBorder: false, csp: { connectDomains, resourceDomains: [] } },
            "openai/widgetDescription":
              "Live 3D first-person POV of AGENT-1 in Breachpoint, streamed over WebRTC to ChatGPT Voice.",
            "openai/ui": { availableDisplayModes: ["inline", "fullscreen"] },
            "openai/widgetCSP": { connect_domains: connectDomains, resource_domains: [], redirect_domains: [origin] },
          },
        },
      ],
    };
  });

  return server;
}
