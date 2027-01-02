/**
 * Decides which pictures from the atlas show a tile, in the current view.
 * Plain logic without PixiJS, so it can be tested.
 */
import { BLENDS, BOATS, CLUMPS, HOUSES, PERIOD, PROMENADES, RAIL_BRIDGES, REEDS, ROAD_BRIDGES, type Kind, type RailBridge, type RoadBridge, type Soil } from '../art/kinds.ts';
import { Occupant, Terrain, WaterKind, type IndustryType } from '../mapgen/types.ts';
import { PLANES, airportAt, airportTiles } from '../sim/airports.ts';
import { bridgeAt } from '../sim/bridges.ts';
import { deckAt, deckOf } from '../sim/flyover.ts';
import { DIRS, RoadOwner } from '../sim/constants.ts';
import { liftAt } from '../sim/drawbridges.ts';
import { quayAt, spanAt } from '../sim/water.ts';
import { hasTransformer } from '../sim/power.ts';
import { diagonalOf, isBend, twinOf } from '../sim/diagonal.ts';
import { crossingAt, turnsAt } from './trackCrossings.ts';
import { kindAt, tilesOf } from '../sim/stations.ts';
import type { Stop } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { harboursOf, shoreOf, type Shore } from './coast.ts';
import { tileHash } from './iso.ts';
import { pitsOf } from './pits.ts';
import { hasMast, mastFacing } from './powerLines.ts';
import { groundHeight, rampAt } from './slopes.ts';
import { isWarehouse } from '../sim/warehouses.ts';
import type { MapView } from './view.ts';

/** A picture name and how many height steps below the tile's surface it goes. */
export type Piece = readonly [name: string, down: number];

export interface TileObject {
  name: string;
  /** View tile of the footprint's back corner relative to the tile (0 or -1). */
  back: number;
  /** Part of the tile in front of which vehicles drive: they are never behind it. */
  strip: '' | 'u' | 'v' | 'flat';
  /** Stands along the tile's near edge in front of vehicles on the tile, which run along u or v. */
  front?: 'u' | 'v';
  /** A roof over the tile and what drives there. */
  over?: readonly string[];
  /** The picture whose shadow falls, if not that of `name`. */
  shadow?: string;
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
  oil_field: 'oil_field',
  refinery: 'refinery',
  iron_mine: 'iron_mine',
  steel_mill: 'steel_mill',
  car_factory: 'car_factory',
  oil_rig: 'oil_rig',
};
/** Quarter turns that make a front facing +v look towards a view direction bit. */
const FACING: Record<number, number> = { 4: 0, 8: 1, 1: 2, 2: 3 };

/** Height in steps of the drawn surface; water lies a little lower than its banks. */
function surface(world: World, i: number): number {
  return groundHeight(world, i) - (world.map.water[i] !== WaterKind.None ? 0.5 : 0);
}

/** Index of the tile at view position (u, v), or -1 outside the map. */
export function tileAt(view: MapView, u: number, v: number): number {
  if (u < 0 || v < 0 || u >= view.viewWidth || v >= view.viewHeight) return -1;
  const { x, y } = view.fromView(u, v);
  return y * view.width + x;
}

/** Grass on a tile that was cleared in the desert, jungle or mountains: it looks like the land around it. */
function around(world: World, i: number): Kind {
  const { map } = world;
  const built = world.roads[i] !== 0 || world.rails[i] !== 0;
  const x = i % map.width;
  const y = (i - x) / map.width;
  const count = { desert: 0, jungle: 0, rock: 0 };
  let green = 0;
  // Along a road most neighbours were cleared too, so look a little further.
  const r = built ? 2 : 1;
  for (let b = Math.max(0, y - r); b <= Math.min(map.height - 1, y + r); b++) {
    for (let a = Math.max(0, x - r); a <= Math.min(map.width - 1, x + r); a++) {
      const j = b * map.width + a;
      if (j === i || map.water[j] !== WaterKind.None || map.occupant[j] !== Occupant.None || world.roads[j] !== 0 || world.rails[j] !== 0) continue;
      const t = map.terrain[j];
      if (t === Terrain.Desert) count.desert++;
      else if (t === Terrain.Jungle) count.jungle++;
      else if (t === Terrain.Rock) count.rock++;
      else green++;
    }
  }
  const most = (['desert', 'jungle', 'rock'] as const).reduce((p, q) => (count[q] > count[p] ? q : p));
  return count[most] >= (built ? Math.max(1, green) : 6) ? most : 'grass';
}

