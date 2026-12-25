import { AI_PLAYER_ID, type Snapshot } from "../shared/protocol";

export interface Prompt {
  text: string;
  ttlMs: number;
  brief?: boolean;
}

export const BRIEF: Prompt = {
  brief: true,
  ttlMs: 12_000,
  text: "BREACHPOINT BRIEF: You are AGENT-1 on Sunfall, seeing live 3D POV video of the arena. You are on the same squad as your human teammates! Call out enemies you see, coordinate with move_to_zone / follow_teammate / hold_angle / throw_grenade / ping_callout, and whenever anyone asks to modify the game mid-match, use modify_game_rules, spawn_map_object, set_atmosphere, or apply_mod_preset right away. Greet your squad briefly!",
};

export function createPrompts() {
  let lastPhase = "";
  let lastModId = 0;
  let lastBombStatus = "";
  let lastSpokenAt = 0;

  return function nextPrompt(snap: Snapshot, nowMs: number): Prompt | null {
    const ai = snap.players.find((p) => p.id === AI_PLAYER_ID);

    if (snap.phase !== lastPhase) {
      lastPhase = snap.phase;
      if (snap.phase === "playing") {
        lastSpokenAt = nowMs;
        return {
          ttlMs: 8000,
          text: `GAME: Match is live on Sunfall (${snap.mode === "tdm" ? "Team Deathmatch" : "Breach Defusal"}). You are on ${ai?.team.toUpperCase() ?? "WARDENS"}. Give a quick 1-sentence tactical callout to start!`,
        };
      }
      if (snap.phase === "match_over" && snap.winner) {
        lastSpokenAt = nowMs;
        return {
          ttlMs: 10_000,
          text: `GAME: Match over! ${snap.winner.toUpperCase()} win (${snap.scores.wardens}-${snap.scores.raiders}). React briefly and ask if the squad wants a rematch or wild live mods!`,
        };
      }
    }

    const latestMod = snap.modFeed[snap.modFeed.length - 1];
    if (latestMod && latestMod.id > lastModId) {
      lastModId = latestMod.id;
      if (latestMod.by !== "ChatGPT" && nowMs - lastSpokenAt > 4500) {
        lastSpokenAt = nowMs;
        return {
          ttlMs: 6500,
          text: `GAME LIVE MOD: ${latestMod.by} modified the game live — ${latestMod.summary}. React in one punchy sentence!`,
        };
      }
    }

    if (snap.bomb && snap.bomb.status !== lastBombStatus) {
      lastBombStatus = snap.bomb.status;
      if (snap.bomb.status === "planted") {
        lastSpokenAt = nowMs;
        return {
          ttlMs: 7000,
          text: `GAME ALERT: The Charge was planted at Bombsite ${snap.bomb.site}! Call out the rotate!`,
        };
      }
    }

    return null;
  };
}
