/**
 * The music: four tunes of our own for a small 1930s band of clarinet, piano,
 * bass and brushes. Written down as chords and melody; `score` turns a tune
 * into notes for the player.
 *
 * Melody: note and length in beats ("C5:1.5"), "r" is a rest, "|" ends a bar.
 * Half beats are played with swing. Chords: one or two for each bar.
 */
import type { Instrument } from './waves.ts';

export interface Tune {
  name: string;
  bpm: number;
  chords: { a: string; b: string };
  melody: { a: string; b: string };
}

export const TUNES: readonly Tune[] = [
  {
    name: 'Platform Swing',
    bpm: 108,
    chords: { a: 'F6|D7|Gm7|C7|F7|Bb6|F6 C7|F6', b: 'Bb6|Bbm6|F6|D7|G7|G7|C7|C7' },
    melody: {
      a: 'A4:1 C5:.5 D5:.5 C5:2|F#4:.5 A4:.5 C5:1 D5:2|Bb4:.5 D5:.5 F5:1 D5:.5 C5:.5 Bb4:1|C5:.5 Bb4:.5 G4:1 E4:2|A4:1 C5:.5 Eb5:.5 F5:2|D5:.5 Bb4:.5 G4:1 F4:2|F4:.5 A4:.5 C5:1 Bb4:.5 G4:.5 E4:1|F4:3 r:1',
      b: 'D5:1.5 F5:.5 D5:1 Bb4:1|Db5:1.5 F5:.5 Db5:1 Bb4:1|C5:1 A4:.5 C5:.5 F5:2|F#4:.5 A4:.5 C5:1 D5:1 A4:1|B4:1 D5:.5 F5:.5 D5:1 B4:1|G4:.5 A4:.5 B4:.5 D5:.5 F5:2|E5:1 C5:.5 Bb4:.5 G4:1 E4:1|G4:.5 A4:.5 Bb4:.5 B4:.5 C5:2',
    },
  },
  {
    name: 'Evening Mail',
    bpm: 84,
    chords: { a: 'Eb6|Cm7|Fm7|Bb7|Eb7|Ab6 Abm6|Eb6 Bb7|Eb6', b: 'Ab6|Ab6 Adim|Eb6|C7|F7|F7|Bb7|Bb7' },
    melody: {
      a: 'G4:1.5 Bb4:.5 Eb5:2|Eb5:1 C5:1 G4:2|Ab4:1.5 C5:.5 Eb5:1 C5:1|D5:1 Bb4:1 F4:2|G4:1 Bb4:1 Db5:1 Eb5:1|C5:1.5 Eb5:.5 B4:1 Ab4:1|G4:1 Bb4:1 Ab4:1 F4:1|Eb4:3 r:1',
      b: 'C5:1 Eb5:1 F5:1 Eb5:1|C5:2 C5:1 Eb5:1|Bb4:1.5 G4:.5 Eb4:2|E4:1 G4:1 Bb4:1 C5:1|A4:1.5 C5:.5 Eb5:2|F5:1 C5:1 A4:2|D5:1 F5:1 D5:1 Bb4:1|Ab4:1 F4:1 Ab4:1 Bb4:1',
    },
  },
  {
    name: 'Dining Car Rag',
    bpm: 126,
    chords: { a: 'C6|C6|G7|G7|G7|G7|C6|C6 G7', b: 'F6|Fm6|C6|A7|D7|G7|C6 A7|D7 G7' },
    melody: {
      a: 'E5:.5 D5:.5 C5:.5 A4:.5 G4:1 E4:1|G4:.5 A4:.5 C5:.5 D5:.5 E5:2|F5:.5 E5:.5 D5:.5 B4:.5 G4:1 F4:1|G4:.5 B4:.5 D5:.5 E5:.5 F5:2|D5:.5 Eb5:.5 D5:.5 B4:.5 G4:1 A4:.5 B4:.5|D5:1 B4:1 F4:.5 A4:.5 G4:1|E4:.5 G4:.5 C5:1 E5:.5 D5:.5 C5:1|C5:2 B4:1 r:1',
      b: 'A4:1 C5:.5 D5:.5 F5:2|Ab4:1 C5:.5 D5:.5 F5:2|E5:1 C5:1 G4:1 E4:1|C#5:1 E5:.5 C#5:.5 A4:2|D5:.5 C5:.5 A4:.5 F#4:.5 D4:1 F#4:1|G4:.5 A4:.5 B4:.5 D5:.5 F5:1 D5:1|E5:1 C5:1 C#5:1 A4:1|C5:1 A4:1 B4:1 D5:1',
    },
  },
  {
    name: 'Night Express',
    bpm: 96,
    chords: { a: 'Dm6|Dm6|Gm7|A7|Dm6|Bb7|A7|Dm6', b: 'Gm7|C7|F6|Bb6|Gm7|Edim|A7|A7' },
    melody: {
      a: 'D4:.5 F4:.5 A4:1 B4:.5 A4:.5 F4:1|A4:1 D5:1 A4:2|Bb4:.5 A4:.5 G4:1 Bb4:1 D5:1|C#5:1 A4:.5 G4:.5 E4:2|D4:.5 F4:.5 A4:1 D5:1 F5:1|D5:1 Bb4:.5 Ab4:.5 F4:2|E4:1 G4:.5 Bb4:.5 A4:1 C#5:1|D5:3 r:1',
      b: 'Bb4:1 D5:1 F5:1 D5:1|E5:1 C5:1 Bb4:1 G4:1|A4:1 C5:1 F5:2|D5:1.5 Bb4:.5 G4:1 F4:1|G4:1 Bb4:1 D5:1 F5:1|E5:1 C#5:1 Bb4:1 G4:1|A4:1 C#5:1 E5:1 G5:1|E5:1 C#5:1 A4:2',
    },
  },
];

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const KINDS: Record<string, readonly number[]> = {
  '6': [0, 4, 7, 9],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  m6: [0, 3, 7, 9],
  dim: [0, 3, 6, 9],
};