/** Which side pieces of other ground run onto a tile, lowest first (see BLENDS). */
function spills(world: World, view: MapView, u: number, v: number, kind: Kind): string[] {
  const rank = (BLENDS as readonly Kind[]).indexOf(kind);
  if (rank < 0) return [];
  const parts: Array<[number, number]> = [];
  const beside = [-1, -1, -1, -1];
  const rankAt = (du: number, dv: number): number => {
    const j = tileAt(view, u + du, v + dv);
    return j < 0 ? -1 : (BLENDS as readonly Kind[]).indexOf(landKind(world, j));
  };
  EDGES.forEach(([, du, dv], k) => {
    beside[k] = rankAt(du, dv);
    if (beside[k]! > rank) parts.push([beside[k]!, k]);
  });
  CORNERS.forEach(([, du, dv, sides], k) => {
    const r = rankAt(du, dv);
    // A corner between two sides of the same ground is covered by them.
    if (r > rank && !beside.some((b, e) => (sides & (1 << e)) !== 0 && b === r)) parts.push([r, 4 + k]);
  });
  return parts.sort((a, b) => a[0] - b[0]).map(([r, part]) => `blend.${BLENDS[r]}.${part}`);
}

function landKind(world: World, i: number): Kind {
  const { map } = world;
  if (map.water[i] !== WaterKind.None) return 'water';
  const quay = harboursOf(world).quays.get(i);
  if (quay) return quay.stone ? 'paving' : 'boards';
  if (pitsOf(world).has(i)) return 'yard';
  if (map.occupant[i] === Occupant.Industry) return 'yard';
  if (map.occupant[i] === Occupant.Headquarters) return world.company.level < 3 ? 'yard' : 'paving';
  if (map.occupant[i] === Occupant.Airport) return 'paving';
  if (world.depotAt[i]! >= 0 || isWarehouse(world, i) || hasTransformer(world, i)) return 'yard';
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
    case Terrain.Grass:
      return around(world, i);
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

/** Neighbours of a view tile with their direction bit: edges, then corners. */
const EDGES = [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]] as const;
const CORNERS = [[1, 1, -1, 3], [2, 1, 1, 6], [4, -1, 1, 12], [8, -1, -1, 9]] as const;

/** Which edges and corners of a view tile touch tiles that pass `test`, as in the shore pictures. */
function touching(view: MapView, u: number, v: number, test: (tile: number) => boolean): [edges: number, corners: number] {
  let edges = 0;
  let corners = 0;
  for (const [bit, du, dv] of EDGES) {
    const j = tileAt(view, u + du, v + dv);
    if (j >= 0 && test(j)) edges |= bit;
  }
  for (const [bit, du, dv, beside] of CORNERS) {
    if (edges & beside) continue;
    const j = tileAt(view, u + du, v + dv);
    if (j >= 0 && test(j)) corners |= bit;
  }
  return [edges, corners];
}

const SHORE_PICTURE: Record<Exclude<Shore, ''>, string> = { beach: 'beach', cliff: 'rim', green: 'bank', quay: 'kerb' };

