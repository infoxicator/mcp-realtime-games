import { describe, expect, it } from "vitest";
import { Game, TAKEOVER_MS } from "../shared/game";
import { ROOMS, ROOM_IDS, TASKS, roomAt, taskById, ventIn } from "../shared/map";
import { clearOut, match, put, run, seeded } from "./helpers";

describe("seats", () => {
  it("keeps CYAN for ChatGPT and fills the rest with bots", () => {
    const game = new Game("TEST", seeded(1));
    expect(["a", "b", "c", "d", "e"].map((name) => game.addHuman(name)?.color)).toEqual(["red", "blue", "green", "yellow", "purple"]);
    expect(game.addHuman("f")).toBeNull();
    const small = match();
    expect(small.players.map(({ kind }) => kind)).toEqual(["human", "bot", "chatgpt", "bot", "bot", "bot"]);
    expect(small.players.filter(({ role }) => role === "impostor")).toHaveLength(1);
  });

  it("starts with the number of players from the settings", () => {
    const game = new Game("TEST", seeded(1));
    game.addHuman("a");
    game.configure({ players: 4 });
    game.start();
    expect(game.players).toHaveLength(4);
    expect(game.player("cyan")!.kind).toBe("bot");
    game.addChatGpt();
    expect(game.player("cyan")!.kind).toBe("chatgpt");
  });

  it("lets a bot play for somebody who leaves, until they return", () => {
    const game = match({ idleBots: true });
    const red = game.player("red")!;
    game.setConnected("red", false);
    run(game, TAKEOVER_MS / 1000 - 1);
    expect(red.plan).toBeNull();
    run(game, 20);
    expect(red.plan ?? red.doing).toBeTruthy();
    game.setConnected("red", true);
    expect(red.plan).toBeNull();
  });
});

describe("ChatGPT's orders", () => {
  it.each(ROOM_IDS.filter((id) => id !== "cafeteria"))("walks to %s", (room) => {
    const game = match();
    expect(game.command("cyan", { do: "walk_to", room }, "walk_to").status).toBe("started");
    expect(run(game, 25, () => game.player("cyan")!.order?.status === "done")).toBe(true);
    expect(roomAt(game.player("cyan")!)).toBe(room);
  });

  it("does not start again when the same order comes twice", () => {
    const game = match();
    game.command("cyan", { do: "walk_to", room: "reactor" }, "walk_to");
    const { plan, order } = game.player("cyan")!;
    run(game, 1);
    game.command("cyan", { do: "walk_to", room: "reactor" }, "walk_to");
    expect(game.player("cyan")!.plan).toBe(plan);
    expect(game.player("cyan")!.order).toBe(order);
  });

  it("follows somebody and stops at their side", () => {
    const game = match();
    game.command("cyan", { do: "follow", color: "red" }, "follow");
    game.player("red")!.input = { x: 1, y: 0 };
    run(game, 1.2);
    game.player("red")!.input = { x: 0, y: 0 };
    run(game, 1.5);
    const [cyan, red] = [game.player("cyan")!, game.player("red")!];
    expect(red.x).toBeGreaterThan(41);
    expect(Math.hypot(cyan.x - red.x, cyan.y - red.y)).toBeLessThan(2.5);
  });

  it("does the nearest task in the room, and then the next nearest", () => {
    const game = match();
    const cyan = game.player("cyan")!;
    cyan.tasks = [{ id: "adm-badge", done: false }, { id: "rea-rods", done: false }, { id: "nav-course", done: false }];
    put(game, "cyan", 57, 23);
    game.command("cyan", { do: "do_task" }, "do_task");
    expect(run(game, 20, () => cyan.tasks[2].done)).toBe(true);
    expect(cyan.order).toMatchObject({ status: "done", tool: "do_task" });
    game.command("cyan", { do: "do_task" }, "do_task");
    expect(run(game, 25, () => cyan.tasks[0].done)).toBe(true);
  });

  it("patrols without an order, and only does harmless things", () => {
    const game = match({ chatgpt: "impostor", settings: { patrol: true } });
    const cyan = game.player("cyan")!;
    run(game, 45);
    expect(roomAt(cyan) === "cafeteria" && !cyan.doing && !cyan.plan).toBe(false);
    expect(game.living).toHaveLength(6);
    expect(game.state.sabotage).toBeNull();
  });
});

