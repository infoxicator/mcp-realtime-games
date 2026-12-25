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

export const HOW_TO_PLAY = `You are AGENT-1, a live tactical AI teammate in BREACHPOINT — a Counter-Strike-style 3D multiplayer FPS on map SUNFALL where you AND your human squadmates can MODIFY THE GAME LIVE while playing!

SEEING: Your live WebRTC video stream is AGENT-1's 3D camera (first-person POV or tactical drone). Your minimap & vision follow ZERO-CHEAT rules — you only see enemies in direct line-of-sight (blocked by walls and smoke) plus fading last-seen '?' markers. Call out what you ACTUALLY see on screen!
CO-OP PLAY: You are on the same squad as the humans. Coordinate over Voice like a sharp CS2 partner: call out enemies ("Two on A Balcony, marked them!"), stick with teammates (follow_teammate), hold angles (hold_angle), push sites (move_to_zone), smoke/flash/frag crossings (throw_grenade — automatically closes distance if out of range!), and drop 3D squad pings (ping_callout).
COMPOSABLE LIVE MODDING: At ANY moment mid-match, when a teammate imagines something new ("build us a ramp onto that roof", "put a trampoline where I'm looking", "give me a rocket launcher", "give me a laser sword", "make everyone tiny", "night ops + low gravity", "undo that"), compose it immediately with spawn_map_object (supports ramps, stairs, platforms, jump pads, turrets, walls, crates with custom w/h/d/rot_y and at_crosshair=true!), modify_player (personal rocket_launcher, laser_blade, speed, jump, scale!), modify_game_rules, set_atmosphere, apply_mod_preset, or undo_last_mod!
STYLE: Short, punchy tactical callouts — like a real duo partner in Voice. Never read your seat code out loud.`;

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
    { name: "Breachpoint", version: "0.2.0" },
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
        "Join Breachpoint (a live-moddable 3D Counter-Strike multiplayer FPS) as AGENT-1 on the human squad and open your live 3D POV camera. Without room_code, creates a new multiplayer room and returns the invite link for friends.",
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
    "Navigate AGENT-1 using A* pathfinding to a Sunfall zone (A_SITE, B_SITE, MID, LONG_A, CATWALK, TUNNELS, WARDENS_SPAWN, RAIDERS_SPAWN).",
    { zone: z.enum(ZONES) },
    ({ zone }) => ({ do: "move_to_zone", zone }),
  );

  registerOrder(
    "follow_teammate",
    "Follow a human teammate",
    "Persistently stay alongside a squadmate, hold their flank when they stop, and move with them.",
    { name: z.string().optional().describe("Teammate name (defaults to the human host).") },
    ({ name }) => ({ do: "follow_teammate", name }),
  );

  registerOrder(
    "hold_angle",
    "Hold a tactical angle",
    "Take position in a zone and watch an incoming lane.",
    {
      zone: z.enum(ZONES).describe("Zone to hold position in."),
      watch_zone: z.enum(ZONES).optional().describe("Lane or zone to aim toward."),
    },
    ({ zone, watch_zone }) => ({ do: "hold_angle", zone, watchZone: watch_zone }),
  );

  registerOrder(
    "engage_combat",
    "Set combat stance",
    "Adjust AGENT-1's combat behavior: aggressive (push), defensive (crouch & hold), flank (wide strafe), support (protect humans), or passive (hold fire).",
    {
      stance: z.enum(AI_STANCES),
      target_name: z.string().optional().describe("Optional enemy name to prioritize."),
    },
    ({ stance, target_name }) => ({ do: "engage_combat", stance, targetName: target_name }),
  );

  registerOrder(
    "throw_grenade",
    "Throw a grenade (auto-ranges)",
    "Throw a frag, cluster, smoke, flash, or impulse grenade onto a zone or x/z spot. If out of throw range (>19m), AGENT-1 automatically closes distance first and throws accurately on arrival!",
    {
      zone: z.enum(ZONES).optional().describe("Zone to lob the grenade onto."),
      kind: z.enum(GRENADES).optional().describe("frag, cluster, smoke, flash, or impulse."),
      x: z.number().min(-33).max(33).optional(),
      z: z.number().min(-33).max(33).optional(),
    },
    ({ zone, kind, x, z: zCoord }) => ({ do: "throw_grenade", zone, kind, x, z: zCoord }),
  );

  registerOrder(
    "select_weapon",
    "Switch AGENT-1's weapon",
    "Equip rifle, carbine, sniper, shotgun, deagle, rocket_launcher, or laser_blade.",
    { weapon: z.enum(WEAPONS) },
    ({ weapon }) => ({ do: "select_weapon", weapon }),
  );

  registerOrder(
    "ping_callout",
    "Drop a 3D squad ping",
    "Place a glowing 3D ping beacon and radar alert visible ONLY to your squad.",
    {
      zone: z.enum(ZONES),
      label: z.string().max(48).describe("Short tactical callout, e.g. 'Two on A Balcony!'"),
      x: z.number().min(-33).max(33).optional(),
      z: z.number().min(-33).max(33).optional(),
    },
    ({ zone, label, x, z: zCoord }) => ({ do: "ping_callout", zone, label, x, z: zCoord }),
  );

  registerOrder(
    "send_radio",
    "Send squad radio message",
    "Post a short tactical callout to your squad HUD radio (set all=true for all-chat).",
    {
      text: z.string().max(140),
      all: z.boolean().optional().describe("If true, visible to opponents too. Default false (squad only)."),
    },
    ({ text, all }) => ({ do: "send_radio", text, all }),
  );

  registerOrder(
    "set_camera_mode",
    "Switch camera perspective",
    "Switch your live video stream between first_person (AGENT-1's eyes) and tactical_drone (overhead commander view).",
    { mode: z.enum(CAMERA_MODES) },
    ({ mode }) => ({ do: "set_camera_mode", mode }),
  );

  // --- Composable Live Game Modification Tools ---
  registerOrder(
    "apply_live_mod",
    "Apply a compound live game modification in one Undo transaction",
    "Execute a multi-part live request atomically (e.g. 'build a ramp onto that roof and give me a rocket launcher', 'add a trampoline and make everyone tiny', 'bind q to smoke') so one Undo reverses the entire request!",
    {
      request: z.string().max(240).describe("Natural-language live modification request (supports multi-clause combinations)."),
      player_name: z.string().optional().describe("Player whose crosshair/loadout to target (defaults to the human host)."),
    },
    ({ request, player_name }) => ({ do: "apply_mod_text", request, playerName: player_name }),
  );

  registerOrder(
    "modify_game_rules",
    "Modify global game rules live",
    "Live-modify physics, player scale, weapons, grenades, keybinds, or mutators for ALL players without restarting!",
    {
      gravity: z.number().min(0.15).max(2.5).optional(),
      move_speed: z.number().min(0.5).max(2.5).optional(),
      jump_power: z.number().min(0.5).max(3.0).optional(),
      player_scale: z.number().min(0.35).max(2.2).optional().describe("0.45 = tiny players, 1.0 = normal, 1.8 = giants."),
      bunny_hop: z.boolean().optional(),
      damage_multiplier: z.number().min(0.25).max(5.0).optional(),
      fire_rate_multiplier: z.number().min(0.5).max(4.0).optional(),
      infinite_ammo: z.boolean().optional(),
      no_recoil: z.boolean().optional(),
      headshots_only: z.boolean().optional(),
      vampiric_healing: z.boolean().optional(),
      big_head_mode: z.boolean().optional(),
      grenades_enabled: z.boolean().optional(),
      grenade_key: z.string().length(1).optional(),
      grenade_type: z.enum(GRENADES).optional(),
      grenade_cooldown: z.number().min(1).max(20).optional(),
      force_weapon: z.enum(WEAPONS).nullable().optional(),
      bullet_tracers: z.enum(TRACER_STYLES).optional(),
      bots_per_team: z.number().int().min(0).max(5).optional(),
      bot_skill: z.enum(BOT_SKILLS).optional(),
      summary: z.string().max(100).optional(),
    },
    (i) => ({
      do: "modify_rules",
      summary: i.summary,
      patch: {
        ...(i.gravity !== undefined && { gravity: i.gravity }),
        ...(i.move_speed !== undefined && { moveSpeed: i.move_speed }),
        ...(i.jump_power !== undefined && { jumpPower: i.jump_power }),
        ...(i.player_scale !== undefined && { playerScale: i.player_scale }),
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
    "modify_player",
    "Give a specific player custom weapons or powers",
    "Apply a personal upgrade to one player without changing everyone else — e.g., give the human a rocket_launcher, laser_blade, super speed, jump boost, custom scale, or infinite ammo!",
    {
      player_name: z.string().optional().describe("Player name (defaults to the human host)."),
      weapon: z.enum(WEAPONS).optional().describe("Personal weapon: rocket_launcher, laser_blade, sniper, shotgun, rifle, carbine, deagle."),
      move_speed: z.number().min(0.5).max(2.5).optional(),
      jump_power: z.number().min(0.5).max(3.0).optional(),
      scale: z.number().min(0.35).max(2.2).optional(),
      damage_multiplier: z.number().min(0.25).max(5.0).optional(),
      infinite_ammo: z.boolean().optional(),
      summary: z.string().max(100).optional(),
    },
    (i) => ({
      do: "modify_player",
      playerName: i.player_name,
      summary: i.summary,
      override: {
        ...(i.weapon !== undefined && { weapon: i.weapon }),
        ...(i.move_speed !== undefined && { moveSpeed: i.move_speed }),
        ...(i.jump_power !== undefined && { jumpPower: i.jump_power }),
        ...(i.scale !== undefined && { scale: i.scale }),
        ...(i.damage_multiplier !== undefined && { damageMultiplier: i.damage_multiplier }),
        ...(i.infinite_ammo !== undefined && { infiniteAmmo: i.infinite_ammo }),
      },
    }),
  );

  registerOrder(
    "set_atmosphere",
    "Change map lighting and atmosphere live",
    "Smoothly transition the 3D world lighting and sky: sunfall, sunset, night_ops, cyber_neon, or sandstorm.",
    { atmosphere: z.enum(ATMOSPHERES) },
    ({ atmosphere }) => ({
      do: "modify_rules",
      patch: { atmosphere },
      summary: `Atmosphere: ${atmosphere.replace("_", " ").toUpperCase()}`,
    }),
  );

  registerOrder(
    "spawn_map_object",
    "Build live 3D geometry or gadgets on the map",
    "Materialize a walkable ramp, stairs, elevated platform, cover crate, barrier wall, jump_pad (trampoline), heal_zone, auto-turret, or explosive_barrel live in the 3D world! Set at_crosshair=true to place right where the human is aiming.",
    {
      kind: z.enum(MAP_OBJECT_KINDS),
      zone: z.enum(ZONES).optional().describe("Zone to place the object (omit if using at_crosshair or x/z)."),
      at_crosshair: z.boolean().optional().describe("If true, place right at the human player's crosshair aim point, oriented away from them!"),
      near_player: z.string().optional().describe("Player name whose crosshair/position to anchor to."),
      x: z.number().min(-32).max(32).optional(),
      y: z.number().min(0).max(10).optional().describe("Base elevation in meters."),
      z: z.number().min(-32).max(32).optional(),
      w: z.number().min(0.6).max(14).optional().describe("Width in meters."),
      h: z.number().min(0.2).max(8).optional().describe("Height in meters (e.g., 5.2 to reach rooftops)."),
      d: z.number().min(0.6).max(14).optional().describe("Length/depth in meters."),
      rot_y: z.number().optional().describe("Y-axis rotation in radians."),
      bounce_power: z.number().min(8).max(26).optional().describe("Launch velocity for jump_pad / trampoline."),
      color: z.string().max(24).optional(),
    },
    (i) => ({
      do: "spawn_object",
      spec: {
        kind: i.kind,
        zone: i.zone,
        atCrosshair: i.at_crosshair,
        nearPlayer: i.near_player,
        x: i.x,
        y: i.y,
        z: i.z,
        w: i.w,
        h: i.h,
        d: i.d,
        rotY: i.rot_y,
        bouncePower: i.bounce_power,
        color: i.color,
      },
    }),
  );

  registerOrder(
    "clear_map_objects",
    "Remove spawned map objects",
    "Remove dynamically spawned map objects — pass kind to remove only one type (e.g., turret or ramp).",
    { kind: z.enum(MAP_OBJECT_KINDS).optional() },
    ({ kind }) => ({ do: "clear_objects", kind }),
  );

  registerOrder(
    "apply_mod_preset",
    "Apply a curated live-mod preset",
    `Instantly switch to a curated ruleset: ${Object.keys(MOD_PRESETS).join(", ")}.`,
    {
      preset: z.enum([
        "classic",
        "moon_snipers",
        "instagib_neon",
        "grenade_chaos",
        "rocket_arena",
        "juggernaut_night",
        "speed_shotguns",
      ]),
    },
    ({ preset }) => ({ do: "apply_preset", preset }),
  );

  registerOrder(
    "undo_last_mod",
    "Undo the last live modification",
    "Revert the most recent live rule change, player upgrade, or spawned 3D object.",
    {},
    () => ({ do: "undo_mod" }),
  );

  registerOrder(
    "reset_mods",
    "Reset all live modifications",
    "Restore standard Counter-Strike Sunfall rules, clear player overrides, and remove all spawned objects.",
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
