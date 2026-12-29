/**
 * Railway rules: where track can go, what it costs, level crossings and
 * stations (GDD 5.1).
 */
import { deckOf, ontoDeck, underDeck } from './flyover.ts';
import { hasTransformer } from './power.ts';
import costs from '../data/costs.json' with { type: 'json' };
import vehicleData from '../data/vehicles.json' with { type: 'json' };
import { Occupant, Terrain, WaterKind } from '../mapgen/types.ts';
import { DIRS, dirBetween } from './constants.ts';
import { allSides, isBend, twinOf } from './diagonal.ts';
import { planDecks } from './bridges.ts';
import { planLevels, raiseCost } from './earthworks.ts';
import { TERRAIN_MULT, axisOf, straightAxis, type PlannedTile, type RoadPlan, type RoadState } from './roads.ts';
import { looseEnd } from './strokes.ts';
import { portalProblem } from './tunnels.ts';

export const MIN_STATION = vehicleData.trains.minStationLength;
export const MAX_STATION = vehicleData.trains.maxStationLength;

/** Checks a path of 4-adjacent tiles for track and works out the price; `platform` tiles get level (with `join`), those in `fixed` that height. */
export function planRail(state: RoadState, path: readonly number[], platform: readonly number[] = [], join = -1, fixed?: ReadonlyMap<number, number>): RoadPlan {
  const { map, rails } = state;
  const { width } = map;
  const tiles: PlannedTile[] = [];
  const links: Array<[number, number]> = [];
  const twins: Array<[number, number]> = [];
  const joins: number[] = [];
  const size = map.heights.length;
  let ok = path.length >= 2;
  let reason: string | undefined = ok ? undefined : 'Drag across at least two tiles';

  const decks = planDecks(state, 'rail', path);
  const levels = planLevels(state, 'rail', path, decks, platform, join, fixed);
  const levelOf = levels.of;
  /** Water without a possible bridge has its own explanation. */
  const noBridge = (i: number): boolean => 'reason' in (decks.get(i) ?? {});

  for (let k = 0; k < path.length; k++) {
    const i = path[k]!;
    const prev = k > 0 ? path[k - 1]! : -1;
    const next = k < path.length - 1 ? path[k + 1]! : -1;
    const tile: PlannedTile = { index: i, ok: true, cost: 0, bridge: false, level: levelOf(i) };
    const fail = (why: string): void => {
      tile.ok = false;
      tile.reason ??= why;
    };
    const straight = prev >= 0 && next >= 0 && dirBetween(width, prev, i) === dirBetween(width, i, next);
    const axis = straight ? axisOf(dirBetween(width, i, next)) : 0;

    if (i < 0 || i >= map.heights.length) fail('Outside the map');
    else {
      if (map.occupant[i] === Occupant.Industry) fail('An industry is in the way');
      if (map.occupant[i] === Occupant.Headquarters) fail('Your headquarters is in the way');
      if (map.occupant[i] === Occupant.Airport) fail('An airport is in the way');
      if (state.depotAt[i]! >= 0) fail('A depot is in the way');
      if (hasTransformer(state, i)) fail('A transformer station is in the way');
      if (map.occupant[i] === Occupant.Town && state.roads[i] === 0) fail('Houses are in the way');

      const entrance = portalProblem(state, 'rail', i, [prev, next].filter((n) => n >= 0).map((n) => dirBetween(width, i, n)));
      if (entrance) fail(entrance);
      const under = underDeck(state, i, [prev, next].filter((n) => n >= 0).reduce((m, n) => m | dirBetween(width, i, n), 0));
      if (under) fail(under);

      const deck = decks.get(i);
      if (deck) {
        tile.bridge = true;
        if ('reason' in deck) fail(deck.reason);
      } else if (state.roads[i] !== 0) {
        // Level crossing: the track runs straight over the road tile. The road
        // may be a junction or a bend (town streets), but must cross the track,
        // not just run along it.
        const road = state.roads[i]!;
        const across = axis === 1 ? road & (DIRS[1]!.bit | DIRS[3]!.bit) : road & (DIRS[0]!.bit | DIRS[2]!.bit);
        if (!straight) fail('Track must run straight across a road');
        else if (across === 0) fail('Track cannot run along a road');
        else if (state.stopAt[i]! >= 0) fail('A road stop is in the way');
        else if (rails[i] !== 0 && straightAxis(rails[i]!) !== axis) fail('No junctions on level crossings');
      } else if (state.stopAt[i]! >= 0) {
        // Through a station, or starting at the end of one: only along its platform.
        const dir = straight ? 0 : dirBetween(width, i, prev >= 0 ? prev : next);
        const along = straight ? axis : dir !== 0 ? axisOf(dir) : 0;
        const own = rails[i]!;
        const ownAxis = own === 0 ? along : (own & (DIRS[0]!.bit | DIRS[2]!.bit)) !== 0 ? 1 : 2;
        if (along === 0 || ownAxis !== along || (straight && straightAxis(own) !== 0 && straightAxis(own) !== axis)) {
          fail('Track can only run along the platform');
        }
      }

      for (const n of [prev, next]) {
        if (n < 0) continue;
        if (dirBetween(width, i, n) === 0) fail('Path must be continuous');
        else if (!noBridge(i) && !noBridge(n) && Math.abs(levelOf(i) - levelOf(n)) > costs.maxRoadClimb) fail('Too steep');
      }
    }

    const end = prev < 0 || next < 0 ? looseEnd(state, i) : 0;
    if (tile.ok && rails[i] !== 0 && (end !== 0 || (prev >= 0 && next >= 0))) {
      // Two diagonals beside each other lie in opposite corners of the tile and stay apart.
      // A line that starts at the loose end of another goes on from it.
      const pair = end | (prev >= 0 ? dirBetween(width, i, prev) : 0) | (next >= 0 ? dirBetween(width, i, next) : 0);
      const [own, second] = [rails[i]!, twinOf(rails, i)];
      if (second !== 0) {
        if ((pair & own) !== pair && (pair & second) !== pair) joins.push(i);
      } else if (isBend(own) && pair === 15 - own && end === 0 && rails[i + size] === 0 && state.roads[i + size] === 0) twins.push([i, pair]);
    }
    const second = twins.some(([t]) => t === i);

    if (tile.ok && (rails[i] === 0 || second)) {
      if (tile.bridge) tile.cost = costs.bridgePerTile;
      else if (state.roads[i] !== 0) tile.cost = costs.railPerTile;
      else {
        const terrain = map.terrain[i]!;
        let c = costs.railPerTile * (TERRAIN_MULT[terrain] ?? 1);
        if (terrain === Terrain.Forest && !second) c += costs.forestClearing;
        if (terrain === Terrain.Jungle && !second) c += costs.jungleClearing;
        // The ramps of a bridge pay for their height only.
        const sloped = !fixed && [prev, next].some((n) => n >= 0 && levelOf(n) !== levelOf(i));
        if (sloped) c *= costs.slopeMultiplier;
        tile.cost = Math.round(c);
      }
    }
    if (tile.ok && levels.raised.has(i)) tile.cost += raiseCost(state, i, levelOf(i));
    if (!tile.ok) {
      ok = false;
      reason ??= tile.reason;
    }
    tiles.push(tile);
  }

  if (levels.reason) [ok, reason] = [false, levels.reason];
  if (ok) {
    for (let k = 0; k + 1 < path.length; k++) {
      const a = path[k]!;
      const b = path[k + 1]!;
      const d = dirBetween(width, a, b);
      const back = dirBetween(width, b, a);
      const own = (i: number, bit: number): boolean => (allSides(rails, i) & bit) !== 0 || twins.some(([t]) => t === i);
      if (!own(a, d)) links.push([a, d]);
      if (!own(b, back)) links.push([b, back]);
    }
    // The top of a ramp leads onto its bridge and nowhere else.
    for (const t of tiles) {
      const bits = links.filter(([i]) => i === t.index).reduce((m, [, b]) => m | b, rails[t.index]!);
      if (ontoDeck(state, t.index) !== 0 && bits !== 5 && bits !== 10) {
        ok = false;
        t.ok = false;
        reason ??= 'No switches at the top of a ramp';
      }
    }
    // A tile with a signal, and a crossing or bridge, must stay a straight line after building.
    for (const t of tiles) {
      const bits = links.filter(([i]) => i === t.index).reduce((m, [, b]) => m | b, rails[t.index]!);
      if (state.signals[t.index] !== 0 && straightAxis(bits) === 0) {
        ok = false;
        t.ok = false;
        reason ??= 'A signal is in the way – remove it first';
      }
      if ((state.roads[t.index] !== 0 || t.bridge || state.stopAt[t.index]! >= 0) && straightAxis(bits) === 0) {
        ok = false;
        t.ok = false;
        reason ??= 'No junctions on crossings, bridges or platforms';
      }
    }
  }
  const raised = [...levels.raised];
  const behind = raised.filter(([i]) => !path.includes(i)).reduce((s, [i, to]) => s + raiseCost(state, i, to), 0);
  const cost = tiles.reduce((s, t) => s + t.cost, 0) + behind;
  return { ok, tiles, cost, links: ok ? links : [], raised: ok ? raised : [], twins: ok ? twins : [], joins: ok ? joins : [], reason };
}