/** Shallows, foam and sand running into the water, for a water tile. */
function waterEdge(world: World, view: MapView, u: number, v: number, i: number, sink: number, out: Piece[]): void {
  const { map } = world;
  const [landE, landC] = touching(view, u, v, (j) => map.water[j] === WaterKind.None);
  if (!landE && !landC) return;
  const [e, c] = touching(view, u, v, (j) => shoreOf(world, j) === 'beach');
  if (map.water[i] === WaterKind.River) return;
  if (e || c) out.push([`shallow.${e}.${c}`, sink]);
  // Beach edges can hide a corner of the other land and the other way round.
  for (let k = 0; k < 4; k++) {
    // Foam lies at the foot of the sand on the far sides, else right at the land.
    if (landE & (1 << k)) out.push([`foam.0.${k}.${e & (1 << k) & 9 ? 1 : 0}`, sink]);
    if (landC & (1 << k)) out.push([`foam.0.${k + 4}.${c & (1 << k) & 13 ? 1 : 0}`, sink]);
  }
  const [backE, backC] = [e & 9, c & 13];
  // A corner next to a front edge needs its own look-up, as that edge is left out here.
  if (backE || backC) {
    let drop = 0;
    for (const [bit, du, dv] of EDGES) if (backE & bit) drop = Math.max(drop, groundHeight(world, tileAt(view, u + du, v + dv)) - map.heights[i]!);
    for (const [bit, du, dv] of CORNERS) if (backC & bit) drop = Math.max(drop, groundHeight(world, tileAt(view, u + du, v + dv)) - map.heights[i]!);
    out.push([`slope.${drop >= 1 ? 1 : 0}.${backE}.${backC}`, sink]);
  }
}

/**
 * What a bridge looks like: masonry near towns, steel in the hills, timber in
 * the woods and otherwise by chance; long bridges are steel or stone. All tiles of one bridge look the same.
 */
export function bridgeKind(world: World, i: number, over?: readonly number[]): RoadBridge | RailBridge {
  const { map } = world;
  const { width } = map;
  const rail = over !== undefined || world.rails[i] !== 0;
  const span = over ?? bridgeAt(world, i);
  const first = span[0] ?? i;
  const x = first % width;
  const y = (first - x) / width;
  const roll = (tileHash(x, y) >>> 7) % 100;
  if (map.towns.some((t) => Math.max(Math.abs(t.x - x), Math.abs(t.y - y)) <= 9)) return rail || roll < 50 ? 'stone' : 'brick';
  let trees = 0;
  let top = 0;
  for (let b = Math.max(0, y - 3); b <= Math.min(map.height - 1, y + 3); b++) {
    for (let a = Math.max(0, x - 3); a <= Math.min(width - 1, x + 3); a++) {
      const j = b * width + a;
      if (map.terrain[j] === Terrain.Forest || map.terrain[j] === Terrain.Jungle) trees++;
      top = Math.max(top, map.heights[j]!);
    }
  }
  if (top >= 6 || (span.length >= 4 && roll < 60)) return 'steel';
  if (span.length >= 4) return 'stone';
  if (trees >= 8) return 'wood';
  if (rail) return RAIL_BRIDGES[roll % 3]!;
  return ROAD_BRIDGES[roll % 4]!;
}

/** The buildings of an airport along its back row. */
const BUILDINGS = ['tower', 'terminal', 'air_wing', 'fuel_yard', 'air_wing', 'hangar'] as const;

/** Which part of an airport a tile is, and the quarter turn of its pictures. */
function airportPart(world: World, view: MapView, i: number): { a: number; b: number; turn: number } | null {
  const airport = airportAt(world, i);
  if (!airport) return null;
  const k = airportTiles(world, airport).indexOf(i);
  // The field lies in front of the buildings: north of them for turn 0, then east, south and west.
  return { a: k % PLANES.length, b: Math.floor(k / PLANES.length), turn: FACING[view.maskToView([1, 2, 4, 8][airport.turn]!)]! };
}

