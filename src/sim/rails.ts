/**
 * Railway rules: where track can go, what it costs, level crossings and
 * stations (GDD 5.1).
 */
import costs from '../data/costs.json' with { type: 'json' };
import vehicleData from '../data/vehicles.json' with { type: 'json' };
import { Occupant, Terrain, WaterKind } from '../mapgen/types.ts';
import { DIRS, dirBetween } from './constants.ts';
import { TERRAIN_MULT, axisOf, straightAxis, type PlannedTile, type RoadPlan, type RoadState } from './roads.ts';

export const MIN_STATION = vehicleData.trains.minStationLength;
export const MAX_STATION = vehicleData.trains.maxStationLength;

/** Checks a path of 4-adjacent tiles for track and works out the price. */
export function planRail(state: RoadState, path: readonly number[]): RoadPlan {
  const { map, rails } = state;
  const { width } = map;
  const tiles: PlannedTile[] = [];
  const links: Array<[number, number]> = [];
  let ok = path.length >= 2;
  let reason: string | undefined = ok ? undefined : 'Drag across at least two tiles';

  for (let k = 0; k < path.length; k++) {
    const i = path[k]!;
    const prev = k > 0 ? path[k - 1]! : -1;
    const next = k < path.length - 1 ? path[k + 1]! : -1;
    const tile: PlannedTile = { index: i, ok: true, cost: 0, bridge: false };
    const fail = (why: string): void => {
      tile.ok = false;
      tile.reason ??= why;
    };
    const straight = prev >= 0 && next >= 0 && dirBetween(width, prev, i) === dirBetween(width, i, next);
    const axis = straight ? axisOf(dirBetween(width, i, next)) : 0;

    if (i < 0 || i >= map.heights.length) fail('Outside the map');
    else {
      const water = map.water[i]!;
      if (water === WaterKind.Sea || water === WaterKind.Lake) fail('Cannot build on open water');
      if (map.occupant[i] === Occupant.Industry) fail('An industry is in the way');
      if (state.depotAt[i]! >= 0) fail('A depot is in the way');
      if (map.occupant[i] === Occupant.Town && state.roads[i] === 0) fail('Houses are in the way');

      if (state.roads[i] !== 0) {
        // Level crossing: the track runs straight over the road tile. The road
        // may be a junction or a bend (town streets), but must cross the track,
        // not just run along it.
        const road = state.roads[i]!;
        const across = axis === 1 ? road & (DIRS[1]!.bit | DIRS[3]!.bit) : road & (DIRS[0]!.bit | DIRS[2]!.bit);
        if (!straight) fail('Track must run straight across a road');
        else if (across === 0) fail('Track cannot run along a road');
        else if (state.stopAt[i]! >= 0) fail('A road stop is in the way');
        else if (water === WaterKind.River) fail('Track cannot cross a road bridge');
        else if (rails[i] !== 0 && straightAxis(rails[i]!) !== axis) fail('No junctions on level crossings');
      } else if (state.stopAt[i]! >= 0) {
        // Through a station: only along its platform.
        if (!straight || straightAxis(rails[i]!) !== axis) fail('Track can only run along the platform');
      }

      if (water === WaterKind.River) {
        tile.bridge = true;
        if (!straight) fail('Bridges must cross the river in a straight line');
        else if (rails[i] !== 0 && straightAxis(rails[i]!) !== axis) fail('Bridges cannot have junctions');
      }

      for (const n of [prev, next]) {
        if (n < 0) continue;
        if (dirBetween(width, i, n) === 0) fail('Path must be continuous');
        else if (Math.abs(map.heights[i]! - map.heights[n]!) > costs.maxRoadClimb) fail('Too steep');
      }
    }

    if (tile.ok && rails[i] === 0) {
      if (tile.bridge) tile.cost = costs.bridgePerTile;
      else if (state.roads[i] !== 0) tile.cost = costs.railPerTile;
      else {
        const terrain = map.terrain[i]!;
        let c = costs.railPerTile * (TERRAIN_MULT[terrain] ?? 1);
        if (terrain === Terrain.Forest) c += costs.forestClearing;
        if (terrain === Terrain.Jungle) c += costs.jungleClearing;
        const sloped = [prev, next].some((n) => n >= 0 && map.heights[n] !== map.heights[i]);
        if (sloped) c *= costs.slopeMultiplier;
        tile.cost = Math.round(c);
      }
    }
    if (!tile.ok) {
      ok = false;
      reason ??= tile.reason;
    }
    tiles.push(tile);
  }

  if (ok) {
    for (let k = 0; k + 1 < path.length; k++) {
      const a = path[k]!;
      const b = path[k + 1]!;
      const d = dirBetween(width, a, b);
      const back = dirBetween(width, b, a);
      if ((rails[a]! & d) === 0) links.push([a, d]);
      if ((rails[b]! & back) === 0) links.push([b, back]);
    }
    // A crossing or bridge tile must stay a straight line after building.
    for (const t of tiles) {
      const bits = links.filter(([i]) => i === t.index).reduce((m, [, b]) => m | b, rails[t.index]!);
      if ((state.roads[t.index] !== 0 || t.bridge || state.stopAt[t.index]! >= 0) && straightAxis(bits) === 0) {
        ok = false;
        t.ok = false;
        reason ??= 'No junctions on crossings, bridges or platforms';
      }
    }
  }
  const cost = tiles.reduce((s, t) => s + t.cost, 0);
  return { ok, tiles, cost, links: ok ? links : [], reason };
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

/**
 * Plans a platform: 2–6 tiles in a straight line, on existing straight track,
 * on the last tile of a line, or on bare land where the track is laid as well.
 */
export function planStation(state: RoadState, tiles: readonly number[]): StationPlan {
  const stationCost = tiles.length * costs.stationPerTile;
  const check = checkPlatform(state, tiles);
  if ('reason' in check) return { ok: false, reason: check.reason, track: null, trackCost: 0, stationCost, cost: 0 };
  const track = planRail(state, tiles);
  if (!track.ok) return { ok: false, reason: track.reason, track: null, trackCost: 0, stationCost, cost: 0 };
  return { ok: true, track, trackCost: track.cost, stationCost, cost: track.cost + stationCost };
}

/**
 * Checks a straight row of 2–6 tiles for a platform. Each tile must have
 * straight track along the row, be the end of such a track, or have no track
 * yet. Returns the axis (1 = N–S, 2 = E–W) or a reason why not.
 */
export function checkPlatform(state: RoadState, tiles: readonly number[]): { axis: number } | { reason: string } {
  const { map, rails } = state;
  const { width } = map;
  if (tiles.length < MIN_STATION) return { reason: `Drag along at least ${MIN_STATION} tiles` };
  if (tiles.length > MAX_STATION) return { reason: `Platforms can be at most ${MAX_STATION} tiles long` };
  const d = dirBetween(width, tiles[0]!, tiles[1]!);
  if (d === 0) return { reason: 'Drag in a straight line' };
  const axis = axisOf(d);
  const axisBits = axis === 1 ? DIRS[0]!.bit | DIRS[2]!.bit : DIRS[1]!.bit | DIRS[3]!.bit;
  for (let k = 0; k < tiles.length; k++) {
    const i = tiles[k]!;
    if (k > 0 && dirBetween(width, tiles[k - 1]!, i) !== d) return { reason: 'Platforms must be straight' };
    if ((rails[i]! & ~axisBits) !== 0) return { reason: 'Platforms need straight track without junctions' };
    if (state.roads[i] !== 0) return { reason: 'Not on a level crossing' };
    if (map.water[i] !== WaterKind.None) return { reason: 'Not on a bridge' };
    if (state.stopAt[i]! >= 0) return { reason: 'There is already a platform here' };
  }
  return { axis };
}

/** Neighbouring tiles of a platform that could belong to the same station. */
export function stationNeighbours(width: number, height: number, tiles: readonly number[]): number[] {
  const out = new Set<number>();
  for (const i of tiles) {
    const x = i % width;
    const y = (i - x) / width;
    for (const d of DIRS) {
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      out.add(ny * width + nx);
    }
  }
  for (const i of tiles) out.delete(i);
  return [...out];
}
