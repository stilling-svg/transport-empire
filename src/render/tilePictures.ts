/**
 * Decides which pictures from the atlas show a tile, in the current view.
 * Plain logic without PixiJS, so it can be tested.
 */
import { CLUMPS, HOUSES, PERIOD, type Kind, type Soil } from '../art/kinds.ts';
import { Occupant, Terrain, WaterKind, type IndustryType } from '../mapgen/types.ts';
import { isDiagonal } from '../sim/diagonal.ts';
import type { World } from '../sim/world.ts';
import { tileHash } from './iso.ts';
import type { MapView } from './view.ts';

/** A picture name and how many height steps below the tile's surface it goes. */
export type Piece = readonly [name: string, down: number];

export interface TileObject {
  name: string;
  /** View tile of the footprint's back corner relative to the tile (0 or -1). */
  back: number;
  /** Part of the tile in front of which vehicles drive: they are never behind it. */
  strip: '' | 'u' | 'v' | 'flat';
  /** Height steps from the tile's surface. */
  lift: number;
}

const INDUSTRY_PICTURE: Record<IndustryType, string> = {
  coal_mine: 'coal_mine',
  power_station: 'power_station',
  farm: 'farm',
  food_factory: 'food_factory',
  forest: 'forest_camp',
  sawmill: 'sawmill',
};
/** Quarter turns that make a front facing +v look towards a view direction bit. */
const FACING: Record<number, number> = { 4: 0, 8: 1, 1: 2, 2: 3 };

/** Height in steps of the drawn surface; water lies a little lower than its banks. */
function surface(world: World, i: number): number {
  return world.map.heights[i]! - (world.map.water[i] !== WaterKind.None ? 0.5 : 0);
}

/** Index of the tile at view position (u, v), or -1 outside the map. */
export function tileAt(view: MapView, u: number, v: number): number {
  if (u < 0 || v < 0 || u >= view.viewWidth || v >= view.viewHeight) return -1;
  const { x, y } = view.fromView(u, v);
  return y * view.width + x;
}

function landKind(world: World, i: number): Kind {
  const { map } = world;
  if (map.water[i] !== WaterKind.None) return 'water';
  if (map.occupant[i] === Occupant.Industry) return 'yard';
  if (world.depotAt[i]! >= 0) return 'yard';
  if (map.occupant[i] === Occupant.Town) return world.roads[i] !== 0 || !isCottage(world, i) ? 'paving' : 'grass';
  switch (map.terrain[i]) {
    case Terrain.Rough:
      return 'rough';
    case Terrain.Farmland:
      return 'field';
    case Terrain.Rock:
      return snowy(world, i) ? 'snow' : 'rock';
    case Terrain.Desert:
      return 'desert';
    case Terrain.Jungle:
      return 'jungle';
    default:
      return 'grass';
  }
}

/** Mountain tops are covered in snow. */
function snowy(world: World, i: number): boolean {
  const { map } = world;
  return map.terrain[i] === Terrain.Rock && map.maxHeight >= 10 && map.heights[i]! >= map.maxHeight - 2;
}

/** 0 for a village cottage, else the number of storeys: taller near the middle of big towns. */
function storeys(world: World, i: number): number {
  const { map } = world;
  const town = map.towns[map.occupantId[i]!];
  if (!town) return 0;
  const x = i % map.width;
  const y = (i - x) / map.width;
  const far = Math.max(Math.abs(x - town.x), Math.abs(y - town.y));
  const roll = (tileHash(x, y) >>> 8) % 100;
  const size = town.population / 400 - far * 0.9 + roll / 50;
  return size > 4 ? 4 : size > 2.6 ? 3 : size > 1 ? 2 : 0;
}
const isCottage = (world: World, i: number): boolean => storeys(world, i) === 0;

/** Ground pictures of a tile, first to last, starting with the steps down to its front neighbours. */
export function groundPieces(world: World, view: MapView, u: number, v: number): Piece[] {
  const i = tileAt(view, u, v);
  const out: Piece[] = [];
  if (i < 0) return out;
  const { map } = world;
  const wet = map.water[i] !== WaterKind.None;
  const own = surface(world, i);
  const sink = map.heights[i]! - own;
  const kind = landKind(world, i);
  const soil: Soil = wet ? 'sea' : kind === 'rock' || kind === 'snow' ? 'stone' : kind === 'desert' ? 'sand' : 'earth';
  for (const [side, j] of [['right', tileAt(view, u + 1, v)], ['left', tileAt(view, u, v + 1)]] as const) {
    const drop = own - (j < 0 ? -1 : surface(world, j));
    for (let k = 0; k < drop; k++) {
      out.push([`cliff.${side}.${soil}.${k === 0 ? 0 : 1 + ((u + v + k) % 2)}${drop - k < 1 ? '.half' : ''}`, sink + k]);
    }
  }
  const n = PERIOD[kind];
  out.push([`land.${kind}.${u % n}.${v % n}`, sink]);
  const road = view.maskToView(world.roads[i]!);
  const rail = view.maskToView(world.rails[i]!);
  if (wet && (road || rail)) out.push([`bridge.${rail ? 'rail' : 'road'}.${(road || rail) & 10 ? 0 : 1}`, 0]);
  if (road) out.push([`${map.occupant[i] === Occupant.Town ? 'street' : 'road'}.${isDiagonal(world.roads, map.width, i) ? 'd' : ''}${road}`, 0]);
  if (rail) out.push([road ? `cross.${rail & 10 ? 10 : 5}` : `rail.${isDiagonal(world.rails, map.width, i) ? 'd' : ''}${rail}`, 0]);
  return out;
}