describe("the impostor", () => {
  it("cannot be a crewmate, and the refusal is not for the chat", () => {
    const game = match();
    for (const command of [{ do: "kill", color: "red" }, { do: "sabotage", system: "lights" }, { do: "vent_to", room: "admin" }] as const)
      expect(game.command("cyan", command, command.do)).toMatchObject({ status: "refused", secret: true });
  });

  it("runs after a victim, leaves a body, and has to wait before the next", () => {
    const game = match({ chatgpt: "impostor" });
    run(game, 13);
    clearOut(game, "cyan", "green");
    put(game, "cyan", 34, 34); put(game, "green", 39, 31);
    expect(game.command("cyan", { do: "kill", color: "green" }, "kill")).toMatchObject({ status: "started", secret: true });
    expect(run(game, 4, () => !game.player("green")!.alive)).toBe(true);
    expect(game.state.bodies).toHaveLength(1);
    expect(game.command("cyan", { do: "kill", color: "red" }, "kill").status).toBe("refused");
  });

  it("refuses a victim it cannot see", () => {
    const game = match({ chatgpt: "impostor" });
    run(game, 13);
    clearOut(game, "cyan");
    put(game, "cyan", 34, 34);
    expect(game.command("cyan", { do: "kill", color: "red" }, "kill").note).toBe("You cannot see RED.");
  });

  it("walks to the vent and comes out in a linked room only", () => {
    const game = match({ chatgpt: "impostor" });
    put(game, "cyan", 20, 32);
    expect(game.command("cyan", { do: "vent_to", room: "navigation" }, "vent_to").status).toBe("refused");
    game.command("cyan", { do: "vent_to", room: "medbay" }, "vent_to");
    run(game, 3);
    expect(roomAt(game.player("cyan")!)).toBe("medbay");
    expect(Math.abs(game.player("cyan")!.x - ventIn("medbay")!.x)).toBeLessThan(0.01);
  });

  it("wins if nobody repairs the reactor, and loses the sabotage if somebody does", () => {
    const melt = match({ chatgpt: "impostor" });
    run(melt, 21);
    for (const player of melt.players) if (player.kind === "bot") player.doing = { kind: "task", id: "x", until: Infinity };
    expect(melt.command("cyan", { do: "sabotage", system: "reactor" }, "sabotage").status).toBe("done");
    run(melt, 46);
    expect(melt.state.over).toMatchObject({ winner: "impostor" });

    const saved = match({ chatgpt: "impostor" });
    run(saved, 21);
    saved.command("cyan", { do: "sabotage", system: "o2" }, "sabotage");
    expect(run(saved, 30, () => !saved.state.sabotage)).toBe(true);
    expect(saved.state.phase).toBe("playing");
  });

  it("lets ChatGPT repair the lights as a crewmate", () => {
    const game = match();
    game.state.sabotage = { system: "lights", endsAt: null, repaired: 0 };
    for (const player of game.players) if (player.kind === "bot") player.doing = { kind: "task", id: "x", until: Infinity };
    game.command("cyan", { do: "repair" }, "repair");
    expect(run(game, 25, () => !game.state.sabotage)).toBe(true);
    expect(game.player("cyan")!.order).toMatchObject({ status: "done" });
  });
});

