import { describe, expect, it } from 'vitest';
import { losesMoney, routeAdvice } from '../src/sim/advice.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { kindOf, onSameRoute, replacementCost, replacements } from '../src/sim/fleet.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { inDepot } from '../src/sim/trains.ts';
import type { Vehicle } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { roundUp, shortMoney } from '../src/ui/chart.ts';
import { addIndustry, addTown, flatMap, row } from './helpers.ts';

const W = 60;
const at = (x: number, y: number): number => y * W + x;
const ok = (r: { ok: boolean; reason?: string }): void => expect(r).toMatchObject({ ok: true });
const run = (w: World, days: number): void => {
  for (let k = 0; k < days * TICKS_PER_DAY; k++) w.step();
};
/** Lets the years go by without playing them. */
const toYear = (w: World, year: number): void => {
  w.tick = Math.ceil((year - 1930) * 365.25 + 1) * TICKS_PER_DAY;
};

/** A road on y = 10 between two towns and one on y = 20 from a mine to a power station, and a railway on y = 30. */
function world(): World {
  const map = flatMap(W, 40);
  addTown(map, 5, 7);
  addTown(map, 50, 7);
  addIndustry(map, 'coal_mine', 5, 17);
  addIndustry(map, 'power_station', 50, 17);
  addIndustry(map, 'coal_mine', 5, 27);
  addIndustry(map, 'power_station', 50, 27);
  const w = new World(map);
  w.finance.money = 1e8;
  for (const y of [10, 20]) ok(w.buildRoad(row(w.map, y, 2, 55)));
  ok(w.buildRail(row(w.map, 30, 2, 55)));
  for (const x of [5, 50]) {
    ok(w.placeStop(at(x, 10), 'bus'));
    ok(w.placeStop(at(x, 20), 'truck'));
    ok(w.placeStation(row(w.map, 30, x, x + 2)));
  }
  ok(w.placeDepot(at(10, 11)));
  ok(w.placeDepot(at(10, 21)));
  ok(w.placeDepot(at(12, 31), 'rail'));
  return w;
}
const stop = (w: World, x: number, y: number): number => w.stopAt[at(x, y)]!;
const bus = (w: World): Vehicle => {
  const v = w.buyVehicle(0, 'bus')!;
  ok(w.setRoute(v.id, [stop(w, 5, 10), stop(w, 50, 10)]));
  return v;
};
const coalTrain = (w: World, wagons = 3): Vehicle => {
  const v = w.buyTrain(2, 'coal', wagons)!;
  ok(w.setRoute(v.id, [{ stopId: stop(w, 5, 30), fullLoad: true }, { stopId: stop(w, 50, 30), fullLoad: false }]));
  return v;
};

describe('copying vehicles', () => {
  it('buys the same again with the same route, leaving one after the other', () => {
    const w = world();
    const v = bus(w);
    const money = w.money;
    const res = w.copyVehicle(v.id, 3);
    expect(res).toMatchObject({ ok: true, cost: 36000 });
    expect(money - w.money).toBe(36000);
    const copies = res.ids.map((id) => w.vehicles.find((x) => x.id === id)!);
    expect(copies.map((c) => c.orders)).toEqual([v.orders, v.orders, v.orders]);
    expect(copies[0]!.orders).not.toBe(v.orders);
    expect(new Set(w.vehicles.map((x) => x.name)).size).toBe(4);
    const left: number[] = [0, 0, 0];
    for (let k = 0; k < 15 * TICKS_PER_DAY; k++) {
      w.step();
      copies.forEach((c, i) => (left[i] ||= c.state === 'driving' ? k : 0));
    }
    expect(left[1]! - left[0]!).toBeGreaterThanOrEqual(2 * TICKS_PER_DAY);
    expect(left[2]! - left[1]!).toBeGreaterThanOrEqual(2 * TICKS_PER_DAY);
  });

  it('copies trains with wagons and cargo', () => {
    const w = world();
    const t = coalTrain(w, 4);
    const [id] = w.copyVehicle(t.id, 1).ids;
    expect(w.vehicles.find((x) => x.id === id)).toMatchObject({ model: 'train', cargo: 'coal', wagons: 4, loco: 'kestrel', capacity: t.capacity });
    // It wants to be off, but keeps clear of the first train on the single line.
    run(w, 5);
    expect(w.vehicles.find((x) => x.id === id)!.state).not.toBe('servicing');
    expect(inDepot(w, t)).toBe(false);
  });

  it('fills other depots on the same road when its own is full, and stops there', () => {
    const w = world();
    const v = bus(w);
    expect(w.maxCopies(v).room).toBe(7);
    ok(w.placeDepot(at(20, 11)));
    expect(w.maxCopies(v).room).toBe(15);
    expect(w.copyVehicle(v.id, 16)).toMatchObject({ ok: false, cost: 0 });
    ok(w.copyVehicle(v.id, 9));
    expect([w.vehiclesIn(0).length, w.vehiclesIn(3).length]).toEqual([8, 2]);
    w.finance.money = 20000;
    const before = w.vehicles.length;
    expect(w.copyVehicle(v.id, 2).ok).toBe(false);
    expect([w.vehicles.length, w.money]).toEqual([before, 20000]);
  });
});

