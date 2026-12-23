/**
 * The real `chatgpt-channels-polyfill`, with a stand-in for chatgpt.com: a strict policy, the App two frames deep on
 * oaiusercontent.com, a message box, and a Voice call with an empty video line. It cannot show that the real site works the same.
 *
 *   POLYFILL_DIR=/path/to/extensions/chatgpt-channels-polyfill npx playwright test extension
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { appHtml, tool } from "./support";

const extension = process.env.POLYFILL_DIR ?? "";
test.skip(!extension || !existsSync(path.join(extension, "manifest.json")), "Set POLYFILL_DIR to the extension.");

const CHATGPT = `<!doctype html><meta charset="utf-8"><title>Stand-in</title><style>body{margin:0 0 0 24px;width:820px}iframe{width:800px;height:640px;border:0;display:block}#prompt-textarea{min-height:40px}#voice{width:480px;height:270px}</style>
<div id="chat"></div><form><div id="prompt-textarea" contenteditable="true"></div><button type="button" data-testid="send-button">Send</button></form><video id="voice" autoplay muted playsinline></video><script>
const sent = window.sent = [], box = document.querySelector("#prompt-textarea"), apps = [];
box.addEventListener("paste", (event) => { event.preventDefault(); box.textContent = event.clipboardData.getData("text/plain"); });
document.querySelector("button").onclick = () => { sent.push(box.textContent); box.textContent = ""; };
addEventListener("message", ({ data, source }) => {
  const app = apps.find(({ frame }) => frame.contentWindow === source);
  if (!app || data?.jsonrpc !== "2.0") return;
  const answer = (result) => source.postMessage({ jsonrpc: "2.0", id: data.id, result }, "*");
  if (data.method === "ui/initialize") answer({ protocolVersion: data.params.protocolVersion, hostInfo: { name: "stand-in", version: "1" }, hostCapabilities: { message: { text: {} }, updateModelContext: { text: {}, image: {} } }, hostContext: { displayMode: "inline" } });
  else if (data.method === "ui/notifications/initialized") source.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: app.result }, "*");
  else if (data.id !== undefined) answer({});
});
window.openApp = (result) => { const frame = document.createElement("iframe"); frame.src = "https://crewline.web-sandbox.oaiusercontent.com/"; apps.push({ frame, result }); document.querySelector("#chat").append(frame); };
window.startVoice = async () => {
  const [here, there] = [new RTCPeerConnection(), new RTCPeerConnection()]; window.there = there;
  here.onicecandidate = ({ candidate }) => there.addIceCandidate(candidate); there.onicecandidate = ({ candidate }) => here.addIceCandidate(candidate);
  there.ontrack = ({ track }) => { if (track.kind === "video") document.querySelector("#voice").srcObject = new MediaStream([track]); };
  here.addTrack(new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0]);
  here.addTransceiver("video", { direction: "sendonly" });
  await here.setLocalDescription(await here.createOffer()); await there.setRemoteDescription(here.localDescription);
  await there.setLocalDescription(await there.createAnswer()); await here.setRemoteDescription(there.localDescription);
};
window.role = () => { const video = document.querySelector("#voice"); if (video.readyState < 2) return ""; const canvas = document.createElement("canvas"); canvas.width = 1280; canvas.height = 720; const context = canvas.getContext("2d"); context.drawImage(video, 0, 0, 1280, 720); const [red, green] = context.getImageData(200, 16, 1, 1).data; return red > green + 40 ? "red" : green > red + 40 ? "green" : red + "," + green; };
</script>`;
const sandbox = (html: string) => `<!doctype html><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style><body><script>
const inner = document.createElement("iframe"); inner.setAttribute("sandbox", "allow-scripts allow-same-origin");
addEventListener("message", ({ data, source }) => { if (data?.jsonrpc !== "2.0") return; if (source === parent) inner.contentWindow.postMessage(data, "*"); else if (source === inner.contentWindow) parent.postMessage(data, "*"); });
const html = ${JSON.stringify(html).replaceAll("<", "\\u003c")};
document.body.append(inner); inner.contentDocument.open(); inner.contentDocument.write(html); inner.contentDocument.close();
</script>`;

test("Voice gets CYAN's screen, and can play from the first minute", async ({ baseURL }) => {
  const talk = crypto.randomUUID(), opened = await tool(baseURL!, "play_crewline", {}, talk), html = await appHtml(baseURL!);
  const profile = mkdtempSync(path.join(tmpdir(), "crewline-extension-"));
  const { version } = JSON.parse(readFileSync(path.join(extension, "manifest.json"), "utf8"));
  const browser = await chromium.launchPersistentContext(profile, {
    channel: "chromium", viewport: { width: 1280, height: 900 }, permissions: ["microphone"],
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--autoplay-policy=no-user-gesture-required",
      // Here the room is on this computer. In real use it has a public address.
      "--disable-features=LocalNetworkAccessChecks"],
  });
  try {
    await browser.route("https://chatgpt.com/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: CHATGPT,
      headers: { "content-security-policy": "default-src 'self' 'unsafe-inline' blob: data:; connect-src 'self'; frame-src https://*.oaiusercontent.com" } }));
    await browser.route("https://*.web-sandbox.oaiusercontent.com/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: sandbox(html) }));
    const page = await browser.newPage();
    await page.goto("https://chatgpt.com/");
    const panel = page.locator("#mcp-channels-hud-root");
    const open = async () => { if (await panel.locator("#pill").isVisible()) await panel.locator("#pill").click(); };
    await open();
    await panel.locator("#input-url").fill(`${baseURL}/mcp`);
    await panel.locator("#btn-discover").click();
    await expect(panel.locator("#select-channel option")).toHaveCount(1);
    await page.evaluate(() => (window as any).startVoice());

    await page.evaluate((result) => (window as any).openApp(result), opened);
    await open();
    await panel.locator("#btn-signal-attach").click({ timeout: 15_000 });
    const app = page.frames().find((frame) => frame.url().includes("oaiusercontent.com"))!.childFrames()[0];
    await expect(app.locator("#live")).toHaveText("ChatGPT sees this screen", { timeout: 15_000 });
    const mayTalk = panel.locator("#check-speaks");
    if (await mayTalk.count()) { await open(); await mayTalk.check(); }

    await tool(baseURL!, "start_match", {}, talk);
    // Voice sees the role, and the person in front of the screen does not.
    await expect.poll(() => page.evaluate(() => (window as any).role()), { timeout: 15_000 }).toMatch(/red|green/);
    await expect(app.locator("#cover")).toBeVisible();
    const { structuredContent } = await tool(baseURL!, "walk_to", { room: "admin" }, talk);
    expect(structuredContent.status).toBe("started");
    if (await mayTalk.count()) await expect.poll(() => page.evaluate(() => (window as any).sent.join("\n")), { timeout: 15_000 }).toContain("GAME:");
    console.log(`extension ${version}: attached, video in Voice${await mayTalk.count() ? ", and the game invited ChatGPT to speak" : ""}`);
  } finally {
    await browser.close();
    rmSync(profile, { recursive: true, force: true });
  }
});