/** What building a platform along `tiles` involves. */
export interface StationPlan {
  ok: boolean;
  reason?: string;
  /** Track to lay first (tiles without track, e.g. beyond the end of a line). */
  track: RoadPlan | null;
  trackCost: number;
  stationCost: number;
  cost: number;
}

/** Bits of the two directions along an axis (1 = N–S, 2 = E–W). */
function axisBits(axis: number): number {
  return axis === 1 ? DIRS[0]!.bit | DIRS[2]!.bit : DIRS[1]!.bit | DIRS[3]!.bit;
}

/** True when tile `i` is part of a train station (platforms never sit on roads). */
function isPlatform(state: RoadState, i: number): boolean {
  return i >= 0 && i < state.stopAt.length && state.stopAt[i]! >= 0 && state.rails[i] !== 0 && state.roads[i] === 0;
}

/** The axis of an existing platform tile (its track always runs along one axis). */
function platformAxis(state: RoadState, i: number): number {
  const bits = state.rails[i]!;
  return (bits & axisBits(1)) !== 0 ? 1 : 2;
}

/** Neighbour of `i` one step in direction `d`, or -1 off the map. */
function step(width: number, height: number, i: number, d: (typeof DIRS)[number]): number {
  const x = (i % width) + d.dx;
  const y = Math.floor(i / width) + d.dy;
  return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x;
}

