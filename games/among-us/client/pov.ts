import { ROOMS, placeName, roomAt, taskById, ventIn } from "../shared/map";
import { HEX, type Color, type RosterEntry, type View } from "../shared/protocol";
import { drawCrew, drawMap, drawWorld, pill, shade, type Motion } from "./art";

/** ChatGPT sees only this picture. So everything it may know is in it, in large text that survives a video encoder. */
export const POV = { width: 1280, height: 720 };
const FONT = "system-ui, sans-serif";
type Paint = CanvasRenderingContext2D;

const nameOf = (entry: RosterEntry) => entry.kind === "chatgpt" ? "CYAN · ChatGPT" : entry.kind === "human" && entry.name.toUpperCase() !== entry.color.toUpperCase() ? `${entry.color.toUpperCase()} · ${entry.name}` : entry.color.toUpperCase();

function text(c: Paint, words: string, x: number, y: number, size: number, fill = "#fff", weight = 800, align: CanvasTextAlign = "left") {
  c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = "alphabetic"; c.fillStyle = fill; c.fillText(words, x, y);
}
function panel(c: Paint, x: number, y: number, w: number, h: number, edge = "#4a5a88", fill = "rgb(8 12 28 / .9)") {
  c.fillStyle = fill; pill(c, x, y, w, h, 14); c.fill(); c.strokeStyle = edge; c.lineWidth = 3; c.stroke();
}
export function wrap(c: Paint, words: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of words.split(" ")) {
    if (line && c.measureText(`${line} ${word}`).width > width) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  return line ? [...lines, line] : lines;
}
function face(c: Paint, color: Color, x: number, y: number, size: number, now: number, dead = false) {
  c.save(); c.translate(x, y); c.scale(size, size); if (dead) c.globalAlpha = 0.35;
  drawCrew(c, { color, left: false, moving: false, time: now + color.length * 431 }); c.restore();
}

export function drawPov(c: Paint, view: View | null, motion: Motion, now: number) {
  const { width, height } = POV;
  if (!view?.you) {
    c.fillStyle = "#070b1a"; c.fillRect(0, 0, width, height);
    text(c, "Connecting to the ship…", width / 2, height / 2, 44, "#fff", 800, "center");
    return;
  }
  motion.update(view, now);
  if (view.phase === "playing") return drawPlaying(c, view, motion, now);
  drawWorld({ context: c, width, height, zoom: 46, view, motion, now });
  if (view.phase === "lobby") return drawLobby(c, view, now);
  c.fillStyle = "rgb(6 9 22 / .93)"; c.fillRect(0, 0, width, height);
  if (view.phase === "meeting") drawMeeting(c, view, now);
  else if (view.phase === "result") drawResult(c, view, now);
  else drawOver(c, view, now);
}

function badge(c: Paint, view: View) {
  const you = view.you!, isImpostor = you.role === "impostor";
  const tint = !you.alive ? "#8d97b5" : isImpostor ? "#ff3344" : "#3ecf6b";
  panel(c, 16, 16, 420, 96, tint);
  // Broad, because ChatGPT gets this picture through two encoders.
  c.lineWidth = 8; c.stroke();
  text(c, "YOU ARE CYAN. YOUR SECRET ROLE:", 34, 46, 19, "#c4cfef", 700);
  text(c, you.alive ? you.role.toUpperCase() : `OUT · was ${you.role.toUpperCase()}`, 34, 94, you.alive ? 48 : 32, tint, 900);
}

