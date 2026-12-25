import { WebStandardStreamableHTTPServerTransport, createMcpHandler, isLegacyRequest } from "@modelcontextprotocol/server";
import { ROOM_CODE, arenaOf, type Env } from "./env";
import { createMcp, openRoom } from "./mcp";
export { Arena } from "./arena";

const MCP_BODY_LIMIT = 256 * 1024;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name",
};

async function handleMcp(request: Request, env: Env, origin: string, mayCreate: () => Promise<boolean>) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return new Response("Use POST.", { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });

  const body = await request.arrayBuffer();
  if (body.byteLength > MCP_BODY_LIMIT) return new Response("Too large.", { status: 413, headers: CORS });

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(body));
  } catch {
    // Transport responds with JSON-RPC parse error
  }

  const copy = new Request(request.url, { method: "POST", headers: request.headers, body, signal: request.signal });
  const factory = () => createMcp(origin, env, mayCreate);
  let response: Response;

  if (await isLegacyRequest(copy, parsed)) {
    const server = factory();
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      response = await transport.handleRequest(copy);
    } finally {
      await server.close();
    }
  } else {
    response = await createMcpHandler(factory, { legacy: "reject" }).fetch(copy);
  }

  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (request.headers.get("X-Forwarded-Proto") === "https") url.protocol = "https:";
    const { origin, pathname } = url;
    const mayCreate = async () =>
      (await env.ROOM_CREATION.limit({ key: request.headers.get("CF-Connecting-IP") ?? "local" })).success;

    if (pathname === "/mcp") return handleMcp(request, env, origin, mayCreate);
    if (pathname === "/health") return json({ ok: true });

    if (pathname === "/api/rooms" && request.method === "POST") {
      if (!(await mayCreate())) return json({ error: "Too many new rooms. Wait a minute." }, 429);
      return json({ room: await openRoom(env) });
    }

    const match = /^\/api\/rooms\/([A-Za-z]{4})(?:\/(ws))?$/.exec(pathname);
    if (match) {
      const code = match[1].toUpperCase();
      if (!ROOM_CODE.test(code)) return json({ error: "Invalid room code." }, 400);
      const arena = arenaOf(env, code);
      if (match[2] === "ws") return arena.fetch(request);
      return (await arena.exists()) ? json({ room: code }) : json({ error: "There is no such room." }, 404);
    }

    if (/^\/room\/[A-Za-z]{4}\/?$/.test(pathname) || pathname === "/") {
      return env.ASSETS.fetch(new Request(`${origin}/`, request));
    }
    if (pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