/** "Bb4" as a midi number (without an octave: 0–11). */
export function pitch(name: string): number {
  const m = /^([A-G])([#b]?)(\d?)$/.exec(name);
  if (!m) throw new Error(`Unknown note ${name}`);
  const p = STEPS[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return m[3] ? p + 12 * (Number(m[3]) + 1) : (p + 12) % 12;
}

/** The notes of a chord as 0–11, root first. */
export function chordTones(name: string): number[] {
  const m = /^([A-G][#b]?)(.+)$/.exec(name);
  const kind = m && KINDS[m[2]!];
  if (!m || !kind) throw new Error(`Unknown chord ${name}`);
  return kind.map((k) => (pitch(m[1]!) + k) % 12);
}

export interface MelodyNote {
  bar: number;
  beat: number;
  /** Midi number, or -1 for a rest. */
  midi: number;
  beats: number;
}

export function readMelody(text: string): MelodyNote[] {
  const out: MelodyNote[] = [];
  text.split('|').forEach((bar, n) => {
    let beat = 0;
    for (const part of bar.trim().split(/\s+/)) {
      const [name, long] = part.split(':') as [string, string];
      out.push({ bar: n, beat, midi: name === 'r' ? -1 : pitch(name), beats: Number(long) });
      beat += Number(long);
    }
  });
  return out;
}

export interface ScoreNote {
  /** Seconds from the start of the tune. */
  at: number;
  instrument: Instrument;
  midi: number;
  seconds: number;
  gain: number;
  /** -1 (left) to 1 (right). */
  pan: number;
}

/** The parts in order; in the second round the piano takes the tune first. */
const FORM = [
  ['a', 'clarinet'], ['a', 'clarinet'], ['b', 'clarinet'], ['a', 'clarinet'],
  ['a', 'piano'], ['b', 'clarinet'], ['a', 'clarinet'],
] as const;
const BARS = 8;

/** The second of two half beats comes late: that is the swing. */
export function swing(beat: number): number {
  const whole = Math.floor(beat);
  const part = beat - whole;
  return whole + (part < 0.5 ? part * 1.3 : 0.65 + (part - 0.5) * 0.7);
}

/** All notes of a tune in order of time. */
export function score(tune: Tune): ScoreNote[] {
  const beat = 60 / tune.bpm;
  const out: ScoreNote[] = [];
  const add = (beats: number, instrument: Instrument, midi: number, long: number, gain: number, pan: number): void => {
    // Nobody plays exactly on time, but always in the same way.
    const human = (((out.length * 7919) % 13) / 13 - 0.5) * 0.012;
    out.push({ at: Math.max(0, beats * beat + human), instrument, midi, seconds: long * beat, gain, pan });
  };
  FORM.forEach(([part, lead], k) => {
    const start = k * BARS * 4;
    const chords = tune.chords[part].split('|').map((bar) => bar.trim().split(' '));
    chords.forEach((bar, n) => {
      const t = start + n * 4;
      for (const q of [0, 1, 2, 3]) {
        const [root, third, fifth, top] = chordTones(bar[bar.length > 1 && q >= 2 ? 1 : 0]!) as [number, number, number, number];
        if (q % 2 === 0) {
          // Root on one, fifth on three; the low E of a double bass is the bottom.
          const note = q === 0 || bar.length > 1 ? root : fifth;
          add(t + q, 'bass', 28 + ((note - 4 + 12) % 12), 0.95, 0.8, 0);
        } else {
          for (const m of [third, fifth, top]) add(t + q, 'piano', 53 + ((m - 5 + 12) % 12), 0.4, 0.2, -0.3);
          add(t + q, 'brush', 60, 0.3, 0.16, 0.35);
        }
        add(t + swing(q + 0.5), 'brush', 60, 0.2, 0.07, 0.35);
      }
    });
    for (const note of readMelody(tune.melody[part])) {
      if (note.midi < 0) continue;
      const from = swing(note.beat);
      const long = (swing(note.beat + note.beats) - from) * 0.93;
      const at = start + note.bar * 4 + from;
      if (lead === 'piano') {
        add(at, 'piano', note.midi + 12, long + 0.3, 0.42, -0.15);
        add(at, 'piano', note.midi, long + 0.3, 0.22, -0.15);
      } else add(at, 'clarinet', note.midi, long, 0.36, 0.18);
    }
  });
  const end = FORM.length * BARS * 4;
  const last = tune.chords.a.split('|').at(-1)!.split(' ')[0]!;
  for (const m of chordTones(last)) add(end, 'piano', 53 + ((m - 5 + 12) % 12), 3, 0.25, -0.2);
  add(end, 'bass', 28 + ((chordTones(last)[0]! - 4 + 12) % 12), 2, 0.8, 0);
  return out.sort((p, q) => p.at - q.at);
}