describe('shared routes', () => {
  it('are changed for all together, without sending everybody to the first stop', () => {
    const w = world();
    const v = bus(w);
    ok(w.copyVehicle(v.id, 4));
    const van = w.buyVehicle(0, 'van')!;
    ok(w.setRoute(van.id, [stop(w, 5, 10), stop(w, 50, 10)]));
    expect(onSameRoute(w, v)).toHaveLength(5);
    run(w, 25);
    ok(w.placeStop(at(30, 10), 'bus'));
    const heading = w.vehicles.map((x) => x.orders[x.orderIndex]!.stopId);
    ok(w.setSharedRoute(v.id, [stop(w, 5, 10), stop(w, 30, 10), stop(w, 50, 10)].map((stopId) => ({ stopId, fullLoad: false }))));
    expect(onSameRoute(w, v)).toHaveLength(5);
    expect(w.vehicles.map((x) => x.orders[x.orderIndex]!.stopId)).toEqual(heading);
    expect(van.orders).toHaveLength(2);
    // One of them goes its own way.
    ok(w.setRoute(v.id, [stop(w, 5, 10), stop(w, 30, 10)]));
    expect(onSameRoute(w, v)).toHaveLength(1);
    expect(onSameRoute(w, w.vehicles[1]!)).toHaveLength(4);
  });
});

describe('replacing vehicles', () => {
  it('offers newer models once they are for sale, and always a new one of the same kind', () => {
    const w = world();
    const [v, t] = [bus(w), coalTrain(w)];
    expect([replacements(w, v), replacements(w, t)]).toEqual([['bus'], ['kestrel']]);
    expect(w.replaceVehicle(v.id, 'coach').ok).toBe(false);
    toYear(w, 1966);
    expect([replacements(w, v), replacements(w, t)]).toEqual([['bus', 'coach'], ['kestrel', 'heron', 'falcon']]);
    // 25 % of the old price comes back.
    expect(replacementCost(t, 'falcon')).toBe(77500);
    expect(replacementCost(v, 'coach')).toBe(22000);
  });

  it('swaps a train in its depot and keeps wagons and route', () => {
    const w = world();
    const t = coalTrain(w);
    toYear(w, 1956);
    t.lastServiceDay = w.day;
    run(w, 3);
    const [orders, wagons, price] = [t.orders, t.wagons, t.price];
    ok(w.replaceVehicle(t.id, 'falcon'));
    expect(t.loco).toBe('kestrel');
    const before = w.finance.thisYear.purchases;
    for (let k = 0; k < 150 * TICKS_PER_DAY && t.loco === 'kestrel'; k++) w.step();
    expect(t).toMatchObject({ loco: 'falcon', wagons, orders, price: price + 40000, breakdowns: 0 });
    expect(w.finance.thisYear.purchases - before).toBe(77500);
    expect(t.replaceWith).toBeUndefined();
    const arrivals = t.arrivals;
    run(w, 80);
    expect(t.arrivals).toBeGreaterThan(arrivals);
  });

  it('swaps a bus, can be called off, and is dropped when the money is gone', () => {
    const w = world();
    const v = bus(w);
    toYear(w, 1966);
    ok(w.replaceVehicle(v.id, 'coach'));
    w.keepVehicle(v.id);
    run(w, 120);
    expect(kindOf(v)).toBe('bus');
    ok(w.replaceVehicle(v.id, 'coach'));
    w.finance.money = 100;
    for (let k = 0; k < 100 * TICKS_PER_DAY && v.replaceWith; k++) w.step();
    expect(kindOf(v)).toBe('bus');
    expect(w.news.some((n) => n.text.includes('replace'))).toBe(true);
    w.finance.money = 1e6;
    ok(w.replaceVehicle(v.id, 'coach'));
    for (let k = 0; k < 100 * TICKS_PER_DAY && v.replaceWith; k++) w.step();
    expect(v).toMatchObject({ model: 'coach', capacity: 45, name: 'Metro Coach 1' });
    run(w, 60);
    expect(v.state).not.toBe('lost');
  });

  it('fetches a train that waits for a full load', () => {
    const w = world();
    const t = coalTrain(w, 5);
    w.industryStats[0]!.production = w.industryStats[2]!.production = 0;
    run(w, 40);
    expect(t.state).toBe('loading');
    ok(w.replaceVehicle(t.id, 'kestrel'));
    run(w, 20);
    expect(t.replaceWith).toBeUndefined();
  });
});