/** Ground pictures of a tile, first to last, starting with the steps down to its front neighbours. */
export function groundPieces(world: World, view: MapView, u: number, v: number): Piece[] {
  const i = tileAt(view, u, v);
  const out: Piece[] = [];
  if (i < 0) return out;
  const { map } = world;
  const wet = map.water[i] !== WaterKind.None;
  const own = surface(world, i);
  const sink = groundHeight(world, i) - own;
  const kind = landKind(world, i);
  const shore = shoreOf(world, i);
  const quay = harboursOf(world).quays.get(i);
  const base: Soil = wet ? 'sea' : quay ? (quay.stone ? 'quay' : 'piles') : kind === 'rock' || kind === 'snow' ? 'stone' : kind === 'desert' ? 'sand' : 'earth';
  for (const [side, j] of [['right', tileAt(view, u + 1, v)], ['left', tileAt(view, u, v + 1)]] as const) {
    const coastal = j >= 0 && map.water[j] !== WaterKind.None;
    const soil: Soil = coastal && shore === 'beach' ? 'sand' : coastal && shore === 'cliff' ? 'stone' : base;
    const drop = own - (j < 0 ? -1 : surface(world, j));
    for (let k = 0; k < drop; k++) {
      out.push([`cliff.${side}.${soil}.${k === 0 ? 0 : 1 + ((u + v + k) % 2)}${drop - k < 1 ? '.half' : ''}`, sink + k]);
    }
  }
  const ramp = rampAt(world, i, (mask) => view.maskToView(mask));
  const n = PERIOD[kind];
  out.push([`land.${kind}.${u % n}.${v % n}`, sink]);
  if (!wet && !ramp) for (const name of spills(world, view, u, v, kind)) out.push([name, sink]);
  if (wet) waterEdge(world, view, u, v, i, sink, out);
  else if (shore && !ramp) {
    const [e, c] = touching(view, u, v, (j) => map.water[j] !== WaterKind.None);
    out.push([`${SHORE_PICTURE[shore]}.${e}.${c}`, 0]);
  }
  const field = airportPart(world, view, i);
  if (field) {
    out.push([field.b === 0 ? `runway.${field.a === 0 ? 0 : field.a === PLANES.length - 1 ? 2 : 1}.${field.turn}` : `${field.b === 1 && field.a > 0 && field.a <= PLANES.stands ? 'stand' : 'apron'}.${field.turn}`, 0]);
    return out;
  }
  const road = view.maskToView(world.roads[i]!);
  const rail = view.maskToView(world.rails[i]!);
  // Decks of bridges stand on piers, a piece for every step down to the water.
  const up = wet ? world.level[i]! - map.heights[i]! : 0;
  const raised = wet && (road || rail) ? liftAt(world, i) > 0 : false;
  if (raised) return out; // the two halves are drawn among the ships (see life.ts)
  if (wet && (road || rail)) {
    const look = `${rail ? 'rail' : 'road'}.${bridgeKind(world, i)}.${(road || rail) & 10 ? 0 : 3}`;
    for (let k = 0; k < up; k++) out.push([`pier.${look}`, 0.5 - k - 1]);
    out.push([`bridge.${look}`, -up]);
  }
  if (ramp) out.push([`ramp.${kind === 'paving' || kind === 'desert' || kind === 'rock' ? kind : 'grass'}.${ramp}`, 0]);
  const slope = ramp ? `.${ramp}` : '';
  /** The sides a road or track leads to, and between which two it runs diagonally. */
  const wayName = (layer: Uint8Array): string => {
    const line = diagonalOf(layer, map.width, i);
    const branch = layer[i]! & ~line;
    return `${line ? `d${view.maskToView(line)}${branch ? '+' : ''}` : ''}${branch ? view.maskToView(branch) : ''}`;
  };
  if (road) out.push([`${map.occupant[i] === Occupant.Town ? 'street' : 'road'}.${wayName(world.roads)}${slope}`, -up]);
  /** Tracks across each other, and on level ground the curves that trains use between them. */
  const crossName = (): string | null => {
    const second = twinOf(world.rails, i);
    const lines = second ? [world.rails[i]!, second] : crossingAt(world.rails, map.width, i, world.strokes);
    const sorted = (pairs: readonly number[]): string => pairs.map((p) => view.maskToView(p)).sort((a, b) => a - b).join('-');
    const used = lines && !second && !slope ? turnsAt(world, i) : [];
    // Where diagonals meet on a tile open to all sides, a turn is one more diagonal.
    const more = world.rails[i] === 15 && lines?.some((p) => p !== 5 && p !== 10) ? used.filter((p) => !lines.includes(p)) : [];
    const turns = more.length > 0 ? [] : used.filter((p) => !lines!.includes(p));
    if (!lines || (slope && lines.length > 2)) return null;
    if (lines.length === 2 && lines.every((p) => p === 5 || p === 10) && turns.length === 0) return null;
    return `x${sorted([...lines, ...more])}${turns.length ? `+${sorted(turns)}` : ''}`;
  };
  if (rail) out.push([road ? `cross.${rail & 10 ? 10 : 5}` : `rail.${crossName() ?? wayName(world.rails)}${slope}`, -up]);
  if (wet && (road || rail) && spanAt(world, i)) out.push([`seam.${(road || rail) & 10 ? 0 : 3}`, -up]);
  return out;
}

