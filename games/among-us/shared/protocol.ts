import type { Point, RoomId, Sabotage } from "./map";

export const COLORS = ["red", "blue", "cyan", "green", "yellow", "purple"] as const;
export type Color = (typeof COLORS)[number];
export const HEX: Record<Color, string> = {
  red: "#ff4d5e", blue: "#4f7dff", cyan: "#25e6ea", green: "#3ecf6b", yellow: "#ffd23f", purple: "#b26bff",
};
/** ChatGPT's seat. Nobody else can take it. */
export const CHATGPT: Color = "cyan";

export type Role = "crewmate" | "impostor";
export type Phase = "lobby" | "playing" | "meeting" | "result" | "over";
export type Kind = "human" | "bot" | "chatgpt";
export type Ballot = Color | "skip";

export interface Settings {
  /** Players in a match, 4 to 6. Bots take the seats that nobody has. */
  players: number;
  bots: "chill" | "sharp";
  impostor: "random" | "chatgpt" | "not-chatgpt";
  killCooldown: number;
  meetingSeconds: number;
  /** ChatGPT does tasks at a slow pace while it has no order. */
  patrol: boolean;
  /** For demos: everybody sees what ChatGPT does, also what would give its role away. */
  revealActions: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  players: 6, bots: "chill", impostor: "random", killCooldown: 22, meetingSeconds: 75, patrol: true, revealActions: false,
};

export type Doing = { kind: "task"; id: string; until: number } | { kind: "repair"; system: Sabotage };

/** What everybody may know. */
export interface RosterEntry {
  color: Color; name: string; kind: Kind; connected: boolean; host: boolean;
  /** Only deaths that a meeting has made public. */
  alive: boolean; speaking: boolean;
}
/** Somebody this player can see now. */
export interface Seen { color: Color; x: number; y: number; left: boolean; moving: boolean; busy: boolean; ghost: boolean }

export interface Order { id: number; tool: string; label: string; status: "active" | "done" | "refused"; note: string }

export interface Self {
  color: Color; role: Role; alive: boolean; x: number; y: number; left: boolean; moving: boolean;
  /** In tiles. Zero has no limit. */
  vision: number;
  tasks: { id: string; done: boolean }[];
  doing: Doing | null;
  killIn: number; sabotageIn: number; meetingIn: number; meetingsLeft: number;
  /** What the buttons can do from here. */
  can: { kill: Color | null; report: Color | null; task: string | null; repair: Sabotage | null; meeting: boolean; vent: RoomId[] };
  toast: { text: string; tone: Tone } | null;
  order: Order | null;
  route: Point[];
  killedBy: Color | null;
}
export type Tone = "info" | "good" | "bad";

export interface Line { id: number; color: Color; text: string }
export interface MeetingView {
  by: Color; body: Color | null; bodyRoom: string | null; endsIn: number;
  votes: Partial<Record<Color, Ballot>>; lines: Line[];
}
export interface ResultView { ejected: Color | null; wasImpostor: boolean; tie: boolean; votes: Partial<Record<Color, Ballot>>; endsIn: number }
export interface OverView { winner: "crew" | "impostor"; reason: string; impostor: Color; roles: Record<string, Role> }
export interface FeedItem { id: number; text: string; color: Color | null; tone: Tone }
export interface Effect { id: number; kind: "kill" | "vent" | "done"; x: number; y: number; color: Color }

/** The game as one player sees it. It never holds what that player could not know. */
export interface View {
  phase: Phase; room: string; settings: Settings; roster: RosterEntry[];
  you: Self | null; seen: Seen[]; bodies: { color: Color; x: number; y: number }[]; effects: Effect[];
  progress: number;
  sabotage: { system: Sabotage; endsIn: number | null; repaired: number } | null;
  meeting: MeetingView | null; result: ResultView | null; over: OverView | null;
  feed: FeedItem[];
}

export type Command =
  | { do: "walk_to"; room: RoomId }
  | { do: "follow"; color: Color }
  | { do: "do_task" }
  | { do: "repair" }
  | { do: "sabotage"; system: Sabotage }
  | { do: "kill"; color: Color }
  | { do: "vent_to"; room: RoomId }
  | { do: "report_body" }
  | { do: "call_meeting" }
  | { do: "vote"; target: Ballot }
  | { do: "send_chat"; text: string }
  | { do: "stop" };

export interface Outcome {
  status: "done" | "started" | "refused";
  /** For the player's own screen. */
  note: string;
  /** The note would tell a reader of the chat something that is only on that screen. */
  secret?: boolean;
}

/** One order from ChatGPT on its way: tool call, Durable Object, sockets, and back. */
export interface Trace {
  id: number; tool: string; detail: string; hidden: boolean; status: Outcome["status"];
  /** Milliseconds from the Worker to the Durable Object, and from there to a browser and back. */
  toRoomMs: number; clients: number; acks: number; ackMs: number | null;
}

export type ClientMessage =
  | { type: "join"; name: string; token?: string }
  | { type: "pov"; ticket: string }
  | { type: "move"; dx: number; dy: number }
  | { type: "act"; command: Command }
  | { type: "task"; id: string; step: "begin" | "done" | "cancel" }
  | { type: "repairing"; on: boolean }
  | { type: "settings"; settings: Partial<Settings> }
  | { type: "start" } | { type: "again" }
  | { type: "ack"; id: number }
  /** `chatgpt`: the host shares the sound of ChatGPT's tab, so this is ChatGPT's voice. */
  | { type: "speaking"; on: boolean; chatgpt?: boolean }
  | { type: "voice"; on: boolean }
  | { type: "rtc"; to: Color; signal: unknown }
  | { type: "stream-answer"; id: string; sdp?: string; error?: string };

export interface IceServer { urls: string | string[]; username?: string; credential?: string }
export type ServerMessage =
  | { type: "welcome"; you: Color; token: string; host: boolean }
  | { type: "waiting" }
  | { type: "view"; view: View }
  | { type: "trace"; trace: Trace }
  | { type: "voice-peers"; colors: Color[]; iceServers?: IceServer[] }
  | { type: "rtc"; from: Color; signal: unknown }
  | { type: "stream-offer"; id: string; sdp: string; iceServers?: IceServer[] }
  | { type: "error"; message: string; fatal?: boolean };
