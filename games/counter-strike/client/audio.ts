import type { WeaponId } from "../shared/protocol";

export class TacticalAudio {
  private ctx: AudioContext | null = null;
  private muted = false;

  unlock() {
    if (!this.ctx && typeof AudioContext !== "undefined") {
      this.ctx = new AudioContext();
    }
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
  }

  get isMuted() {
    return this.muted;
  }

  private noiseBuffer(duration: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  playShot(weapon: WeaponId, volume = 0.28) {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;

    if (weapon === "laser_blade") {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.18);
      gain.gain.setValueAtTime(volume * 0.7, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.21);
      return;
    }

    if (weapon === "rocket_launcher") {
      const noise = this.noiseBuffer(0.42);
      if (noise) {
        const src = this.ctx.createBufferSource();
        src.buffer = noise;
        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(340, now);
        filter.frequency.exponentialRampToValueAtTime(1100, now + 0.35);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(volume * 1.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        src.connect(filter).connect(gain).connect(this.ctx.destination);
        src.start(now);
      }
      return;
    }

    const noise = this.noiseBuffer(weapon === "sniper" ? 0.38 : weapon === "shotgun" ? 0.3 : 0.16);
    if (!noise) return;

    const src = this.ctx.createBufferSource();
    src.buffer = noise;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(
      weapon === "sniper" ? 520 : weapon === "carbine" ? 1350 : weapon === "shotgun" ? 420 : weapon === "deagle" ? 760 : 880,
      now,
    );
    filter.Q.value = weapon === "carbine" ? 1.4 : 0.7;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (weapon === "sniper" ? 0.35 : 0.15));

    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(now);

    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    const og = this.ctx.createGain();
    osc.frequency.setValueAtTime(weapon === "sniper" ? 160 : weapon === "shotgun" ? 130 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.09);
    og.gain.setValueAtTime(volume * 0.9, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(og).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playImpact(volume = 0.09) {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(240 + Math.random() * 120, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.04);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playFootstep(volume = 0.06) {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const noise = this.noiseBuffer(0.055);
    if (!noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 320;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(now);
  }

  playHit(headshot: boolean) {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = headshot ? "sine" : "triangle";
    osc.frequency.setValueAtTime(headshot ? 1950 : 920, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 2600 : 420, now + (headshot ? 0.11 : 0.05));
    gain.gain.setValueAtTime(headshot ? 0.24 : 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.13 : 0.06));
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playExplosion(volume = 0.45) {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const noise = this.noiseBuffer(0.75);
    if (!noise) return;

    const src = this.ctx.createBufferSource();
    src.buffer = noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(55, now + 0.7);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(now);
  }

  playModChime() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 987.77];
    freqs.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      gain.gain.setValueAtTime(0.11, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.26);
      osc.connect(gain).connect(this.ctx!.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.28);
    });
  }
}
