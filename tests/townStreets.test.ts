import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { Occupant } from '../src/mapgen/types.ts';
import { DIRS, RoadOwner } from '../src/sim/constants.ts';
import { monthlyTowns } from '../src/sim/towns.ts';
import { World } from '../src/sim/world.ts';
import { addTown, flatMap, row } from './helpers.ts';

/** Neighbouring tiles whose roads run side by side in the same direction, by the lower tile index. */
function sideBySide(w: World): Set<string> {
  const { width } = w.map;
  const out = new Set<string>();
  const [NS, EW] = [1 | 4, 2 | 8];
  for (let i = 0; i < w.size; i++) {
    if (i % width < width - 1 && w.roads[i]! & NS && w.roads[i + 1]! & NS) out.add(`${i} ns`);
    if (i + width < w.size && w.roads[i]! & EW && w.roads[i + width]! & EW) out.add(`${i} ew`);
  }
  return out;
}

/** Lets every town be served and grow for some months. */
function grow(w: World, months: number, people = 25): void {
  for (let m = 0; m < months; m++) {
    for (const t of w.map.towns) t.population += people;
    for (const s of w.townStats) s.pickedThisMonth = 10;
    monthlyTowns(w);
  }
}
const houses = (w: World): number => w.map.occupant.reduce((n, o, i) => n + (o === Occupant.Town && w.roads[i] === 0 ? 1 : 0), 0);

describe('growing towns', () => {
  it('never lay a street right beside another road', () => {
    for (const population of [400, 900]) {
      const map = flatMap(40, 40);
      addTown(map, 20, 20, population);
      const w = new World(map);
      const before = houses(w);
      grow(w, 120);
      expect([...sideBySide(w)]).toEqual([]);
      expect(houses(w)).toBeGreaterThan(before + 60);
      expect(w.roads.reduce((n, r) => n + (r !== 0 ? 1 : 0), 0)).toBeGreaterThan(40);
    }
  });

  it('nor beside the roads of the player or a neighbouring town', () => {
    const map = flatMap(48, 40);
    addTown(map, 16, 20, 900);
    addTown(map, 29, 21, 400);
    const w = new World(map);
    w.finance.money = 1e6;
    expect(w.buildRoad(row(map, 26, 8, 30)).ok).toBe(true);
    const own = sideBySide(w);
    grow(w, 150);
    for (const pair of sideBySide(w)) expect(own.has(pair), pair).toBe(true);
  });

  it('keep the rule on real maps, and still find room to grow', () => {
    for (let k = 0; k < 12; k++) {
      const w = new World(generateMap(`streets-${k}`, { size: 'small' }));
      const start = sideBySide(w);
      const before = houses(w);
      grow(w, 100);
      for (const pair of sideBySide(w)) expect(start.has(pair), `map ${k}: ${pair}`).toBe(true);
      expect(houses(w)).toBeGreaterThan(before * 2);
    }
  });

  it('join streets that meet, both ways', () => {
    const map = flatMap(40, 40);
    addTown(map, 20, 20, 900);
    const w = new World(map);
    grow(w, 150);
    let loops = 0;
    for (let i = 0; i < w.size; i++) {
      for (const d of DIRS) {
        if (!(w.roads[i]! & d.bit)) continue;
        const n = i + d.dx + d.dy * 40;
        expect(w.roads[n]! & (d.bit <= 2 ? d.bit << 2 : d.bit >> 2)).not.toBe(0);
        loops++;
      }
      if (w.roads[i] !== 0) {
        expect(w.roadOwner[i]).toBe(RoadOwner.Town);
        loops -= 2;
      }
    }
    // More links than tiles: the streets form blocks, not only dead ends.
    expect(loops / 2).toBeGreaterThan(4);
  });
});
