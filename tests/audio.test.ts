import { describe, expect, it } from 'vitest';
import { TUNES, chordTones, pitch, readMelody, score, swing } from '../src/audio/tunes.ts';
import { EFFECTS, LOOPS, RATE, hall, playNote } from '../src/audio/waves.ts';
import { Soundscape, closeness, hear, treesNear, type Ear } from '../src/audio/soundscape.ts';
import type { AudioPlayer } from '../src/audio/player.ts';
import { Terrain } from '../src/mapgen/types.ts';
import { World } from '../src/sim/world.ts';
import { addTown, flatMap, row } from './helpers.ts';

const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('sounds', () => {
  it('are clean: never too loud, no click at the start or end, the same every time', () => {
    for (const [name, make] of Object.entries(EFFECTS)) {
      const x = make();
      expect(x.every(Number.isFinite), name).toBe(true);
      expect(peak(x), name).toBeGreaterThan(0.8);
      expect(peak(x), name).toBeLessThanOrEqual(1.0001);
      expect(Math.abs(x[0]!) + Math.abs(x[x.length - 1]!), name).toBeLessThan(0.01);
      expect(x.length / RATE, name).toBeLessThan(4.5);
      expect(make()).toEqual(x);
    }
  });

  it('that go on have no jump where they start over', () => {
    for (const [name, make] of Object.entries(LOOPS)) {
      const x = make();
      let step = 0;
      for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i]! - x[i - 1]!));
      expect(Math.abs(x[0]! - x[x.length - 1]!), name).toBeLessThanOrEqual(step);
      expect(peak(x)).toBeLessThanOrEqual(1.0001);
    }
  });

  it('has an echo that lasts equally long at every sample rate', () => {
    for (const rate of [24000, 44100, 48000]) {
      const [left, right] = hall(rate);
      expect(left.length / rate).toBeCloseTo(1.1, 2);
      expect(left.every(Number.isFinite)).toBe(true);
      expect(left).not.toEqual(right);
    }
  });

  it('of the instruments are in tune', () => {
    for (const [instrument, midi] of [['piano', 69], ['clarinet', 69], ['bass', 45]] as const) {
      const x = playNote(instrument, midi);
      const f = 440 * 2 ** ((midi - 69) / 12);
      // The wanted note is much stronger than its neighbours on the keyboard.
      const power = (at: number): number => {
        let [c, s] = [0, 0];
        for (let i = 0; i < RATE; i++) {
          c += x[i]! * Math.cos((2 * Math.PI * at * i) / RATE);
          s += x[i]! * Math.sin((2 * Math.PI * at * i) / RATE);
        }
        return Math.hypot(c, s);
      };
      expect(power(f)).toBeGreaterThan(4 * power(f * 2 ** (1 / 12)));
      expect(power(f)).toBeGreaterThan(4 * power(f / 2 ** (1 / 12)));
    }
  });
});

describe('music', () => {
  it('has bars of four beats, 8 to a part, and long notes that fit the chord', () => {
    for (const tune of TUNES) {
      for (const part of ['a', 'b'] as const) {
        const bars = tune.chords[part].split('|').map((b) => b.trim().split(' '));
        const notes = readMelody(tune.melody[part]);
        expect(bars).toHaveLength(8);
        for (let bar = 0; bar < 8; bar++) {
          const here = notes.filter((n) => n.bar === bar);
          const where = `${tune.name} ${part}${bar + 1}`;
          expect(here.reduce((s, n) => s + n.beats, 0), where).toBe(4);
          for (const n of here) {
            if (n.midi < 0 || n.beats < 1) continue;
            const chord = chordTones(bars[bar]![bars[bar]!.length > 1 && n.beat >= 2 ? 1 : 0]!);
            // Chord notes, or the ninth or thirteenth above the root.
            const fits = [...chord, (chord[0]! + 2) % 12, (chord[0]! + 9) % 12];
            expect(fits, `${where}, beat ${n.beat + 1}`).toContain(n.midi % 12);
            expect(n.midi).toBeGreaterThanOrEqual(pitch('D4'));
            expect(n.midi).toBeLessThanOrEqual(pitch('G5'));
          }
        }
      }
    }
  });

  it('is a minute or two a tune, in order, with notes the instruments can play', () => {
    expect(new Set(TUNES.map((t) => t.name)).size).toBe(TUNES.length);
    for (const tune of TUNES) {
      const notes = score(tune);
      expect(notes.at(-1)!.at).toBeGreaterThan(75);
      expect(notes.at(-1)!.at).toBeLessThan(180);
      for (let k = 0; k < notes.length; k++) {
        if (k > 0) expect(notes[k]!.at).toBeGreaterThanOrEqual(notes[k - 1]!.at);
        expect(notes[k]!.seconds).toBeGreaterThan(0);
        if (notes[k]!.instrument === 'clarinet') expect(notes[k]!.seconds).toBeLessThan(2.9);
      }
      expect(score(tune)).toEqual(notes);
    }
  });

  it('swings', () => {
    expect([0, 0.5, 1, 1.5, 2].map(swing)).toEqual([0, 0.65, 1, 1.65, 2]);
  });
});

