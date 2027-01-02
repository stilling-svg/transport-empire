/**
 * Road rules: what can be built where, and what it costs (GDD 3.2 and 5.1).
 */
import type { Stop } from './types.ts';
import { isWarehouse } from './warehouses.ts';
import { deckOf, ontoDeck, underDeck } from './flyover.ts';
import { hasTransformer } from './power.ts';
import costs from '../data/costs.json' with { type: 'json' };
import { Occupant, Terrain, WaterKind, type GameMap } from '../mapgen/types.ts';
import { DIRS, RoadOwner, dirBetween } from './constants.ts';
import { planDecks } from './bridges.ts';
import { planLevels, raiseCost } from './earthworks.ts';
import { portalProblem } from './tunnels.ts';

/** Minimal view of the world the road rules need. */
export interface RoadState {
  map: GameMap;
  roads: Uint8Array;
  roadOwner: Uint8Array;
  depotAt: Int32Array;
  power: Uint8Array;
  rails: Uint8Array;
  /** How the track was drawn; see strokes.ts. */
  strokes: Uint16Array;
  stopAt: Int32Array;
  stops?: ReadonlyMap<number, Stop>;
  /** At a tunnel entrance: the direction bit leading underground, else 0. */
  portal: Uint8Array;
  /** Signals the player placed: the directions of the trains they are for (see signals.ts). */
  signals: Uint8Array;
  /** Height of the way on each tile: the ground, or the deck of a bridge. */
  level: Uint8Array;
  /** How high the tunnel below a tile lies, or the deck of a railway bridge above it (see flyover.ts). */
  tunnelHeight: Uint8Array;
  /** Harbours, shipyards and platforms in the water, with the side ships come to (see water.ts). */
  quays?: ReadonlyMap<number, number>;
}

export interface PlannedTile {
  index: number;
  ok: boolean;
  /** Why this tile cannot be built, if not ok. */
  reason?: string;
  /** Cost of this tile (0 if it already has road). */
  cost: number;
  bridge: boolean;
  /** Height of the ground, or of the bridge deck. */
  level: number;
}

export interface RoadPlan {
  ok: boolean;
  tiles: PlannedTile[];
  cost: number;
  /** Road bits to add: [tile index, direction bit]. Both ends of every link are listed. */
  links: Array<[number, number]>;
  /** Tiles to raise: [tile index, new level]. They may lie just outside the path. */
  raised: Array<[number, number]>;
  /** Track: tiles that get a second diagonal of their own beside the first, as [tile, the two sides it joins]. */
  twins?: Array<[number, number]>;
  /** Track: tiles whose two diagonals are joined, because this track runs across them. */
  joins?: number[];
  reason?: string;
}

export const TERRAIN_MULT: Record<number, number> = {
  [Terrain.Grass]: costs.terrainMultiplier.grass,
  [Terrain.Rough]: costs.terrainMultiplier.rough,
  [Terrain.Farmland]: costs.terrainMultiplier.farmland,
  [Terrain.Forest]: costs.terrainMultiplier.forest,
  [Terrain.Rock]: costs.terrainMultiplier.rock,
  [Terrain.Desert]: costs.terrainMultiplier.desert,
  [Terrain.Jungle]: costs.terrainMultiplier.jungle,
};

