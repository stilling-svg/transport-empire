/**
 * All sounds of the game, made from sine waves and noise. Every function
 * returns the same samples each time, so nothing has to be downloaded.
 */
export const RATE = 24000;

const TAU = Math.PI * 2;
const frames = (seconds: number): number => Math.round(seconds * RATE);
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Noise from -1 to 1 that is the same every time. */
function noise(n: number, seed: number): Float32Array {
  const out = new Float32Array(n);
  let a = seed >>> 0;
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    out[i] = ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  }
  return out;
}

/** Second-order filter; `low` keeps what is below `f`, otherwise the band around it. */
function filter(x: Float32Array, f: number, q: number, low: boolean): Float32Array {
  const w = (TAU * f) / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + alpha;
  const [b0, b1, b2] = low ? [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0] : [alpha / a0, 0, -alpha / a0];
  const [a1, a2] = [(-2 * c) / a0, (1 - alpha) / a0];
  const out = new Float32Array(x.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i]! + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x[i]!, y1, y];
    out[i] = y;
  }
  return out;
}
const lowPass = (x: Float32Array, f: number): Float32Array => filter(x, f, 0.7, true);
const band = (x: Float32Array, f: number, q = 0.7): Float32Array => filter(x, f, q, false);

/** Adds a sine wave that dies out; `decay` is how fast, `at` when it starts. */
function ring(out: Float32Array, f: number, gain: number, decay: number, at = 0): void {
  const start = frames(at);
  const step = 2 * Math.cos((TAU * f) / RATE);
  const fall = Math.exp(-decay / RATE);
  let [s0, s1, e] = [0, Math.sin((TAU * f) / RATE), gain];
  for (let i = start; i < out.length; i++) {
    out[i]! += s0 * e;
    [s0, s1] = [s1, step * s1 - s0];
    e *= fall;
  }
}

/** Shapes a sound by points of [seconds, loudness]. */
function shape(x: Float32Array, points: ReadonlyArray<readonly [number, number]>): Float32Array {
  let k = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE;
    while (k < points.length - 2 && t > points[k + 1]![0]) k++;
    const [a, b] = [points[k]!, points[k + 1]!];
    x[i]! *= a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0])));
  }
  return x;
}

/** Brings the loudest point to 1 and makes sure it starts and ends in silence. */
function finish(x: Float32Array, fadeOut = 0.03): Float32Array {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const fade = frames(fadeOut);
  const attack = frames(0.002);
  for (let i = 0; i < x.length; i++) {
    x[i]! *= (Math.min(1, i / attack) * Math.min(1, (x.length - 1 - i) / fade)) / (peak || 1);
  }
  return x;
}

/** Several short bursts of filtered noise: rubble, steam, thunder. */
function bursts(seconds: number, list: ReadonlyArray<{ at: number; f: number; decay: number; gain: number; low?: boolean }>, seed: number): Float32Array {
  const out = new Float32Array(frames(seconds));
  list.forEach((b, k) => {
    const x = noise(Math.min(out.length - frames(b.at), frames(8 / b.decay)), seed + k * 97);
    const y = b.low ? lowPass(x, b.f) : band(x, b.f);
    const start = frames(b.at);
    for (let i = 0; i < y.length; i++) out[start + i]! += y[i]! * b.gain * Math.exp((-b.decay * i) / RATE) * Math.min(1, i / 120);
  });
  return out;
}

// ---------------------------------------------------------------------------
// Instruments: one note each, long enough for the longest use

export type Instrument = 'piano' | 'bass' | 'clarinet' | 'brush';