/**
 * Platforms side by side in one station get a common hall. Returns the row of
 * platform tiles that tile `i` is in and the platform tiles of the station
 * running the same way, or null if the platform stands in the open.
 */
export function hallAt(world: World, stop: Stop, i: number): { row: number[]; beside: Set<number> } | null {
  const { width } = world.map;
  const axis = world.rails[i]! & 10 ? 10 : 5;
  const same = new Set(tilesOf(stop, 'rail').filter((t) => (world.rails[t]! & axis) !== 0));
  const [step, side] = axis === 10 ? [1, width] : [width, 1];
  const next = (t: number, d: number): number => {
    const n = t + d;
    const wraps = Math.abs(d) === 1 && Math.floor(n / width) !== Math.floor(t / width);
    return !wraps && same.has(n) ? n : -1;
  };
  let first = i;
  for (let t = next(i, -step); t >= 0; t = next(t, -step)) first = t;
  const row: number[] = [];
  for (let t = first; t >= 0; t = next(t, step)) row.push(t);
  return row.some((t) => next(t, side) >= 0 || next(t, -side) >= 0) ? { row, beside: same } : null;
}

/** A railway bridge above a tile, as pictures from the ground up; `front` is the railing on the near side. */
export interface DeckView {
  pieces: Piece[];
  front: Piece;
  alongU: boolean;
  /** The height of its track. */
  height: number;
}

export function deckView(world: World, view: MapView, u: number, v: number): DeckView | null {
  const i = tileAt(view, u, v);
  const bits = i < 0 ? 0 : deckOf(world, i);
  if (bits === 0) return null;
  const alongU = (view.maskToView(bits) & 10) !== 0;
  const turn = alongU ? 0 : 3;
  const kind = bridgeKind(world, i, deckAt(world, i));
  const height = world.tunnelHeight[i]!;
  const up = height - groundHeight(world, i);
  const pieces: Piece[] = [];
  for (let k = 0; k < up; k++) pieces.push([`legs.${kind}.${turn}`, -k]);
  pieces.push([`flyover.${kind}.${turn}`, -up], [`rail.${view.maskToView(bits)}`, -up]);
  return { pieces, front: [`bridge_front.rail.${kind}.${turn}`, -up], alongU, height };
}

/** Quarter turns of a warehouse in this view: its gates face the viewer at 0 (to the left) and 3 (to the right). */
export const warehouseFacing = (world: World, view: MapView, i: number): number => FACING[lowest(view.maskToView(world.roads[i]!))] ?? 0;

/**
 * At which ends the hall of a warehouse goes on into the next one, turned so
 * that its gates face south: 1 = in the west, 2 = in the east.
 */
