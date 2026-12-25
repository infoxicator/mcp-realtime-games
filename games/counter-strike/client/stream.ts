import type { ClientMessage, IceServer, ServerMessage } from "../shared/protocol";
import type { Prompt } from "./prompts";

const FPS = 15;
const BITRATE = 2_800_000;
const GATHER_MS = 1500;
const DATA_CHANNEL = "mcp-realtime";

interface FrameTrack extends MediaStreamTrack {
  writable: WritableStream<VideoFrame>;
}

declare const MediaStreamTrackGenerator: { new (options: { kind: "video" }): FrameTrack } | undefined;

interface Feed {
  track: MediaStreamTrack;
  push: (canvas: HTMLCanvasElement) => void;
}

function openFeed(canvas: HTMLCanvasElement): Feed {
  if (typeof MediaStreamTrackGenerator === "undefined") {
    const [track] = canvas.captureStream(FPS).getVideoTracks();
    return { track, push: () => {} };
  }
  const track = new MediaStreamTrackGenerator({ kind: "video" });
  const writer = track.writable.getWriter();
  return {
    track,
    push(source) {
      if (writer.desiredSize !== null && writer.desiredSize <= 0) return;
      const frame = new VideoFrame(source, { timestamp: Math.round(performance.now() * 1000) });
      writer.write(frame).catch(() => frame.close());
    },
  };
}

/** AGENT-1's end of the WebRTC video stream to ChatGPT Voice (`io.modelcontextprotocol/realtime`). */
export function createStream(
  canvas: HTMLCanvasElement,
  options: { send: (message: ClientMessage) => void; onChange: (live: boolean) => void },
) {
  let line: { peer: RTCPeerConnection; channel?: RTCDataChannel; feed?: Feed } | undefined;
  let live = false;
  let pushedAt = 0;
  let frames = 0;

  function setLive(next: boolean) {
    if (live !== next) {
      live = next;
      options.onChange(live);
    }
  }

  function hangUp() {
    if (!line) return;
    const { peer, channel, feed } = line;
    line = undefined;
    if (channel?.readyState === "open") {
      try {
        channel.send(JSON.stringify({ kind: "ended", reason: "source_ended" }));
      } catch {
        // peer already closing
      }
    }
    feed?.track.stop();
    setTimeout(() => peer.close(), 200);
    setLive(false);
  }

  async function answer({ id, sdp, iceServers }: Extract<ServerMessage, { type: "stream-offer" }>) {
    hangUp();
    const peer = new RTCPeerConnection({
      iceServers: iceServers ?? ([{ urls: "stun:stun.cloudflare.com:3478" }] as IceServer[]),
    });
    const opened: NonNullable<typeof line> = (line = { peer });
    const ended = () => {
      if (line === opened) hangUp();
    };

    try {
      peer.ondatachannel = ({ channel }) => {
        if (channel.label !== DATA_CHANNEL || opened.channel) return channel.close();
        opened.channel = channel;
        channel.onclose = ended;
        const ready = () => {
          if (line === opened) setLive(true);
        };
        if (channel.readyState === "open") ready();
        else channel.onopen = ready;
      };

      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "failed" || peer.connectionState === "closed") ended();
      };

      await peer.setRemoteDescription({ type: "offer", sdp });

      const video = peer.getTransceivers().find(({ receiver }) => receiver.track.kind === "video");
      if (video) {
        const codecs = RTCRtpReceiver.getCapabilities("video")?.codecs.filter(({ mimeType }) =>
          /^video\/(vp8|rtx)$/i.test(mimeType),
        );
        if (codecs?.length) video.setCodecPreferences(codecs);
        video.direction = "sendonly";
        opened.feed = openFeed(canvas);
        opened.feed.track.contentHint = "detail";
        await video.sender.replaceTrack(opened.feed.track);
        opened.feed.push(canvas);
      }

      await peer.setLocalDescription();

      if (video) {
        const parameters = video.sender.getParameters();
        for (const encoding of parameters.encodings) {
          encoding.maxBitrate = BITRATE;
          encoding.maxFramerate = FPS;
        }
        parameters.degradationPreference = "maintain-resolution";
        await video.sender.setParameters(parameters).catch(() => {});
      }

      if (peer.iceGatheringState !== "complete") {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, GATHER_MS);
          peer.addEventListener("icegatheringstatechange", () => {
            if (peer.iceGatheringState === "complete") {
              clearTimeout(timer);
              resolve();
            }
          });
        });
      }

      if (line !== opened) throw new Error("Another host connected.");
      options.send({ type: "stream-answer", id, sdp: peer.localDescription!.sdp });
    } catch (error) {
      ended();
      options.send({
        type: "stream-answer",
        id,
        error: String(error instanceof Error ? error.message : error).slice(0, 200),
      });
    }
  }

  return {
    answer,
    hangUp,
    get live() {
      return live;
    },
    get frames() {
      return frames;
    },
    show(now: number) {
      if (!line?.feed || now - pushedAt < 1000 / FPS - 5) return;
      pushedAt = now;
      frames++;
      line.feed.push(canvas);
    },
    say({ text, brief, ttlMs }: Prompt) {
      if (line?.channel?.readyState !== "open") return false;
      line.channel.send(
        JSON.stringify({
          kind: "app",
          payload: { type: "voice:say", text, ttlMs, ...(brief && { brief }) },
        }),
      );
      return true;
    },
  };
}
