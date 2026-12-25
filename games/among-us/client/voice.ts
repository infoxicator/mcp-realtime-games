import { CHATGPT, COLORS, type ClientMessage, type Color, type IceServer, type ServerMessage, type View } from "../shared/protocol";

const HEARING = 9;
const LOUD = 0.02;

interface Peer { connection: RTCPeerConnection; polite: boolean; offering: boolean; ignoring: boolean; sounds: Map<string, HTMLAudioElement>; bridge: string | null; queue: Promise<void> }
type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null; bridge?: string };

/** Calls back when a sound starts and stops. */
function listen(context: AudioContext, stream: MediaStream, onChange: (speaking: boolean) => void) {
  const analyser = context.createAnalyser(), samples = new Float32Array(1024);
  analyser.fftSize = 1024;
  const source = context.createMediaStreamSource(stream);
  source.connect(analyser);
  let loudAt = -Infinity, speaking = false;
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
    if (level > LOUD) loudAt = performance.now();
    const next = performance.now() - loudAt < 450;
    if (next !== speaking) onChange(speaking = next);
  }, 120);
  return () => { clearInterval(timer); source.disconnect(); if (speaking) onChange(false); };
}

/** Voice between the browsers in a room. The room passes on the signals, and the sound goes directly. */
export function createVoice(options: { you: () => Color; send: (message: ClientMessage) => void; onChange: () => void }) {
  const peers = new Map<Color, Peer>();
  let context: AudioContext | undefined, microphone: MediaStream | undefined, bridge: MediaStream | undefined;
  let stopListening = () => {}, stopBridge = () => {};
  let iceServers: IceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
  let muted = false, view: View | null = null;

  const signal = (to: Color, content: Signal) => options.send({ type: "rtc", to, signal: content });
  function drop(color: Color) {
    const peer = peers.get(color);
    peers.delete(color);
    peer?.connection.close();
    for (const audio of peer?.sounds.values() ?? []) audio.srcObject = null;
  }
  function addPeer(color: Color) {
    const connection = new RTCPeerConnection({ iceServers });
    const peer: Peer = { connection, polite: COLORS.indexOf(options.you()) > COLORS.indexOf(color), offering: false, ignoring: false, sounds: new Map(), bridge: null, queue: Promise.resolve() };
    peers.set(color, peer);
    connection.onnegotiationneeded = async () => {
      try { peer.offering = true; await connection.setLocalDescription(); signal(color, { description: connection.localDescription! }); }
      catch { /* The connection closed. */ } finally { peer.offering = false; }
    };
    connection.onicecandidate = ({ candidate }) => signal(color, { candidate: candidate?.toJSON() ?? null });
    connection.ontrack = ({ streams: [stream] }) => {
      if (!stream || peer.sounds.has(stream.id)) return;
      const audio = new Audio();
      audio.srcObject = stream;
      audio.autoplay = true;
      peer.sounds.set(stream.id, audio);
      stream.onremovetrack = () => { audio.srcObject = null; peer.sounds.delete(stream.id); };
      setVolumes();
      void audio.play().catch(() => {});
    };
    connection.onconnectionstatechange = () => { if (connection.connectionState === "failed") connection.restartIce(); options.onChange(); };
    for (const track of microphone!.getTracks()) connection.addTrack(track, microphone!);
    if (bridge) share(color, peer);
  }
  function share(color: Color, { connection }: Peer) {
    signal(color, { bridge: bridge!.id });
    for (const track of bridge!.getAudioTracks()) connection.addTrack(track, bridge!);
  }

  async function handle(color: Color, { description, candidate, bridge: shared }: Signal) {
    const peer = peers.get(color);
    if (!peer) return;
    const { connection } = peer;
    if (shared) { peer.bridge = shared; setVolumes(); }
    if (description) {
      const collides = description.type === "offer" && (peer.offering || connection.signalingState !== "stable");
      peer.ignoring = !peer.polite && collides;
      if (peer.ignoring) return;
      await connection.setRemoteDescription(description);
      if (description.type === "offer") { await connection.setLocalDescription(); signal(color, { description: connection.localDescription! }); }
    } else if (candidate !== undefined) await connection.addIceCandidate(candidate ?? undefined).catch((error) => { if (!peer.ignoring) throw error; });
  }

  /** Close by during the match, and everybody in a meeting. The living do not hear the dead. */
  function loudness(color: Color) {
    if (!view?.you || view.phase === "lobby" || view.phase === "over") return 1;
    const entry = view.roster.find((other) => other.color === color);
    if (entry && !entry.alive && view.you.alive) return 0;
    if (view.phase !== "playing" || !view.you.alive) return 1;
    const other = view.seen.find((seen) => seen.color === color);
    return other && !other.ghost ? Math.max(0, Math.min(1, 1.25 - Math.hypot(other.x - view.you.x, other.y - view.you.y) / HEARING)) : 0;
  }
  function setVolumes() {
    for (const [color, { sounds, bridge: shared }] of peers) for (const [id, audio] of sounds) audio.volume = loudness(id === shared ? CHATGPT : color);
  }

  return {
    get on() { return Boolean(microphone); },
    get muted() { return muted; },
    get bridged() { return Boolean(bridge); },
    get connected() { return [...peers.values()].filter(({ connection }) => connection.connectionState === "connected").length; },
    async join() {
      microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      context = new AudioContext();
      stopListening = listen(context, microphone, (on) => options.send({ type: "speaking", on: on && !muted }));
      options.send({ type: "voice", on: true });
      options.onChange();
    },
    /** After a new connection to the room, which has forgotten who talks. */
    rejoin() { if (microphone) { for (const color of [...peers.keys()]) drop(color); options.send({ type: "voice", on: true }); } },
    leave() {
      options.send({ type: "voice", on: false });
      stopListening(); stopBridge();
      for (const stream of [microphone, bridge]) for (const track of stream?.getTracks() ?? []) track.stop();
      microphone = bridge = undefined;
      for (const color of [...peers.keys()]) drop(color);
      void context?.close();
      options.onChange();
    },
    mute() { muted = !muted; for (const track of microphone?.getTracks() ?? []) track.enabled = !muted; options.onChange(); },
    /** Lets friends hear ChatGPT: the host shares the sound of the ChatGPT tab, and the room plays it as CYAN's voice. */
    async shareChatGpt() {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false } as MediaTrackConstraints });
      for (const track of stream.getVideoTracks()) { track.stop(); stream.removeTrack(track); }
      if (!stream.getAudioTracks().length) throw new Error("That share has no sound. Choose the ChatGPT tab, and turn on “Also share tab audio”.");
      bridge = stream;
      stopBridge = listen(context!, stream, (on) => options.send({ type: "speaking", on, chatgpt: true }));
      stream.getAudioTracks()[0].onended = () => { stopBridge(); bridge = undefined; options.onChange(); };
      for (const [color, peer] of peers) share(color, peer);
      options.onChange();
    },
    receive(message: ServerMessage) {
      if (message.type === "voice-peers") {
        if (message.iceServers) iceServers = message.iceServers;
        for (const color of [...peers.keys()]) if (!message.colors.includes(color)) drop(color);
        if (microphone) for (const color of message.colors) if (color !== options.you() && !peers.has(color)) addPeer(color);
        options.onChange();
      } else if (message.type === "rtc") {
        const peer = peers.get(message.from);
        // One at a time, and in order.
        if (peer) peer.queue = peer.queue.then(() => handle(message.from, message.signal as Signal)).catch((error) => console.warn("Voice:", error));
      }
    },
    update(next: View) { view = next; setVolumes(); },
  };
}