/** Checks a path of 4-adjacent tiles and works out what building a road on it costs. */
export function planRoad(state: RoadState, path: readonly number[]): RoadPlan {
  const { map, roads } = state;
  const { width } = map;
  const tiles: PlannedTile[] = [];
  const links: Array<[number, number]> = [];
  let ok = path.length >= 2;
  let reason: string | undefined = ok ? undefined : 'Drag across at least two tiles';

  const decks = planDecks(state, 'road', path);
  const levels = planLevels(state, 'road', path, decks);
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

    if (i < 0 || i >= map.heights.length) fail('Outside the map');
    else {
      const water = map.water[i]!;
      if (map.occupant[i] === Occupant.Industry) fail('An industry is in the way');
      if (map.occupant[i] === Occupant.Headquarters) fail('Your headquarters is in the way');
      if (map.occupant[i] === Occupant.Airport) fail('An airport is in the way');
      if (state.depotAt[i]! >= 0) fail('A depot is in the way');
      if (isWarehouse(state, i)) fail('A warehouse is in the way');
      if (hasTransformer(state, i)) fail('A transformer station is in the way');
      if (map.occupant[i] === Occupant.Town && roads[i] === 0) fail('Houses are in the way');

      const entrance = portalProblem(state, 'road', i, [prev, next].filter((n) => n >= 0).map((n) => dirBetween(width, i, n)));
      if (entrance) fail(entrance);
      const under = underDeck(state, i, [prev, next].filter((n) => n >= 0).reduce((m, n) => m | dirBetween(width, i, n), 0));
      if (under) fail(under);

      const deck = decks.get(i);
      if (deck) {
        tile.bridge = true;
        if ('reason' in deck) fail(deck.reason);
      }

      if (state.rails[i] !== 0) {
        // Level crossing: straight across a straight railway at a right angle.
        if (deckOf(state, i) === 0 && ontoDeck(state, i) !== 0) fail('The ramp of a bridge is in the way');
        if (state.signals[i] !== 0) fail('A signal is in the way – remove it first');
        const along = prev >= 0 && next >= 0 && dirBetween(width, prev, i) === dirBetween(width, i, next);
        const roadAxis = along ? axisOf(dirBetween(width, i, next)) : 0;
        const railAxis = straightAxis(state.rails[i]!);
        if (!along || railAxis === 0 || railAxis === roadAxis || state.stopAt[i]! >= 0 || water !== WaterKind.None) {
          fail('Roads can only cross a straight railway at a right angle');
        }
      }

      for (const n of [prev, next]) {
        if (n < 0) continue;
        if (dirBetween(width, i, n) === 0) fail('Path must be continuous');
        else if (!noBridge(i) && !noBridge(n) && Math.abs(levelOf(i) - levelOf(n)) > costs.maxRoadClimb) fail('Too steep');
      }
    }

    if (tile.ok && roads[i] === 0) {
      if (tile.bridge) tile.cost = costs.bridgePerTile;
      else {
        const terrain = map.terrain[i]!;
        let c = costs.roadPerTile * (TERRAIN_MULT[terrain] ?? 1);
        if (terrain === Terrain.Forest) c += costs.forestClearing;
        if (terrain === Terrain.Jungle) c += costs.jungleClearing;
        const sloped = [prev, next].some((n) => n >= 0 && levelOf(n) !== levelOf(i));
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

  if (ok) {
    for (let k = 0; k + 1 < path.length; k++) {
      const a = path[k]!;
      const b = path[k + 1]!;
      const d = dirBetween(width, a, b);
      const back = dirBetween(width, b, a);
      if ((roads[a]! & d) === 0) links.push([a, d]);
      if ((roads[b]! & back) === 0) links.push([b, back]);
    }
  }
  const raised = [...levels.raised];
  const behind = raised.filter(([i]) => !path.includes(i)).reduce((s, [i, to]) => s + raiseCost(state, i, to), 0);
  const cost = tiles.reduce((s, t) => s + t.cost, 0) + behind;
  return { ok, tiles, cost, links, raised: ok ? raised : [], reason };
}

/**
 * Lays out a simple street grid in every town: a cross through the centre,
 * plus a square ring for bigger towns. Town streets are free to use.
 */
export function buildTownRoads(state: RoadState): void {
  const { map, roads, roadOwner } = state;
  const { width, height } = map;

  const canStreet = (x: number, y: number, townId: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = y * width + x;
    if (map.water[i] !== WaterKind.None) return false;
    if (map.occupant[i] === Occupant.Industry) return false;
    if (map.occupant[i] === Occupant.Town) return map.occupantId[i] === townId;
    return map.terrain[i] !== Terrain.Rock;
  };

  const link = (ax: number, ay: number, bx: number, by: number, townId: number): void => {
    if (!canStreet(ax, ay, townId) || !canStreet(bx, by, townId)) return;
    const a = ay * width + ax;
    const b = by * width + bx;
    if (Math.abs(map.heights[a]! - map.heights[b]!) > costs.maxRoadClimb) return;
    roads[a] = roads[a]! | dirBetween(width, a, b);
    roads[b] = roads[b]! | dirBetween(width, b, a);
    for (const i of [a, b]) {
      if (roadOwner[i] === RoadOwner.None) roadOwner[i] = RoadOwner.Town;
      const t = map.terrain[i];
      if (t === Terrain.Forest || t === Terrain.Farmland || t === Terrain.Jungle || t === Terrain.Desert) {
        map.terrain[i] = Terrain.Grass;
      }
    }
  };

  for (const town of map.towns) {
    const r = town.population >= 600 ? 2 : 1;
    const reach = r + 1;
    const { x: cx, y: cy, id } = town;
    // Cross through the centre, reaching one tile beyond the houses.
    for (let x = cx - reach; x < cx + reach; x++) link(x, cy, x + 1, cy, id);
    for (let y = cy - reach; y < cy + reach; y++) link(cx, y, cx, y + 1, id);
    if (r === 2) {
      for (const yy of [cy - 2, cy + 2]) for (let x = cx - 2; x < cx + 2; x++) link(x, yy, x + 1, yy, id);
      for (const xx of [cx - 2, cx + 2]) for (let y = cy - 2; y < cy + 2; y++) link(xx, y, xx, y + 1, id);
    }
  }
}

/** 1 for a north–south line, 2 for east–west, 0 otherwise. */
export function straightAxis(bits: number): number {
  if (bits === (DIRS[0]!.bit | DIRS[2]!.bit)) return 1;
  if (bits === (DIRS[1]!.bit | DIRS[3]!.bit)) return 2;
  return 0;
}

/** Axis of a single direction bit: 1 for N/S, 2 for E/W. */
export function axisOf(bit: number): number {
  return bit === DIRS[0]!.bit || bit === DIRS[2]!.bit ? 1 : 2;
}

/** True if the tile's road runs straight through (N–S or E–W) with no junction. */
export function isStraightRoad(bits: number): boolean {
  return bits === (DIRS[0]!.bit | DIRS[2]!.bit) || bits === (DIRS[1]!.bit | DIRS[3]!.bit);
}
