import { expect, test } from "@playwright/test";
import type { View } from "../shared/protocol";
import { join, openHost, tool } from "./support";

const settle = async (page: import("@playwright/test").Page, setting: string, value: string) => page.locator(`[data-setting="${setting}"]`).selectOption(value);

test("two people and ChatGPT share a room, and each gets only their own view", async ({ browser, baseURL }) => {
  const base = baseURL!, talk = crypto.randomUUID();
  const opened = await tool(base, "play_crewline", {}, talk), room = opened.structuredContent.room as string;
  const [first, second] = [await browser.newContext(), await browser.newContext()];
  const views: View[] = [], traces: any[] = [];
  first.on("page", (page) => page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.type === "view") views.push(message.view); else if (message.type === "trace") traces.push(message.trace);
  })));
  const host = await openHost(browser, base, opened);
  const red = await join(first, base, room, "Ruby"), blue = await join(second, base, room, "Bo");
  await expect(red.locator("#crew")).toContainText("Blue · Bo");
  await expect(blue.locator("#crew")).toContainText("Cyan · ChatGPT");
  await expect(blue.locator("#start")).toBeHidden();
  await settle(red, "impostor", "chatgpt");
  await expect(blue.locator('[data-setting="impostor"]')).toHaveValue("chatgpt");
  await red.locator("#start").click();
  await expect(red.locator("#role")).toHaveText("Crewmate");
  await expect(blue.locator("#role")).toHaveText("Crewmate");

  // Blue moves in their browser, and Red gets it.
  const blueX = () => views.at(-1)!.seen.find(({ color }) => color === "blue")?.x ?? -1;
  await expect.poll(blueX).toBeGreaterThan(0);
  const before = blueX();
  await blue.locator("#world").click({ position: { x: 640, y: 300 } });
  await blue.keyboard.down("KeyD"); await blue.waitForTimeout(500); await blue.keyboard.up("KeyD");
  await expect.poll(blueX).toBeGreaterThan(before + 1);

  // ChatGPT moves with a tool. Red loses sight of it, and the log keeps the order secret.
  expect((await tool(base, "walk_to", { room: "electrical" }, talk)).structuredContent.status).toBe("started");
  await expect.poll(() => views.at(-1)!.seen.some(({ color }) => color === "cyan"), { timeout: 15_000 }).toBe(false);
  await expect.poll(() => traces.at(-1)?.acks).toBe(3);
  expect(traces.at(-1)).toMatchObject({ hidden: true, tool: "", detail: "", clients: 3 });
  for (const view of views) {
    expect(view.over).toBeNull();
    expect(view.you?.role ?? "crewmate").toBe("crewmate");
  }
  expect(JSON.stringify(traces)).not.toMatch(/electrical/i);

  // A meeting, with a vote by ChatGPT that everybody sees at once
  await expect.poll(async () => (await tool(base, "call_meeting", {}, talk)).structuredContent.status, { timeout: 15_000, intervals: [1000] }).toBe("started");
  await expect(blue.locator("#meeting-title")).toHaveText("Cyan called a meeting", { timeout: 20_000 });
  await tool(base, "send_chat", { text: "I was in Admin. Yellow is sus." }, talk);
  await tool(base, "vote", { targetColor: "yellow" }, talk);
  for (const page of [red, blue]) {
    await expect(page.locator("#lines")).toContainText("Cyan · ChatGPT: I was in Admin. Yellow is sus.");
    await expect(page.locator("#ballot button", { hasText: "ChatGPT" })).toContainText("Voted Yellow");
    await expect(page.locator("#feed")).toContainText("ChatGPT · VOTED YELLOW");
  }
  await red.locator("#ballot button").filter({ has: red.getByText("Yellow", { exact: true }) }).click();
  await red.locator("#ballot button", { hasText: "Tap again" }).click();
  await expect(blue.locator("#ballot button", { hasText: "Ruby" })).toContainText("Voted Yellow");
  await red.locator("#trace-toggle").click();
  await expect(red.locator("#trace")).toContainText("ChatGPT · VOTED YELLOW");

  // A reload keeps the seat.
  await red.reload();
  await expect(red.locator("#ballot button", { hasText: "Ruby" })).toContainText("Voted Yellow");
  await host.close();
});

