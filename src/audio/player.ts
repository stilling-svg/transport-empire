/**
 * Plays the sounds and the music through the browser. Nothing is heard before
 * the first tap (phones do not allow it), and everything stops while the page
 * is hidden.
 */
import { EFFECTS, LOOPS, RATE, hall, playNote, type EffectName, type LoopName } from './waves.ts';
import { TUNES, score, type ScoreNote } from './tunes.ts';

/** How loud each effect is, and the shortest time between two of them in seconds. */
const MIX: Record<EffectName, { gain: number; gap: number }> = {
  click: { gain: 0.16, gap: 0.04 },
  build: { gain: 0.5, gap: 0.1 },
  demolish: { gain: 0.45, gap: 0.2 },
  coin: { gain: 0.26, gap: 0.35 },
  whistle: { gain: 0.3, gap: 7 },
  airhorn: { gain: 0.26, gap: 7 },
  horn: { gain: 0.14, gap: 15 },
  shiphorn: { gain: 0.3, gap: 9 },
  propellers: { gain: 0.2, gap: 6 },
  jet: { gain: 0.24, gap: 6 },
  touchdown: { gain: 0.34, gap: 0.4 },
  brakes: { gain: 0.26, gap: 1 },
  bell: { gain: 0.24, gap: 2 },
  fanfare: { gain: 0.5, gap: 3 },
  thunder: { gain: 0.6, gap: 5 },
  bird: { gain: 0.09, gap: 3 },
};
const LOOP_GAIN: Record<LoopName, number> = { rain: 0.16, town: 0.13, chuff: 0.2 };
const MUSIC_GAIN = 0.42;
/** Seconds of quiet between two tunes. */
const PAUSE = [18, 45] as const;
/** The music is planned this far ahead, so a slow moment is not heard. */
const AHEAD = 1.2;

export type Channel = 'music' | 'sounds';
const KEYS: Record<Channel, string> = { music: 'transport-empire-music', sounds: 'transport-empire-sounds' };

function readSetting(channel: Channel): boolean {
  try {
    return localStorage.getItem(KEYS[channel]) !== 'off';
  } catch {
    return true;
  }
}

interface Loop {
  gain: GainNode;
  source: AudioBufferSourceNode;
  /** The loudness asked for last. */
  level: number;
}

export class AudioPlayer {
  private ctx: AudioContext | null = null;
  private readonly buses = {} as Record<Channel, GainNode>;
  private readonly on: Record<Channel, boolean> = { music: readSetting('music'), sounds: readSetting('sounds') };
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly lastPlayed = new Map<EffectName, number>();
  private readonly loops = new Map<LoopName, Loop>();
  /** The tune being played: its notes, the next one to plan, and when it began. */
  private notes: ScoreNote[] = [];
  private nextNote = 0;
  private began = 0;
  private lastTune = -1;
  private playing = new Set<AudioBufferSourceNode>();

