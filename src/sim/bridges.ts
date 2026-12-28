/**
 * Bridges (GDD 5.1): straight, from land to land over a river, a lake or the
 * sea. The deck is level with the higher bank, so vehicles do not drive down
 * to the water; `level` holds how high the way runs on each tile.
 */
import costs from '../data/costs.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS, dirBetween } from './constants.ts';
import { builtLevel } from './earthworks.ts';
import type { RoadState } from './roads.ts';

/** The most water tiles a bridge can span. */
export const MAX_BRIDGE = costs.maxBridgeTiles;

/** What a bridge tile gets: the height of its deck, or why it cannot be built. */
export type Deck = { level: number } | { reason: string };

const climbs = (a: number, b: number): boolean => Math.abs(a - b) > costs.maxRoadClimb;

/** Works out the bridges on a path: one for every stretch of water it crosses. */
export function planDecks(state: RoadState, kind: 'road' | 'rail', path: readonly number[]): Map<number, Deck> {
  const { map } = state;
  const out = new Map<number, Deck>();
  const wet = (i: number | undefined): boolean => i !== undefined && i >= 0 && i < map.water.length && map.water[i] !== WaterKind.None;
  for (let k = 0; k < path.length; k++) {
    if (!wet(path[k])) continue;
    let end = k;
    while (wet(path[end + 1])) end++;
    const span = path.slice(k, end + 1);
    const decks = planSpan(state, kind, path[k - 1], span, path[end + 1]);
    span.forEach((i, n) => out.set(i, typeof decks === 'string' ? { reason: decks } : { level: decks[n]! }));
    k = end;
  }
  return out;
}

/** Whether ships lie on this water at a harbour or shipyard. */
const isBerth = (state: RoadState, i: number): boolean => DIRS.some((d) => state.quays?.get(i - d.dx - d.dy * state.map.width) === d.bit);

/** The height of the deck on each tile of a bridge between two banks, or what is wrong. */
function planSpan(state: RoadState, kind: 'road' | 'rail', from: number | undefined, span: readonly number[], to: number | undefined): number[] | string {
  const { map, level } = state;
  const { width, heights } = map;
  const [own, other] = kind === 'road' ? [state.roads, state.rails] : [state.rails, state.roads];
  const all = [...(from === undefined ? [] : [from]), ...span, ...(to === undefined ? [] : [to])];
  const dir = all.length > 1 ? dirBetween(width, all[0]!, all[1]!) : 0;
  for (let k = 1; k + 1 < all.length; k++) if (dirBetween(width, all[k]!, all[k + 1]!) !== dir) return 'Bridges must be straight';
  if (span.length > MAX_BRIDGE) return `Bridges can be at most ${MAX_BRIDGE} tiles long`;
  if (from === undefined) return 'Bridges start on land';
  if (to === undefined) return 'Drag on to land on the other side of the water';
  const through = dir | dirBetween(width, to, span[span.length - 1]!);
  if (span.some((i) => other[i] !== 0 || (own[i] !== 0 && own[i] !== through))) return 'Another bridge is in the way';

  if (span.some((i) => map.occupant[i] === Occupant.Industry || state.quays?.has(i) || isBerth(state, i))) return 'A harbour is in the way';

  const [a, b] = [builtLevel(state, from), builtLevel(state, to)];
  if (own[span[0]!] !== 0) return span.map((i) => level[i]!); // already there
  const deck = Math.max(a, b);
  if (!climbs(a, b) && span.every((i) => heights[i]! <= deck)) return span.map(() => deck);
  // A river running downhill, crossed at the height of the water.
  if (all.every((i, k) => k === 0 || !climbs(heights[i]!, heights[all[k - 1]!]!))) return span.map((i) => heights[i]!);
  return 'The two banks must be at about the same height';
}

/** All tiles of the bridge that tile `i` is part of (empty if it is not on one). */
export function bridgeAt(state: RoadState, i: number): number[] {
  const { map } = state;
  const layer = state.rails[i] !== 0 ? state.rails : state.roads;
  const on = (j: number): boolean => j >= 0 && j < map.water.length && map.water[j] !== WaterKind.None && layer[j] === layer[i];
  if (layer[i] === 0 || !on(i)) return [];
  const along = (layer[i]! & 10) !== 0;
  const step = along ? 1 : map.width;
  const sameLine = (j: number): boolean => !along || Math.floor(j / map.width) === Math.floor(i / map.width);
  let first = i;
  while (on(first - step) && sameLine(first - step)) first -= step;
  const out = [first];
  for (let j = first + step; on(j) && sameLine(j); j += step) out.push(j);
  return out;
}