function drawPlaying(c: Paint, view: View, motion: Motion, now: number) {
  const { width, height } = POV;
  const you = view.you!, isImpostor = you.role === "impostor";
  drawWorld({ context: c, width, height, zoom: 46, view, motion, now });
  badge(c, view);

  // Tasks
  const tasks = you.tasks.map(({ id, done }) => ({ ...taskById.get(id)!, done }));
  panel(c, 16, 124, 420, 48 + tasks.length * 30);
  text(c, isImpostor ? "TASKS TO FAKE" : "YOUR TASKS", 34, 154, 21, "#ffd64a", 900);
  tasks.forEach(({ room, name, done }, index) =>
    text(c, `${done ? "✓" : "○"} ${ROOMS[room].name}: ${name}`, 34, 186 + index * 30, 21, done ? "#6fdc8c" : "#fff", 700));

  // Where am I
  panel(c, 456, 16, 368, 64, "#25e6ea");
  text(c, `ROOM: ${placeName(you).toUpperCase()}`, 640, 59, 30, "#fff", 900, "center");

  // Map and crew progress
  panel(c, width - 350, 16, 334, 262);
  drawMap(c, view, motion, width - 340, 24, 314, now);
  text(c, `CREW TASKS ${Math.round(view.progress * 100)}%`, width - 338, 254, 19, "#c4cfef", 800);
  c.fillStyle = "#24304f"; pill(c, width - 148, 240, 118, 16); c.fill();
  c.fillStyle = "#3ecf6b"; pill(c, width - 148, 240, Math.max(16, 118 * view.progress), 16); c.fill();

  // Who is in sight
  const near = view.seen.filter(({ ghost }) => !ghost);
  const rows = Math.max(1, near.length + view.bodies.length);
  panel(c, width - 350, 290, 334, 48 + rows * 32);
  text(c, "IN SIGHT NOW", width - 332, 321, 21, "#ffd64a", 900);
  const notes = [...view.bodies.map(({ color }) => ({ color, words: `BODY OF ${color.toUpperCase()}!`, alert: true })),
    ...near.map(({ color, x, y, busy }) => ({ color, words: `${color.toUpperCase()} · ${Math.round(Math.hypot(x - you.x, y - you.y))} m${busy ? " · on a task" : ""}`, alert: false }))];
  if (!notes.length) text(c, "Nobody", width - 332, 354, 22, "#8d97b5", 700);
  notes.forEach(({ color, words, alert }, index) => {
    c.fillStyle = HEX[color]; c.beginPath(); c.arc(width - 322, 347 + index * 32, 10, 0, 7); c.fill();
    text(c, words, width - 302, 355 + index * 32, 23, alert ? "#ff5566" : "#fff", 800);
  });

  // Abilities
  const hints: [string, string][] = [];
  if (!you.alive) hints.push(["YOU ARE OUT. Stay silent about the match. You can still do tasks.", "#c4cfef"]);
  else {
    if (view.bodies.length) hints.push(["A BODY! Use report_body", "#ff5566"]);
    if (isImpostor) {
      hints.push([you.killIn ? `KILL in ${you.killIn} s` : `KILL READY${near.length ? ` · in sight: ${near.map(({ color }) => color.toUpperCase()).join(", ")}` : ""}`, you.killIn ? "#8d97b5" : "#ff5566"]);
      hints.push([view.sabotage ? "SABOTAGE is running" : you.sabotageIn ? `SABOTAGE in ${you.sabotageIn} s` : "SABOTAGE READY · lights, reactor, o2", you.sabotageIn || view.sabotage ? "#8d97b5" : "#ffb347"]);
      const vent = ventIn(roomAt(you));
      if (vent) hints.push([`VENT HERE · to ${vent.links.map((id) => ROOMS[id].name).join(", ")}`, "#c7d2f2"]);
    }
  }
  if (view.sabotage && (!isImpostor || !you.alive)) hints.unshift([`SABOTAGE: ${view.sabotage.system.toUpperCase()}! Use repair`, "#ff5566"]);
  hints.forEach(([words, tint], index) => {
    const y = height - 26 - (hints.length - index) * 46 - 62;
    c.font = `900 25px ${FONT}`; const w = c.measureText(words).width + 32;
    panel(c, 16, y, w, 42, tint); text(c, words, 32, y + 30, 25, tint, 900);
  });

  // The last order
  const { order } = you;
  const mark = order && { active: ["▶ NOW", "#25e6ea"], done: ["✓ DONE", "#6fdc8c"], refused: ["✕ NOT POSSIBLE", "#ff7d6b"] }[order.status];
  panel(c, 16, height - 74, 800, 58, mark?.[1] ?? "#4a5a88");
  if (order && mark) {
    text(c, `${mark[0]}: ${order.label}`, 34, height - 38, 25, mark[1], 900);
    const start = 34 + c.measureText(`${mark[0]}: ${order.label}`).width + 18;
    c.font = `600 20px ${FONT}`; text(c, wrap(c, order.note, 790 - start)[0] ?? "", start, height - 39, 20, "#dfe7ff", 600);
  } else text(c, view.settings.patrol ? "NO ORDER · you do tasks at a slow pace" : "NO ORDER · you stand still", 34, height - 38, 23, "#c4cfef", 700);

  if (view.sabotage?.endsIn != null) banner(c, `${view.sabotage.system === "o2" ? "OXYGEN" : "REACTOR"} FAILS IN ${view.sabotage.endsIn} s`, 96, now % 800 < 400 ? "#ff3344" : "#a3182a");
  else if (view.sabotage) banner(c, "THE LIGHTS ARE OUT", 96, "#7a5c12");
  view.feed.slice(-3).forEach(({ text: words, color }, index) => {
    c.font = `800 21px ${FONT}`; const w = c.measureText(words).width + 28;
    c.fillStyle = "rgb(8 12 28 / .85)"; pill(c, width - 16 - w, height - 118 - index * 40, w, 34, 10); c.fill();
    text(c, words, width - 30, height - 94 - index * 40, 21, color ? shade(HEX[color], 0.35) : "#fff", 800, "right");
  });
}

