import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { completeSettings, type MapSettings } from '../src/mapgen/types.ts';
import { RoadOwner, ownerOf } from '../src/sim/constants.ts';
import { dateOf } from '../src/sim/calendar.ts';
import { sharesOf } from '../src/sim/economy.ts';
import { PERSONALITIES, crew, ranking } from '../src/sim/rivals.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import type { Stop } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { buildCoalLine } from './bot.ts';
import { flatMap } from './helpers.ts';

const newWorld = (seed: string, rivals: number, more: Partial<MapSettings> = {}): World => new World(generateMap(seed, completeSettings({ size: 'small', rivals, ...more })));
const runTo = (w: World, year: number, each?: () => void): void => {
  while (dateOf(w.day).year < year) {
    w.step();
    each?.();
  }
};

describe('rival companies', () => {
  it('are founded as chosen, with different names and characters', () => {
    expect(newWorld('r1', 0).rivals).toHaveLength(0);
    expect(new World(generateMap('r1', { size: 'small' })).rivals).toHaveLength(0);
    const w = newWorld('r1', 3);
    expect(new Set(w.rivals.map((r) => r.name)).size).toBe(3);
    expect(w.rivals.map((r) => r.personality).sort()).toEqual([...PERSONALITIES].sort());
    for (const r of w.rivals) expect(r.finance.money).toBe(w.finance.money);
  });

  it('leave the map as it is without them', () => {
    const a = generateMap('r2', completeSettings({ size: 'small', rivals: 0 }));
    const b = generateMap('r2', completeSettings({ size: 'small', rivals: 3 }));
    expect(b.terrain).toEqual(a.terrain);
    expect(b.towns).toEqual(a.towns);
    expect(b.industries).toEqual(a.industries);
  });

  it('open lines, earn money and never touch the player’s account', () => {
    for (const seed of ['rv0', 'rv1', 'rv2']) {
      const w = newWorld(seed, 3);
      const money = w.finance.money;
      runTo(w, 1940);
      expect(w.finance.money).toBe(money);
      expect(w.finance.totalProfit).toBe(0);
      expect(Object.keys(w.delivered)).toHaveLength(0);
      const running = w.rivals.filter((r) => !r.closed && r.lines.length >= 2);
      expect(running.length).toBeGreaterThanOrEqual(2);
      // Most make money by the tenth year.
      expect(running.filter((r) => r.finance.years.at(-1)!.earned > 50_000).length).toBeGreaterThanOrEqual(2);
      for (const r of w.rivals) {
        for (const line of r.lines) {
          for (const id of line.stops) expect(w.stops.get(id)?.owner).toBe(r.id);
          expect(w.depots.get(line.depot)?.owner).toBe(r.id);
          for (const v of crew(w, line)) expect(v.owner).toBe(r.id);
        }
        expect(w.vehicles.filter((v) => v.owner === r.id).length).toBeLessThanOrEqual(16);
      }
      expect(w.actor).toBe(0);
    }
  });

  it('do the same every time, also after saving and loading', () => {
    const a = newWorld('rv3', 2);
    const b = newWorld('rv3', 2);
    runTo(a, 1933);
    runTo(b, 1933);
    const c = loadGame(JSON.parse(JSON.stringify(saveGame(b))));
    for (const w of [a, c]) runTo(w, 1936);
    expect(ranking(c)).toEqual(ranking(a));
    expect(c.vehicles.map((v) => [v.id, v.tile, v.load])).toEqual(a.vehicles.map((v) => [v.id, v.tile, v.load]));
    expect(c.rivals.map((r) => r.finance.thisYear)).toEqual(a.rivals.map((r) => r.finance.thisYear));
    // The loaded accounts still work.
    expect(c.rivals[0]!.finance.canAfford(1)).toBe(true);
  });

  it('share a place with the player, company by company', () => {
    const stop = (id: number, owner?: number): Stop => ({ id, owner }) as Stop;
    expect(sharesOf([stop(1), stop(2)], 9)).toEqual([5, 4]);
    expect(sharesOf([stop(1), stop(2, 1), stop(3, 1)], 12)).toEqual([6, 3, 3]);
    expect(sharesOf([stop(1), stop(2, 1), stop(3, 2)], 10).reduce((a, b) => a + b)).toBe(10);
  });
});

