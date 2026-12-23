import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Browser, BrowserContext, Page } from "@playwright/test";

let id = 1;
export async function rpc(base: string, method: string, params: unknown = {}) {
  const response = await fetch(`${base}/mcp`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }),
  });
  const text = await response.text();
  return JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? text) as { result?: any; error?: { message: string } };
}
export interface ToolResult { content: { text: string }[]; isError?: boolean; structuredContent?: any; _meta?: any }
/** `session` is what ChatGPT sends to tell its conversations apart. */
export async function tool(base: string, name: string, args: unknown = {}, session?: string): Promise<ToolResult> {
  const { result, error } = await rpc(base, "tools/call", { name, arguments: args, ...(session && { _meta: { "openai/session": session } }) });
  if (error) throw new Error(error.message);
  return result;
}

export async function join(context: BrowserContext, base: string, room: string, name: string) {
  const page = await context.newPage();
  await page.goto(`${base}/room/${room}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Board the ship" }).click();
  await page.locator("#lobby").waitFor();
  return page;
}

const HOST = `<!doctype html><title>Host</title><style>body{margin:0;background:#fff}iframe{width:100%;height:740px;border:0}</style>
<iframe sandbox="allow-scripts"></iframe><video id="voice" autoplay muted playsinline hidden></video><script>
const frame = document.querySelector("iframe"), log = window.log = [], heard = window.heard = [];
addEventListener("message", ({ data, source }) => {
  if (data?.__mcpRealtime) return void log.push(data);
  if (source !== frame.contentWindow || data?.jsonrpc !== "2.0") return;
  const answer = (result) => source.postMessage({ jsonrpc: "2.0", id: data.id, result }, "*");
  if (data.method === "ui/initialize") answer({ protocolVersion: data.params.protocolVersion, hostInfo: { name: "test", version: "1" }, hostCapabilities: { message: { text: {} } }, hostContext: { displayMode: "inline" } });
  else if (data.method === "ui/notifications/initialized") source.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: window.result }, "*");
  else if (data.method === "ui/message") { heard.push({ chat: data.params.content[0].text }); answer({}); }
  else if (data.id !== undefined) answer({});
});
const begin = ({ html, opened }) => { window.result = opened; frame.srcdoc = html; };
fetch("/app").then((response) => response.json()).then(begin);
window.offer = async () => {
  const peer = window.peer = new RTCPeerConnection(), channel = peer.createDataChannel("mcp-realtime");
  peer.addTransceiver("video", { direction: "recvonly" });
  channel.onmessage = ({ data }) => heard.push(JSON.parse(data));
  peer.ontrack = ({ track }) => { document.querySelector("#voice").srcObject = new MediaStream([track]); };
  await peer.setLocalDescription();
  await new Promise((done) => peer.iceGatheringState === "complete" ? done() : (peer.onicegatheringstatechange = () => peer.iceGatheringState === "complete" && done()));
  const { result, error } = await (await fetch("/open", { method: "POST", body: peer.localDescription.sdp })).json();
  if (error) throw new Error(error.message);
  await peer.setRemoteDescription({ type: "answer", sdp: result.answer });
};
window.decoded = async () => { let frames = 0; (await peer.getStats()).forEach((entry) => { if (entry.type === "inbound-rtp" && entry.kind === "video") frames = entry.framesDecoded ?? 0; }); return frames; };
window.look = async () => {
  // From the track, because a <video> in a hidden tab does not paint.
  const track = document.querySelector("#voice").srcObject.getVideoTracks()[0].clone();
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  const { value } = await reader.read(), canvas = document.createElement("canvas");
  canvas.width = value.displayWidth; canvas.height = value.displayHeight; canvas.getContext("2d").drawImage(value, 0, 0);
  value.close(); void reader.cancel(); track.stop();
  return canvas.toDataURL("image/png");
};
</script>`;

/** The policy that ChatGPT builds from the resource. */
export async function appHtml(base: string) {
  const { result } = await rpc(base, "resources/read", { uri: "ui://crewline/cyan-pov.html" });
  const [{ text, _meta }] = result.contents;
  const policy = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src ${_meta.ui.csp.connectDomains.join(" ")}`;
  return (text as string).replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);
}

/**
 * A small MCP Apps host on its own port. The App runs in a sandboxed frame, as in ChatGPT, and `window.offer()` does what
 * the extension does: it opens the source over MCP, and plays the video.
 */
export async function serveHost(base: string, opened: ToolResult) {
  const html = await appHtml(base);
  const server = createServer(async (request, response) => {
    if (request.url === "/") return response.setHeader("Content-Type", "text/html").end(HOST);
    if (request.url === "/app") return response.end(JSON.stringify({ html, opened }));
    if (request.url !== "/open") return response.writeHead(404).end();
    let offer = "";
    for await (const part of request) offer += part;
    response.end(JSON.stringify(await rpc(base, "realtime/open", { sourceId: "crewline-cyan-pov", profile: "webrtc", offer, params: { seat: opened._meta.seat } })));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => server.close() };
}
export async function openHost(browser: Browser, base: string, opened: ToolResult): Promise<Page> {
  const host = await serveHost(base, opened);
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 760 } })).newPage();
  page.on("close", host.close);
  await page.goto(host.url);
  await page.frameLocator("iframe").locator("#start").waitFor();
  return page;
}
export const saveFrame = async (page: Page, path: string) => {
  const data = await page.evaluate(() => (window as any).look() as string);
  await (await import("node:fs/promises")).writeFile(path, Buffer.from(data.split(",")[1], "base64"));
};