export function hallEnds(world: World, i: number): number {
  const out = DIRS.find((d) => d.bit === world.roads[i]!);
  if (!out) return 0;
  const { width } = world.map;
  const x = i % width;
  // East when the gates face south, and the same turned along with them.
  const [ex, ey] = [out.dy, -out.dx];
  const goesOn = (s: number): boolean => {
    if (x + ex * s < 0 || x + ex * s >= width) return false;
    const n = i + s * (ex + ey * width);
    return isWarehouse(world, n) && world.roads[n] === world.roads[i] && world.level[n] === world.level[i] && world.stopAt[n] === world.stopAt[i];
  };
  return (goesOn(-1) ? 1 : 0) | (goesOn(1) ? 2 : 0);
}

/** What stands on a tile, or null. Things on 2x2 tiles belong to their front tile. */
export function tileObject(world: World, view: MapView, u: number, v: number): TileObject | null {
  const i = tileAt(view, u, v);
  if (i < 0) return null;
  const o = standing(world, view, u, v, i);
  if (!hasMast(world, i)) return o;
  const name = `mast.${mastFacing(world, view, i)}`;
  if (world.map.water[i] !== WaterKind.None) return { name, back: 0, strip: '', lift: -0.5 };
  return o ? { ...o, over: [name] } : { name, back: 0, strip: '', lift: 0 };
}

/** Whether the street on a tile belongs to a town with electric light. */
function litStreet(world: World, i: number, x: number, y: number): boolean {
  if (world.roadOwner[i] !== RoadOwner.Town) return false;
  let near = -1;
  let far = Infinity;
  for (const t of world.map.towns) {
    const d = Math.hypot(t.x - x, t.y - y);
    if (d < far) [near, far] = [t.id, d];
  }
  return near >= 0 && world.townStats[near]!.powered;
}