describe("meetings", () => {
  function meeting() {
    const game = match();
    run(game, 13);
    expect(game.command("cyan", { do: "call_meeting" }, "call_meeting").status).toBe("started");
    expect(run(game, 5, () => game.state.phase === "meeting")).toBe(true);
    return game;
  }

  it("locks a vote at once, and everybody sees it", () => {
    const game = meeting();
    expect(game.command("cyan", { do: "vote", target: "blue" }, "vote").status).toBe("done");
    expect(game.view("red").meeting!.votes.cyan).toBe("blue");
    expect(game.view("red").feed.at(-1)!.text).toBe("ChatGPT · VOTED BLUE");
    expect(game.command("cyan", { do: "vote", target: "blue" }, "vote").status).toBe("done");
    expect(game.command("cyan", { do: "vote", target: "red" }, "vote").status).toBe("refused");
  });

  it("ejects who has the most votes, and nobody on a tie", () => {
    const eject = (votes: Record<string, string>) => {
      const game = meeting();
      for (const [voter, target] of Object.entries(votes)) game.command(voter as "red", { do: "vote", target: target as "blue" });
      expect(game.state.phase).toBe("result");
      return game;
    };
    const out = eject({ red: "blue", cyan: "blue", green: "blue", yellow: "skip", purple: "skip", blue: "red" });
    expect(out.state.result).toMatchObject({ ejected: "blue", tie: false });
    const tie = eject({ red: "blue", cyan: "blue", green: "red", yellow: "red", purple: "skip", blue: "skip" });
    expect(tie.state.result).toMatchObject({ ejected: null, tie: true });
  });

  it("moves bots with what ChatGPT writes", () => {
    const votesFor = (text: string | null) => {
      const game = meeting();
      const target = game.players.find(({ role, kind }) => kind === "bot" && role === "crewmate")!.color;
      for (const player of game.players) player.brain.lines = [];
      if (text) for (let i = 0; i < 2; i++) game.command("cyan", { do: "send_chat", text: text.replace("X", target) }, "send_chat");
      run(game, 50, () => game.state.phase !== "meeting");
      const votes = game.state.result?.votes ?? game.state.meeting!.votes;
      return game.players.filter(({ kind, color, role }) => kind === "bot" && role === "crewmate" && votes[color] === target).length;
    };
    expect(votesFor(null)).toBe(0);
    expect(votesFor("X is sus, I saw X vent")).toBeGreaterThanOrEqual(2);
  });

  it("makes a bot report a body and say what it saw", () => {
    const game = match({ chatgpt: "impostor", idleBots: false, seed: 4 });
    run(game, 13);
    clearOut(game, "cyan", "green", "yellow");
    put(game, "cyan", 34, 33); put(game, "green", 35, 33); put(game, "yellow", 39, 34);
    for (const color of ["green", "yellow"] as const) game.player(color)!.brain.thinkAt = Infinity;
    expect(game.command("cyan", { do: "kill", color: "green" }, "kill").status).toBe("done");
    expect(run(game, 5, () => game.state.phase === "meeting")).toBe(true);
    expect(game.state.meeting).toMatchObject({ by: "yellow", body: "green", bodyRoom: "Storage" });
    run(game, 18);
    expect(game.state.meeting!.lines.map(({ text }) => text)).toContain("I SAW Cyan kill Green in Storage!");
    run(game, 40);
    expect(game.state.result?.votes.yellow ?? game.state.meeting?.votes.yellow).toBe("cyan");
  });
});

describe("whole matches with bots only", () => {
  it("always end, for both sides, in a sensible time", () => {
    const wins = { crew: 0, impostor: 0 }, minutes: number[] = [];
    let meetings = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const game = new Game("SIM", seeded(seed));
      game.configure({ bots: seed % 2 ? "sharp" : "chill" });
      // Nobody has joined, so take the first seat for a bot by hand.
      game.addHuman("x"); game.player("red")!.kind = "bot";
      game.start();
      let phase = "";
      expect(run(game, 1500, () => { if (game.state.phase !== phase) { phase = game.state.phase; if (phase === "meeting") meetings++; } return phase === "over"; }), `seed ${seed}`).toBe(true);
      wins[game.state.over!.winner]++;
      minutes.push(game.state.clock / 60_000);
      for (const player of game.players) if (player.alive) expect(ROOMS[roomAt(player) ?? "admin"]).toBeTruthy();
    }
    minutes.sort((a, b) => a - b);
    console.log({ wins, meetings, median: minutes[20].toFixed(1), shortest: minutes[0].toFixed(1), longest: minutes.at(-1)!.toFixed(1) });
    expect(wins.crew).toBeGreaterThan(5);
    expect(wins.impostor).toBeGreaterThan(5);
    expect(meetings).toBeGreaterThan(40);
    expect(TASKS.every(({ id }) => taskById.has(id))).toBe(true);
  });
});
