/**
 * Where ships can sail (GDD 5.4): the sea and lakes, but not rivers. Harbours,
 * shipyards and oil platforms stand in the water and block it. A bridge has one
 * span that opens, near its middle, and ships pass it straight through there.
 */
import data from '../data/ships.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS, dirInfo } from './constants.ts';
import { MinHeap } from './pathfinding.ts';
import type { World } from './world.ts';

const [BLOCKED, OPEN, SPAN] = [0, 1, 2] as const;

interface Sea {
  key: number;
  /** For every tile: blocked, open water, or the opening span of a bridge. */
  kind: Uint8Array;
  /** Near the shore or something built, where ships only go if they have to. */
  shore: Uint8Array;
  /** The number of the water each tile belongs to, or -1. */
  body: Int32Array;
  sizes: number[];
  /** For each tile of an opening span: all tiles that open together, in line with the ships. */
  spans: Map<number, readonly number[]>;
}
const memory = new WeakMap<World, Sea>();

/** The sea or a lake. */
export const isDeep = (world: World, i: number): boolean => world.map.water[i] === WaterKind.Sea || world.map.water[i] === WaterKind.Lake;
const bridged = (world: World, i: number): number => world.roads[i]! | world.rails[i]!;

function sea(world: World): Sea {
  // Everything that changes the water goes through an action of the player, or is an oil platform.
  const key = world.builds * 1000 + world.map.industries.length + world.waterChanges * 7;
  const old = memory.get(world);
  if (old?.key === key) return old;
  const { size, map } = world;
  const kind = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    if (isDeep(world, i) && bridged(world, i) === 0 && !world.quays.has(i) && map.occupant[i] === Occupant.None) kind[i] = OPEN;
  }
  const spans = findSpans(world, kind);
  for (const i of spans.keys()) kind[i] = SPAN;
  const fresh: Sea = { key, kind, shore: new Uint8Array(size), body: new Int32Array(size).fill(-1), sizes: [], spans };
  for (let i = 0; i < size; i++) {
    if (kind[i] !== OPEN) continue;
    for (const n of ring(world, i)) if (n < 0 || kind[n] === BLOCKED) fresh.shore[i] = 1;
  }
  memory.set(world, fresh);
  for (let i = 0; i < size; i++) {
    if (kind[i] === BLOCKED || fresh.body[i] !== -1) continue;
    const id = fresh.sizes.length;
    const todo = [i];
    fresh.body[i] = id;
    let n = 0;
    while (todo.length > 0) {
      const at = todo.pop()!;
      n++;
      for (const d of DIRS) {
        const next = beside(world, at, d.dx, d.dy);
        if (next < 0 || fresh.body[next] !== -1 || !canSail(world, at, next)) continue;
        fresh.body[next] = id;
        todo.push(next);
      }
    }
    fresh.sizes.push(n);
  }
  return fresh;
}

/** The tile at an offset from another, or -1 outside the map. */
export function beside(world: World, i: number, dx: number, dy: number): number {
  const { width, height } = world.map;
  const x = (i % width) + dx;
  const y = Math.floor(i / width) + dy;
  return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x;
}

const AROUND = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;
/** The eight tiles around one, clockwise from the north; -1 outside the map. */
const ring = (world: World, i: number): number[] => AROUND.map(([dx, dy]) => beside(world, i, dx, dy));

/**
 * Bridges side by side open together. Of the places where there is open water
 * on both sides, the span is the one closest to the middle.
 */
function findSpans(world: World, kind: Uint8Array): Sea['spans'] {
  const { width } = world.map;
  const out: Sea['spans'] = new Map();
  const seen = new Set<number>();
  for (let start = 0; start < world.size; start++) {
    if (seen.has(start) || !isDeep(world, start) || bridged(world, start) === 0) continue;
    const along = (bridged(world, start) & 10) !== 0;
    const same = (i: number): boolean => i >= 0 && world.map.water[i] !== WaterKind.None && bridged(world, i) !== 0 && ((bridged(world, i) & 10) !== 0) === along;
    const group = [start];
    seen.add(start);
    for (const i of group) {
      for (const d of DIRS) {
        const n = beside(world, i, d.dx, d.dy);
        if (!same(n) || seen.has(n)) continue;
        seen.add(n);
        group.push(n);
      }
    }
    const [dx, dy] = along ? [0, 1] : [1, 0];
    const runs: number[][] = [];
    for (const i of group) {
      if (same(beside(world, i, -dx, -dy))) continue; // not the first of its row
      const run = [i];
      for (let n = beside(world, i, dx, dy); same(n); n = beside(world, n, dx, dy)) run.push(n);
      const ends = [beside(world, i, -dx, -dy), beside(world, run[run.length - 1]!, dx, dy)];
      const level = world.map.heights[i];
      if (ends.every((n) => n >= 0 && kind[n] === OPEN && world.map.heights[n] === level) && run.every((n) => isDeep(world, n) && world.map.heights[n] === level)) runs.push(run);
    }
    if (runs.length === 0) continue;
    const place = (i: number): number => (along ? i % width : Math.floor(i / width));
    const at = group.map(place);
    const middle = (Math.min(...at) + Math.max(...at)) / 2;
    const best = runs.reduce((a, b) => (Math.abs(place(b[0]!) - middle) < Math.abs(place(a[0]!) - middle) ? b : a));
    for (const i of best) out.set(i, best);
  }
  return out;
}

