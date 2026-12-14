import type { SoundName } from "./game";
import type { Stroke } from "./players";

// The impact recording has 500 ms per take, including its reflection tail.
// The stereo crowd track has three short reactions and a longer one for game.
const takes = {
  hit: { start: 0, count: 5 },
  volley: { start: 5, count: 2 },
  serve: { start: 7, count: 4 },
  bounce: { start: 11, count: 8 },
  net: { start: 19, count: 1 },
};
type Sample = SoundName | "volley";
type Bank = "contacts" | "crowd" | "stands";
type Voice = { source: AudioBufferSourceNode; gain: GainNode };
const level = 0.83;

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<Bank, AudioBuffer>();
  private loading = new Set<Bank>();
  private requests = new AbortController();
  private previous = new Map<Sample, number>();
  private voices = new Set<Voice>();
  private ambience?: Voice;
  private active = true;
  private muted = true;

  /** Create the context from a gesture. Muted matches never fetch audio. */
  unlock() {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor({ latencyHint: "interactive" });
      this.master = this.ctx.createGain();
      this.master.gain.value = level;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
    this.prepare();
  }

  private async load(bank: Bank) {
    const ctx = this.ctx;
    if (!ctx || this.loading.has(bank) || this.buffers.has(bank)) return;
    this.loading.add(bank);
    try {
      const response = await fetch("/static/audio/" + bank + ".mp3", { signal: this.requests.signal });
      if (!response.ok) return;
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (this.ctx !== ctx) return;
      this.buffers.set(bank, buffer);
      if (bank === "stands") this.startAmbience();
    } catch {
      // A failed bank can retry on the next unlock without interrupting play.
    } finally {
      this.loading.delete(bank);
    }
  }

  private prepare() {
    if (!this.ctx || this.muted) return;
    void this.load("contacts");
    void this.load("crowd");
    void this.load("stands");
    this.startAmbience();
  }

  private startAmbience() {
    const buffer = this.buffers.get("stands");
    if (!buffer || !this.active || this.muted || this.ambience) return;
    const voice = this.voice(buffer, 0);
    const now = voice.source.context.currentTime;
    voice.gain.gain.setValueAtTime(0, now);
    voice.gain.gain.linearRampToValueAtTime(0.045, now + 0.65);
    voice.source.connect(voice.gain);
    voice.source.loop = true;
    voice.source.start(now, Math.random() * buffer.duration);
    this.ambience = voice;
  }

  private voice(buffer: AudioBuffer, volume: number) {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    gain.connect(this.master!);
    const voice = { source, gain };
    this.voices.add(voice);
    source.onended = () => {
      this.voices.delete(voice);
      source.disconnect();
      gain.disconnect();
    };
    return voice;
  }

  private silence() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const { source, gain } of this.voices) {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, 0.014);
      source.stop(t + 0.08);
    }
    this.voices.clear();
    this.ambience = undefined;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.silence();
    else this.prepare();
  }

  setActive(active: boolean) {
    this.active = active;
    if (active) this.startAmbience();
    else this.silence();
  }

  private choose(name: Sample, count: number) {
    const last = this.previous.get(name);
    const index =
      last === undefined
        ? Math.floor(Math.random() * count)
        : (last + 1 + Math.floor(Math.random() * (count - 1))) % count;
    this.previous.set(name, index);
    return index;
  }

  play(name: SoundName, volume: number, pan: number, distance: number, stroke?: Stroke) {
    const ctx = this.ctx;
    if (!ctx || !this.active || this.muted) return;
    const buffer = this.buffers.get(name === "applause" ? "crowd" : "contacts");
    // Never queue an impact after the ball has already left the strings.
    if (!buffer) return;
    if (name === "applause") {
      const game = volume === 1;
      const { source, gain } = this.voice(buffer, volume * 0.78);
      source.connect(gain);
      const offset = game ? 9 : this.choose(name, 3) * 3;
      source.start(ctx.currentTime + 0.14, offset, game ? buffer.duration - offset : 2.85);
      return;
    }

    // A block has a short, sliced attack. An overhead has the fuller
    // impact and reflection of a serve.
    const sample =
      stroke === "smash" ? "serve" : stroke === "fhVolley" || stroke === "bhVolley" ? "volley" : name;
    const { start, count } = takes[sample];
    const offset = (start + this.choose(sample, count)) * 0.5;
    const strength = name === "bounce" ? 0.78 : 1;
    const { source, gain } = this.voice(buffer, strength * volume * (1 - 0.38 * distance));

    // Follow the camera's left/right axis. At the other baseline the pop
    // arrives slightly later, with less high-frequency string detail.
    const air = ctx.createBiquadFilter();
    air.type = "highshelf";
    air.frequency.value = 2900;
    air.gain.value = -5 * distance;
    const position = ctx.createStereoPanner();
    position.pan.value = pan;
    source.connect(air).connect(position).connect(gain);
    source.playbackRate.value = 1 + (Math.random() - 0.5) * 0.045 + (volume - 0.65) * 0.06;
    source.start(ctx.currentTime + distance * 0.048, offset, 0.49);
  }

  dispose() {
    this.requests.abort();
    this.silence();
    this.buffers.clear();
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
  }
}
