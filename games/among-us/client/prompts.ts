import type { View } from "../shared/protocol";

export interface Prompt { text: string; ttlMs: number; brief?: boolean }

export const BRIEF: Prompt = {
  brief: true, ttlMs: 60_000,
  text: "GAME: You are CYAN, a player in Crewline, and your video is your own screen in the game. We play against each other, so be a player and not an assistant. Keep your role secret, speak in short sentences, and use your game tools whenever you want to act. Say hello to the crew in one sentence.",
};

const TALK_GAP_MS = 45_000;
const NEAR = 3.5;

/**
 * Voice only answers, so the game invites it to speak. People can read these messages in the chat. So they hold only what
 * everybody in the room knows, and are the same for a crewmate and for the impostor.
 */
export function createPrompts() {
  let last: View | null = null, urged = false, talkedAt = 0;
  return (view: View, now: number): Prompt | null => {
    const before = last;
    last = view;
    const you = view.you;
    if (!before || !you) return null;
    const say = (text: string, ttlMs = 12_000): Prompt => { talkedAt = now; return { text: `GAME: ${text}`, ttlMs }; };
    if (before.phase !== view.phase) {
      urged = false;
      if (view.phase === "playing" && before.phase === "lobby") return say("The match starts. Look at your screen for your secret role, and keep it to yourself. Give your first order, and say one short thing.");
      if (view.phase === "meeting" && you.alive) {
        const { by, body, bodyRoom } = view.meeting!;
        return say(`${body ? `${by} found ${body}'s body in ${bodyRoom}` : `${by} called an emergency meeting`}. Everybody can hear you. Look at your screen, say where you were and who you suspect, send your main point with send_chat, and vote before the time is up.`, 25_000);
      }
      if (view.phase === "result") return say(view.result!.ejected ? `${view.result!.ejected} was ejected. React in one sentence.` : "Nobody was ejected. React in one sentence.", 6000);
      if (view.phase === "over") return say("The match is over. Look at the result, and tell us what you really did.", 30_000);
      return null;
    }
    if (view.phase === "meeting") {
      if (!you.alive || urged || view.meeting!.votes[you.color] || view.meeting!.endsIn > 22) return null;
      urged = true;
      return say("Twenty seconds are left. Lock your vote now.", 10_000);
    }
    if (view.phase !== "playing" || !you.alive) return null;
    if (!before.sabotage && view.sabotage) return say(view.sabotage.system === "lights" ? "The lights went out. Say one short thing." : `The ${view.sabotage.system === "o2" ? "oxygen" : "reactor"} fails in ${view.sabotage.endsIn} seconds. Act, and say one short thing.`, 8000);
    const isHumanNear = view.seen.some((other) => !other.ghost && Math.hypot(other.x - you.x, other.y - you.y) < NEAR && view.roster.some(({ color, kind }) => color === other.color && kind === "human"));
    // They stand together, so this tells nobody anything new.
    if (isHumanNear && now - talkedAt > TALK_GAP_MS) return say("One of us is right next to you. Say something short to them.", 5000);
    return null;
  };
}
