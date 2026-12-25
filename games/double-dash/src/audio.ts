import type { CourseId } from './game/course';

export type Sfx = 'count' | 'go' | 'pickup' | 'throw' | 'slick' | 'boost' | 'swap' | 'bash' | 'alarm' | 'blocked' | 'crash' | 'hit' | 'land' | 'rail' | 'up' | 'down' | 'lap' | 'last-lap' | 'finish' | 'win';

/** Each bar is a chord and a tune: [sixteenth, note, length in sixteenths]. All of it was written for this game. */
interface Song { tempo: number; bars: Array<{ root: number; chord: number[]; tune: Array<[number, number, number]> }>; lead: OscillatorType }
const SONGS: Record<CourseId, Song> = {
  island: { tempo: 152, lead: 'square', bars: [
    { root: 38, chord: [62, 66, 69], tune: [[0, 78, 2], [3, 81, 2], [6, 86, 1], [8, 83, 3], [12, 81, 3]] },
    { root: 37, chord: [61, 64, 69], tune: [[0, 76, 2], [3, 81, 2], [6, 85, 1], [8, 83, 2], [11, 81, 2], [14, 76, 2]] },
    { root: 35, chord: [62, 66, 71], tune: [[0, 78, 2], [3, 83, 2], [6, 86, 1], [8, 85, 2], [10, 83, 2], [12, 78, 3]] },
    { root: 31, chord: [62, 67, 71], tune: [[0, 79, 2], [3, 83, 2], [6, 81, 1], [8, 79, 2], [10, 78, 2], [12, 74, 3]] },
    { root: 38, chord: [62, 66, 69], tune: [[0, 81, 1], [2, 81, 1], [4, 78, 1], [6, 81, 2], [8, 86, 3], [12, 88, 3]] },
    { root: 42, chord: [61, 66, 69], tune: [[0, 85, 3], [4, 81, 1], [6, 78, 2], [8, 81, 3], [12, 85, 3]] },
    { root: 31, chord: [62, 67, 71], tune: [[0, 83, 1], [2, 86, 1], [4, 83, 1], [6, 79, 2], [8, 83, 1], [10, 81, 1], [12, 79, 3]] },
    { root: 33, chord: [61, 64, 69], tune: [[0, 81, 3], [4, 83, 1], [6, 85, 2], [8, 88, 3], [12, 85, 1], [14, 81, 2]] },
  ] },
  sunset: { tempo: 132, lead: 'sawtooth', bars: [
    { root: 40, chord: [64, 67, 71], tune: [[0, 83, 5], [6, 79, 2], [8, 76, 3], [12, 78, 3]] },
    { root: 36, chord: [64, 67, 72], tune: [[0, 79, 5], [6, 76, 2], [8, 72, 6]] },
    { root: 43, chord: [62, 67, 71], tune: [[0, 74, 3], [4, 79, 3], [8, 83, 5], [14, 81, 2]] },
    { root: 38, chord: [62, 66, 69], tune: [[0, 81, 5], [6, 78, 2], [8, 74, 6]] },
    { root: 40, chord: [64, 67, 71], tune: [[0, 83, 2], [3, 86, 2], [6, 88, 4], [12, 86, 3]] },
    { root: 36, chord: [64, 67, 72], tune: [[0, 84, 5], [6, 83, 2], [8, 79, 6]] },
    { root: 45, chord: [64, 69, 72], tune: [[0, 81, 3], [4, 84, 3], [8, 88, 3], [12, 84, 3]] },
    { root: 47, chord: [63, 66, 71], tune: [[0, 87, 5], [6, 83, 2], [8, 78, 3], [12, 81, 3]] },
  ] },
};
const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** All sound comes from oscillators and noise, so there are no audio files. */
export class Sound {
  private context: AudioContext | null = null;
  private out!: GainNode;
  private music!: GainNode;
  private hiss!: AudioBuffer;
  private engine: { low: OscillatorNode; high: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; wind: GainNode; squeal: GainNode } | null = null;
  private timer = 0;
  private muted = false;