function banner(c: Paint, words: string, y: number, fill: string) {
  c.font = `900 28px ${FONT}`; const w = Math.max(360, c.measureText(words).width + 40);
  c.fillStyle = fill; pill(c, 640 - w / 2, y, w, 48, 12); c.fill(); text(c, words, 640, y + 35, 28, "#fff", 900, "center");
}

function drawLobby(c: Paint, view: View, now: number) {
  panel(c, 290, 60, 700, 230, "#25e6ea");
  text(c, "CREWLINE · LOBBY", 640, 112, 38, "#fff", 900, "center");
  text(c, `ROOM CODE  ${view.room}`, 640, 180, 54, "#ffd64a", 900, "center");
  text(c, "You are CYAN. Your role comes when the match starts.", 640, 226, 24, "#dfe7ff", 700, "center");
  text(c, `Bots fill up to ${view.settings.players} players. Say hello!`, 640, 262, 24, "#dfe7ff", 700, "center");
  panel(c, 160, 530, 960, 156);
  view.roster.forEach((entry, index) => {
    face(c, entry.color, 240 + index * 160, 640, 52, now); text(c, nameOf(entry), 240 + index * 160, 672, 17, shade(HEX[entry.color], 0.35), 800, "center");
  });
}

function drawMeeting(c: Paint, view: View, now: number) {
  const meeting = view.meeting!, you = view.you!;
  badge(c, view);
  text(c, meeting.body ? `${meeting.by.toUpperCase()} FOUND ${meeting.body.toUpperCase()}'S BODY` : `${meeting.by.toUpperCase()} CALLED A MEETING`, 458, 54, 32, "#ff7d6b", 900);
  text(c, meeting.bodyRoom ? `in ${meeting.bodyRoom}. Who did it?` : "Who is the impostor?", 458, 92, 26, "#dfe7ff", 700);
  text(c, `${meeting.endsIn}`, width() - 34, 76, 64, meeting.endsIn < 15 ? "#ff5566" : "#ffd64a", 900, "right");
  text(c, "SECONDS LEFT", width() - 34, 104, 17, "#c4cfef", 700, "right");

  // Players and votes
  view.roster.forEach((entry, index) => {
    const x = 16 + (index % 2) * 330, y = 130 + Math.floor(index / 2) * 158, vote = meeting.votes[entry.color];
    panel(c, x, y, 318, 146, entry.alive ? HEX[entry.color] : "#39425f", entry.alive ? "rgb(22 30 58 / .95)" : "rgb(12 15 28 / .95)");
    face(c, entry.color, x + 46, y + 118, 52, now, !entry.alive);
    text(c, nameOf(entry), x + 92, y + 42, entry.kind === "human" ? 21 : 24, entry.alive ? "#fff" : "#7c86a5", 900);
    if (!entry.alive) text(c, "OUT", x + 92, y + 84, 30, "#ff5566", 900);
    else if (vote) { text(c, "VOTED", x + 92, y + 78, 18, "#c4cfef", 700); text(c, vote.toUpperCase(), x + 92, y + 114, 32, vote === "skip" ? "#c4cfef" : HEX[vote], 900); }
    else text(c, "no vote yet", x + 92, y + 84, 21, "#8d97b5", 600);
  });

  // What was written
  panel(c, 680, 130, 584, 462);
  text(c, "MEETING CHAT", 700, 164, 22, "#ffd64a", 900);
  c.font = `700 23px ${FONT}`;
  const rows = meeting.lines.flatMap(({ color, text: words }) => {
    const [first, ...rest] = wrap(c, `${color.toUpperCase()}: ${words}`, 544);
    return [{ color, first, isStart: true }, ...rest.map((line) => ({ color, first: line, isStart: false }))];
  }).slice(-13);
  rows.forEach(({ color, first }, index) => text(c, first, 700, 200 + index * 30, 23, shade(HEX[color], 0.4), 700));
  if (!rows.length) text(c, "Nobody has written yet.", 700, 204, 23, "#8d97b5", 600);

  const own = meeting.votes[you.color];
  panel(c, 16, 616, 1248, 88, own ? "#6fdc8c" : "#25e6ea");
  text(c, !you.alive ? "YOU ARE OUT. Stay silent until the match ends." : own ? `YOUR VOTE IS LOCKED: ${own.toUpperCase()}` : "ARGUE OUT LOUD, THEN VOTE!", 40, 656, 32, own ? "#6fdc8c" : "#fff", 900);
  if (you.alive && !own) text(c, "Use vote(targetColor) or skip. The bots only read send_chat.", 40, 690, 22, "#c4cfef", 700);
  if (you.alive && own) text(c, "Everybody can see it.", 40, 690, 22, "#c4cfef", 700);
}
const width = () => POV.width;

