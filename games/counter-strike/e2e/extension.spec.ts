/**
 * Runs the real `chatgpt-channels-polyfill` Chrome extension against a stand-in chatgpt.com page.
 *
 *   POLYFILL_DIR=/path/to/extensions/chatgpt-channels-polyfill npx playwright test extension
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { appHtml, tool } from "./support";

const extension = process.env.POLYFILL_DIR ?? "";
test.skip(!extension || !existsSync(path.join(extension, "manifest.json")), "Set POLYFILL_DIR to chatgpt-channels-polyfill.");

const CHATGPT = `<!doctype html><meta charset="utf-8"><title>Stand-in ChatGPT</title>
<style>body{margin:0 0 0 24px;width:840px}iframe{width:800px;height:620px;border:0;display:block}#prompt-textarea{min-height:40px}#voice{width:480px;height:270px}</style>
<div id="chat"></div><form><div id="prompt-textarea" contenteditable="true"></div><button type="button" data-testid="send-button">Send</button></form><video id="voice" autoplay muted playsinline></video><script>
const sent = window.sent = [], box = document.querySelector("#prompt-textarea"), apps = [];
box.addEventListener("paste", (e) => { e.preventDefault(); box.textContent = e.clipboardData.getData("text/plain"); });
document.querySelector("button").onclick = () => { sent.push(box.textContent); box.textContent = ""; };
addEventListener("message", ({ data, source }) => {
  const app = apps.find(({ frame }) => frame.contentWindow === source);
  if (!app || data?.jsonrpc !== "2.0") return;
  const answer = (result) => source.postMessage({ jsonrpc: "2.0", id: data.id, result }, "*");
  if (data.method === "ui/initialize") answer({ protocolVersion: data.params.protocolVersion, hostInfo: { name: "stand-in", version: "1" }, hostCapabilities: { message: { text: {} }, updateModelContext: { text: {}, image: {} } }, hostContext: { displayMode: "inline" } });
  else if (data.method === "ui/notifications/initialized") source.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: app.result }, "*");
  else if (data.id !== undefined) answer({});
});
window.openApp = (result) => { const frame = document.createElement("iframe"); frame.src = "https://breachpoint.web-sandbox.oaiusercontent.com/"; apps.push({ frame, result }); document.querySelector("#chat").append(frame); };
window.startVoice = async () => {
  const [here, there] = [new RTCPeerConnection(), new RTCPeerConnection()]; window.there = there;
  here.onicecandidate = ({ candidate }) => there.addIceCandidate(candidate); there.onicecandidate = ({ candidate }) => here.addIceCandidate(candidate);
  there.ontrack = ({ track }) => { if (track.kind === "video") document.querySelector("#voice").srcObject = new MediaStream([track]); };
  here.addTrack(new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0]);
  here.addTransceiver("video", { direction: "sendonly" });
  await here.setLocalDescription(await here.createOffer()); await there.setRemoteDescription(here.localDescription);
  await there.setLocalDescription(await there.createAnswer()); await here.setRemoteDescription(there.localDescription);
};
window.voiceVideo = () => {
  const v = document.querySelector("#voice");
  return { ready: v.readyState, width: v.videoWidth, height: v.videoHeight };
};
</script>`;

const sandbox = (html: string) => `<!doctype html><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style><body><script>
const inner = document.createElement("iframe"); inner.setAttribute("sandbox", "allow-scripts allow-same-origin");
addEventListener("message", ({ data, source }) => { if (data?.jsonrpc !== "2.0") return; if (source === parent) inner.contentWindow.postMessage(data, "*"); else if (source === inner.contentWindow) parent.postMessage(data, "*"); });
const html = ${JSON.stringify(html).replaceAll("<", "\\u003c")};
document.body.append(inner); inner.contentDocument.open(); inner.contentDocument.write(html); inner.contentDocument.close();
</script>`;

test("ChatGPT Voice receives AGENT-1 live 3D POV via chatgpt-channels-polyfill", async ({ baseURL }) => {
  const session = crypto.randomUUID();
  const opened = await tool(baseURL!, "play_breachpoint", {}, session);
  const html = await appHtml(baseURL!);
  const profile = mkdtempSync(path.join(tmpdir(), "breachpoint-ext-"));
  const { version } = JSON.parse(readFileSync(path.join(extension, "manifest.json"), "utf8"));

  const browser = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    viewport: { width: 1280, height: 900 },
    permissions: ["microphone"],
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      "--autoplay-policy=no-user-gesture-required",
      "--disable-features=LocalNetworkAccessChecks",
    ],
  });

  try {
    await browser.route("https://chatgpt.com/**", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: CHATGPT,
        headers: {
          "content-security-policy":
            "default-src 'self' 'unsafe-inline' blob: data:; connect-src 'self'; frame-src https://*.oaiusercontent.com",
        },
      }),
    );
    await browser.route("https://*.web-sandbox.oaiusercontent.com/**", (route) =>
      route.fulfill({ contentType: "text/html; charset=utf-8", body: sandbox(html) }),
    );

    const page = await browser.newPage();
    await page.goto("https://chatgpt.com/");
    const panel = page.locator("#mcp-channels-hud-root");
    const openPanel = async () => {
      if (await panel.locator("#pill").isVisible()) await panel.locator("#pill").click();
    };
    await openPanel();
    await panel.locator("#input-url").fill(`${baseURL}/mcp`);
    await panel.locator("#btn-discover").click();
    await expect(panel.locator("#select-channel option")).toHaveCount(1);

    await page.evaluate(() => (window as any).startVoice());
    await page.evaluate((result) => (window as any).openApp(result), opened);
    await openPanel();
    await panel.locator("#btn-signal-attach").click({ timeout: 15_000 });

    const app = page.frames().find((f) => f.url().includes("oaiusercontent.com"))!.childFrames()[0];
    await expect(app.locator("#live")).toHaveText("ChatGPT sees AGENT-1's 3D POV", { timeout: 15_000 });

    await tool(baseURL!, "start_match", { mode: "tdm", bots_per_team: 2 }, session);
    await expect
      .poll(() => page.evaluate(() => (window as any).voiceVideo()), { timeout: 15_000 })
      .toMatchObject({ ready: expect.any(Number) });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const v = (window as any).voiceVideo();
            return v.ready >= 2 && v.width >= 320 && v.height >= 180;
          }),
        { timeout: 15_000 },
      )
      .toBe(true);

    const mod = await tool(baseURL!, "set_atmosphere", { atmosphere: "night_ops" }, session);
    expect(mod.structuredContent.status).toBe("ok");
    console.log(`extension ${version}: AGENT-1 3D POV attached & live in Voice`);
  } finally {
    await browser.close();
    rmSync(profile, { recursive: true, force: true });
  }
});
