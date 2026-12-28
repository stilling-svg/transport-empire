/**
 * The company's level (GDD 6.6) and its headquarters. The level only ever goes
 * up. A higher one brings bigger contracts and a grander headquarters.
 */
import data from '../data/company.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import type { CargoId } from './cargo.ts';
import { deckOf } from './flyover.ts';
import type { World } from './world.ts';

export interface Company {
  /** 1 to 5. */
  level: number;
  /** Towns served at some time. */
  towns: number[];
  contractsDone: number;
  contractsFailed: number;
  /** The tile with the lowest x and y of the 2x2 tiles of the headquarters, or -1. */
  headquarters: number;
  /** Day of the last delivery of a cargo to a place (see contracts.ts). */
  supplied: Map<string, number>;
  /** Amounts delivered since the start, without trips within one town (for challenges). */
  carried: Partial<Record<CargoId, number>>;
}

export const LEVELS = data.levels;

export const newCompany = (): Company => ({ level: 1, towns: [], contractsDone: 0, contractsFailed: 0, headquarters: -1, supplied: new Map(), carried: {} });

export interface Requirement {
  label: 'delivered' | 'towns' | 'contracts';
  have: number;
  need: number;
}

/** What it takes to reach a level; small maps do not have towns enough for the usual number. */
export function requirements(world: World, level: number): Requirement[] {
  const l = LEVELS[level - 1]!;
  const delivered = Object.values(world.delivered).reduce((sum, n) => sum + n, 0);
  return [
    { label: 'delivered', have: delivered, need: l.delivered },
    { label: 'towns', have: world.company.towns.length, need: Math.min(l.towns, world.map.towns.length) },
    { label: 'contracts', have: world.company.contractsDone, need: l.contracts },
  ];
}

/** Month end: notes the towns that were served and raises the level when it is earned. */
export function monthlyCompany(world: World): void {
  const { company } = world;
  world.townStats.forEach((s, id) => {
    const served = s.pickedLastMonth + s.foodLastMonth + s.planksLastMonth + s.fuelLastMonth + s.carsLastMonth + s.powerLastMonth > 0;
    if (served && !company.towns.includes(id)) company.towns.push(id);
  });
  if (company.level >= LEVELS.length || requirements(world, company.level + 1).some((r) => r.have < r.need)) return;
  company.level++;
  const home = company.headquarters;
  for (const t of footprint(world, home)) world.dirty.add(t);
  world.addNews(`Your company is now a ${LEVELS[company.level - 1]!.name.toLowerCase()} (level ${company.level})! Bigger contracts await`, 'good', home < 0 ? undefined : home);
}

/** The four tiles of a headquarters at `corner`; none for -1 or beyond the edge of the map. */
export function footprint(world: World, corner: number): number[] {
  const { width, height } = world.map;
  const x = corner % width;
  const y = Math.floor(corner / width);
  if (corner < 0 || x + 1 >= width || y + 1 >= height) return [];
  return [corner, corner + 1, corner + width, corner + width + 1];
}

/** Why the headquarters cannot stand at `corner`, or null. Where it stands now is free. */
export function headquartersProblem(world: World, corner: number): string | null {
  const { map } = world;
  const tiles = footprint(world, corner);
  if (tiles.length === 0) return 'Outside the map';
  for (const i of tiles) {
    if (map.water[i] !== WaterKind.None) return 'Cannot build on water';
    if ((map.occupant[i] !== Occupant.None && map.occupant[i] !== Occupant.Headquarters) || world.roads[i] !== 0 || world.rails[i] !== 0 || world.power[i] !== 0 || world.depotAt[i]! >= 0 || deckOf(world, i) !== 0) {
      return 'Something is in the way – it needs 2 × 2 empty tiles';
    }
  }
  if (tiles.some((i) => map.heights[i] !== map.heights[corner])) return 'The ground must be level';
  return null;
}

/** The corner for a tap on `tile`: of the four squares around it the first with room, else the plain one. */
export function headquartersCorner(world: World, tile: number): number {
  const { width } = world.map;
  const x = tile % width;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const corner = tile - dx - dy * width;
    if (x >= dx && corner >= 0 && headquartersProblem(world, corner) === null) return corner;
  }
  return tile;
}

/** Puts the headquarters at `corner` (-1 = nowhere) and takes it away from where it was. */
export function setHeadquarters(world: World, corner: number): void {
  const { map, company } = world;
  for (const i of footprint(world, company.headquarters)) {
    map.occupant[i] = Occupant.None;
    world.dirty.add(i);
  }
  company.headquarters = corner;
  for (const i of footprint(world, corner)) {
    map.occupant[i] = Occupant.Headquarters;
    map.occupantId[i] = -1;
    world.dirty.add(i);
  }
}