  constructor() {
    // Only these count as a touch by the player on every phone.
    for (const type of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(type, this.wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.visibilityState === 'hidden') void this.ctx.suspend().catch(() => undefined);
      else void this.ctx.resume().catch(() => undefined);
    });
    document.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('button:not(:disabled)')) this.play('click');
    });
  }

  isOn(channel: Channel): boolean {
    return this.on[channel];
  }

  toggle(channel: Channel): void {
    const on = (this.on[channel] = !this.on[channel]);
    try {
      localStorage.setItem(KEYS[channel], on ? 'on' : 'off');
    } catch {
      // Private browsing: the choice lasts until the page is closed.
    }
    const { ctx } = this;
    if (!ctx) return;
    this.buses[channel].gain.setTargetAtTime(this.level(channel), ctx.currentTime, 0.05);
    if (channel === 'music') {
      this.stopMusic();
      this.began = ctx.currentTime + 0.3;
    }
  }

  private level(channel: Channel): number {
    return this.on[channel] ? (channel === 'music' ? MUSIC_GAIN : 1) : 0;
  }

  /** Starts the sound at the first tap, and again if the phone has stopped it (a call, for instance). */
  private readonly wake = (): void => {
    if (this.ctx) {
      if (this.ctx.state !== 'running' && document.visibilityState === 'visible') void this.ctx.resume().catch(() => undefined);
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    // Lets the player's own music go on, and follows the mute switch.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'ambient';
    const ctx = new AudioContext();
    this.ctx = ctx;
    // Many sounds at once are held down instead of crackling.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 8;
    limiter.connect(ctx.destination);
    for (const channel of ['music', 'sounds'] as const) {
      const bus = ctx.createGain();
      bus.gain.value = this.level(channel);
      bus.connect(limiter);
      this.buses[channel] = bus;
    }
    const echo = ctx.createConvolver();
    // Unlike all other sounds, the echo must have the sample rate of the phone.
    const sides = hall(ctx.sampleRate);
    const room = ctx.createBuffer(2, sides[0].length, ctx.sampleRate);
    sides.forEach((side, k) => room.getChannelData(k).set(side));
    echo.buffer = room;
    const wet = ctx.createGain();
    wet.gain.value = 0.28;
    this.buses.music.connect(echo).connect(wet).connect(limiter);
    void ctx.resume().catch(() => undefined);
    this.began = ctx.currentTime + 1.5;
    window.setInterval(this.planMusic, 200);
  };

  private buffer(key: string, make: () => Float32Array): AudioBuffer {
    let b = this.buffers.get(key);
    if (!b) {
      const samples = make();
      b = this.ctx!.createBuffer(1, samples.length, RATE);
      b.getChannelData(0).set(samples);
      this.buffers.set(key, b);
    }
    return b;
  }

  private get live(): AudioContext | null {
    return this.ctx && this.ctx.state === 'running' ? this.ctx : null;
  }

  /** Plays an effect now or after `delay` seconds, unless the same one was just heard. */
  play(name: EffectName, options: { gain?: number; pan?: number; rate?: number; delay?: number } = {}): void {
    const ctx = this.live;
    if (!ctx || !this.on.sounds) return;
    const { gain = 1, pan = 0, rate = 1, delay = 0 } = options;
    if (gain <= 0.02 || ctx.currentTime - (this.lastPlayed.get(name) ?? -Infinity) < MIX[name].gap) return;
    this.lastPlayed.set(name, ctx.currentTime);
    const source = ctx.createBufferSource();
    source.buffer = this.buffer(name, EFFECTS[name]);
    source.playbackRate.value = rate;
    this.connect(source, MIX[name].gain * gain, pan, this.buses.sounds);
    source.start(ctx.currentTime + delay);
  }

  private connect(source: AudioBufferSourceNode, gain: number, pan: number, to: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = gain;
    const p = this.ctx!.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    source.connect(g).connect(p).connect(to);
    source.addEventListener('ended', () => p.disconnect());
    return g;
  }

  /** Sets how loud a lasting sound is (0 stops it); it glides there. */
  loop(name: LoopName, level: number, rate = 1): void {
    const ctx = this.live;
    if (!ctx) return;
    const wanted = this.on.sounds ? Math.max(0, Math.min(1, level)) : 0;
    let loop = this.loops.get(name);
    if (!loop) {
      if (wanted === 0) return;
      const source = ctx.createBufferSource();
      source.buffer = this.buffer(name, LOOPS[name]);
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(this.buses.sounds);
      source.start();
      loop = { gain, source, level: 0 };
      this.loops.set(name, loop);
    }
    if (Math.abs(loop.level - wanted) > 0.02 || (wanted === 0 && loop.level !== 0)) {
      loop.level = wanted;
      loop.gain.gain.setTargetAtTime(wanted * LOOP_GAIN[name], ctx.currentTime, 0.25);
    }
    if (Math.abs(loop.source.playbackRate.value - rate) > 0.01) loop.source.playbackRate.value = rate;
  }

  // -------------------------------------------------------------------------
  // Music

  private stopMusic(): void {
    this.notes = [];
    this.nextNote = 0;
    for (const s of this.playing) s.stop();
    this.playing.clear();
  }

  private readonly planMusic = (): void => {
    const ctx = this.live;
    if (!ctx || !this.on.music) return;
    if (this.nextNote >= this.notes.length) {
      if (ctx.currentTime < this.began - AHEAD) return;
      // Any tune but the one just heard.
      const step = 1 + Math.floor(Math.random() * (TUNES.length - 1));
      this.lastTune = this.lastTune < 0 ? 0 : (this.lastTune + step) % TUNES.length;
      this.notes = score(TUNES[this.lastTune]!);
      this.nextNote = 0;
      this.began = Math.max(this.began, ctx.currentTime + 0.1);
    }
    while (this.nextNote < this.notes.length) {
      const note = this.notes[this.nextNote]!;
      if (this.began + note.at > ctx.currentTime + AHEAD) return;
      this.nextNote++;
      // After a hold-up, skip what should already have sounded.
      if (this.began + note.at < ctx.currentTime - 0.05) continue;
      this.playNote(note, Math.max(ctx.currentTime, this.began + note.at));
    }
    const last = this.notes[this.notes.length - 1]!;
    this.began += last.at + 4 + PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0]);
  };

  private playNote(note: ScoreNote, at: number): void {
    const source = this.ctx!.createBufferSource();
    source.buffer = this.buffer(`${note.instrument}.${note.midi}`, () => playNote(note.instrument, note.midi));
    const gain = this.connect(source, note.gain, note.pan, this.buses.music);
    const end = at + Math.min(note.seconds, source.buffer.duration - 0.1);
    gain.gain.setValueAtTime(note.gain, end);
    gain.gain.exponentialRampToValueAtTime(0.0005, end + 0.09);
    this.playing.add(source);
    source.addEventListener('ended', () => this.playing.delete(source));
    source.start(at);
    source.stop(end + 0.1);
  }
}
