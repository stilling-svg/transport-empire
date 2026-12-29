/**
 * Airports (GDD 5.5): 6 x 3 tiles with a runway, stands for four planes, a
 * terminal and a hangar. The hangar is a depot and the terminal a stop, which
 * joins bus stops and stations beside it like any other.
 *
 * Tiles are counted from the airport itself: `a` along the runway, `b` from the
 * runway (0) over the stands (1) to the buildings (2).
 */
import costs from '../data/costs.json' with { type: 'json' };
import data from '../data/planes.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { deckOf, ontoDeck } from './flyover.ts';
import type { Airport, Flight, Stop, Vehicle } from './types.ts';
import type { World } from './world.ts';

export const PLANES = data;
/** The first year with planes. */
export const FIRST_FLIGHT = 1935;

/** The way `a` and `b` go on the map for each quarter turn. */
const ALONG = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const BACK = [[0, 1], [-1, 0], [0, -1], [1, 0]] as const;

type Site = Pick<Airport, 'x' | 'y' | 'turn'>;

/** A point on an airport in map coordinates; whole numbers are the middle of a tile. */
export function pointAt(site: Site, a: number, b: number): { x: number; y: number } {
  const [ax, ay] = ALONG[site.turn]!;
  const [bx, by] = BACK[site.turn]!;
  return { x: site.x + 0.5 + ax * a + bx * b, y: site.y + 0.5 + ay * a + by * b };
}

/** The way a plane rolls: with (1) or against (-1) `a`. */
export const runwayDir = (site: Site, way: number): readonly [number, number] => [ALONG[site.turn]![0] * way, ALONG[site.turn]![1] * way];

function tileOf(world: World, site: Site, a: number, b: number): number {
  const p = pointAt(site, a, b);
  const [x, y] = [Math.floor(p.x), Math.floor(p.y)];
  return x < 0 || y < 0 || x >= world.map.width || y >= world.map.height ? -1 : y * world.map.width + x;
}

/** All tiles of an airport, row by row from the runway. */
export function airportTiles(world: World, site: Site): number[] {
  const out: number[] = [];
  for (let b = 0; b < data.depth; b++) for (let a = 0; a < data.length; a++) out.push(tileOf(world, site, a, b));
  return out;
}

/** The hangar stands at the end of the back row; the rest of the row is the stop. */
export const hangarTile = (world: World, site: Site): number => tileOf(world, site, data.length - 1, data.depth - 1);
export const terminalTiles = (world: World, site: Site): number[] => Array.from({ length: data.length - 1 }, (_, a) => tileOf(world, site, a, data.depth - 1));

export type AirportPlan = { ok: true; site: Site; tiles: number[]; level: number; cost: number } | { ok: false; reason: string; tiles: number[] };

function check(world: World, site: Site): AirportPlan {
  const { map } = world;
  const tiles = airportTiles(world, site);
  const no = (reason: string): AirportPlan => ({ ok: false, reason, tiles: tiles.filter((t) => t >= 0) });
  if (tiles.some((t) => t < 0)) return no('Outside the map');
  let level = 0;
  for (const i of tiles) {
    if (map.water[i] !== WaterKind.None) return no('Cannot build on water');
    if (map.occupant[i] !== Occupant.None || world.roads[i] !== 0 || world.rails[i] !== 0 || world.power[i] !== 0 || world.depotAt[i]! >= 0 || world.portal[i] !== 0 || deckOf(world, i) !== 0 || ontoDeck(world, i) !== 0) {
      return no(`Something is in the way – an airport needs ${data.length} × ${data.depth} empty tiles`);
    }
    level = Math.max(level, map.heights[i]!);
  }
  let steps = 0;
  for (const i of tiles) {
    const up = level - map.heights[i]!;
    if (up > costs.maxRaise) return no('The ground is too steep here');
    steps += up;
  }
  return { ok: true, site, tiles, level, cost: data.airport + steps * costs.raisePerStep };
}

/**
 * Where an airport goes after a tap: of all places that cover the tile the
 * cheapest, with the tap near the middle and the terminal towards the nearest town.
 */
export function planAirport(world: World, tapped: number): AirportPlan {
  const { width, height, towns } = world.map;
  if (tapped < 0 || tapped >= world.size) return { ok: false, reason: 'Outside the map', tiles: [] };
  const x = tapped % width;
  const y = (tapped - x) / width;
  const town = towns.reduce<{ x: number; y: number } | null>((best, t) => (!best || Math.hypot(t.x - x, t.y - y) < Math.hypot(best.x - x, best.y - y) ? t : best), null) ?? { x: width / 2, y: height / 2 };
  let best: AirportPlan | null = null;
  let bestScore = Infinity;
  for (let turn = 0; turn < 4; turn++) {
    const [bx, by] = BACK[turn]!;
    const away = Math.hypot(town.x - x, town.y - y) || 1;
    const facing = 1 - (bx * (town.x - x) + by * (town.y - y)) / away;
    for (let a = 0; a < data.length; a++) {
      for (let b = 0; b < data.depth; b++) {
        // The tap is tile (a, b) of the airport.
        const [ax, ay] = ALONG[turn]!;
        const plan = check(world, { x: x - ax * a - bx * b, y: y - ay * a - by * b, turn });
        const score = (plan.ok ? (plan.cost - data.airport) / 1000 : 1000) + Math.abs(a - 2.5) + Math.abs(b - 1) * 1.5 + facing * 2;
        if (score < bestScore) [best, bestScore] = [plan, score];
      }
    }
  }
  return best!;
}

/** Marks the tiles of an airport as taken, or as free again. */
export function occupyAirport(world: World, airport: Airport, taken: boolean): void {
  for (const i of airportTiles(world, airport)) {
    world.map.occupant[i] = taken ? Occupant.Airport : Occupant.None;
    world.map.occupantId[i] = taken ? airport.id : -1;
    world.dirty.add(i);
  }
}

/** The airport a tile belongs to. */
export function airportAt(world: World, i: number): Airport | undefined {
  return world.map.occupant[i] === Occupant.Airport ? world.airports.get(world.map.occupantId[i]!) : undefined;
}

/** The part of the terminal in front of a plane's stand. */
export const standTile = (world: World, f: Flight): number => terminalTiles(world, world.airports.get(f.airport)!)[Math.max(0, f.stand) + 1]!;

/** The airports of a station (two side by side can be one station). */
export function airportsOf(world: World, stop: Stop): Airport[] {
  return [...world.airports.values()].filter((p) => stop.tiles.includes(terminalTiles(world, p)[0]!));
}

/** Whether a plane is at an airport or about to come down there. */
export function planeUsing(world: World, id: number, except?: Vehicle): Vehicle | undefined {
  return world.vehicles.find((v) => v !== except && v.flight !== undefined && v.flight.phase !== 'air' && v.flight.phase !== 'hold' && v.flight.airport === id);
}