describe('what is heard from the map', () => {
  const W = 24;
  const setup = (): { w: World; heard: string[]; loops: Map<string, number>; scape: Soundscape; ear: Ear } => {
    const map = flatMap(W, W);
    addTown(map, 5, 5, 1500);
    addTown(map, 18, 5);
    const w = new World(map);
    w.finance.money = 1e6;
    const heard: string[] = [];
    const loops = new Map<string, number>();
    const fake = { play: (n: string) => heard.push(n), loop: (n: string, level: number) => loops.set(n, level) };
    const ear: Ear = { width: 400, height: 400, zoom: 1.7, middle: () => 0, place: (t) => ({ x: (t % W) * 16 + 8, y: Math.floor(t / W) * 16 + 8 }) };
    return { w, heard, loops, scape: new Soundscape(fake as unknown as AudioPlayer), ear };
  };

  it('is louder close up and on the right side, and nothing off the screen', () => {
    const { ear } = setup();
    expect(hear(ear, 12 * W + 23).pan).toBeGreaterThan(0.5);
    expect(hear(ear, 12 * W).pan).toBeLessThan(-0.5);
    expect(hear(ear, 12 * W + 12).gain).toBeGreaterThan(hear(ear, 0).gain);
    expect(hear({ ...ear, place: () => ({ x: -5, y: 20 }) }, 0).gain).toBe(0);
    expect([closeness(0.2), closeness(2)]).toEqual([0, 1]);
  });

  it('is a whistle when a steam train leaves, puffing while it runs, and silence on pause', () => {
    const { w, heard, loops, scape, ear } = setup();
    expect(w.placeStation(row(w.map, 9, 3, 5)).ok).toBe(true);
    expect(w.placeStation(row(w.map, 9, 16, 18)).ok).toBe(true);
    expect(w.buildRail(row(w.map, 9, 5, 16)).ok).toBe(true);
    expect(w.placeDepot(10 * W + 10, 'rail').ok).toBe(true);
    const v = w.buyTrain([...w.depots.keys()][0]!, 'passengers', 2)!;
    w.setRoute(v.id, [...w.stops.keys()]);
    let puffing = 0;
    for (let t = 0; t < 30 * 60; t++) {
      w.step();
      scape.update(w, ear, 1, 0.11, true);
      puffing = Math.max(puffing, loops.get('chuff') ?? 0);
    }
    expect(v.arrivals).toBeGreaterThan(1);
    expect(heard).toContain('whistle');
    expect(puffing).toBeGreaterThan(0.1);
    expect(loops.get('town')).toBeGreaterThan(0.2);
    scape.update(w, ear, 0, 0.11, true);
    expect([...loops.values()].every((l) => l === 0)).toBe(true);
  });

  it('has birds only near trees', () => {
    const { w } = setup();
    expect(treesNear(w, 12 * W + 12)).toBe(false);
    w.map.terrain[14 * W + 14] = Terrain.Forest;
    expect(treesNear(w, 12 * W + 12)).toBe(true);
    expect(treesNear(w, -1)).toBe(false);
  });
});

it('is heard when a plane starts to roll, touches down and brakes, once each time', () => {
  const map = flatMap(100, 40);
  addTown(map, 12, 10, 1500);
  addTown(map, 88, 28, 1500);
  const w = new World(map);
  w.tick = (6 * 365 + 4) * 30;
  w.finance.money = 5_000_000;
  w.placeAirport(17 * 100 + 12);
  w.placeAirport(35 * 100 + 88);
  const v = w.buyVehicle([...w.airports.keys()][0]!, 'lapwing')!;
  w.setRoute(v.id, [...w.stops.keys()]);
  const heard: string[] = [];
  const scape = new Soundscape({ play: (name: string) => heard.push(name), loop: () => undefined } as unknown as AudioPlayer);
  const ear: Ear = { width: 100, height: 100, zoom: 2, place: () => ({ x: 50, y: 50 }), middle: () => -1 };
  let landings = 0;
  for (let k = 0; k < 60 * 10; k++) {
    for (let t = 0; t < 3; t++) {
      const was = v.flight!.phase;
      w.step();
      if (was === 'landing' && v.flight!.phase !== 'landing') landings++;
    }
    scape.update(w, ear, 1, 0.11, false);
  }
  const plane = heard.filter((n) => ['propellers', 'touchdown', 'brakes'].includes(n));
  expect(landings).toBeGreaterThan(1);
  // The last one may still be rolling.
  expect([landings, landings + 1]).toContain(plane.filter((n) => n === 'touchdown').length);
  plane.forEach((n, k) => expect(n).toBe(['propellers', 'touchdown', 'brakes'][k % 3]));
});
