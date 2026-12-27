/**
 * Tracks that cross each other: which lines run through a tile, so that they
 * are drawn as an X instead of a junction, and trains keep to them.
 *
 * Two straight tracks cross on one tile that is open to all four sides. A
 * diagonal is a staircase, so it shares an edge between two tiles with the line
 * it crosses: both tiles are open to three sides, and the lines meet exactly in
 * the middle of that edge.
 *
 * Trains may still turn from one track to the other there. The curve for that
 * is only drawn while the route of a train uses it.
 */
import { DIRS, TICKS_PER_DAY } from '../sim/constants.ts';
import { seenFrom } from '../sim/diagonal.ts';
import { linesDrawn } from '../sim/strokes.ts';
import { above } from '../sim/tunnels.ts';
import type { World } from '../sim/world.ts';

/** A curve nobody has used for this long is taken away again. */
const KEEP_TICKS = 400 * TICKS_PER_DAY;

const opposite = (bit: number): number => (bit <= 2 ? bit * 4 : bit / 4);
const beside = (i: number, bit: number, width: number): number => {
  const d = DIRS.find((q) => q.bit === bit)!;
  return i + d.dx + d.dy * width;
};
const isThree = (bits: number): boolean => bits === 7 || bits === 11 || bits === 13 || bits === 14;

/** Whether the diagonal through sides `a` and `b` of tile `i` goes on beyond side `a`. */
const goesOn = (layer: Uint8Array, width: number, i: number, a: number, b: number): boolean => {
  const want = 15 - (a | b);
  return (seenFrom(layer, beside(i, a, width), opposite(a)) & want) === want;
};

/** The lines over a tile open to all sides: straight ones, and any diagonals that go on at both ends. */
function linesOver(layer: Uint8Array, width: number, i: number): number[] {
  const bends = [3, 6, 9, 12].filter((b) => {
    const [p, q] = DIRS.map((d) => d.bit).filter((s) => b & s) as [number, number];
    return goesOn(layer, width, i, p, q) && goesOn(layer, width, i, q, p);
  });
  const straights = [5, 10].filter((l) => DIRS.every((d) => (l & d.bit) === 0 || (seenFrom(layer, beside(i, d.bit, width), d.opposite) & l) === l));
  const all = [...bends, ...straights];
  return bends.length > 0 && all.length <= 3 && all.reduce((m, l) => m | l, 0) === 15 ? all : [5, 10];
}

/** The same from how the track was drawn: that also tells short lines over each other from switches. */
function crossingDrawn(layer: Uint8Array, width: number, i: number, strokes: Uint16Array): number[] | null {
  const lines = linesDrawn(layer, strokes, i);
  if (!lines) return null;
  if (layer[i] === 15) return lines;
  // Two lines come together at one side of the tile and part again on the next one.
  for (const { bit: x } of DIRS) {
    const here = lines.filter((p) => p & x);
    if (here.length !== 2) continue;
    const there = linesDrawn(layer, strokes, beside(i, x, width));
    if (there && there.filter((p) => p & opposite(x)).length > 1) return here;
  }
  return null;
}

/** The lines (mostly two) that cross on (or at the edge of) a tile, each as the two sides it joins; null if none do. */
export function crossingAt(layer: Uint8Array, width: number, i: number, strokes?: Uint16Array): number[] | null {
  const bits = layer[i]!;
  const drawn = strokes && crossingDrawn(layer, width, i, strokes);
  if (drawn) return drawn;
  if (bits === 15) return linesOver(layer, width, i);
  if (!isThree(bits)) return null;
  for (const { bit: x } of DIRS) {
    if ((bits & x) === 0) continue;
    const j = beside(i, x, width);
    const other = layer[j]!;
    const back = opposite(x);
    const [p, q] = DIRS.map((d) => d.bit).filter((b) => b !== x && (bits & b) !== 0) as [number, number];
    if (other === 15) {
      // Next to a tile with several lines: each of the two has to be one of them.
      const lines = linesOver(layer, width, j);
      const on = (s: number): boolean => (s === back ? lines.includes(s | x) : lines.includes(15 - (s | x)) && goesOn(layer, width, i, s, x));
      if (on(p) && on(q)) return [p | x, q | x];
      continue;
    }
    if (!isThree(other) || (other & back) === 0) continue;
    if (p === opposite(q)) {
      // Two diagonals: on the other tile both sides are open as well.
      if (other !== (p | q | back)) continue;
      const on = [p, q].every((s) => goesOn(layer, width, i, s, x) && goesOn(layer, width, j, s, back));
      if (on) return [p | x, q | x];
      continue;
    }
    // A straight line and a diagonal that comes in on one side of it and leaves on the other.
    const side = p === back ? q : p;
    if (other !== (x | back | opposite(side))) continue;
    if (goesOn(layer, width, i, side, x) && goesOn(layer, width, j, opposite(side), back)) return [x | back, side | x];
  }
  return null;
}

/** The two sides a train goes in and out of on tile `b` between `a` and `c`, as bits. */
function sidesOf(size: number, width: number, a: number, b: number, c: number): number {
  let out = 0;
  for (const n of [a, c]) {
    const step = above(size, n) - b;
    out |= step === 1 ? 2 : step === -1 ? 8 : step === width ? 4 : step === -width ? 1 : 0;
  }
  return out;
}

interface Turns {
  /** For every crossing where a train turns: the turns, and when each was last on a route. */
  at: Map<number, Map<number, number>>;
  /** The path of each train as last looked at. */
  paths: Map<number, readonly number[]>;
  looked: number;
}
const memory = new WeakMap<World, Turns>();

/** The turns that trains make on a crossing, each as the two sides it joins. */
export function turnsAt(world: World, i: number): number[] {
  const at = memory.get(world)?.at.get(i);
  return at ? [...at.keys()].sort((a, b) => a - b) : [];
}

/** Looks at the routes of the trains; returns the tiles where a curve appears or goes. */
export function refreshTurns(world: World): number[] {
  let m = memory.get(world);
  if (!m) memory.set(world, (m = { at: new Map(), paths: new Map(), looked: world.tick }));
  const { width } = world.map;
  const changed: number[] = [];
  const all = world.tick - m.looked > 30 * TICKS_PER_DAY;
  for (const v of world.vehicles) {
    if (v.model !== 'train' || (!all && m.paths.get(v.id) === v.path)) continue;
    m.paths.set(v.id, v.path);
    const way = [...[...v.trail].reverse(), ...v.path.slice(v.path[v.pathIndex] === v.tile ? v.pathIndex : 0)];
    for (let k = 1; k < way.length - 1; k++) {
      const i = way[k]!;
      if (i >= world.size) continue;
      const lines = crossingAt(world.rails, width, i, world.strokes);
      if (!lines) continue;
      const sides = sidesOf(world.size, width, way[k - 1]!, i, way[k + 1]!);
      if (lines.includes(sides) || sides === 0 || (sides & (sides - 1)) === 0) continue;
      let turns = m.at.get(i);
      if (!turns) m.at.set(i, (turns = new Map()));
      if (!turns.has(sides)) changed.push(i);
      turns.set(sides, world.tick);
    }
  }
  if (all) {
    m.looked = world.tick;
    for (const [i, turns] of m.at) {
      for (const [sides, tick] of turns) {
        if (world.tick - tick <= KEEP_TICKS) continue;
        turns.delete(sides);
        changed.push(i);
      }
    }
  }
  return changed;
}

