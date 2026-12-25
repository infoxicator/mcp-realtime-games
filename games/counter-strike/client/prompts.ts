import { ZONE_DEFS } from "../shared/map";
import { AI_PLAYER_ID, type Snapshot } from "../shared/protocol";

export interface Prompt {
  text: string;
  ttlMs: number;
  brief?: boolean;
}

export const BRIEF: Prompt = {
  brief: true,
  ttlMs: 12_000,
  text: "BREACHPOINT BRIEF: You are AGENT-1 on Sunfall, watching live zero-cheat 3D POV video of the arena. You are on the human squad! Distinguish enemies you personally see (EYES ON) from teammate radar callouts (SQUAD RADAR — say you don't have eyes yourself). Coordinate with move_to_zone / follow_teammate / hold_angle / throw_grenade / ping_callout. For multi-part live game mods ('build a ramp onto that roof and give me a rocket launcher'), prefer apply_live_mod (or spawn_map_object / modify_player / modify_game_rules / undo_last_mod) so one Undo reverses the whole request. Greet your squad briefly!",
};

/**
 * Proactive, rate-limited tactical voice prompts so ChatGPT feels alive throughout the match:
 * match start/end, enemy contacts, teammate danger, order completion, squad pings, live mods, and bomb events.
 */
export function createPrompts() {
  let lastPhase = "";
  let lastModId = 0;
  let lastPingId = 0;
  let lastBombStatus = "";
  let lastOrder = "";
  let lastSpokenAt = 0;
  let lastContactAt = 0;
  let lastDangerAt = 0;

  return function nextPrompt(snap: Snapshot, nowMs: number): Prompt | null {
    const ai = snap.players.find((p) => p.id === AI_PLAYER_ID);

    if (snap.phase !== lastPhase) {
      lastPhase = snap.phase;
      if (snap.phase === "playing") {
        lastSpokenAt = nowMs;
        return {
          ttlMs: 8000,
          text: `GAME: Match is live on Sunfall (${snap.mode === "tdm" ? "Team Deathmatch" : "Breach Defusal"}). You are on ${ai?.team.toUpperCase() ?? "WARDENS"}. Give a quick 1-sentence tactical callout!`,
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

    // Human applied a live mod
    const latestMod = snap.modFeed[snap.modFeed.length - 1];
    if (latestMod && latestMod.id > lastModId) {
      lastModId = latestMod.id;
      if (latestMod.by !== "ChatGPT" && nowMs - lastSpokenAt > 4000) {
        lastSpokenAt = nowMs;
        return {
          ttlMs: 6500,
          text: `GAME LIVE MOD: ${latestMod.by} modified the game live — ${latestMod.summary}. React in one punchy sentence!`,
        };
      }
    }

    // Human teammate dropped a 3D squad ping
    const latestPing = snap.pings[snap.pings.length - 1];
    if (latestPing && latestPing.id > lastPingId) {
      lastPingId = latestPing.id;
      if (latestPing.authorId !== AI_PLAYER_ID && nowMs - lastSpokenAt > 4000) {
        lastSpokenAt = nowMs;
        return {
          ttlMs: 6000,
          text: `SQUAD PING: ${latestPing.authorName} pinged ${ZONE_DEFS[latestPing.zone].label} ("${latestPing.label}"). Acknowledge briefly or take action!`,
        };
      }
    }

    if (snap.phase !== "playing" || !ai) return null;

    // Order completed (arrived at zone or finished auto-range grenade throw)
    const curOrder = ai.aiOrder ?? "";
    if (curOrder !== lastOrder) {
      const wasMoving = lastOrder.startsWith("Moving to ") || lastOrder.startsWith("Closing to ");
      const finished = curOrder.startsWith("Holding ") || curOrder.startsWith("Threw ");
      lastOrder = curOrder;
      if (wasMoving && finished && nowMs - lastSpokenAt > 5000) {
        lastSpokenAt = nowMs;
        return {
          ttlMs: 5500,
          text: `ORDER COMPLETE: ${curOrder}. Give a crisp 5-word update to your squad!`,
        };
      }
    }

    // Human squadmate in danger (< 45 HP)
    if (nowMs - lastDangerAt > 18_000 && nowMs - lastSpokenAt > 6500) {
      const hurtMate = snap.players.find(
        (p) => p.team === ai.team && p.kind === "human" && p.alive && p.hp > 0 && p.hp < 45,
      );
      if (hurtMate) {
        lastDangerAt = nowMs;
        lastSpokenAt = nowMs;
        return {
          ttlMs: 5500,
          text: `ALLY DANGER: ${hurtMate.name} is low HP (${hurtMate.hp}) in ${ZONE_DEFS[hurtMate.zone].label}! Offer backup or drop a heal zone!`,
        };
      }
    }

    // Enemy contact spotted: distinguish personal direct LOS from squad-shared radar!
    if (nowMs - lastContactAt > 14_000 && nowMs - lastSpokenAt > 6500) {
      const spotted = snap.players.filter((p) => p.team !== ai.team && p.alive && p.spotted && !p.hidden);
      if (spotted.length > 0) {
        const direct = spotted.filter((e) => e.seenDirectly);
        lastContactAt = nowMs;
        lastSpokenAt = nowMs;
        if (direct.length > 0) {
          const zones = [...new Set(direct.map((e) => ZONE_DEFS[e.zone].label))].join(" and ");
          return {
            ttlMs: 5500,
            text: `EYES ON: You directly see ${direct.length} enemy operative${direct.length > 1 ? "s" : ""} at ${zones}! Call it out briefly!`,
          };
        }
        const zones = [...new Set(spotted.map((e) => ZONE_DEFS[e.zone].label))].join(" and ");
        return {
          ttlMs: 5500,
          text: `SQUAD RADAR (no direct LOS): Your teammate spotted ${spotted.length} enemy at ${zones} — you don't have direct eyes yet. Relay the squad callout honestly!`,
        };
      }
    }

    return null;
  };
}