describe('building beside rivals', () => {
  /** A rival's road with a stop on it, on empty land. */
  const scene = (): { w: World; road: number[]; stop: number } => {
    const w = new World(flatMap(24, 24));
    const other = newWorld('r1', 1);
    w.rivals.push(other.rivals[0]!);
    const road = [5, 6, 7, 8, 9, 10].map((x) => 10 * 24 + x);
    w.as(1, () => {
      expect(w.buildRoad(road).ok).toBe(true);
      expect(w.placeStop(road[2]!, 'truck').ok).toBe(true);
    });
    return { w, road, stop: w.stopAt[road[2]!]! };
  };

  it('pays with its own money', () => {
    const { w } = scene();
    expect(w.finance.totalProfit).toBe(0);
    expect(w.rivals[0]!.finance.totalProfit).toBeLessThan(0);
  });

  it('keeps the player from removing or using what is theirs, but not from driving there', () => {
    const { w, road, stop } = scene();
    expect(w.demolish([road[0]!]).ok).toBe(false);
    expect(w.demolish([road[2]!]).ok).toBe(false);
    expect(w.placeStop(road[4]!, 'bus').ok).toBe(false);
    const mine = [11, 12, 13].map((x) => 10 * 24 + x);
    expect(w.buildRoad([road[5]!, ...mine]).ok).toBe(true);
    expect(w.roadOwner[road[5]!]).toBe(ownerOf(1));
    expect(w.roadOwner[mine[0]!]).toBe(RoadOwner.Player);
    expect(w.placeStop(mine[1]!, 'truck').ok).toBe(true);
    expect(w.placeDepot(9 * 24 + 12).ok || w.placeDepot(9 * 24 + 11).ok).toBe(true);
    const bus = w.buyVehicle([...w.depots.keys()][0]!, 'truck', 'coal')!;
    expect(w.setRoute(bus.id, [w.stopAt[mine[1]!]!, stop]).ok).toBe(false);
  });

  it('undo takes back the player’s work and leaves the rival’s', () => {
    const { w, road } = scene();
    const mine = [11, 12, 13].map((x) => 10 * 24 + x);
    const before = w.roads.slice();
    w.buildRoad([road[5]!, ...mine]);
    // The rival builds on after the player did.
    const later = [5, 6, 7].map((x) => 14 * 24 + x);
    w.as(1, () => {
      w.buildRoad(later);
      w.placeStop(later[1]!, 'bus');
      w.placeDepot(9 * 24 + 5);
    });
    expect(w.undo()).toBe(true);
    for (const i of mine) expect(w.roads[i]).toBe(0);
    for (const i of road.slice(1)) expect(w.roads[i]).toBe(before[i]);
    for (const i of later) expect(w.roads[i]).not.toBe(0);
    expect(w.stops.get(w.stopAt[later[1]!]!)?.owner).toBe(1);
    expect([...w.depots.values()].filter((d) => d.owner === 1)).toHaveLength(1);
    expect(w.roads[9 * 24 + 5]).not.toBe(0);
    expect(w.rivals[0]!.finance.totalProfit).toBeLessThan(0);
  });

  it('a bankrupt rival disappears and leaves its roads to everybody', () => {
    const w = newWorld('rv0', 1);
    runTo(w, 1932);
    const r = w.rivals[0]!;
    expect(r.lines.length).toBeGreaterThan(0);
    r.finance.loan = r.finance.maxLoan;
    r.finance.money = -5_000_000;
    runTo(w, 1933);
    expect(r.closed).toBe(true);
    expect(w.vehicles).toHaveLength(0);
    expect(w.stops.size).toBe(0);
    expect(w.depots.size).toBe(0);
    const road = w.roadOwner.indexOf(ownerOf(1));
    expect(road).toBeGreaterThanOrEqual(0);
    const plain = [...w.roadOwner.keys()].find((i) => w.roadOwner[i] === ownerOf(1) && w.map.water[i] === 0)!;
    expect(w.demolish([plain]).ok).toBe(true);
    expect(ranking(w).at(-1)!.closed).toBe(true);
  });

  it('the player’s line goes on earning with rivals around', () => {
    const w = ['rv0', 'rv1', 'rv2', 'rv3', 'rv4', 'rv5'].map((seed) => newWorld(seed, 3)).find((x) => buildCoalLine(x, 2) !== null)!;
    expect(w).toBeDefined();
    runTo(w, 1935);
    expect(w.finance.thisYear.income + w.finance.lastYear.income).toBeGreaterThan(0);
    // Undo still works after years of rivals building.
    while (w.canUndo) w.undo();
    for (const s of w.stops.values()) for (const t of s.tiles) expect(w.roads[t]).not.toBe(0);
    for (const v of w.vehicles) expect(w.roads[v.tile]).not.toBe(0);
    for (const r of w.rivals) for (const l of r.lines) expect(w.depotAt[w.depots.get(l.depot)!.tile]).toBe(l.depot);
    runTo(w, 1936);
  });
});
