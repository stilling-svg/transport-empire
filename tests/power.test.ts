import { describe, expect, it } from 'vitest';
import { WaterKind } from '../src/mapgen/types.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { ledgerTotal } from '../src/sim/finance.ts';
import { POWER, hasTransformer, powerDemand, powerGrids } from '../src/sim/power.ts';
import { loadGame, saveGame, saveGameToString } from '../src/sim/save.ts';
import { growthRate, newTownStats } from '../src/sim/towns.ts';
import { World } from '../src/sim/world.ts';
import { addIndustry, addTown, col, flatMap, row, setWater } from './helpers.ts';

const W = 24;
const MONTH = 31;

/** A power station at (2, 5), a town of 600 at (15, 5) and one of 300 at (15, 15). */
function setup(): { w: World; plant: number; big: number; small: number } {
  const map = flatMap(W, W);
  const plant = addIndustry(map, 'power_station', 2, 5);
  const big = addTown(map, 15, 5, 600);
  const small = addTown(map, 15, 15, 300);
  setWater(map, 8, 5, WaterKind.River);
  const w = new World(map);
  return { w, plant, big, small };
}
const line = (w: World): number[] => row(w.map, 5, 4, 13);
const days = (w: World, n: number): void => {
  for (let t = 0; t < n * TICKS_PER_DAY; t++) w.step();
};

describe('power lines', () => {
  it('cost the same everywhere, cross water and roads, and are paid for once', () => {
    const { w } = setup();
    expect(w.buildRoad(col(w.map, 6, 2, 8)).ok).toBe(true);
    const before = w.money;
    expect(w.buildPower(line(w))).toEqual({ ok: true, cost: 10 * POWER.linePerTile });
    expect(before - w.money).toBe(10 * POWER.linePerTile);
    expect(w.buildPower(line(w)).reason).toContain('already there');
    // A branch pays only for its new tiles.
    expect(w.planPower(col(w.map, 10, 5, 8)).cost).toBe(3 * POWER.linePerTile);
    expect(w.planPower([line(w)[0]!]).ok).toBe(false);
    // The road can still be built below, and goes before the line.
    expect(w.buildRoad(col(w.map, 11, 3, 7)).ok).toBe(true);
    const under = 5 * W + 11;
    expect(w.demolish([under]).ok).toBe(true);
    expect([w.roads[under], w.power[under] !== 0]).toEqual([0, true]);
    expect(w.demolish([under]).ok).toBe(true);
    expect(w.power[under]).toBe(0);
    expect(powerGrids(w)).toHaveLength(2);
  });

  it('can be undone, and a removed line comes back', () => {
    const { w } = setup();
    const money = w.money;
    w.buildPower(line(w));
    const built = w.power.slice();
    w.demolish([5 * W + 9]);
    expect(w.power).not.toEqual(built);
    w.undo();
    expect(w.power).toEqual(built);
    w.undo();
    expect(w.power.every((p) => p === 0)).toBe(true);
    expect(w.money).toBe(money);
  });

  it('join what lies on or right beside them', () => {
    const { w, plant, big, small } = setup();
    w.buildPower(line(w));
    expect(powerGrids(w).map((g) => [g.stations, g.towns])).toEqual([[[plant], [big]]]);
    w.buildPower(col(w.map, 13, 5, 15));
    expect(powerGrids(w)[0]).toMatchObject({ towns: [big], waiting: [small] });
  });
});

describe('transformer stations', () => {
  const at = 5 * W + 10;

  it('stand on a line on open land, can be undone, and go before the line', () => {
    const { w } = setup();
    expect(w.placeTransformer(at).reason).toContain('Tap a power line');
    w.buildRoad(col(w.map, 6, 2, 8));
    w.buildPower(line(w));
    expect(w.placeTransformer(5 * W + 8).reason).toContain('water');
    expect(w.placeTransformer(5 * W + 6).reason).toContain('in the way');
    const money = w.money;
    const value = w.infrastructureValue();
    expect(w.placeTransformer(at)).toEqual({ ok: true, cost: 10000 });
    expect([money - w.money, w.infrastructureValue() - value]).toEqual([10000, 10000]);
    expect(w.placeTransformer(at).ok).toBe(false);
    w.undo();
    expect([hasTransformer(w, at), w.money]).toEqual([false, money]);
    w.placeTransformer(at);
    // Nothing else is built on it.
    expect(w.buildRoad(col(w.map, 10, 3, 7)).reason).toContain('transformer');
    expect(w.buildRail(col(w.map, 10, 3, 7)).reason).toContain('transformer');
    w.demolish([at]);
    expect([hasTransformer(w, at), w.power[at] !== 0]).toEqual([false, true]);
    w.demolish([at]);
    expect(w.power[at]).toBe(0);
  });

  it('let a grid supply all its towns; without one only the nearest gets power', () => {
    const { w, big, small } = setup();
    w.buildPower(line(w));
    // The branch leaves the line at x = 10; its town is further away.
    w.buildPower([...col(w.map, 10, 5, 15), ...row(w.map, 15, 11, 13)]);
    expect(powerGrids(w)[0]).toMatchObject({ towns: [big], waiting: [small] });
    for (const spot of [at, 5 * W + 9, 10 * W + 10]) {
      expect(w.placeTransformer(spot).ok).toBe(true);
      expect(powerGrids(w)[0]).toMatchObject({ towns: [big, small], waiting: [] });
      w.demolish([spot]);
      expect(powerGrids(w)[0]!.waiting).toEqual([small]);
    }
  });

  it('are asked for when an older game had more towns on one line', () => {
    const { w, plant, small } = setup();
    w.buildPower(line(w));
    w.buildPower(col(w.map, 13, 5, 15));
    w.industryStats[plant]!.stock = 300;
    w.townStats[small]!.powered = true;
    days(w, 12);
    expect(w.townStats[small]!.powered).toBe(false);
    const news = w.news.find((n) => n.text.includes('transformer station'))!;
    expect([news.quiet, news.tile]).toEqual([false, 15 * W + 15]);
    w.placeTransformer(5 * W + 9);
    days(w, 2);
    expect(w.townStats[small]!.powered).toBe(true);
  });
});