/** What stands on a tile, or null. A 2x2 industry belongs to its front tile. */
export function tileObject(world: World, view: MapView, u: number, v: number): TileObject | null {
  const i = tileAt(view, u, v);
  if (i < 0) return null;
  const { map } = world;
  const x = i % map.width;
  const y = (i - x) / map.width;
  const r = tileHash(x, y);
  const road = view.maskToView(world.roads[i]!);
  const rail = view.maskToView(world.rails[i]!);
  if (road || rail) {
    const alongU = ((rail || road) & 10) !== 0;
    const strip = alongU ? 'u' : 'v';
    const turn = alongU ? 0 : 3;
    const depot = world.depots.get(world.depotAt[i]!);
    if (depot) return { name: `${depot.kind === 'rail' ? 'train_depot' : 'road_depot'}.${FACING[lowest(rail || road)]}`, back: 0, strip: '', lift: 0 };
    const stop = world.stops.get(world.stopAt[i]!);
    if (stop?.kind === 'rail') {
      const k = stop.tiles.indexOf(i);
      const part = k === stop.tiles.length >> 1 ? 'house' : k % 3 === 2 ? 'plain' : 'canopy';
      return { name: `platform.${part}.${turn}`, back: 0, strip, lift: 0 };
    }
    if (stop) return { name: `${stop.kind === 'truck' ? 'loading_bay' : 'bus_stop'}.${turn}`, back: 0, strip, lift: 0 };
    if (road && rail) return { name: `crossing.${alongU ? 0 : 1}`, back: 0, strip: 'flat', lift: 0 };
    return null; // nothing else grows on a road or track
  }
  if (map.occupant[i] === Occupant.Industry) {
    const ind = map.industries[map.occupantId[i]!];
    if (!ind) return null;
    const a = view.toView(ind.x, ind.y);
    const b = view.toView(ind.x + 1, ind.y + 1);
    if (u !== Math.max(a.u, b.u) || v !== Math.max(a.v, b.v)) return null;
    let top = 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) top = Math.max(top, map.heights[(ind.y + dy) * map.width + ind.x + dx]!);
    return { name: `${INDUSTRY_PICTURE[ind.type]}.${view.rotation}`, back: -1, strip: '', lift: top - map.heights[i]! };
  }
  if (map.occupant[i] === Occupant.Town) {
    const town = map.towns[map.occupantId[i]!];
    // Look towards a street, preferably one in front of the house.
    let side = 4;
    for (const [bit, du, dv] of [[8, -1, 0], [1, 0, -1], [2, 1, 0], [4, 0, 1]] as const) {
      const j = tileAt(view, u + du, v + dv);
      if (j >= 0 && world.roads[j] !== 0) side = bit;
    }
    const turn = FACING[side]!;
    if (town && town.population >= 500 && x === town.x + 1 && y === town.y + 1) return { name: `church.${turn}`, back: 0, strip: '', lift: 0 };
    const tall = storeys(world, i);
    const model = tall === 0 ? 'cottage' : (`town${tall as 2 | 3 | 4}` as const);
    return { name: `${model}.${r % HOUSES[model]}.${turn}`, back: 0, strip: '', lift: 0 };
  }
  if (map.water[i] !== WaterKind.None) return null;
  let clump: keyof typeof CLUMPS | '' = '';
  if (map.terrain[i] === Terrain.Forest) clump = 'forest';
  else if (map.terrain[i] === Terrain.Jungle) clump = 'jungle';
  else if (map.terrain[i] === Terrain.Rock) {
    // Peaks stand apart; the rock between them stays open.
    clump = snowy(world, i) ? (r % 3 === 0 ? 'peak' : '') : r % 5 < 2 ? 'crag' : '';
  }
  else if (map.terrain[i] === Terrain.Desert && r % 5 === 0) clump = 'desert';
  else if (map.terrain[i] === Terrain.Rough && r % 3 === 0) clump = 'rough';
  if (clump === '') return null;
  return { name: `${clump}.${(r >>> 5) % CLUMPS[clump]}`, back: 0, strip: '', lift: 0 };
}

const lowest = (bits: number): number => bits & -bits;
