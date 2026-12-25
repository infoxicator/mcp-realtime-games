import { McpServer } from '@modelcontextprotocol/server';
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { SOURCE_ID, type BackseatAction } from '../shared/protocol';
import { CO_DRIVER } from '../shared/co-driver';
import { REALTIME, realtimeExtension, type RaceVideo } from './realtime';
import type { Outcome } from './race-room';

export const WIDGET_URI = 'ui://tandem-turbo/race.html';

export interface Gateway {
  video: RaceVideo;
  open: (meta: Meta) => Promise<{ race: string; key: string } | { error: string }>;
  join: (race: string, meta: Meta) => Promise<{ race: string } | { error: string }>;
  act: (action: BackseatAction, input: { race?: string; command_id?: string }, meta: Meta) => Promise<Outcome | { error: string }>;
  html: () => Promise<string>;
}
export type Meta = Record<string, unknown> | undefined;

const text = (value: string) => [{ type: 'text' as const, text: value }];
const failed = (message: string) => ({ isError: true, content: text(message) });

const common = {
  race: z.string().max(40).optional().describe('The six-character race code. Leave it out in the chat that opened or joined the race.'),
  command_id: z.string().regex(/^[\w-]{1,64}$/).optional().describe('Only for a retry: a repeated ID never acts twice.'),
};
/** They change a game and nothing else, and the same command ID never acts twice. */
const annotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export function createKartMcp(origin: string, gateway: Gateway) {
  const server = new McpServer({ name: 'Tandem Turbo', version: '1.0.0' }, { extensions: [realtimeExtension(gateway.video)], instructions: CO_DRIVER });

  registerAppTool(server, 'open_race', {
    title: 'Open a race',
    description: 'Opens a kart race in the chat for the user to drive. You ride in the back seat and work the items. Use it when the user wants to race with you.',
    inputSchema: z.strictObject({
      track: z.enum(['island', 'sunset']).default('island').describe('island is Comet Cove on a bright day. sunset is Sundown Run, the same island the other way round at dusk.'),
      laps: z.number().int().min(1).max(9).default(3),
    }),
    _meta: { ui: { resourceUri: WIDGET_URI }, 'openai/outputTemplate': WIDGET_URI, 'openai/toolInvocation/invoking': 'Rolling out the kart…', 'openai/toolInvocation/invoked': 'Kart is on the grid' },
    annotations: { ...annotations },
  }, async ({ track, laps }, context) => {
    const opened = await gateway.open(metaOf(context));
    if ('error' in opened) return failed(opened.error);
    return {
      content: text(`The race is open. The driver starts it in the app. Your tools already work for it.\n\n${CO_DRIVER}`),
      structuredContent: { race: opened.race, track, laps },
      // Only for the app and the host. The model does not need the driver's key.
      _meta: { origin, race: opened.race, key: opened.key, track, laps, [REALTIME]: { sourceId: SOURCE_ID, params: { race: opened.race, key: opened.key } } },
    };
  });

  server.registerTool('join_race', {
    title: 'Take the back seat',
    description: 'Takes the back seat of a race that is open in a browser window. The driver reads out the six-character code on their screen.',
    inputSchema: z.strictObject({ race: z.string().max(40).describe('The six-character race code.') }),
    outputSchema: z.object({ race: z.string() }), annotations,
  }, async ({ race }, context) => {
    const joined = await gateway.join(race, metaOf(context));
    if ('error' in joined) return failed(joined.error);
    return { content: text(`You are in the back seat of race ${joined.race}.\n\n${CO_DRIVER}`), structuredContent: joined };
  });

  const outcome = z.object({
    command_id: z.string(), applied: z.boolean(), detail: z.string(),
    transport_ms: z.number().nullable().describe('WebSocket round trip to the race page.'), repeated: z.literal(true).optional(),
  });
  function backseat<Shape extends z.ZodRawShape>(name: string, title: string, description: string, shape: Shape, action: (input: z.infer<z.ZodObject<Shape>>) => BackseatAction) {
    server.registerTool(name, { title, description, inputSchema: z.strictObject({ ...shape, ...common }), outputSchema: outcome, annotations }, async (input, context) => {
      const { race, command_id } = input as { race?: string; command_id?: string };
      const result = await gateway.act(action(input as z.infer<z.ZodObject<Shape>>), { race, command_id }, metaOf(context));
      if ('error' in result) return failed(result.error);
      return { content: text(`${result.applied ? 'Done' : 'Not done'}: ${result.detail}`), structuredContent: { ...result } };
    });
  }

  backseat('fire_item', 'Fire the ready item', 'Fires the item in the READY slot: a COMET, a BOUNCER or a SLICK. Forward is for a rival ahead, backward for one behind. A comet finds its own target.',
    { direction: z.enum(['forward', 'backward']) }, ({ direction }) => ({ tool: 'fire_item', direction: direction as 'forward' | 'backward' }));
  backseat('drop_defense', 'Drop a defense', 'Trails a SLICK, BOUNCER or COMET behind the kart for some seconds. It stops one comet from behind. Finds the item in either slot.', {}, () => ({ tool: 'drop_defense' }));
  backseat('use_boost', 'Boost', 'Uses a BOOST item from either slot, for a straight, an overtake or the boost gate.', {}, () => ({ tool: 'use_boost' }));
  backseat('swap_items', 'Swap items', 'Swaps the READY and SPARE slots.', {}, () => ({ tool: 'swap_items' }));
  backseat('slide_attack', 'Slide attack', 'Leans out of the kart to bash a rival who is right next to it. Can steal their item. Needs no item.',
    { side: z.enum(['left', 'right']) }, ({ side }) => ({ tool: 'slide_attack', side: side as 'left' | 'right' }));
  backseat('check_link', 'Check the link', 'Lights up the whole Player 2 controller on the driver\'s screen, and changes nothing in the race. Use it to test that your tools work, also during a voice call.', {}, () => ({ tool: 'check_link' }));

  registerAppResource(server, 'Tandem Turbo race', WIDGET_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => {
    // Vite writes relative links, and the host shows the page on its own origin.
    const html = (await gateway.html()).replace(/(src|href)="\.\/assets\//g, `$1="${origin}/assets/`);
    const connectDomains = [origin, origin.replace(/^http/, 'ws')], resourceDomains = [origin];
    return { contents: [{ uri: WIDGET_URI, mimeType: RESOURCE_MIME_TYPE, text: html, _meta: {
      ui: { prefersBorder: false, csp: { connectDomains, resourceDomains } },
      'openai/widgetDescription': 'A live 3D kart race. The user drives, and you work the items from the back seat.',
      'openai/widgetCSP': { connect_domains: connectDomains, resource_domains: resourceDomains },
    } }] };
  });
  return server;
}

/** Where the SDK puts a request's `_meta` differs between its protocol generations. */
function metaOf(context: unknown): Meta {
  const { mcpReq, _meta } = context as { mcpReq?: { _meta?: Record<string, unknown> }; _meta?: Record<string, unknown> };
  return mcpReq?._meta ?? _meta;
}