/** Whether a ship can go from one tile to a neighbour, also diagonally on open water. */
export function canSail(world: World, a: number, b: number): boolean {
  const { kind } = sea(world);
  const { width, heights } = world.map;
  if (kind[b] === BLOCKED || heights[a] !== heights[b]) return false;
  const dx = (b % width) - (a % width);
  const dy = Math.floor(b / width) - Math.floor(a / width);
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || (dx === 0 && dy === 0)) return false;
  if (dx !== 0 && dy !== 0) return kind[a] !== SPAN && kind[b] === OPEN && kind[a + dx] === OPEN && kind[b - dx] === OPEN;
  // Straight through below a bridge.
  for (const i of [a, b]) if (kind[i] === SPAN && ((bridged(world, i) & 10) !== 0) !== (dy !== 0)) return false;
  return true;
}

/** All tiles of the opening span that a tile belongs to, or undefined. */
export const spanAt = (world: World, i: number): readonly number[] | undefined => sea(world).spans.get(i);
/** The spans of all bridges that can open, each once. */
export const allSpans = (world: World): Array<readonly number[]> => [...new Set(sea(world).spans.values())];
export const isOpenWater = (world: World, i: number): boolean => sea(world).kind[i] === OPEN;
export const bodyOf = (world: World, i: number): number => sea(world).body[i] ?? -1;
export const bodySize = (world: World, body: number): number => sea(world).sizes[body] ?? 0;

/** Where ships lie at a harbour, shipyard or platform: the water in front of it (-1 without one). */
export function berthOf(world: World, quay: number): number {
  const bit = world.quays.get(quay);
  return bit === undefined ? -1 : beside(world, quay, dirInfo(bit).dx, dirInfo(bit).dy);
}

/** The harbour, shipyard or platform whose ships lie on this tile, or -1. */
export function quayAt(world: World, water: number): number {
  for (const d of DIRS) {
    const n = beside(world, water, -d.dx, -d.dy);
    if (n >= 0 && world.quays.get(n) === d.bit) return n;
  }
  return -1;
}

/** Whether water that is taken away would cut the water around it in two. */
export function wouldDivide(world: World, i: number): boolean {
  const { kind } = sea(world);
  const wet = ring(world, i).map((n) => n >= 0 && kind[n] !== BLOCKED);
  // Count the stretches of water around the tile; corners only count next to a side.
  let stretches = 0;
  for (let k = 0; k < 8; k += 2) {
    if (!wet[k]) continue;
    const joined = wet[(k + 7) % 8] && wet[(k + 6) % 8];
    if (!joined) stretches++;
  }
  return stretches > 1;
}

/** The way for a ship between two tiles (both included), or null. It keeps a little off the shore where it can. */
export function seaPath(world: World, start: number, goal: number): number[] | null {
  if (start === goal) return [start];
  const s = sea(world);
  if (goal < 0 || s.kind[goal] === BLOCKED) return null;
  if (s.body[start] !== -1 && s.body[start] !== s.body[goal]) return null;
  const { width } = world.map;
  const berths = new Set([...world.quays.keys()].map((q) => berthOf(world, q)));
  const [gx, gy] = [goal % width, Math.floor(goal / width)];
  const left = (i: number): number => {
    const [dx, dy] = [Math.abs((i % width) - gx), Math.abs(Math.floor(i / width) - gy)];
    return Math.max(dx, dy) + Math.min(dx, dy) * (Math.SQRT2 - 1);
  };
  const cost = new Map<number, number>([[start, 0]]);
  const cameFrom = new Map<number, number>();
  const open = new MinHeap();
  open.push(start, 0);
  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goal) {
      const path = [cur];
      for (let c = cur; cameFrom.has(c); ) path.push((c = cameFrom.get(c)!));
      return path.reverse();
    }
    const g = cost.get(cur)!;
    for (const [dx, dy] of AROUND) {
      const n = beside(world, cur, dx, dy);
      if (n < 0 || !canSail(world, cur, n)) continue;
      const step = dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
      const extra = s.shore[n] ? data.shoreCost : 0;
      const ng = g + step * (1 + extra) + (s.kind[n] === SPAN ? data.bridgeCost : 0) + (n !== goal && berths.has(n) ? data.berthCost : 0);
      const known = cost.get(n);
      if (known !== undefined && known <= ng + 1e-9) continue;
      cost.set(n, ng);
      cameFrom.set(n, cur);
      open.push(n, ng + left(n));
    }
  }
  return null;
}
