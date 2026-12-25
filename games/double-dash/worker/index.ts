import { WebStandardStreamableHTTPServerTransport, createMcpHandler, isLegacyRequest } from '@modelcontextprotocol/server';
import { newRaceCode, parseRaceCode } from '../shared/protocol';
import { address, chatSeats, networkSeat, turnServers, type Env } from './env';
import { createKartMcp, type Meta } from './mcp';

export { RaceRoom, SeatBook } from './race-room';

const BODY_LIMIT = 256 * 1024;
const NO_RACE = 'I do not know which race this is. Open one with open_race, or ask the driver for the six-character code and call join_race.';
const cors = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const room = (env: Env, race: string) => env.RACES.get(env.RACES.idFromName(race));
const seat = (env: Env, name: string) => env.SEATS.get(env.SEATS.idFromName(name));

async function openRace(env: Env, headers: Headers) {
  if (!(await env.NEW_RACES.limit({ key: address(headers) })).success) return { error: 'Too many new races. Wait a minute.' };
  for (let attempt = 0; attempt < 5; attempt++) {
    const race = newRaceCode(), created = await room(env, race).create();
    if (created) return { race, key: created.key };
  }
  return { error: 'Could not open a race. Try again.' };
}

/** The race of this chat, or else the one on the same network. ChatGPT's own servers never drive, so the last only helps local clients. */
async function currentRace(env: Env, headers: Headers, meta: Meta) {
  for (const name of [...await chatSeats(meta), await networkSeat(headers)]) {
    const race = await seat(env, name).race();
    if (race) return race;
  }
  return null;
}

/** Where this server is for the outside. A tunnel to a local server speaks https in front and http behind. */
function publicOrigin(request: Request) {
  const url = new URL(request.url);
  if (request.headers.get('X-Forwarded-Proto') === 'https') url.protocol = 'https:';
  return url.origin;
}

async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: cors });
  const body = await request.text();
  if (body.length > BODY_LIMIT) return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'The request is too large.' } }, { status: 413, headers: cors });
  const origin = publicOrigin(request), { headers } = request;
  const driven = async () => seat(env, await networkSeat(headers)).race();
  const sitDown = async (race: string, meta: Meta) => { await Promise.all((await chatSeats(meta)).map(name => seat(env, name).take(race))); };
  const factory = () => createKartMcp(origin, {
    html: async () => {
      const page = await env.ASSETS.fetch(new Request(new URL('/mcp-app.html', request.url)));
      if (!page.ok) throw new Error('The race app is unavailable.');
      return page.text();
    },
    open: async meta => {
      const opened = await openRace(env, headers);
      if ('race' in opened) await sitDown(opened.race!, meta);
      return opened as { race: string; key: string } | { error: string };
    },
    join: async (value, meta) => {
      const race = parseRaceCode(value);
      if (!(await env.COMMANDS.limit({ key: 'join:' + address(headers) })).success) return { error: 'Too many tries. Wait a minute.' };
      if (!race || !await room(env, race).exists()) return { error: 'No race has this code. Ask the driver to read it again.' };
      await sitDown(race, meta);
      return { race };
    },
    act: async (action, input, meta) => {
      const race = input.race === undefined ? await currentRace(env, headers, meta) : parseRaceCode(input.race);
      if (!race) return { error: input.race === undefined ? NO_RACE : 'This is not a race code.' };
      if (!(await env.COMMANDS.limit({ key: 'act:' + race })).success) return { error: 'Too many commands. Wait a moment.' };
      return room(env, race).act(action, input.command_id);
    },
    video: {
      call: async (offer, given) => {
        const race = given?.race ?? await driven();
        return race ? room(env, race).call(offer, given?.key) : { error: 'Nobody is driving now. Open the race first.' };
      },
      // Relays cost money, so only for somebody who drives.
      iceServers: async () => env.CF_TURN_KEY_ID && await driven() ? turnServers(env) : undefined,
    },
  });

  const parsed: unknown = (() => { try { return JSON.parse(body); } catch { return null; } })();
  const forwarded = new Request(request.url, { method: 'POST', headers, body });
  let response: Response;
  if (await isLegacyRequest(forwarded, parsed)) {
    const server = factory(), transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try { await server.connect(transport); response = await transport.handleRequest(forwarded); } finally { await server.close(); }
  } else response = await createMcpHandler(factory, { legacy: 'reject' }).fetch(forwarded);
  const answer = new Headers(response.headers);
  for (const [name, value] of Object.entries(cors)) answer.set(name, value);
  answer.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, headers: answer });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/health') return json({ ok: true, game: 'Tandem Turbo' });
    if (pathname === '/mcp') return handleMcp(request, env);
    if (pathname === '/api/races') {
      if (request.method !== 'POST') return json({ error: 'Use POST' }, 405);
      if (request.headers.get('Origin') !== publicOrigin(request)) return json({ error: 'Same origin only' }, 403);
      const opened = await openRace(env, request.headers);
      return json(opened, 'error' in opened ? 429 : 200);
    }
    const socket = /^\/api\/races\/([^/]+)\/ws$/.exec(pathname);
    if (socket) {
      const race = parseRaceCode(socket[1]);
      if (!race) return json({ error: 'Not a race code' }, 404);
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'WebSocket only' }, 426);
      return room(env, race).fetch(request);
    }
    if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    const asset = await env.ASSETS.fetch(request);
    if (!pathname.startsWith('/assets/')) return asset;
    // The app in ChatGPT runs on another origin, and loads its scripts and fonts from here.
    const headers = new Headers(asset.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    if (asset.ok) headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    return new Response(asset.body, { status: asset.status, headers });
  },
} satisfies ExportedHandler<Env>;
