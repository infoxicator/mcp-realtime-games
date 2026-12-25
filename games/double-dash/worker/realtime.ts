import { ProtocolError, ProtocolErrorCode, type ServerExtension } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { SOURCE_ID, parseRaceCode, type IceServer } from '../shared/protocol';

/**
 * The server side of the experimental `realtime` extension, for one WebRTC video source.
 * The contract is proposals/realtime/contract.md in github.com/infoxicator/mcp-ext-realtime.
 */
export const REALTIME = 'io.modelcontextprotocol/realtime';

const IceServerSchema = z.object({ urls: z.union([z.string(), z.array(z.string())]), username: z.string().optional(), credential: z.string().optional() });
const SourceSchema = z.object({
  id: z.string(), title: z.string(), description: z.string().optional(), profiles: z.array(z.enum(['webrtc', 'websocket'])),
  media: z.array(z.object({ kind: z.enum(['audio', 'video']), direction: z.enum(['server-to-host', 'host-to-server']) })).optional(),
  data: z.array(z.enum(['observations', 'app'])).optional(), iceServers: z.array(IceServerSchema).optional(),
});
const ParamsSchema = z.record(z.string(), z.unknown()).optional();

/** Video only. There are no observations, because the model has to look. */
export const KART_SOURCE: z.infer<typeof SourceSchema> = {
  id: SOURCE_ID, title: 'Live race view',
  description: 'What the driver sees: the 3D race with its mirror, warnings and item slots. There is no data about the race, only the picture.',
  profiles: ['webrtc'], media: [{ kind: 'video', direction: 'server-to-host' }], data: ['app'],
};

export interface Seat { race: string; key: string }
export interface RaceVideo {
  /** Without a seat, it is the race that the same person drives in another window. */
  call: (offer: string, seat?: Seat) => Promise<{ answer: string } | { error: string }>;
  iceServers: () => Promise<IceServer[] | undefined>;
}

const invalid = (message: string) => new ProtocolError(ProtocolErrorCode.InvalidParams, message);

function parseSeat(params: Record<string, unknown> | undefined): Seat | undefined {
  if (params?.race === undefined) return undefined;
  const race = parseRaceCode(params.race), { key } = params;
  if (!race || typeof key !== 'string' || !key || key.length > 64) throw invalid('Invalid race seat.');
  return { race, key };
}

export const realtimeExtension = (video: RaceVideo): ServerExtension => ({
  id: REALTIME,
  setup(context) {
    context.setRequestHandler('realtime/list', { params: z.object({}).optional(), result: z.object({ sources: z.array(SourceSchema) }) }, async () => {
      const iceServers = await video.iceServers();
      return { sources: [{ ...KART_SOURCE, ...(iceServers ? { iceServers } : {}) }] };
    });
    context.setRequestHandler('realtime/open', {
      params: z.object({ sourceId: z.string(), profile: z.enum(['webrtc', 'websocket']), offer: z.string().max(60_000).optional(), params: ParamsSchema }),
      result: z.object({ connectionId: z.string(), profile: z.literal('webrtc'), answer: z.string() }),
    }, async ({ sourceId, profile, offer, params }) => {
      if (sourceId !== SOURCE_ID || profile !== 'webrtc' || !offer) throw invalid('Unknown source, or no access to it.');
      const result = await video.call(offer, parseSeat(params));
      if ('error' in result) throw invalid(result.error);
      return { connectionId: 'rt_' + crypto.randomUUID(), profile: 'webrtc' as const, answer: result.answer };
    });
    // The host closes its end of the media connection too, and the race page follows that.
    context.setRequestHandler('realtime/close', { params: z.object({ connectionId: z.string() }), result: z.object({}) }, async () => ({}));
  },
});
