import { describe, expect, it } from "vitest";
import { ROOMS } from "../shared/map";
import { clearOut, match, put, run } from "./helpers";

/** The rules that keep the game fair. They hold for ChatGPT and for a curious friend with the developer tools open. */
describe("what a player gets", () => {
  it("has only their own role", () => {
    const game = match({ chatgpt: "impostor" });
    run(game, 2);
    const red = JSON.stringify(game.view("red"));
    expect(red.match(/"role":"\w+"/g)).toEqual(['"role":"crewmate"']);
    expect(JSON.stringify(game.view("cyan")).match(/"role":"\w+"/g)).toEqual(['"role":"impostor"']);
    expect(JSON.stringify(game.view(null))).not.toMatch(/"role"/);
  });

  it("has nobody behind a wall or out of sight, and no unseen death", () => {
    const game = match({ chatgpt: "impostor" });
    run(game, 13);
    clearOut(game, "cyan", "green");
    put(game, "cyan", 34, 34); put(game, "green", 34.5, 34);
    expect(game.view("cyan").seen.map(({ color }) => color)).toEqual(["green"]);
    game.command("cyan", { do: "kill", color: "green" }, "kill");
    const view = game.view("red");
    expect(view.seen).toEqual([]);
    expect(view.bodies).toEqual([]);
    expect(view.effects).toEqual([]);
    expect(view.roster.find(({ color }) => color === "green")!.alive).toBe(true);
    expect(game.view("cyan").bodies).toHaveLength(1);
    expect(game.view(null).seen).toEqual([]);
  });

  it("sees less in the dark, except the impostor", () => {
    const game = match({ chatgpt: "impostor" });
    run(game, 21);
    clearOut(game, "cyan", "red");
    put(game, "cyan", 34, 34); put(game, "red", 39, 34);
    expect(game.view("red").seen).toHaveLength(1);
    game.command("cyan", { do: "sabotage", system: "lights" }, "sabotage");
    expect(game.view("red").seen).toHaveLength(0);
    expect(game.view("cyan").seen).toHaveLength(1);
    expect(game.view("red").feed.at(-1)).toMatchObject({ text: "THE LIGHTS ARE OUT", color: null });
  });

  it("does not learn who caused a sabotage, or where ChatGPT walks", () => {
    const game = match({ chatgpt: "impostor" });
    run(game, 21);
    game.command("cyan", { do: "sabotage", system: "reactor" }, "sabotage");
    game.command("cyan", { do: "walk_to", room: "navigation" }, "walk_to");
    const red = JSON.stringify(game.view("red"));
    expect(red).not.toMatch(/SABOTAGED|WALK TO|route":\[\{/i);
    expect(game.view("cyan").you!.route.length).toBeGreaterThan(0);
  });

  it("marks every reason that tells something about the role or the surroundings", () => {
    const game = match();
    for (const command of [{ do: "report_body" }, { do: "follow", color: "purple" }, { do: "sabotage", system: "o2" }] as const) {
      if (command.do === "follow") put(game, "purple", ROOMS.reactor.x + 1, ROOMS.reactor.y + 1);
      expect(game.command("cyan", command, command.do), command.do).toMatchObject({ status: "refused", secret: true });
    }
  });
});
