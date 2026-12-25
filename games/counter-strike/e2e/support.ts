import http from "node:http";
import type { Browser, BrowserContext, Page } from "@playwright/test";

export async function mcpCall(
  baseURL: string,
  method: string,
  params: Record<string, unknown> = {},
  session?: string,
) {
  const res = await fetch(`${baseURL}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: session ? { ...params, _meta: { "openai/session": session } } : params,
    }),
  });
  const text = await res.text();
  const line = text.startsWith("event:") ? text.split("\n").find((l) => l.startsWith("data:"))?.slice(5) ?? text : text;
  const parsed = JSON.parse(line);
  if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
  return parsed.result;
}

export const tool = (baseURL: string, name: string, args: Record<string, unknown> = {}, session?: string) =>
  mcpCall(baseURL, "tools/call", { name, arguments: args }, session);

export async function appHtml(baseURL: string): Promise<string> {
  const res = await mcpCall(baseURL, "resources/read", { uri: "ui://breachpoint/ai-pov.html" });
  return res.contents[0].text;
}

export async function joinPlayer(context: BrowserContext, baseURL: string, room: string, name: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${baseURL}/room/${room}`);
  await page.locator("#player-name").fill(name);
  await page.locator("#play-btn").click();
  await page.locator("#hud").waitFor({ state: "visible" });
  return page;
}

/** Lightweight MCP App + WebRTC stand-in host for stream E2E testing. */
export async function serveHost(baseURL: string, opened: any): Promise<{ url: string; close: () => void }> {
  const html = await appHtml(baseURL);
  const hostHtml = `<!doctype html><meta charset="utf-8"><title>Stand-in Host</title>
<style>body{margin:0;background:#090d18}iframe{width:960px;height:640px;border:0;display:block}video{width:640px;height:360px}</style>
<iframe id="app" src="/app"></iframe><video id="v" autoplay muted playsinline></video><script>
const result = ${JSON.stringify(opened).replaceAll("<", "\\u003c")};
const base = ${JSON.stringify(baseURL)};
const frame = document.getElementById("app");
window.heard = [];
addEventListener("message", ({ data, source }) => {
  if (source !== frame.contentWindow || data?.jsonrpc !== "2.0") return;
  const reply = (r) => source.postMessage({ jsonrpc: "2.0", id: data.id, result: r }, "*");
  if (data.method === "ui/initialize") reply({ protocolVersion: data.params.protocolVersion, hostInfo: { name: "test", version: "1" }, hostCapabilities: { message: { text: {} } }, hostContext: { displayMode: "inline" } });
  else if (data.method === "ui/notifications/initialized") source.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: result }, "*");
  else if (data.id !== undefined) reply({});
});
window.offer = async () => {
  const peer = window.peer = new RTCPeerConnection();
  const dc = peer.createDataChannel("mcp-realtime");
  dc.onmessage = ({ data }) => window.heard.push(JSON.parse(data));
  peer.ontrack = ({ track }) => { if (track.kind === "video") document.getElementById("v").srcObject = new MediaStream([track]); };
  peer.addTransceiver("video", { direction: "recvonly" });
  await peer.setLocalDescription(await peer.createOffer());
  await new Promise((r) => {
    if (peer.iceGatheringState === "complete") return r();
    const t = setTimeout(r, 1200);
    peer.addEventListener("icegatheringstatechange", () => { if (peer.iceGatheringState === "complete") { clearTimeout(t); r(); } });
  });
  const res = await fetch(base + "/mcp", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "realtime/open", params: { sourceId: "breachpoint-ai-pov", profile: "webrtc", offer: peer.localDescription.sdp, params: { seat: result._meta.seat } } })
  }).then(async (r) => {
    const t = await r.text();
    const line = t.startsWith("event:") ? t.split("\\n").find((l) => l.startsWith("data:"))?.slice(5) ?? t : t;
    return JSON.parse(line);
  });
  if (res.error) throw new Error(res.error.message);
  await peer.setRemoteDescription({ type: "answer", sdp: res.result.answer });
  return res.result;
};
window.frameInfo = () => {
  const v = document.getElementById("v");
  return { readyState: v.readyState, width: v.videoWidth, height: v.videoHeight, decoded: v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0 };
};
</script>`;

  const server = http.createServer((req, res) => {
    if (req.url === "/app") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    } else {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(hostHtml);
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

export async function openHost(browser: Browser, baseURL: string, opened: any) {
  const host = await serveHost(baseURL, opened);
  const page = await browser.newPage();
  await page.goto(host.url);
  page.on("close", () => host.close());
  return page;
}