  /** Browsers only allow sound after a press of a button or key. */
  init() {
    if (this.context) { void this.context.resume(); return; }
    let context: AudioContext;
    try { context = new AudioContext(); } catch { return; }
    this.context = context;
    const limit = context.createDynamicsCompressor();
    this.out = context.createGain(); this.out.gain.value = this.muted ? 0 : .8; this.out.connect(limit).connect(context.destination);
    this.music = context.createGain(); this.music.gain.value = .32; this.music.connect(this.out);
    this.hiss = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const noise = this.hiss.getChannelData(0); for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
  }
  setMuted(muted: boolean) { this.muted = muted; if (this.context) this.out.gain.setTargetAtTime(muted ? 0 : .8, this.context.currentTime, .02); }
  suspend() { void this.context?.suspend(); }
  resume() { void this.context?.resume(); }
  destroy() { this.stopMusic(); void this.context?.close().catch(() => {}); this.context = null; }

  private tone(at: number, from: number, to: number, seconds: number, volume: number, type: OscillatorType = 'square', into: AudioNode = this.out, bright = 4000) {
    const context = this.context!, voice = context.createOscillator(), gain = context.createGain(), filter = context.createBiquadFilter();
    voice.type = type; voice.frequency.setValueAtTime(from, at); if (to !== from) voice.frequency.exponentialRampToValueAtTime(to, at + seconds);
    filter.type = 'lowpass'; filter.frequency.value = bright;
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(volume, at + .006); gain.gain.setValueAtTime(volume, at + seconds * .55); gain.gain.exponentialRampToValueAtTime(.0008, at + seconds);
    voice.connect(filter).connect(gain).connect(into); voice.start(at); voice.stop(at + seconds + .02);
  }
  private noise(at: number, seconds: number, volume: number, from: number, to = from, into: AudioNode = this.out, type: BiquadFilterType = 'bandpass') {
    const context = this.context!, source = context.createBufferSource(), gain = context.createGain(), filter = context.createBiquadFilter();
    source.buffer = this.hiss; source.loop = true; filter.type = type; filter.Q.value = .8; filter.frequency.setValueAtTime(from, at); filter.frequency.exponentialRampToValueAtTime(to, at + seconds);
    gain.gain.setValueAtTime(volume, at); gain.gain.exponentialRampToValueAtTime(.0008, at + seconds);
    source.connect(filter).connect(gain).connect(into); source.start(at, Math.random() * .5); source.stop(at + seconds + .02);
  }

  play(name: Sfx, volume = 1) {
    if (!this.context) return;
    const t = this.context.currentTime + .005, v = volume * .3, run = (notes: number[], gap: number, length: number, type: OscillatorType = 'square') => notes.forEach((note, i) => this.tone(t + i * gap, pitch(note), pitch(note), length, v * .7, type));
    switch (name) {
      case 'count': this.tone(t, 440, 440, .22, v, 'triangle'); break;
      case 'go': this.tone(t, 880, 880, .55, v, 'triangle'); this.tone(t, 1320, 1320, .5, v * .5, 'triangle'); break;
      case 'pickup': run([74, 78, 81, 86], .045, .12, 'triangle'); break;
      case 'throw': this.tone(t, 320, 980, .22, v * .8, 'sawtooth', this.out, 2600); this.noise(t, .25, v, 900, 3200); break;
      case 'slick': this.tone(t, 420, 110, .3, v, 'sine'); this.tone(t + .1, 300, 90, .25, v * .7, 'sine'); break;
      case 'boost': this.noise(t, .9, v * 1.5, 500, 2600); this.tone(t, 110, 420, .7, v * .8, 'sawtooth', this.out, 1500); break;
      case 'swap': run([81, 76], .06, .09, 'triangle'); break;
      case 'bash': this.tone(t, 180, 620, .13, v, 'triangle'); this.noise(t + .1, .12, v, 700, 200); break;
      case 'alarm': for (let i = 0; i < 4; i++) { this.tone(t + i * .24, 988, 988, .11, v * .8, 'square', this.out, 2400); this.tone(t + i * .24 + .12, 740, 740, .11, v * .8, 'square', this.out, 2400); } break;
      case 'blocked': this.noise(t, .4, v * 2, 1600, 200); run([71, 76, 83], .06, .25, 'triangle'); break;
      case 'crash': this.noise(t, .6, v * 3, 900, 90); this.tone(t, 240, 45, .5, v * 1.4, 'triangle'); break;
      case 'hit': this.noise(t, .3, v * 1.6, 1200, 200); this.tone(t, 300, 80, .25, v, 'triangle'); break;
      case 'land': this.tone(t, 130, 50, .18, v * 1.4, 'sine'); this.noise(t, .12, v * .6, 400, 150); break;
      case 'rail': this.tone(t, 210, 330, .16, v, 'sine'); break;
      case 'up': run([76, 81], .07, .14, 'triangle'); break;
      case 'down': run([74, 69], .07, .14, 'triangle'); break;
      case 'lap': run([74, 78, 81, 86], .09, .22); break;
      case 'last-lap': run([81, 81, 81, 86, 90], .1, .2); break;
      case 'finish': run([74, 78, 81, 78, 81, 86], .13, .3); break;
      case 'win': run([74, 78, 81, 86, 81, 86, 90, 93], .12, .34); break;
    }
  }

