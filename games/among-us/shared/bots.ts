import { REPAIRS, ROOMS, distance, findPath, placeName, roomAt, spotIn, taskById, ventIn, type RoomId } from "./map";
import { COLORS, type Ballot, type Color } from "./protocol";
import type { Game, Player } from "./game";

/** What a bot knows. It gets this only from what it sees and reads, like everybody else. Plain data, except the vote. */
export interface Brain {
  thinkAt: number; seeAt: number;
  sightings: Partial<Record<Color, { place: string; at: number; left: string | null }>>;
  suspicion: Partial<Record<Color, number>>;
  caught: { color: Color; how: "kill" | "vent"; place: string; victim: Color | null } | null;
  lines: { at: number; text: string }[];
  accuses: Color | null;
  voteAt: number;
  noticedBody: number;
  choose: (game: Game, bot: Player) => Ballot;
}

export const newBrain = (): Brain => ({
  thinkAt: 0, seeAt: 0, sightings: {}, suspicion: {}, caught: null, lines: [], accuses: null, voteAt: 0, noticedBody: 0, choose,
});
/** A stored brain comes back without its function. */
export const wakeBrain = (brain: Brain): Brain => ({ ...brain, choose });

const nameOf = (color: Color) => color[0].toUpperCase() + color.slice(1);
const suspect = (bot: Player, color: Color, amount: number) => { bot.brain.suspicion[color] = (bot.brain.suspicion[color] ?? 0) + amount; };

/** Twice a second, a bot remembers who is where. */
export function botSees(game: Game, bot: Player) {
  const { clock } = game.state;
  const { brain } = bot;
  if (!bot.alive || brain.seeAt > clock) return;
  brain.seeAt = clock + 500;
  for (const other of game.living) {
    if (other === bot || !game.sees(bot, other)) continue;
    const place = placeName(other), before = brain.sightings[other.color];
    const left = before && before.place !== place && before.place !== "a corridor" && clock - before.at < 4000 ? before.place : before?.left ?? null;
    brain.sightings[other.color] = { place, at: clock, left };
  }
}

export function botThinks(game: Game, bot: Player) {
  const { state } = game;
  const { clock } = state;
  const { brain } = bot;
  const isSharp = state.settings.bots === "sharp";
  const isImpostor = bot.role === "impostor";

  if (bot.alive && bot.plan?.kind !== "report") {
    const body = game.visibleBody(bot);
    if (!body) brain.noticedBody = 0;
    // A killer walks away from its own work.
    else if (!isImpostor) {
      brain.noticedBody ||= clock + (isSharp ? 400 : 900) + game.random() * 900;
      if (brain.noticedBody <= clock) { brain.noticedBody = 0; game.command(bot.color, { do: "report_body" }); return; }
    }
    if (!isImpostor && brain.caught && bot.meetingsLeft && state.meetingAt <= clock && !state.sabotage?.endsAt && bot.plan?.kind !== "meeting") {
      game.command(bot.color, { do: "call_meeting" });
      return;
    }
  }
  if (isImpostor && bot.alive && hunt(game, bot, isSharp)) return;

  const { sabotage } = state;
  if (sabotage && !isImpostor && bot.plan?.kind !== "repair" && !bot.doing) {
    // The two nearest go, so that the rest do not all run to one room.
    const site = REPAIRS[sabotage.system];
    const closer = game.players.filter((other) => other.kind === "bot" && other.role === "crewmate" && other !== bot && distance(other, site) < distance(bot, site)).length;
    if (closer < (sabotage.endsAt ? 2 : 1)) { bot.plan = { kind: "repair", system: sabotage.system, path: findPath(bot, site) }; return; }
  }

  if (bot.plan || bot.doing || brain.thinkAt > clock) return;
  brain.thinkAt = clock + 2500 + game.random() * 5000;
  const task = game.nearestTask(bot, false);
  // Sometimes it just looks around.
  if (task && game.random() < 0.72) bot.plan = { kind: "task", id: task, path: findPath(bot, taskById.get(task)!) };
  else bot.plan = { kind: "wander", path: findPath(bot, spotIn(game.pick(Object.keys(ROOMS) as RoomId[]), game.random)) };
}

/** True if the impostor did something. */
function hunt(game: Game, bot: Player, isSharp: boolean) {
  const { state } = game;
  const { clock } = state;
  if (bot.plan?.kind === "kill" || bot.plan?.kind === "vent") return true;
  if (state.sabotageAt <= clock && !state.sabotage && game.random() < (isSharp ? 0.004 : 0.002)) {
    game.command(bot.color, { do: "sabotage", system: game.pick(["lights", "lights", "reactor", "o2"] as const) });
    return false;
  }
  if (bot.killAt + (isSharp ? 0 : 6000) > clock) return false;
  const near = game.living.filter((other) => other !== bot && game.sees(bot, other));
  const [target] = near;
  // Only with nobody else around.
  if (near.length !== 1 || distance(bot, target) > 6) return false;
  if (game.living.some((other) => other !== bot && other !== target && (game.sees(other, target) || game.sees(other, bot)))) return false;
  if (game.command(bot.color, { do: "kill", color: target.color }).status === "refused") return false;
  bot.brain.thinkAt = clock + 300;
  const vent = ventIn(roomAt(bot));
  if (!target.alive && vent && game.random() < 0.6 && state.phase === "playing") game.command(bot.color, { do: "vent_to", room: game.pick(vent.links) });
  return true;
}