export function playNote(instrument: Instrument, midi: number): Float32Array {
  const f = hz(midi);
  if (instrument === 'piano') {
    const out = new Float32Array(frames(1.9));
    for (let k = 1; k < 8 && f * k < 9000; k++) ring(out, f * k * (1 + 0.0004 * k * k), 0.62 ** (k - 1) / Math.sqrt(k), (1.6 + 0.8 * k) * (f / 260) ** 0.4);
    return finish(out, 0.2);
  }
  if (instrument === 'bass') {
    const out = new Float32Array(frames(1.3));
    ring(out, f, 1, 3);
    ring(out, f * 2, 0.4, 3.6);
    ring(out, f * 3, 0.16, 5);
    return finish(out, 0.2);
  }
  if (instrument === 'brush') {
    const out = band(noise(frames(0.16), 5), 5200, 0.5);
    for (let i = 0; i < out.length; i++) out[i]! *= Math.exp((-26 * i) / RATE) * Math.min(1, i / 200);
    return finish(out, 0.02);
  }
  // Clarinet: mostly odd overtones, with a vibrato that sets in slowly.
  const out = new Float32Array(frames(3));
  let p = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    p += (TAU * f * (1 + 0.0035 * Math.sin(TAU * 5 * t) * Math.min(1, t / 0.5))) / RATE;
    const s = Math.sin(p);
    const s3 = s * s * s;
    out[i] = s + 0.3 * (3 * s - 4 * s3) + 0.13 * (16 * s3 * s * s - 20 * s3 + 5 * s);
  }
  return finish(shape(out, [[0, 0], [0.045, 1], [0.3, 0.85], [3, 0.7]]), 0.1);
}

// ---------------------------------------------------------------------------
// Effects

function chord(seconds: number, notes: readonly number[], breath: number, seed: number): Float32Array {
  const out = new Float32Array(frames(seconds));
  notes.forEach((f, k) => ring(out, f, 1 / notes.length, 0, k * 0.003));
  const air = band(noise(out.length, seed), 1500);
  for (let i = 0; i < out.length; i++) out[i]! += air[i]! * breath;
  return out;
}

/** Adds the squeal of rubber or brakes, sinking from one pitch to another; it shivers, so that it is no clean tone. */
function squeal(out: Float32Array, at: number, seconds: number, from: number, to: number, gain: number): void {
  const n = frames(seconds);
  const rough = lowPass(noise(n, 97), 90);
  let p = 0;
  for (let i = 0; i < n && frames(at) + i < out.length; i++) {
    const t = i / n;
    p += (TAU * (from + (to - from) * t) * (1 + rough[i]! * 0.5)) / RATE;
    out[frames(at) + i]! += (Math.sin(p) + 0.4 * Math.sin(2 * p)) * gain * Math.sin(Math.PI * t) ** 0.6;
  }
}