function standing(world: World, view: MapView, u: number, v: number, i: number): TileObject | null {
  const { map } = world;
  const x = i % map.width;
  const y = (i - x) / map.width;
  const r = tileHash(x, y);
  const road = view.maskToView(world.roads[i]!);
  const rail = view.maskToView(world.rails[i]!);
  const quayDir = world.quays.get(i);
  if (quayDir !== undefined && map.occupant[i] === Occupant.None) {
    return { name: `${world.depotAt[i]! >= 0 ? 'shipyard' : 'harbour'}.${FACING[view.maskToView(quayDir)]}`, back: 0, strip: '', lift: -0.5 };
  }
  if (road || rail) {
    if (map.water[i] !== WaterKind.None && liftAt(world, i) > 0) return null;
    // At a stop with a way in beside it the road through it counts.
    const along = rail || (road & 5) === 5 && (road & 10) !== 10 ? rail || 5 : road;
    const alongU = (along & 10) !== 0;
    const strip = alongU ? 'u' : 'v';
    const turn = alongU ? 0 : 3;
    const depot = world.depots.get(world.depotAt[i]!);
    if (depot) return { name: `${depot.kind === 'rail' ? 'train_depot' : 'road_depot'}.${FACING[lowest(rail || road)]}${depot.owner ? `@${depot.owner}` : ''}`, back: 0, strip: '', lift: 0 };
    const into = view.maskToView(world.portal[i]!);
    if (into) {
      // Seen from behind, the entrance stands in front of what drives into it.
      const out = into & 10 ? 10 - into : 5 - into;
      return { name: `portal.${rail ? 'rail' : 'road'}.${FACING[out]}`, back: 0, strip: '', lift: 0, front: into === 2 ? 'v' : into === 4 ? 'u' : undefined };
    }
    const stop = world.stops.get(world.stopAt[i]!);
    if (stop && isWarehouse(world, i)) {
      const facing = warehouseFacing(world, view, i);
      const shell = `store.${hallEnds(world, i)}.${facing}${stop.owner ? `@${stop.owner}` : ''}`;
      return { name: `store_in.${facing}${stop.owner ? `@${stop.owner}` : ''}`, back: 0, strip: '', lift: 0, over: [shell], shadow: shell };
    }
    if (stop && kindAt(stop, i) === 'rail') {
      const hall = hallAt(world, stop, i);
      if (hall) {
        // The platforms lie at the back of their tracks: the station house goes behind the last one.
        const back = tileAt(view, alongU ? u : u - 1, alongU ? v - 1 : v);
        const last = !hall.beside.has(back);
        const near = tileAt(view, alongU ? u + 1 : u, alongU ? v : v + 1);
        const house = last && hall.row.indexOf(i) === hall.row.length >> 1;
        return { name: `platform.${house ? 'house' : 'plain'}.${turn}`, back: 0, strip, lift: 0, over: ['hall_glass', 'hall'].map((n) => `${n}.${hall.row.includes(near) ? 'mid' : 'end'}.${turn}`) };
      }
      const platforms = tilesOf(stop, 'rail');
      const k = platforms.indexOf(i);
      const part = k === platforms.length >> 1 ? 'house' : k % 3 === 2 ? 'plain' : 'canopy';
      return { name: `platform.${part}.${turn}`, back: 0, strip, lift: 0 };
    }
    if (stop) return { name: `${kindAt(stop, i) === 'truck' ? 'loading_bay' : 'bus_stop'}.${turn}${stop.owner ? `@${stop.owner}` : ''}`, back: 0, strip, lift: 0 };
    if (map.water[i] !== WaterKind.None) {
      return { name: `bridge_front.${rail ? 'rail' : 'road'}.${bridgeKind(world, i)}.${turn}`, back: 0, strip: '', lift: world.level[i]! - map.heights[i]!, front: alongU ? 'u' : 'v' };
    }
    if (road && rail) return { name: `crossing.${alongU ? 0 : 1}`, back: 0, strip: 'flat', lift: 0 };
    // Electric street lamps on every second straight piece of street.
    if (road && (road === 5 || road === 10) && (x + y) % 2 === 0 && litStreet(world, i, x, y) && !rampAt(world, i, (mask) => mask)) {
      return { name: `street_lamp.${turn}`, back: 0, strip, lift: 0 };
    }
    // Masts for the wires on every second tile of track.
    if (rail && world.wires[i] !== 0 && (x + y) % 2 === 0 && !rampAt(world, i, (mask) => mask)) {
      if (rail === 5 || rail === 10) return { name: `catenary.${turn}`, back: 0, strip, lift: 0 };
      if (isBend(world.rails[i]!)) return { name: 'catenary.d', back: 0, strip: '', lift: 0 };
    }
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
    return { name: `${INDUSTRY_PICTURE[ind.type]}.${view.rotation}`, back: -1, strip: '', lift: ind.type === 'oil_rig' ? -0.5 : top - map.heights[i]! };
  }
  if (map.occupant[i] === Occupant.Headquarters) {
    const { level, headquarters } = world.company;
    const a = view.toView(headquarters % map.width, Math.floor(headquarters / map.width));
    const b = view.toView((headquarters % map.width) + 1, Math.floor(headquarters / map.width) + 1);
    if (u !== Math.max(a.u, b.u) || v !== Math.max(a.v, b.v)) return null;
    return { name: `headquarters.${level}.${view.rotation}`, back: -1, strip: '', lift: 0 };
  }
  if (map.occupant[i] === Occupant.Airport) {
    const field = airportPart(world, view, i);
    // On the field only planes stand.
    if (!field || field.b !== PLANES.depth - 1) return null;
    return { name: `${BUILDINGS[field.a]}.${field.turn}`, back: 0, strip: '', lift: 0 };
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
    const lit = world.townStats[map.occupantId[i]!]?.powered ? '.lit' : '';
    return { name: `${model}.${r % HOUSES[model]}${lit}.${turn}`, back: 0, strip: '', lift: 0 };
  }
  if (map.water[i] !== WaterKind.None) return waterObject(world, view, u, v, i, r);
  if (hasTransformer(world, i)) return { name: 'transformer', back: 0, strip: '', lift: 0 };
  const pit = pitsOf(world).get(i);
  if (pit) {
    const a = view.toView(pit.x, pit.y);
    const b = view.toView(pit.x + 1, pit.y + 1);
    if (u !== Math.max(a.u, b.u) || v !== Math.max(a.v, b.v)) return null;
    return { name: `${map.industries[pit.industry]!.type === 'iron_mine' ? 'ore_pit' : 'open_pit'}.${view.rotation}`, back: -1, strip: '', lift: 0 };
  }
  const quay = harboursOf(world).quays.get(i);
  if (quay) {
    const [edges] = touching(view, u, v, (j) => map.water[j] !== WaterKind.None);
    if (quay.prop === 'warehouse' || quay.prop === 'crane') return { name: `${quay.prop}.${FACING[lowest(edges)]}`, back: 0, strip: '', lift: 0 };
    const k = (r >>> 4) % PROMENADES;
    // Low things: people walk in front of them.
    return { name: `quay.${edges}.${edges === 0 && k === 1 ? 0 : k}`, back: 0, strip: 'flat', lift: 0 };
  }
  const shore = shoreOf(world, i);
  let clump: keyof typeof CLUMPS | '' = '';
  if (shore === 'beach' && map.terrain[i] !== Terrain.Forest && map.terrain[i] !== Terrain.Jungle) clump = r % 8 === 0 ? 'beach_thing' : '';
  else if (shore === 'cliff' && (map.terrain[i] === Terrain.Grass || map.terrain[i] === Terrain.Rough) && r % 3 === 0) clump = 'rough';
  else if (map.terrain[i] === Terrain.Forest) clump = 'forest';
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

/** Quarter turns that make something at the -v side lie at a view direction. */
const TOWARDS: Record<number, number> = { 1: 0, 2: 1, 4: 2, 8: 3 };

/** Boats, jetties, reeds and rocks in the water. */
function waterObject(world: World, view: MapView, u: number, v: number, i: number, r: number): TileObject | null {
  const { map } = world;
  // Ships lie here.
  if (quayAt(world, i) >= 0) return null;
  const { quays, jetties } = harboursOf(world);
  const on = (name: string): TileObject => ({ name, back: 0, strip: '', lift: -0.5 });
  const from = jetties.get(i);
  if (from !== undefined) {
    const [edge] = touching(view, u, v, (j) => j === from);
    return on(`jetty.${TOWARDS[lowest(edge)]}`);
  }
  const edges = touching(view, u, v, (j) => map.water[j] === WaterKind.None)[0];
  if (!edges) {
    const [, c] = touching(view, u, v, (j) => shoreOf(world, j) === 'cliff');
    return c && r % 4 === 0 ? on(`sea_rocks.${(r >>> 5) % CLUMPS.sea_rocks}`) : null;
  }
  const quay = touching(view, u, v, (j) => quays.has(j))[0];
  if (quay) {
    if (r % 5 > 2) return null;
    const big = map.water[i] !== WaterKind.River && [...EDGES].some(([, du, dv]) => quays.get(tileAt(view, u + du, v + dv))?.stone);
    const k = big ? (r >>> 5) % BOATS : (r >>> 5) % 2;
    return on(`boat.${k}.${TOWARDS[lowest(quay)]}`);
  }
  const river = map.water[i] === WaterKind.River;
  const cliff = touching(view, u, v, (j) => shoreOf(world, j) === 'cliff')[0];
  if (cliff && !river) return r % 5 < 2 ? on(`sea_rocks.${(r >>> 5) % CLUMPS.sea_rocks}`) : null;
  const green = touching(view, u, v, (j) => shoreOf(world, j) === 'green')[0];
  if (green && r % (map.water[i] === WaterKind.Lake ? 2 : river ? 3 : 4) === 0) return on(`reeds.${(r >>> 5) % REEDS}.${TOWARDS[lowest(green)]}`);
  return null;
}

const lowest = (bits: number): number => bits & -bits;
