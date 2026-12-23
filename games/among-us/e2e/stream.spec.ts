import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { openHost, serveHost, tool } from "./support";

/** The colour of the frame around the role, in a picture that went through the encoder. */
async function roleColour(page: import("@playwright/test").Page) {
  const picture = await page.evaluate(() => (window as any).look() as Promise<string>);
  return page.evaluate(async (source) => {
    const image = new Image(); image.src = source; await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }), context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const [red, green] = context.getImageData(200, 16, 1, 1).data;
    return { width: image.width, height: image.height, colour: red > green + 40 ? "red" : green > red + 40 ? "green" : `${red},${green}` };
  }, picture);
}

for (const [impostor, colour] of [["chatgpt", "red"], ["not-chatgpt", "green"]] as const) {
  test(`ChatGPT sees its role (${impostor}) while the screen is covered for the host`, async ({ browser, baseURL }) => {
    const talk = crypto.randomUUID(), opened = await tool(baseURL!, "play_crewline", {}, talk);
    const { join } = await import("./support");
    const red = await join(await browser.newContext(), baseURL!, opened.structuredContent.room, "Ruby");
    await red.locator('[data-setting="impostor"]').selectOption(impostor);
    const page = await openHost(browser, baseURL!, opened), app = page.frameLocator("iframe");
    await expect(app.locator("#cover")).toBeVisible();
    await page.evaluate(() => (window as any).offer());
    await expect(app.locator("#live")).toHaveText("ChatGPT sees this screen");
    await red.locator("#start").click();
    await expect(red.locator("#role")).toBeVisible();
    await expect.poll(() => roleColour(page), { timeout: 10_000 }).toEqual({ width: 1280, height: 720, colour });

    // The page says nothing about the role, in text or in the picture on the screen.
    await expect(app.locator("#cover")).toBeVisible();
    await tool(baseURL!, "walk_to", { room: "storage" }, talk);
    await app.locator("#show-trace").check();
    await expect(app.locator("#trace")).toContainText("ChatGPT · ••••••");
    expect(await app.locator("body").innerText()).not.toMatch(/impostor|crewmate|storage/i);
    const heard = JSON.stringify(await page.evaluate(() => (window as any).heard));
    expect(heard).toContain("voice:say");
    expect(heard).not.toContain('"observation"');
    expect(heard).not.toMatch(/you are (the |an? )?(impostor|crewmate)/i);
    await app.locator("#hide").click();
    await expect(app.locator("#cover")).toBeHidden();
    await expect(app.locator("#trace")).toContainText("WALK TO STORAGE");
  });
}

/** Playwright keeps every tab awake. So this drives a plain Chromium, in which the tab of the App is really hidden. */
test("the video keeps running while the host plays in another tab", async ({ baseURL }) => {
  const talk = crypto.randomUUID(), opened = await tool(baseURL!, "play_crewline", {}, talk);
  const host = await serveHost(baseURL!, opened);
  const profile = await mkdtemp(path.join(tmpdir(), "crewline-"));
  // Without the mock, a new profile on a Mac asks the Keychain for a key, and loads nothing until it has an answer.
  const browser = spawn(chromium.executablePath(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--use-mock-keychain"], { stdio: ["ignore", "ignore", "pipe"] });
  try {
    const endpoint = await new Promise<string>((resolve) => browser.stderr.on("data", (data) => { const found = /ws:\/\/\S+/.exec(String(data)); if (found) resolve(found[0]); }));
    const socket = new WebSocket(endpoint), waiting = new Map<number, (result: any) => void>();
    await new Promise((resolve) => { socket.onopen = resolve; });
    socket.onmessage = ({ data }) => { const message = JSON.parse(data); waiting.get(message.id)?.(message.result ?? message); };
    let next = 1;
    const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((resolve) => { waiting.set(next, resolve); socket.send(JSON.stringify({ id: next++, method, params, sessionId })); });
    const { targetId } = await send("Target.createTarget", { url: host.url });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const evaluate = async (expression: string) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.value;
    await expect.poll(async () => {
      await evaluate("offer().catch(() => {})");
      return evaluate("peer?.connectionState");
    }, { timeout: 15_000, intervals: [1000] }).toBe("connected");
    await tool(baseURL!, "start_match", {}, talk);
    await evaluate("window.drawn = 0; (function count() { drawn++; requestAnimationFrame(count); })()");
    await send("Target.createTarget", { url: `${baseURL}/` });
    await expect.poll(() => evaluate("document.visibilityState")).toBe("hidden");
    await new Promise((resolve) => setTimeout(resolve, 500));
    const [drawn, frames] = [await evaluate("drawn"), await evaluate("decoded()")];
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const rate = (await evaluate("decoded()") - frames) / 4;
    console.log(`hidden tab: ${await evaluate("drawn") - drawn} animation frames, ${rate} video frames a second`);
    // The page itself draws nothing now.
    expect(await evaluate("drawn") - drawn).toBeLessThan(3);
    expect(rate).toBeGreaterThan(10);
    socket.close();
  } finally {
    browser.kill();
    host.close();
    await new Promise((resolve) => browser.exitCode === null ? browser.once("exit", resolve) : resolve(null));
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
