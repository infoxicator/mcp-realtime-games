import type { ClientMessage, IceServer, ServerMessage } from "../shared/protocol";

interface Signal {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit | null;
  bridge?: string;
}

interface Peer {
  connection: RTCPeerConnection;
  polite: boolean;
  offering: boolean;
  ignoring: boolean;
  queue: Promise<void>;
  sounds: Map<string, HTMLAudioElement>;
  bridge?: string;
}

function listenVolume(ctx: AudioContext, stream: MediaStream, onSpeaking: (on: boolean) => void) {
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  let active = false;
  const timer = setInterval(() => {
    analyser.getByteTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
    const next = peak > 8;
    if (next !== active) {
      active = next;
      onSpeaking(next);
    }
  }, 140);
  return () => {
    clearInterval(timer);
    source.disconnect();
    if (active) onSpeaking(false);
  };
}

/** Multiplayer squad WebRTC voice chat + optional ChatGPT tab audio bridge so friends hear ChatGPT too. */
export function createSquadVoice(options: {
  youId: () => string | null;
  send: (msg: ClientMessage) => void;
  onChange: () => void;
}) {
  const peers = new Map<string, Peer>();
  let iceServers: IceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
  let microphone: MediaStream | undefined;
  let bridge: MediaStream | undefined;
  let context: AudioContext | undefined;
  let stopMic = () => {};
  let stopBridge = () => {};
  let muted = false;

  const signal = (to: string, payload: Signal) => options.send({ type: "rtc", to, signal: payload });

  function drop(id: string) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    for (const audio of peer.sounds.values()) {
      audio.pause();
      audio.srcObject = null;
    }
    peer.connection.close();
  }

  function shareBridge(id: string, peer: Peer) {
    if (!bridge) return;
    signal(id, { bridge: bridge.id });
    for (const track of bridge.getAudioTracks()) peer.connection.addTrack(track, bridge);
  }

  function addPeer(id: string) {
    const me = options.youId() ?? "";
    const connection = new RTCPeerConnection({ iceServers });
    const peer: Peer = {
      connection,
      polite: me < id,
      offering: false,
      ignoring: false,
      queue: Promise.resolve(),
      sounds: new Map(),
    };
    peers.set(id, peer);

    if (microphone) {
      for (const track of microphone.getAudioTracks()) connection.addTrack(track, microphone);
    }
    if (bridge) shareBridge(id, peer);

    connection.onnegotiationneeded = async () => {
      try {
        peer.offering = true;
        await connection.setLocalDescription();
        if (connection.localDescription) signal(id, { description: connection.localDescription });
      } finally {
        peer.offering = false;
      }
    };

    connection.onicecandidate = ({ candidate }) => signal(id, { candidate: candidate?.toJSON() ?? null });
    connection.onconnectionstatechange = () => options.onChange();

    connection.ontrack = ({ streams }) => {
      const stream = streams[0];
      if (!stream || peer.sounds.has(stream.id)) return;
      const audio = new Audio();
      audio.srcObject = stream;
      audio.autoplay = true;
      audio.volume = 1;
      void audio.play().catch(() => {});
      peer.sounds.set(stream.id, audio);
    };
  }

  async function handle(id: string, { description, candidate, bridge: shared }: Signal) {
    const peer = peers.get(id);
    if (!peer) return;
    const { connection } = peer;
    if (shared) peer.bridge = shared;
    if (description) {
      const collides = description.type === "offer" && (peer.offering || connection.signalingState !== "stable");
      peer.ignoring = !peer.polite && collides;
      if (peer.ignoring) return;
      await connection.setRemoteDescription(description);
      if (description.type === "offer") {
        await connection.setLocalDescription();
        if (connection.localDescription) signal(id, { description: connection.localDescription });
      }
    } else if (candidate !== undefined) {
      await connection.addIceCandidate(candidate ?? undefined).catch(() => {});
    }
  }

  return {
    get on() {
      return Boolean(microphone);
    },
    get muted() {
      return muted;
    },
    get bridged() {
      return Boolean(bridge);
    },
    get connected() {
      return [...peers.values()].filter((p) => p.connection.connectionState === "connected").length;
    },
    async join() {
      microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      context = new AudioContext();
      stopMic = listenVolume(context, microphone, (on) => options.send({ type: "speaking", on: on && !muted }));
      options.send({ type: "voice", on: true });
      options.onChange();
    },
    leave() {
      options.send({ type: "voice", on: false });
      stopMic();
      stopBridge();
      for (const stream of [microphone, bridge]) {
        for (const track of stream?.getTracks() ?? []) track.stop();
      }
      microphone = undefined;
      bridge = undefined;
      for (const id of [...peers.keys()]) drop(id);
      void context?.close();
      options.onChange();
    },
    toggleMute() {
      muted = !muted;
      for (const track of microphone?.getAudioTracks() ?? []) track.enabled = !muted;
      options.onChange();
    },
    async shareAiVoice() {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false } as MediaTrackConstraints,
      });
      for (const track of stream.getVideoTracks()) {
        track.stop();
        stream.removeTrack(track);
      }
      if (!stream.getAudioTracks().length) {
        throw new Error('No tab audio shared. Pick the ChatGPT tab and enable "Also share tab audio".');
      }
      bridge = stream;
      if (!context) context = new AudioContext();
      stopBridge = listenVolume(context, stream, (on) => options.send({ type: "speaking", on, ai: true }));
      stream.getAudioTracks()[0].onended = () => {
        stopBridge();
        bridge = undefined;
        options.onChange();
      };
      for (const [id, peer] of peers) shareBridge(id, peer);
      options.onChange();
    },
    receive(msg: ServerMessage) {
      if (msg.type === "voice-peers") {
        if (msg.iceServers) iceServers = msg.iceServers;
        for (const id of [...peers.keys()]) {
          if (!msg.ids.includes(id)) drop(id);
        }
        if (microphone) {
          for (const id of msg.ids) {
            if (id !== options.youId() && !peers.has(id)) addPeer(id);
          }
        }
        options.onChange();
      } else if (msg.type === "rtc") {
        const peer = peers.get(msg.from);
        if (peer) peer.queue = peer.queue.then(() => handle(msg.from, msg.signal as Signal)).catch(() => {});
      }
    },
  };
}