  /** Call it on every frame with null to stop the engine. */
  drive(state: { speed: number; drifting: boolean; boost: boolean; airborne: boolean } | null) {
    const { context } = this;
    if (!context) return;
    if (!this.engine) {
      if (!state) return;
      const low = context.createOscillator(), high = context.createOscillator(), filter = context.createBiquadFilter(), gain = context.createGain(), wind = context.createGain(), squeal = context.createGain();
      low.type = 'sawtooth'; high.type = 'square'; filter.type = 'lowpass'; gain.gain.value = wind.gain.value = squeal.gain.value = 0;
      low.connect(filter); high.connect(filter); filter.connect(gain).connect(this.out); low.start(); high.start();
      for (const [target, frequency, q] of [[wind, 700, .6], [squeal, 2300, 7]] as const) { const source = context.createBufferSource(), band = context.createBiquadFilter(); source.buffer = this.hiss; source.loop = true; band.type = 'bandpass'; band.frequency.value = frequency; band.Q.value = q; source.connect(band).connect(target).connect(this.out); source.start(); }
      this.engine = { low, high, filter, gain, wind, squeal };
    }
    const { low, high, filter, gain, wind, squeal } = this.engine, now = context.currentTime, set = (what: AudioParam, value: number) => what.setTargetAtTime(value, now, .05);
    if (!state) { set(gain.gain, 0); set(wind.gain, 0); set(squeal.gain, 0); return; }
    const share = Math.min(1.5, Math.abs(state.speed) / 31), gear = share < 1 ? (share * 3) % 1 : 1, tune = 46 + share * 62 + gear * 22 + (state.airborne ? 26 : 0);
    set(low.frequency, tune); set(high.frequency, tune * 2.01); set(filter.frequency, 260 + share * 620 + (state.boost ? 700 : 0));
    set(gain.gain, .05 + share * .035); set(wind.gain, state.boost ? .16 : share * .035); set(squeal.gain, state.drifting && !state.airborne ? .09 : 0);
  }

  startMusic(course: CourseId) {
    if (!this.context) return;
    this.stopMusic();
    const context = this.context, { bars, tempo, lead } = SONGS[course];
    let step = 0, at = context.currentTime + .08;
    this.pace = 1;
    this.timer = window.setInterval(() => {
      if (context.state !== 'running') return;
      // A page in the background falls behind. It goes on from now, and does not play everything at once.
      if (at < context.currentTime - .3) at = context.currentTime + .05;
      while (at < context.currentTime + .2) {
        const sixteenth = 60 / (tempo * this.pace) / 4, i = step % 16, round = Math.floor(step / 16), { root, chord, tune } = bars[round % bars.length], { music } = this;
        for (const [when, note, length] of tune) if (when === i) { this.tone(at, pitch(note), pitch(note), sixteenth * length + .05, .16, lead, music, lead === 'square' ? 2600 : 1900); if (round >= bars.length) this.tone(at, pitch(note - 12), pitch(note - 12), sixteenth * length, .08, 'triangle', music); }
        if ([0, 3, 6, 8, 11, 14].includes(i)) this.tone(at, pitch(root + (i === 6 || i === 14 ? 12 : 0)), pitch(root + (i === 6 || i === 14 ? 12 : 0)), sixteenth * 1.7, .3, 'sawtooth', music, 520);
        if (i % 4 === 2) for (const note of chord) this.tone(at, pitch(note), pitch(note), sixteenth * 1.3, .07, 'triangle', music);
        if (i % 4 === 0) this.tone(at, 150, 42, .17, i % 8 ? .28 : .5, 'sine', music);
        if (i % 8 === 4) this.noise(at, .14, .32, 1900, 1200, music);
        this.noise(at, i % 4 === 2 ? .09 : .035, i % 2 ? .05 : .1, 8000, 8000, music, 'highpass');
        step++; at += sixteenth;
      }
    }, 60);
  }
  private pace = 1;
  /** The last lap is a little faster. */
  hurry() { this.pace = 1.12; }
  stopMusic() { clearInterval(this.timer); this.timer = 0; }
}
