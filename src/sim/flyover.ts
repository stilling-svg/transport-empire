/**
 * Railway bridges over track and roads (GDD 5.1). The deck uses the second half
 * of the track layer, like a tunnel (see tunnels.ts), only it lies above the
 * ground: `tunnelHeight` is higher than `level`. What runs below stays as it is,
 * and trains above and below never meet. Ramps on ordinary raised track lead up
 * to the deck at both ends.
 */
import { hasTransformer } from './power.ts';
import costs from '../data/costs.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS, dirInfo } from './constants.ts';
import { twinOf } from './diagonal.ts';
import { builtLevel } from './earthworks.ts';
import { onItsWay } from './parallel.ts';
import { planRail } from './rails.ts';
import type { RoadPlan, RoadState } from './roads.ts';
import type { World } from './world.ts';

/** How far the deck lies above what runs below it, in height steps. */
export const CLEARANCE = costs.flyoverClearance;

/** The directions the deck above a tile runs in (5 or 10), or 0 if there is none. */
export function deckOf(state: Pick<RoadState, 'rails' | 'tunnelHeight' | 'level'>, i: number): number {
  const size = state.level.length;
  if (i < 0 || i >= size) return 0;
  const bits = state.rails[i + size]!;
  return (bits === 5 || bits === 10) && state.tunnelHeight[i]! > state.level[i]! ? bits : 0;
}

/** The direction in which the track on a tile leads onto a deck, or 0: it is the top of a ramp. */
export function ontoDeck(state: Pick<RoadState, 'rails' | 'tunnelHeight' | 'level' | 'map'>, i: number): number {
  if (i < 0 || i >= state.level.length) return 0;
  return DIRS.find((d) => {
    const n = i + d.dx + d.dy * state.map.width;
    return (state.rails[i]! & d.bit) !== 0 && (state.rails[n]! & d.opposite) === 0 && (deckOf(state, n) & d.opposite) !== 0;
  })?.bit ?? 0;
}

/** Why track or a road may not run over tile `i` in these directions, because of a bridge above it. */
export function underDeck(state: RoadState, i: number, dirs: number): string | null {
  const deck = deckOf(state, i);
  return deck !== 0 && (dirs & deck) !== 0 ? 'Below a bridge, only straight across' : null;
}

/** The tiles of the bridge above tile `i`, in order (empty if there is none). */
export function deckAt(state: RoadState, i: number): number[] {
  const bits = deckOf(state, i);
  if (bits === 0) return [];
  const step = bits === 10 ? 1 : state.map.width;
  const same = (j: number): boolean => deckOf(state, j) === bits && (bits === 5 || Math.floor(j / state.map.width) === Math.floor(i / state.map.width));
  let first = i;
  while (same(first - step)) first -= step;
  const out: number[] = [];
  for (let j = first; same(j); j += step) out.push(j);
  return out;
}

export interface FlyoverPlan {
  ok: boolean;
  reason?: string;
  cost: number;
  /** The tiles below the deck, and its height. */
  deck: number[];
  height: number;
  /** The ramps, each from the far end up to the deck. */
  sides: RoadPlan[];
  /** Direction bit from the first ramp to the other. */
  dir: number;
}

/**
 * Plans a bridge along a drag, over all track and roads it crosses. The ramps
 * are added if the drag is too short for them, and join track that is in line.
 */
export function planFlyover(world: World, drag: readonly number[]): FlyoverPlan {
  const { map, rails, roads, size } = world;
  const { width, height } = map;
  const [from, to] = [drag[0] ?? -1, drag[drag.length - 1] ?? -1];
  const [x0, y0] = [from % width, Math.floor(from / width)];
  const [dx, dy] = [(to % width) - x0, Math.floor(to / width) - y0];
  const alongX = Math.abs(dx) >= Math.abs(dy);
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  const dir = alongX ? (dx < 0 ? 8 : 2) : dy < 0 ? 1 : 4;
  const d = dirInfo(dir);
  const along = alongX ? 10 : 5;
  const across = 15 - along;
  const plan: FlyoverPlan = { ok: false, cost: 0, deck: [], height: 0, sides: [], dir };
  const no = (reason: string): FlyoverPlan => ({ ...plan, reason });
  if (from < 0 || n < 1) return no('Drag across the track or road the bridge goes over');
  /** The tile `k` steps from the start of the drag, or -1 off the map. */
  const tile = (k: number): number => {
    const [x, y] = [x0 + d.dx * k, y0 + d.dy * k];
    return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x;
  };
  const crosses = (i: number): boolean => i >= 0 && (roads[i] !== 0 || (rails[i]! & across) !== 0);

  let [a, b] = [-1, -1];
  for (let k = 0; k <= n; k++) if (crosses(tile(k))) [a, b] = [a < 0 ? k : a, k];
  if (a < 0) return no('Drag across the track or road the bridge goes over');

  for (;;) {
    plan.deck = Array.from({ length: b - a + 1 }, (_, k) => tile(a + k));
    if (plan.deck.length > costs.maxBridgeTiles) return no(`Bridges can be at most ${costs.maxBridgeTiles} tiles long`);
    for (const i of plan.deck) {
      const problem = deckProblem(world, i, along);
      if (problem) return no(problem);
    }
    plan.height = Math.max(...plan.deck.map((i) => builtLevel(world, i))) + CLEARANCE;
    /** One ramp, from the deck down; true if the bridge has to be longer first. */
    const levels = new Map<number, number>();
    const ramp = (start: number, step: number, end: number): number[] | string | true => {
      const out: number[] = [];
      let before = plan.height;
      for (let k = start + step, need = plan.height - 1; ; k += step, need--) {
        const i = tile(k);
        const wanted = (k - end) * step <= 0;
        if (i < 0) return out.length >= 2 && before <= need + 1 && need < 0 ? out : 'There is no room for the ramp before the edge of the map';
        const low = builtLevel(world, i);
        // On the ground again: go on only to join track in line, or as far as the drag goes.
        const joins = roads[i] === 0 && (rails[i]! & along) !== 0 && (rails[i]! & across) === 0;
        if (low >= need && out.length >= 2 && !wanted && !joins) return out;
        if (crosses(i) && low < need + 1) return true;
        const level = Math.max(low, need);
        if (Math.abs(level - before) > costs.maxRoadClimb) return 'The ground beside the bridge is too steep';
        if (level > low || out.length === 0) {
          const problem = rampProblem(world, i, along, out.length === 0, level);
          if (problem) return problem;
        }
        if (level > low) levels.set(i, level);
        out.push(i);
        before = level;
        if (low >= need && out.length >= 2 && !wanted) return out;
      }
    };
    const [left, right] = [ramp(a, -1, 0), ramp(b, 1, n)];
    if (typeof left === 'string') return no(left);
    if (typeof right === 'string') return no(right);
    if (left === true || right === true) {
      if (left === true) a--;
      if (right === true) b++;
      continue;
    }
    plan.sides = [left, right].map((side) => planRail(world, side.reverse(), [], -1, levels));
    break;
  }
  const bad = plan.sides.find((s) => !s.ok);
  if (bad) return no(bad.reason ?? 'Cannot lay track here');
  const lifted = plan.deck.filter((i) => (rails[i]! & along) !== 0);
  if (lifted.some((i) => onItsWay(world, i))) return no('A train is using this track');
  if (plan.deck.some((i) => rails[i + size] !== 0 || roads[i + size] !== 0)) return no('Something runs above or below here already');
  return { ...plan, ok: true, cost: plan.deck.length * costs.flyoverPerTile + plan.sides.reduce((s, p) => s + p.cost, 0) };
}