export const EFFECTS = {
  /** A small wooden tick for buttons. */
  click: () => {
    const out = new Float32Array(frames(0.06));
    ring(out, 1250, 0.7, 110);
    ring(out, 640, 0.5, 90);
    return finish(out, 0.02);
  },
  build: () => {
    const out = bursts(0.4, [{ at: 0, f: 1700, decay: 42, gain: 1.3, low: true }, { at: 0.11, f: 1300, decay: 50, gain: 0.7, low: true }], 11);
    ring(out, 92, 1, 22);
    ring(out, 118, 0.5, 26, 0.11);
    return finish(out, 0.05);
  },
  demolish: () => finish(bursts(0.8, Array.from({ length: 9 }, (_, k) => ({ at: k * 0.055, f: 900 + ((k * 7) % 5) * 130, decay: 26, gain: 1 - k * 0.08, low: true })), 23), 0.1),
  coin: () => {
    const out = new Float32Array(frames(0.6));
    ring(out, 1760, 0.6, 13);
    ring(out, 2637, 0.5, 11, 0.07);
    ring(out, 5274, 0.12, 16, 0.07);
    return finish(out, 0.1);
  },
  whistle: () => finish(shape(chord(1.8, [523, 659, 784], 0.35, 31), [[0, 0], [0.06, 1], [0.34, 1], [0.42, 0.06], [0.52, 1], [1.35, 0.9], [1.8, 0]])),
  /** Two-tone horn of the diesel and electric locomotives. */
  airhorn: () => {
    const out = new Float32Array(frames(1.3));
    for (const [f, g] of [[311, 0.5], [370, 0.5], [622, 0.2], [740, 0.2], [1110, 0.08]] as const) ring(out, f, g, 0);
    return finish(shape(out, [[0, 0], [0.04, 1], [1, 0.9], [1.3, 0]]));
  },
  /** The deep steam horn of a ship leaving harbour. */
  shiphorn: () => {
    const out = new Float32Array(frames(2.4));
    for (const [f, g] of [[98, 0.55], [147, 0.4], [196, 0.3], [294, 0.14], [392, 0.07]] as const) ring(out, f, g, 0);
    return finish(shape(out, [[0, 0], [0.12, 0.8], [0.3, 1], [1.7, 0.95], [2.4, 0]]));
  },
  /** Piston engines at full power, rising a little as the plane pulls away. */
  propellers: () => {
    const out = new Float32Array(frames(2.6));
    for (let i = 0; i < out.length; i++) {
      const t = i / RATE;
      const turn = 2 * Math.PI * (62 * t + 5 * t * t);
      out[i] = 0.5 * Math.sin(turn) + 0.32 * Math.sin(2.02 * turn) + 0.2 * Math.sin(3.03 * turn) * Math.sin(0.5 * turn) + 0.1 * Math.sin(5.1 * turn);
    }
    return finish(shape(out, [[0, 0], [0.5, 0.8], [1.3, 1], [2.6, 0]]));
  },
  /** The rush of a jet. */
  jet: () => {
    const out = new Float32Array(frames(3));
    let [low, soft, seed] = [0, 0, 7];
    for (let i = 0; i < out.length; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      const noise = seed / 0x3fffffff - 1;
      low += (noise - low) * 0.09;
      soft += (low - soft) * 0.3;
      out[i] = soft * 2.4 + 0.05 * Math.sin((2 * Math.PI * 1900 * i) / RATE);
    }
    return finish(shape(out, [[0, 0], [0.8, 0.8], [1.5, 1], [3, 0]]));
  },
  /** Tyres meeting the runway: two quick chirps and a thump. */
  touchdown: () => {
    const out = bursts(0.75, [{ at: 0, f: 150, decay: 16, gain: 1.6, low: true }, { at: 0, f: 2100, decay: 20, gain: 0.7 }, { at: 0.13, f: 2300, decay: 17, gain: 0.8 }, { at: 0.13, f: 130, decay: 18, gain: 1.1, low: true }], 91);
    squeal(out, 0, 0.12, 1500, 1150, 0.5);
    squeal(out, 0.13, 0.2, 1650, 1080, 0.55);
    return finish(out, 0.1);
  },
  /** Rolling out with the brakes on: the rush of tyres and air, and a squeal that sinks as it slows down. */
  brakes: () => {
    const n = frames(1.7);
    const rush = shape(band(noise(n, 95), 520, 0.5), [[0, 0], [0.12, 1], [0.7, 0.7], [1.7, 0]]);
    for (let i = 0; i < n; i++) rush[i]! *= 3;
    squeal(rush, 0.25, 1.3, 1240, 760, 0.3);
    return finish(rush, 0.2);
  },
  horn: () => {
    const out = new Float32Array(frames(0.6));
    for (const [f, g] of [[349, 0.5], [440, 0.5], [1047, 0.18], [1320, 0.14]] as const) ring(out, f, g, 0);
    return finish(shape(out, [[0, 0], [0.02, 1], [0.17, 1], [0.2, 0], [0.26, 0], [0.28, 1], [0.5, 1], [0.6, 0]]));
  },
  bell: () => {
    const out = new Float32Array(frames(1.8));
    ring(out, 880, 0.6, 2.4);
    ring(out, 2112, 0.3, 4.5);
    ring(out, 3432, 0.14, 7);
    return finish(out, 0.3);
  },
  fanfare: () => {
    const out = new Float32Array(frames(3.2));
    const play = (midi: number, at: number, long: number): void => {
      const note = playNote('clarinet', midi);
      const n = Math.min(note.length, frames(long));
      for (let i = 0; i < n; i++) out[frames(at) + i]! += note[i]! * Math.min(1, (n - i) / 900) * 0.4;
    };
    [[65, 0], [69, 0.18], [72, 0.36], [77, 0.54], [74, 0.9], [77, 1.08]].forEach(([m, t]) => play(m!, t!, t === 0.54 ? 0.34 : 0.17));
    for (const m of [65, 69, 72, 81]) play(m, 1.3, 1.7);
    return finish(out, 0.3);
  },
  thunder: () =>
    finish(bursts(4, [{ at: 0, f: 260, decay: 3.2, gain: 1, low: true }, { at: 0.25, f: 120, decay: 1.4, gain: 1.6, low: true }, { at: 1.1, f: 90, decay: 1.3, gain: 1.2, low: true }, { at: 0.05, f: 700, decay: 9, gain: 0.35, low: true }], 41), 0.8),
  /** A few falling and rising chirps. */
  bird: () => {
    const out = new Float32Array(frames(0.9));
    for (const [at, from, to, long] of [[0, 3900, 3200, 0.09], [0.15, 3900, 3200, 0.09], [0.32, 3100, 4300, 0.14], [0.55, 4300, 3500, 0.2]] as const) {
      let p = 0;
      for (let i = 0; i < frames(long); i++) {
        const t = i / frames(long);
        p += (TAU * (from + (to - from) * t)) / RATE;
        out[frames(at) + i]! += Math.sin(p) * Math.sin(Math.PI * t);
      }
    }
    return finish(out);
  },
} satisfies Record<string, () => Float32Array>;