describe('accounts and advice', () => {
  it('keeps every year that is over', () => {
    const w = world();
    bus(w);
    const start = w.finance.thisYear.construction + w.finance.thisYear.purchases;
    expect(w.finance.results(w.year)).toEqual([{ year: 1930, earned: 0, spent: start }]);
    run(w, 800);
    const all = w.finance.results(w.year);
    expect(all.map((r) => r.year)).toEqual([1930, 1931, 1932]);
    expect(all.reduce((s, r) => s + r.earned - r.spent, 0)).toBe(w.finance.totalProfit);
    const copy = loadGame(JSON.parse(JSON.stringify(saveGame(w))));
    expect(copy.finance.results(copy.year)).toEqual(all);
    const old = JSON.parse(JSON.stringify(saveGame(w)));
    delete old.world.finance.years;
    expect(loadGame(old).finance.results(1932)).toHaveLength(1);
  });

  it('says what is wrong with a route at once', () => {
    const w = world();
    const v = w.buyVehicle(1, 'truck', 'grain')!;
    expect(routeAdvice(w, v)).toEqual([]);
    ok(w.setRoute(v.id, [stop(w, 5, 20), stop(w, 50, 20)]));
    expect(routeAdvice(w, v)[0]).toMatch(/supplies grain/);
    const c = w.buyVehicle(1, 'truck', 'coal')!;
    ok(w.placeStop(at(30, 20), 'truck'));
    ok(w.setRoute(c.id, [stop(w, 5, 20), stop(w, 30, 20)]));
    expect(routeAdvice(w, c)[0]).toMatch(/buys coal/);
  });

  it('finds out why a vehicle loses money, and says nothing about one that earns', () => {
    const w = world();
    w.industryStats[0]!.production = 1;
    const v = w.buyVehicle(1, 'truck', 'coal')!;
    ok(w.setRoute(v.id, [{ stopId: stop(w, 5, 20), fullLoad: true }, { stopId: stop(w, 50, 20), fullLoad: false }]));
    const t = coalTrain(w, 2);
    run(w, 60);
    expect(routeAdvice(w, v)).toEqual([]);
    run(w, 300);
    expect(losesMoney(v)).toBe(true);
    expect(routeAdvice(w, v)[0]).toMatch(/full load/);
    expect(t.profitThisYear + t.profitLastYear).toBeGreaterThan(0);
    expect(routeAdvice(w, t)).toEqual([]);
  });

  it('writes round, short figures beside the chart', () => {
    expect([0, 1, 130, 2100, 5e5, 6e5].map(roundUp)).toEqual([1, 1, 200, 5000, 5e5, 1e6]);
    expect([0, 950, 1500, -200000, 2.5e6].map(shortMoney)).toEqual(['$0', '$950', '$1.5k', '-$200k', '$2.5M']);
  });
});