/** Why no deck can go over a tile, or null. */
function deckProblem(world: World, i: number, along: number): string | null {
  const { map, rails, roads, size } = world;
  if (i < 0) return 'Outside the map';
  if (twinOf(rails, i) !== 0) return 'Bridges cross other track straight, not at a diagonal';
  if (rails[i + size] !== 0 || roads[i + size] !== 0) return deckOf(world, i) ? 'Another bridge is in the way' : 'A tunnel is in the way';
  if (map.water[i] !== WaterKind.None) return 'This bridge only goes over land: use Track to cross water';
  if (map.occupant[i] === Occupant.Industry) return 'An industry is in the way';
  if (map.occupant[i] === Occupant.Headquarters) return 'Your headquarters is in the way';
  if (map.occupant[i] === Occupant.Airport) return 'An airport is in the way';
  if (map.occupant[i] === Occupant.Town && roads[i] === 0) return 'Houses are in the way';
  if (world.stopAt[i]! >= 0) return 'A bridge cannot go over a stop or platform';
  if (world.depotAt[i]! >= 0) return 'A depot is in the way';
  if (hasTransformer(world, i)) return 'A transformer station is in the way';
  if (world.portal[i] !== 0) return 'A tunnel entrance is in the way';
  if (world.signals[i] !== 0) return 'A signal is in the way – remove it first';
  if ((roads[i]! & along) !== 0) return 'The road below must cross the bridge straight';
  // Track in line is lifted onto the bridge, unless it turns off here.
  const own = rails[i]!;
  if (own !== 0 && own !== along && own !== 15 - along && own !== 15 && (own & (own - 1)) !== 0) return 'Bridges cross other track straight, not at a switch, bend or diagonal';
  if (own === 15 && !straightCross(world, i)) return 'Bridges cross other track straight, not at a diagonal';
  if ((own & along) !== 0 && own !== 15 && own !== along) return 'The track ends here: drag further back';
  return null;
}

/** Whether the lines on a tile open to all sides run straight across each other: its neighbours go straight on. */
function straightCross(world: World, i: number): boolean {
  return DIRS.every((d) => {
    const n = world.rails[i + d.dx + d.dy * world.map.width]!;
    return (n & d.bit) !== 0 || (n & (n - 1)) === 0;
  });
}

/** Why a tile cannot carry a ramp, or null; `top` is the tile next to the deck. */
function rampProblem(world: World, i: number, along: number, top: boolean, level: number): string | null {
  const { map, rails, roads, size } = world;
  if (map.water[i] !== WaterKind.None) return 'The ramp would stand in water';
  if (map.occupant[i] === Occupant.Industry) return 'An industry is in the way of the ramp';
  if (map.occupant[i] === Occupant.Headquarters) return 'Your headquarters is in the way of the ramp';
  if (map.occupant[i] === Occupant.Airport) return 'An airport is in the way of the ramp';
  if (map.occupant[i] === Occupant.Town) return 'Houses are in the way of the ramp';
  if (world.stopAt[i]! >= 0) return 'A stop or platform is in the way of the ramp';
  if (world.depotAt[i]! >= 0) return 'A depot is in the way of the ramp';
  if (world.portal[i] !== 0) return 'A tunnel entrance is in the way of the ramp';
  if (roads[i] !== 0) return 'A road is in the way of the ramp';
  if (deckOf(world, i) !== 0) return 'Another bridge is in the way of the ramp';
  if (ontoDeck(world, i) !== 0) return 'The ramp of another bridge is in the way';
  if ((rails[i]! & ~along) !== 0) return 'A switch or bend is in the way of the ramp';
  if (top && (rails[i + size] !== 0 || roads[i + size] !== 0)) return 'A tunnel is in the way of the ramp';
  if (level - map.heights[i]! > costs.maxRaise) return 'The ground is too low for the ramp';
  return null;
}