/**
 * Plans a platform: 2–6 tiles in a straight line, on existing straight track,
 * on the last tile of a line, or on bare land where the track is laid as well.
 * A single tile is enough to extend an existing station.
 */
export function planStation(state: RoadState, tiles: readonly number[]): StationPlan {
  const stationCost = tiles.length * costs.stationPerTile;
  const fail = (reason: string): StationPlan => ({ ok: false, reason, track: null, trackCost: 0, stationCost, cost: 0 });
  const check = checkPlatform(state, tiles);
  if ('reason' in check) return fail(check.reason);
  // Track along the new tiles, plus a link to the platform it extends in line.
  const path = [...tiles];
  if (check.extends >= 0) {
    if (dirBetween(state.map.width, check.extends, tiles[0]!) !== 0) path.unshift(check.extends);
    else path.push(check.extends);
  }
  if (path.length < 2) return { ok: true, track: { ok: true, tiles: [], cost: 0, links: [], raised: [] }, trackCost: 0, stationCost, cost: stationCost };
  const track = planRail(state, path, tiles, check.extends);
  if (!track.ok) return fail(track.reason ?? 'Cannot lay track here');
  return { ok: true, track, trackCost: track.cost, stationCost, cost: track.cost + stationCost };
}

/**
 * Checks a straight row of tiles for a platform. Each tile must have straight
 * track along the row, be the end of such a track, or have no track yet. A new
 * station needs 2–6 tiles; extending a station needs just one. In-line
 * platforms may not grow past 6 tiles. Returns the axis (1 = N–S, 2 = E–W)
 * and the platform tile it extends in line (-1 if none), or a reason why not.
 */
