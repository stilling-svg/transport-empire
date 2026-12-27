/**
 * Earthworks (GDD 5.1): roads, track and platforms do not dip into small
 * hollows. The low tiles between two higher ones are raised to the same level.
 * The terrain itself stays as it is: `level` holds the height of what is built
 * on a tile, so the ground is back to normal when that is removed.
 */
import costs from '../data/costs.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import type { Deck } from './bridges.ts';
import { deckOf, ontoDeck } from './flyover.ts';
import { DIRS, RoadOwner, dirBetween } from './constants.ts';
import type { RoadState } from './roads.ts';

export interface Levels {
  /** Height of the way on a tile once everything is built. */
  of(i: number): number;
  /** Tiles to raise and the level they get. Some may lie on the road behind the path. */
  raised: Map<number, number>;
  /** Why the platform cannot be made level, if so. */
  reason?: string;
}

/** Height of what stands on a tile now: a raised road, or the plain ground. */
export function builtLevel(state: RoadState, i: number): number {
  return state.roads[i] !== 0 || state.rails[i] !== 0 ? state.level[i]! : (state.map.heights[i] ?? 0);
}

/** Price of raising a tile to `to`. */
export const raiseCost = (state: RoadState, i: number, to: number): number => (to - builtLevel(state, i)) * costs.raisePerStep;

/**
 * Levels along a path of 4-adjacent tiles. `platform` tiles are all made level
 * with the highest of them, or with `join`, the platform they continue, and the
 * track beside them climbs up to it one step at a time. With `fixed`, the ramps
 * of a bridge, those heights are used and nothing else changes.
 */
export function planLevels(state: RoadState, kind: 'road' | 'rail', path: readonly number[], decks: ReadonlyMap<number, Deck>, platform: readonly number[] = [], join = -1, fixed?: ReadonlyMap<number, number>): Levels {
  const { map } = state;
  const { width, heights, water } = map;
  const own = kind === 'road' ? state.roads : state.rails;
  const raised = new Map<number, number>();
  const now = (i: number): number => {
    const deck = decks.get(i);
    return deck && 'level' in deck ? deck.level : builtLevel(state, i);
  };
  const levels: Levels = { of: (i) => raised.get(i) ?? now(i), raised };
  if (path.length < 2 || path.some((i, k) => i < 0 || i >= heights.length || (k > 0 && dirBetween(width, path[k - 1]!, i) === 0))) return levels;

  if (fixed) {
    for (const i of path) if (fixed.has(i) && fixed.get(i)! > now(i)) raised.set(i, fixed.get(i)!);
    return levels;
  }

  const isNew = path.some((i, k) => k > 0 && (own[i]! & dirBetween(width, i, path[k - 1]!)) === 0);
  const chain = isNew || platform.length > 0 ? [...onwards(state, own, path[0]!, path[1]!, path).reverse(), ...path, ...onwards(state, own, path[path.length - 1]!, path[path.length - 2]!, path)] : [...path];

  /** Whether the tile at place k can be raised without cutting something else off. */
  const canRaise = (k: number): boolean => {
    const i = chain[k]!;
    if (water[i] !== WaterKind.None || state.portal[i] !== 0 || state.stopAt[i]! >= 0 || state.depotAt[i]! >= 0) return false;
    if (deckOf(state, i) !== 0 || ontoDeck(state, i) !== 0) return false;
    if (map.occupant[i] !== Occupant.None || state.roadOwner[i] === RoadOwner.Town) return false;
    if ((kind === 'road' ? state.rails : state.roads)[i] !== 0) return false;
    return DIRS.every((d) => (own[i]! & d.bit) === 0 || i + d.dx + d.dy * width === chain[k - 1] || i + d.dx + d.dy * width === chain[k + 1]);
  };

  if (platform.length > 0) {
    const top = join >= 0 ? builtLevel(state, join) : Math.max(...platform.map(now));
    for (const i of platform) {
      const low = now(i);
      if (low === top) continue;
      if (low > top) return { ...levels, reason: 'The platform must be level with the station' };
      if (top - heights[i]! > costs.maxRaise) return { ...levels, reason: 'The ground is too uneven for a platform' };
      const k = chain.indexOf(i);
      if (!canRaise(k)) return { ...levels, reason: 'The track here cannot be raised to make the platform level' };
      raised.set(i, top);
    }
    // The track on either side follows in ramps of one step.
    const places = platform.map((i) => chain.indexOf(i));
    for (const [first, out] of [[Math.min(...places), -1], [Math.max(...places), 1]] as const) {
      for (let k = first + out; k >= 0 && k < chain.length; k += out) {
        const need = levels.of(chain[k - out]!) - costs.maxRoadClimb;
        if (levels.of(chain[k]!) >= need) break;
        if (need - heights[chain[k]!]! > costs.maxRaise || !canRaise(k)) return { ...levels, reason: 'The track next to the platform would get too steep' };
        raised.set(chain[k]!, need);
      }
    }
  }

  const at = chain.map((i) => levels.of(i));
  /** The ground straight on past one end of the chain. */
  const past = (end: number, before: number): number => {
    const i = end + (end - before);
    return i >= 0 && i < heights.length && dirBetween(width, end, i) !== 0 ? heights[i]! : -1;
  };
  const before = [past(chain[0]!, chain[1]!), ...at];
  const after = [...at.slice(1), past(chain[chain.length - 1]!, chain[chain.length - 2]!)];
  for (let a = 0; a < chain.length; a++) {
    let deepest = Infinity;
    let highest = -Infinity;
    let free = true;
    for (let b = a + 2; b < chain.length && b - a - 1 <= costs.maxFill; b++) {
      highest = Math.max(highest, at[b - 1]!);
      deepest = Math.min(deepest, heights[chain[b - 1]!]!);
      free &&= canRaise(b - 1);
      const top = Math.min(at[a]!, at[b]!);
      if (!free) break;
      if (highest >= top || top - deepest > costs.maxRaise) continue;
      // Part of a bigger valley: that one is filled, or the way follows the ground.
      if (Math.max(at[a]!, before[a]!) > top && Math.max(at[b]!, after[b]!) > top) continue;
      for (let k = a + 1; k < b; k++) raised.set(chain[k]!, Math.max(raised.get(chain[k]!) ?? 0, top));
    }
  }

  return levels;
}

/** The road or track that leads on from the end of a path, as far as it has no side roads. */
function onwards(state: RoadState, own: Uint8Array, end: number, before: number, path: readonly number[]): number[] {
  const { width, heights } = state.map;
  const out: number[] = [];
  let [here, from] = [end, before];
  while (out.length <= costs.maxFill + 1 && state.portal[here] === 0) {
    const next = DIRS.filter((d) => (own[here]! & d.bit) !== 0 && here + d.dx + d.dy * width !== from).map((d) => here + d.dx + d.dy * width);
    const n = next[0];
    if (next.length !== 1 || n === undefined || deckOf(state, n) !== 0 || n < 0 || n >= heights.length || path.includes(n) || out.includes(n)) break;
    out.push(n);
    [here, from] = [n, here];
  }
  return out;
}