export type EffectName = keyof typeof EFFECTS;

// ---------------------------------------------------------------------------
// Sounds that go on: their end runs into their beginning

function seamless(x: Float32Array, overlap: number): Float32Array {
  const n = x.length - overlap;
  const out = x.slice(0, n);
  // Equal power, so the noise is as loud in the join as everywhere else.
  for (let i = 0; i < overlap; i++) {
    const t = ((i / overlap) * Math.PI) / 2;
    out[i] = x[i]! * Math.sin(t) + x[n + i]! * Math.cos(t);
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < n; i++) out[i]! /= peak || 1;
  return out;
}

export const LOOPS = {
  rain: () => {
    const soft = band(noise(frames(4.5), 51), 2600, 0.45);
    const drops = noise(soft.length, 52);
    for (let i = 0; i < soft.length; i++) soft[i]! += drops[i]! > 0.9992 ? 0.5 : 0;
    return seamless(lowPass(soft, 5200), frames(0.5));
  },
  /** The low murmur of streets and people. */
  town: () => {
    const x = lowPass(band(noise(frames(6.5), 61), 330, 0.5), 700);
    for (let i = 0; i < x.length; i++) x[i]! *= 1 + 0.35 * Math.sin((TAU * i) / RATE / 1.5) * Math.sin((TAU * i) / RATE / 3);
    return seamless(x, frames(0.5));
  },
  /** Steam engine at work: four puffs, the first one strongest. */
  chuff: () => {
    const beat = 0.25;
    const out = new Float32Array(frames(beat * 4));
    for (let k = 0; k < 4; k++) {
      const puff = band(noise(frames(beat), 71 + k), 620, 0.6);
      for (let i = 0; i < puff.length; i++) out[frames(beat * k) + i]! += puff[i]! * Math.exp((-15 * i) / RATE) * Math.min(1, i / 300) * Math.min(1, (puff.length - i) / 400) * (k === 0 ? 1.3 : 0.9);
    }
    return seamless(out, 0);
  },
} satisfies Record<string, () => Float32Array>;

export type LoopName = keyof typeof LOOPS;

/** The sound of a small dance hall: left and right echo for the music, at the wanted sample rate. */
export function hall(rate: number): [Float32Array, Float32Array] {
  const side = (seed: number): Float32Array => {
    const x = lowPass(noise(frames(1.1), seed), 3400);
    for (let i = 0; i < x.length; i++) x[i]! *= Math.exp((-5 * i) / RATE);
    const out = new Float32Array(Math.floor(((x.length - 1) * rate) / RATE));
    for (let i = 0; i < out.length; i++) {
      const at = (i * RATE) / rate;
      const k = Math.floor(at);
      out[i] = x[k]! + (x[k + 1]! - x[k]!) * (at - k);
    }
    return out;
  };
  return [side(81), side(82)];
}
