import { Game } from "../shared/game";
import type { Color, Role, Settings } from "../shared/protocol";

/** Repeatable randomness. */
export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function run(game: Game, seconds: number, until?: () => boolean) {
  for (let ms = 0; ms < seconds * 1000; ms += 66) {
    if (until?.()) return true;
    game.tick(66);
  }
  return Boolean(until?.());
}

/** RED is a person, CYAN is ChatGPT, and the bots stand still unless a test wants them. */
export function match({ seed = 1, settings = {}, chatgpt = "crewmate" as Role, idleBots = true }: {
  seed?: number; settings?: Partial<Settings>; chatgpt?: Role; idleBots?: boolean;
} = {}) {
  const game = new Game("TEST", seeded(seed));
  game.addHuman("Ruby");
  game.addChatGpt();
  game.configure({ patrol: false, ...settings, impostor: chatgpt === "impostor" ? "chatgpt" : "not-chatgpt" });
  game.start();
  if (idleBots) for (const player of game.players) if (player.kind === "bot") { player.brain.thinkAt = Infinity; player.killAt = Infinity; player.brain.seeAt = Infinity; }
  return game;
}

export function put(game: Game, color: Color, x: number, y: number) {
  Object.assign(game.player(color)!, { x, y, plan: null, doing: null });
}
/** Everybody except these goes far away from each other. */
export function clearOut(game: Game, ...keep: Color[]) {
  const corners = [[3, 16], [61, 24.3], [17.5, 36.4], [31.6, 12], [17, 6]];
  for (const player of game.players) if (!keep.includes(player.color)) { const [x, y] = corners.pop()!; put(game, player.color, x, y); }
}