describe('selling electricity', () => {
  it('turns coal into money and light, by the size of the town', () => {
    const { w, plant, big } = setup();
    w.buildPower(line(w));
    w.industryStats[plant]!.stock = 200;
    days(w, 5);
    expect(w.townStats[big]!.powered).toBe(true);
    expect(w.news.some((n) => n.text.includes('electric light'))).toBe(true);
    days(w, MONTH - 5);
    // 600 people burn 30 tons a month at $12 a ton.
    expect(powerDemand(w, big)).toBe(30);
    const paid = w.finance.lastMonth.power;
    expect(paid).toBeGreaterThan(330);
    expect(paid).toBeLessThan(390);
    expect(w.industryStats[plant]!.stock).toBeCloseTo(200 - paid / 12, -0.5);
    expect(ledgerTotal({ ...w.finance.lastMonth, power: 0 })).toBe(ledgerTotal(w.finance.lastMonth) - paid);
  });

  it('gives nothing without a line or without coal, and the lights go out', () => {
    const { w, plant, big } = setup();
    w.industryStats[plant]!.stock = 5;
    days(w, 3);
    expect([w.industryStats[plant]!.stock, w.powerSold, w.townStats[big]!.powered]).toEqual([5, 0, false]);
    w.buildPower(line(w));
    days(w, 7);
    expect(w.industryStats[plant]!.stock).toBe(0);
    expect(w.powerSold).toBeCloseTo(5, 5);
    // A short gap is not noticed.
    expect(w.townStats[big]!.powered).toBe(true);
    days(w, 14);
    expect(w.townStats[big]!.powered).toBe(false);
  });

  it('shares scarce coal by size, and never sells a town more than it wants', () => {
    const { w, plant, big, small } = setup();
    w.buildPower(line(w));
    w.buildPower(col(w.map, 13, 5, 15));
    expect(w.placeTransformer(5 * W + 7).ok).toBe(true);
    // A second line to the same town makes no difference.
    w.buildPower([...col(w.map, 4, 6, 8), ...row(w.map, 8, 5, 12), 7 * W + 12, 6 * W + 12, 5 * W + 12]);
    w.industryStats[plant]!.stock = 9;
    days(w, 20);
    const [a, b] = [w.townStats[big]!.powerThisMonth, w.townStats[small]!.powerThisMonth];
    expect(a + b).toBeCloseTo(9, 5);
    expect(a / b).toBeCloseTo(2, 1);
    w.industryStats[plant]!.stock = 300;
    days(w, MONTH + 1);
    expect(w.townStats[big]!.powerLastMonth).toBeLessThan(powerDemand(w, big) * 1.05);
  });

  it('makes towns grow a little faster', () => {
    const s = newTownStats();
    const plain = growthRate(s);
    expect(growthRate({ ...s, powerLastMonth: 1 })).toBeCloseTo(plain + 0.0015, 6);
  });

  it('goes on the same after saving and loading, also from saves without electricity', () => {
    const { w, plant, big } = setup();
    w.buildPower(line(w));
    w.industryStats[plant]!.stock = 100;
    days(w, 12);
    const copy = loadGame(saveGameToString(w));
    days(w, 40);
    days(copy, 40);
    expect(saveGame(copy).world).toEqual(saveGame(w).world);

    const old = JSON.parse(saveGameToString(setup().w)) as { world: Record<string, unknown> };
    delete old.world.power;
    delete old.world.powerSold;
    for (const s of old.world.townStats as Array<Record<string, unknown>>) for (const k of ['powerThisMonth', 'powerLastMonth', 'powered', 'electrified', 'darkDays']) delete s[k];
    for (const s of old.world.industryStats as Array<Record<string, unknown>>) for (const k of ['powerThisMonth', 'powerLastMonth']) delete s[k];
    for (const l of ['thisMonth', 'lastMonth', 'thisYear', 'lastYear']) delete (old.world.finance as Record<string, Record<string, unknown>>)[l]!.power;
    const back = loadGame(JSON.stringify(old));
    back.buildPower(line(back));
    back.industryStats[plant]!.stock = 100;
    days(back, MONTH * 2);
    expect(back.finance.lastMonth.power).toBeGreaterThan(0);
    expect(Number.isFinite(back.money + back.finance.totalProfit + ledgerTotal(back.finance.thisYear))).toBe(true);
    expect(back.townStats[big]!.powerLastMonth).toBeGreaterThan(0);
  });
});