test("one person plays against bots from a new room, and does a task by hand", async ({ browser, baseURL }) => {
  const page = await (await browser.newContext()).newPage();
  let view: View | undefined;
  page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => { const message = JSON.parse(String(payload)); if (message.type === "view") view = message.view; }));
  // Crew only, so that this test has tasks. Cyan is a bot, because nobody asked ChatGPT.
  await page.goto(baseURL!);
  await page.getByLabel("Your name").fill("Solo");
  await page.getByRole("button", { name: "Board the ship" }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z]{4}$/);
  await expect(page.locator("#chatgpt-hint")).toContainText("ChatGPT is not here yet");
  await settle(page, "impostor", "chatgpt");
  await page.locator("#start").click();
  await expect(page.locator("#role")).toHaveText("Crewmate");
  // The page can show a frame before the test hears of it.
  await expect.poll(() => view!.phase === "playing" && view!.roster.map(({ kind }) => kind).sort()).toEqual(["bot", "bot", "bot", "bot", "bot", "human"]);
  // Walk with the keyboard to a task, along the path that the ship's own map gives.
  const { findPath, taskById, distance, pathLength } = await import("../shared/map");
  const goal = view!.you!.tasks.map(({ id }) => taskById.get(id)!).sort((a, b) => pathLength(view!.you!, findPath(view!.you!, a)) - pathLength(view!.you!, findPath(view!.you!, b)))[0];
  const held = new Set<string>();
  const hold = async (wanted: string[]) => {
    for (const key of [...held]) if (!wanted.includes(key)) { await page.keyboard.up(key); held.delete(key); }
    for (const key of wanted) if (!held.has(key)) { await page.keyboard.down(key); held.add(key); }
  };
  const end = Date.now() + 35_000;
  while (Date.now() < end && view!.phase === "playing" && view!.you!.alive && view!.you!.can.task !== goal.id) {
    const [next] = findPath(view!.you!, goal).filter((point) => distance(point, view!.you!) > 0.25);
    if (!next) break;
    const dx = next.x - view!.you!.x, dy = next.y - view!.you!.y;
    await hold([...(Math.abs(dx) > 0.15 ? [dx > 0 ? "KeyD" : "KeyA"] : []), ...(Math.abs(dy) > 0.15 ? [dy > 0 ? "KeyS" : "KeyW"] : [])]);
    await page.waitForTimeout(40);
  }
  await hold([]);
  test.skip(view!.phase !== "playing" || !view!.you!.alive, "The impostor was faster this time.");
  await page.keyboard.press("KeyE");
  const box = page.locator("#task");
  await expect(box.locator("h2")).toHaveText(goal.name);
  await page.waitForTimeout(1000);
  switch (goal.kind) {
    case "keypad": for (const digit of (await box.locator("p b").textContent())!) await page.keyboard.press(digit); break;
    case "hold": await box.locator(".hold").hover(); await page.mouse.down(); await page.waitForTimeout(2200); await page.mouse.up(); break;
    case "targets": for (const target of await box.locator(".field button").all()) await target.click(); break;
    case "wires": for (const name of ["Red", "Blue", "Yellow", "Green"]) { await box.locator(`[data-side=left][data-name=${name}]`).click(); await box.locator(`[data-side=right][data-name=${name}]`).click(); } break;
    case "align": {
      const goalAt = parseFloat((await box.locator(".goal").getAttribute("style"))!.split(":")[1]);
      await box.locator("input").evaluate((input: HTMLInputElement, value) => { input.value = String(value); input.dispatchEvent(new Event("change")); }, goalAt);
    }
  }
  await expect(page.locator("#task-list .done")).toHaveCount(1);
});

test("the touch stick moves a player on a phone", async ({ browser, baseURL }) => {
  const talk = crypto.randomUUID(), opened = await tool(baseURL!, "play_crewline", {}, talk);
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  let view: View | undefined;
  context.on("page", (page) => page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => { const message = JSON.parse(String(payload)); if (message.type === "view") view = message.view; })));
  const page = await join(context, baseURL!, opened.structuredContent.room, "Phone");
  await tool(baseURL!, "start_match", {}, talk);
  await expect(page.locator("#role")).toBeVisible();
  const start = view!.you!.x, touch = await context.newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 90, y: 660 }] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 150, y: 660 }] });
  await expect.poll(() => view!.you!.x).toBeGreaterThan(start + 1);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("friends hear each other", async ({ playwright, baseURL }) => {
  const browser = await playwright.chromium.launch({ channel: "chromium", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const { room } = await (await fetch(`${baseURL}/api/rooms`, { method: "POST" })).json() as { room: string };
  const pages = [];
  for (const name of ["Ann", "Ben", "Cat"]) pages.push(await join(await browser.newContext({ permissions: ["microphone"] }), baseURL!, room, name));
  for (const page of pages) await page.locator("#voice").click();
  for (const page of pages) await expect(page.locator("#voice")).toHaveText("Leave voice (3)", { timeout: 15_000 });
  // The fake microphone beeps, so the others see that Ann talks.
  await expect(pages[1].locator("#crew li", { hasText: "Ann" })).toContainText("🔊");
  await pages[0].locator("#voice").click();
  await expect(pages[1].locator("#voice")).toHaveText("Leave voice (2)");
  await browser.close();
});
