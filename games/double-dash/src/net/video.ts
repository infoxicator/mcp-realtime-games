import type { IceServer } from '../../shared/protocol';

const STREAM = { width: 960, height: 540, fps: 15, bitrate: 2_000_000 };
/** The label that the `realtime` extension gives its data channel. */
const DATA_CHANNEL = 'mcp-realtime';
const GATHER_MS = 1500;

export interface VideoStatus { live: boolean; fps: number; kbps: number }
type Say = (text: string, options: { brief?: boolean; ttlMs: number }) => void;

/** Sends the picture of the race straight from this page to the voice host. The server only passes on the handshake. */
export class VideoLine {
  readonly status: VideoStatus = { live: false, fps: 0, kbps: 0 };
  private line: { peer: RTCPeerConnection; channel?: RTCDataChannel; meter?: ReturnType<typeof setInterval> } | undefined;
  private view: { context: CanvasRenderingContext2D; track: MediaStreamTrack } | undefined;
  private drawnAt = 0;

  /** `greet` runs when a host has connected. What it says goes to the voice model as a message. */
  constructor(private readonly greet: (say: Say) => void) {}

  /** The newest host takes over. */
  async answer({ sdp, iceServers }: { sdp: string; iceServers?: IceServer[] }): Promise<string> {
    this.hangUp();
    const peer = new RTCPeerConnection({ iceServers: iceServers ?? [{ urls: 'stun:stun.cloudflare.com:3478' }] }), line: NonNullable<typeof this.line> = this.line = { peer };
    const ended = () => { if (this.line === line) this.hangUp(); };
    try {
      peer.ondatachannel = ({ channel }) => {
        if (channel.label !== DATA_CHANNEL || line.channel) return channel.close();
        line.channel = channel;
        channel.onclose = ended;
        if (channel.readyState === 'open') this.greet(this.say); else channel.onopen = () => this.greet(this.say);
      };
      peer.onconnectionstatechange = () => {
        if (this.line !== line) return;
        this.status.live = peer.connectionState === 'connected';
        if (peer.connectionState === 'failed' || peer.connectionState === 'closed') ended();
      };
      await peer.setRemoteDescription({ type: 'offer', sdp });
      const video = peer.getTransceivers().find(({ receiver }) => receiver.track.kind === 'video');
      if (!video) throw new Error('The offer has no video line.');
      // Only VP8, which every host can read, and which keeps the answer short.
      const codecs = RTCRtpReceiver.getCapabilities('video')?.codecs.filter(({ mimeType }) => /^video\/(vp8|rtx)$/i.test(mimeType));
      if (codecs?.length) video.setCodecPreferences(codecs);
      video.direction = 'sendonly';
      await video.sender.replaceTrack(this.openView());
      await peer.setLocalDescription();
      const parameters = video.sender.getParameters();
      for (const encoding of parameters.encodings) encoding.maxBitrate = STREAM.bitrate;
      // The words must stay readable. A lost frame is no problem.
      parameters.degradationPreference = 'maintain-resolution';
      await video.sender.setParameters(parameters).catch(() => {});
      if (peer.iceGatheringState !== 'complete') await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, GATHER_MS);
        peer.addEventListener('icegatheringstatechange', () => { if (peer.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } });
      });
      if (this.line !== line) throw new Error('Another host connected.');
      this.measure(line);
      return peer.localDescription!.sdp;
    } catch (error) { ended(); throw error; }
  }

  private openView() {
    const canvas = document.createElement('canvas');
    canvas.width = STREAM.width; canvas.height = STREAM.height;
    const context = canvas.getContext('2d', { alpha: false })!;
    // Without a first frame, a host that joins early gets no video at all.
    context.fillRect(0, 0, STREAM.width, STREAM.height);
    const track = canvas.captureStream(STREAM.fps).getVideoTracks()[0];
    track.contentHint = 'motion';
    this.view = { context, track };
    return track;
  }

  /** What really leaves this page, from WebRTC's own counters. */
  private measure(line: NonNullable<typeof this.line>) {
    let last: { at: number; bytes: number; frames: number } | undefined;
    line.meter = setInterval(async () => {
      const report = await line.peer.getStats().catch(() => null);
      report?.forEach(entry => {
        if (entry.type !== 'outbound-rtp' || entry.kind !== 'video') return;
        const now = { at: entry.timestamp as number, bytes: entry.bytesSent as number, frames: (entry.framesSent as number | undefined) ?? 0 };
        if (last && now.at > last.at) {
          const seconds = (now.at - last.at) / 1000;
          this.status.fps = Math.round((now.frames - last.frames) / seconds);
          this.status.kbps = Math.round((now.bytes - last.bytes) * 8 / 1000 / seconds);
        }
        last = now;
      });
    }, 1000);
  }

  /** A host with the user's permission gives this to Voice as a message. All others ignore it. */
  readonly say: Say = (text, { brief, ttlMs }) => {
    const channel = this.line?.channel;
    if (channel?.readyState === 'open') channel.send(JSON.stringify({ kind: 'app', payload: { type: 'voice:say', text, ...(brief ? { brief } : {}), ttlMs } }));
  };

  /** Call this right after the scene is drawn, because a WebGL canvas is empty later. */
  show(now: number, ...layers: HTMLCanvasElement[]) {
    if (!this.view || now - this.drawnAt < 1000 / STREAM.fps - 4) return;
    this.drawnAt = now;
    for (const layer of layers) this.view.context.drawImage(layer, 0, 0, STREAM.width, STREAM.height);
  }

  hangUp() {
    const { line } = this;
    if (!line) return;
    this.line = undefined;
    clearInterval(line.meter);
    if (line.channel?.readyState === 'open') try { line.channel.send(JSON.stringify({ kind: 'ended', reason: 'source_ended' })); } catch { /* The host sees the connection close. */ }
    this.view?.track.stop(); this.view = undefined;
    // Closing at once would drop the message.
    setTimeout(() => line.peer.close(), 200);
    Object.assign(this.status, { live: false, fps: 0, kbps: 0 });
  }
}