function drawResult(c: Paint, view: View, now: number) {
  const { ejected, wasImpostor, tie } = view.result!;
  if (ejected) face(c, ejected, 640, 330, 130, now);
  text(c, ejected ? `${ejected.toUpperCase()} WAS EJECTED` : "NOBODY WAS EJECTED", 640, 440, 60, ejected ? HEX[ejected] : "#fff", 900, "center");
  text(c, ejected ? `${ejected.toUpperCase()} was ${wasImpostor ? "the IMPOSTOR." : "NOT the impostor."}` : tie ? "The vote was a tie." : "Most players skipped.", 640, 500, 36, wasImpostor ? "#6fdc8c" : "#ffb347", 800, "center");
}

function drawOver(c: Paint, view: View, now: number) {
  const { winner, reason, impostor } = view.over!;
  const you = view.you!;
  const hasWon = (winner === "impostor") === (you.role === "impostor");
  text(c, winner === "crew" ? "THE CREW WINS" : "THE IMPOSTOR WINS", 640, 130, 76, winner === "crew" ? "#6fdc8c" : "#ff5566", 900, "center");
  text(c, reason, 640, 184, 32, "#dfe7ff", 700, "center");
  face(c, impostor, 640, 440, 120, now);
  text(c, `THE IMPOSTOR WAS ${nameOf(view.roster.find(({ color }) => color === impostor)!).toUpperCase()}`, 640, 516, 44, HEX[impostor], 900, "center");
  text(c, hasWon ? "YOU WON! You may talk about everything now." : "YOU LOST. You may talk about everything now.", 640, 580, 30, hasWon ? "#6fdc8c" : "#ffb347", 800, "center");
  text(c, "Use start_match to play again.", 640, 624, 24, "#c4cfef", 700, "center");
}