// ============================================================================
// Meetings
// ============================================================================

export function botMeets(game: Game, bot: Player) {
  const { state } = game;
  const { brain } = bot;
  const meeting = state.meeting!;
  const { clock } = state;
  const at = (from: number, to: number) => clock + Math.min(from + game.random() * (to - from), state.settings.meetingSeconds * 900);
  brain.lines = []; brain.accuses = null;
  brain.voteAt = at(26_000, 48_000);
  const others = game.living.filter((other) => other !== bot);
  const say = (text: string, accuses: Color | null = null) => {
    brain.lines.push({ at: at(2500, 16_000), text });
    brain.accuses = accuses;
  };
  const place = placeName(bot);
  const recent = (Object.entries(brain.sightings) as [Color, NonNullable<Brain["sightings"][Color]>][])
    .filter(([color, { at: seen }]) => game.player(color)?.alive && clock - seen < 30_000)
    .sort((a, b) => b[1].at - a[1].at);

  if (bot.role === "impostor") {
    const scape = game.pick(others);
    if (meeting.bodyRoom && game.random() < 0.6) return say(`I saw ${nameOf(scape.color)} leaving ${meeting.bodyRoom}!`, scape.color);
    return say(game.pick([`I was in ${place} doing tasks.`, `${nameOf(scape.color)} is very quiet...`, "I saw nothing. Skip?"]));
  }
  if (brain.caught) {
    const { color, how, victim, place: where } = brain.caught;
    suspect(bot, color, 10);
    return say(how === "vent" ? `${nameOf(color)} used a vent in ${where}!` : `I SAW ${nameOf(color)} kill ${victim ? nameOf(victim) : "somebody"} in ${where}!`, color);
  }
  if (meeting.bodyRoom) {
    const near = recent.find(([, sighting]) => sighting.place === meeting.bodyRoom || sighting.left === meeting.bodyRoom);
    if (near) {
      suspect(bot, near[0], 1.1);
      return say(near[1].left === meeting.bodyRoom ? `I saw ${nameOf(near[0])} leaving ${meeting.bodyRoom}!` : `${nameOf(near[0])} was in ${meeting.bodyRoom} just now.`, near[0]);
    }
  }
  if (recent.length) {
    const [color, sighting] = recent[0];
    return say(sighting.place === place ? `I was with ${nameOf(color)} in ${place}.` : `I saw ${nameOf(color)} in ${sighting.place}.`);
  }
  say(`I was in ${place}, alone. No idea.`);
}

const ACCUSES = /\b(sus|suspicious|saw|vent|vented|kill|killed|killer|impostor|imposter|guilty|vote|lying|liar|lies|leaving|chas\w+|faking|faked|it'?s|eject)\b/i;
const CLEARS = /\b(not|innocent|clear|safe|trust|with me|isn'?t|wasn'?t|did(?:n'?t| tasks))\b/i;

/** Bots cannot hear voices, but they read the chat. */
export function botHearsChat(_game: Game, bot: Player, speaker: Player, text: string, accuses: Color | null) {
  const trust = speaker.kind === "bot" ? 0.35 : 0.75;
  const doubt = Math.min(1, bot.brain.suspicion[speaker.color] ?? 0);
  const mentioned = accuses ? [accuses] : COLORS.filter((color) => color !== speaker.color && new RegExp(`\\b${color}\\b`, "i").test(text));
  for (const color of mentioned) {
    if (color === bot.color) { suspect(bot, speaker.color, 0.4); continue; }
    if (CLEARS.test(text) && !accuses) suspect(bot, color, -0.4 * trust);
    else if (accuses || ACCUSES.test(text)) suspect(bot, color, trust * (1 - doubt * 0.6));
  }
}

function choose(game: Game, bot: Player): Ballot {
  const candidates = game.living.filter((other) => other !== bot);
  const votes = Object.values(game.state.meeting!.votes);
  const support = (color: Color) => votes.filter((target) => target === color).length;
  if (bot.role === "impostor") {
    // It joins the crowd, if there is one.
    const popular = candidates.sort((a, b) => support(b.color) - support(a.color))[0];
    return support(popular.color) || game.random() < 0.4 ? popular.color : "skip";
  }
  const score = (color: Color) => (bot.brain.suspicion[color] ?? 0) + support(color) * 0.2;
  const [first] = candidates.sort((a, b) => score(b.color) - score(a.color));
  return score(first.color) >= (game.state.settings.bots === "sharp" ? 0.9 : 1) ? first.color : "skip";
}