export function checkPlatform(
  state: RoadState,
  tiles: readonly number[],
): { axis: number; extends: number } | { reason: string } {
  const { map, rails } = state;
  const { width, height } = map;
  if (tiles.length === 0) return { reason: 'Drag over the tiles for the platform' };
  if (tiles.length > MAX_STATION) return { reason: `Platforms can be at most ${MAX_STATION} tiles long` };

  // Which axis? From the drag, else from the tile's own track, else from the
  // station next to it.
  let axis = 0;
  if (tiles.length >= 2) {
    const d = dirBetween(width, tiles[0]!, tiles[1]!);
    if (d === 0) return { reason: 'Drag in a straight line' };
    axis = axisOf(d);
  } else {
    const i = tiles[0]!;
    const own = rails[i]!;
    if (own !== 0) axis = (own & axisBits(1)) !== 0 ? 1 : 2;
    else {
      // Bare land: extend a platform in line (a parallel tile would have no track).
      for (const d of DIRS) {
        const n = step(width, height, i, d);
        if (n >= 0 && isPlatform(state, n) && platformAxis(state, n) === axisOf(d.bit)) {
          axis = axisOf(d.bit);
          break;
        }
      }
      if (axis === 0) {
        const nextTo = DIRS.some((d) => isPlatform(state, step(width, height, i, d)));
        return {
          reason: nextTo
            ? 'Lay track here first – a single tile beside a platform needs its own track'
            : `A new station needs at least ${MIN_STATION} tiles`,
        };
      }
    }
  }

  const bits = axisBits(axis);
  for (let k = 0; k < tiles.length; k++) {
    const i = tiles[k]!;
    if (k > 0 && dirBetween(width, tiles[k - 1]!, i) !== dirBetween(width, tiles[0]!, tiles[1]!)) {
      return { reason: 'Platforms must be straight' };
    }
    if ((rails[i]! & ~bits) !== 0) return { reason: 'Platforms need straight track without junctions' };
    if (state.roads[i] !== 0) return { reason: 'Not on a level crossing' };
    if (deckOf(state, i) !== 0) return { reason: 'Not below a bridge' };
    if (ontoDeck(state, i) !== 0) return { reason: 'Not on the ramp of a bridge' };
    if (state.signals[i] !== 0) return { reason: 'A signal is in the way – remove it first' };
    if (state.portal[i] !== 0) return { reason: 'Not in a tunnel entrance' };
    if (map.water[i] !== WaterKind.None) return { reason: 'Not on a bridge' };
    if (state.stopAt[i]! >= 0) return { reason: 'There is already a platform here' };
  }

  // Platforms already in line at either end, and whether the new tiles touch a station.
  const along = DIRS.filter((d) => (d.bit & bits) !== 0);
  const set = new Set(tiles);
  let inLine = 0;
  let extendsTile = -1;
  for (const d of along) {
    for (const end of tiles) {
      const n = step(width, height, end, d);
      if (n < 0 || set.has(n) || !isPlatform(state, n) || platformAxis(state, n) !== axis) continue;
      if (extendsTile < 0) extendsTile = n;
      let m = n;
      while (m >= 0 && isPlatform(state, m) && platformAxis(state, m) === axis) {
        inLine++;
        m = step(width, height, m, d);
      }
    }
  }
  if (tiles.length + inLine > MAX_STATION) {
    return { reason: `Platforms can be at most ${MAX_STATION} tiles long` };
  }
  const touches = tiles.some((i) => DIRS.some((d) => isPlatform(state, step(width, height, i, d))));
  if (tiles.length < MIN_STATION && !touches) return { reason: `A new station needs at least ${MIN_STATION} tiles` };
  return { axis, extends: extendsTile };
}
