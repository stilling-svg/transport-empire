import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { Occupant, WaterKind } from '../src/mapgen/types.ts';
import { tutorialMap } from '../src/mapgen/tutorialMap.ts';
import { footprint, headquartersCorner, headquartersProblem, requirements } from '../src/sim/company.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { CONTRACTS, countDelivery, stopsFor, type Contract } from '../src/sim/contracts.ts';
import { ledgerTotal } from '../src/sim/finance.ts';
import { loadGame, saveGameToString } from '../src/sim/save.ts';
import { World } from '../src/sim/world.ts';
import { addIndustry, addTown, flatMap, row, setWater } from './helpers.ts';

const runDays = (w: World, days: number): void => {
  for (let t = 0; t < days * TICKS_PER_DAY; t++) w.step();
};
const W = 40;

/** A mine and a power station joined by road, with one truck between them. */
function coalWorld(trucks = 1): World {
  const map = flatMap(W, 16);
  addIndustry(map, 'coal_mine', 4, 3);
  addIndustry(map, 'power_station', 32, 3);
  addTown(map, 20, 11);
  const w = new World(map);
  w.finance.money = 1e6;
  expect(w.buildRoad(row(map, 6, 3, 36)).ok).toBe(true);
  expect(w.placeStop(6 * W + 5, 'truck').ok && w.placeStop(6 * W + 32, 'truck').ok).toBe(true);
  expect(w.placeDepot(7 * W + 10).ok).toBe(true);
  for (let k = 0; k < trucks; k++) {
    const v = w.buyVehicle(0, 'truck', 'coal')!;
    w.setRoute(v.id, [...w.stops.keys()]);
  }
  return w;
}

function contract(w: World, change: Partial<Contract> = {}): Contract {
  const c: Contract = { id: w.nextContractId++, cargo: 'coal', to: { kind: 'industry', id: 1 }, amount: 40, delivered: 0, months: 12, bonus: 5000, penalty: 2500, offerEndsDay: w.day + 180, dueDay: 0, ...change };
  w.contracts.push(c);
  return c;
}

describe('contracts', () => {
  it('pays the bonus once enough is delivered, on top of the normal pay', () => {
    const w = coalWorld(2);
    const c = contract(w);
    expect(w.acceptContract(c.id).ok).toBe(true);
    let days = 0;
    while (w.contracts.includes(c) && days++ < 300) runDays(w, 1);
    expect(w.company.contractsDone).toBe(1);
    expect(w.finance.thisYear.contracts).toBe(5000);
    expect(w.finance.thisYear.income).toBeGreaterThan(0);
    expect(w.news.some((n) => n.text.startsWith('Contract done'))).toBe(true);
  });

  it('does not count what is delivered before it is accepted', () => {
    const w = coalWorld(2);
    const c = contract(w);
    runDays(w, 100);
    expect(c.delivered).toBe(0);
  });

  it('costs the fine when time runs out, once', () => {
    const w = coalWorld(0);
    const c = contract(w, { months: 3 });
    w.acceptContract(c.id);
    runDays(w, 125);
    expect(w.contracts).not.toContain(c);
    expect(w.finance.thisYear.fines).toBe(2500);
    expect(w.company.contractsFailed).toBe(1);
    expect(ledgerTotal({ ...w.finance.thisYear })).toBe(w.finance.totalProfit);
  });

  it('ends an offer nobody takes without a fine', () => {
    const w = coalWorld(0);
    contract(w, { offerEndsDay: 20 });
    runDays(w, 32);
    expect(w.contracts.filter((c) => c.amount === 40)).toHaveLength(0);
    expect(w.finance.thisYear.fines).toBe(0);
  });

  it('is cancelled without a fine when the industry closes', () => {
    const w = coalWorld(0);
    const c = contract(w);
    w.acceptContract(c.id);
    w.industryStats[1]!.closed = true;
    runDays(w, 32);
    expect(w.contracts).not.toContain(c);
    expect(w.finance.thisYear.fines).toBe(0);
  });

  it('lets only a few run at a time', () => {
    const w = coalWorld(0);
    const all = Array.from({ length: CONTRACTS.maxActive + 1 }, () => contract(w));
    expect(all.map((c) => w.acceptContract(c.id).ok)).toEqual([true, true, true, false]);
  });

  it('does not count trips within one town', () => {
    const map = flatMap(W, 16);
    addTown(map, 8, 5);
    addTown(map, 30, 5);
    const w = new World(map);
    w.finance.money = 1e6;
    w.buildRoad(row(map, 8, 3, 33));
    for (const x of [6, 10, 30]) expect(w.placeStop(8 * W + x, 'bus').ok).toBe(true);
    w.placeDepot(9 * W + 12);
    const [a, b, far] = [...w.stops.keys()];
    const bus = w.buyVehicle(0, 'bus')!;
    w.setRoute(bus.id, [a!, b!]);
    const c = contract(w, { cargo: 'passengers', to: { kind: 'town', id: 0 }, amount: 1000 });
    w.acceptContract(c.id);
    runDays(w, 60);
    expect(c.delivered).toBe(0);
    w.setRoute(bus.id, [a!, far!]);
    runDays(w, 90);
    expect(c.delivered).toBeGreaterThan(0);
  });

  it('counts goods from a station that also reaches the town itself, and does not ask for them again', () => {
    const map = flatMap(W, 16);
    addIndustry(map, 'refinery', 4, 5);
    addTown(map, 8, 5);
    addTown(map, 30, 5);
    const w = new World(map);
    w.finance.money = 1e6;
    w.buildRoad(row(map, 8, 3, 36));
    for (const x of [6, 10, 28]) expect(w.placeStop(8 * W + x, x === 6 || x === 10 ? 'truck' : 'bus').ok).toBe(true);
    const [near, town, other] = [...w.stops.values()];
    expect(near!.towns).toContain(0);
    expect(town!.towns).toContain(0);
    const c = contract(w, { cargo: 'fuel', to: { kind: 'town', id: 0 }, amount: 100 });
    w.acceptContract(c.id);
    countDelivery(w, 'fuel', 20, near, town!);
    expect(c.delivered).toBe(20);
    expect(stopsFor(w, c)).toEqual([near, town]);
    expect(w.company.supplied.has('fuel|town0')).toBe(true);
    // Mail has to come from another town, also when one station reaches both.
    const m = contract(w, { cargo: 'mail', to: { kind: 'town', id: 0 }, amount: 100 });
    w.acceptContract(m.id);
    countDelivery(w, 'mail', 5, near, town!);
    expect(m.delivered).toBe(0);
    countDelivery(w, 'mail', 5, { towns: [0, 1], industries: [] }, town!);
    expect(m.delivered).toBe(5);
    countDelivery(w, 'mail', 5, other, town!);
    expect(m.delivered).toBe(10);
  });

  it('offers only what can be done and is new to the company, the same for a seed', () => {
    const play = (): World => {
      const w = new World(generateMap('contracts', { size: 'medium' }));
      runDays(w, 360 * 3);
      return w;
    };
    const w = play();
    expect(w.nextContractId).toBeGreaterThan(2);
    expect(play().news).toEqual(w.news);
    for (const n of w.news.filter((x) => x.text.startsWith('Contract offered'))) expect(n.text).not.toMatch(/of (food|planks|fuel|steel|cars) to/);

    const own = coalWorld(1);
    runDays(own, 360 * 2);
    for (const c of own.contracts) expect(c.cargo).not.toBe('coal');
  });

  it('leaves the tutorial alone', () => {
    const w = new World(tutorialMap());
    runDays(w, 360);
    expect(w.contracts).toHaveLength(0);
  });
});

describe('company level', () => {
  it('goes up one step at a time when all is done, and never down', () => {
    const w = coalWorld(0);
    w.delivered.coal = 1e6;
    w.company.contractsDone = 50;
    runDays(w, 32);
    expect(w.company.level).toBe(1); // no town served yet
    w.company.towns.push(0); // the only town of the map is enough
    expect(requirements(w, 2).every((r) => r.have >= r.need)).toBe(true);
    runDays(w, 31);
    expect(w.company.level).toBe(2);
    runDays(w, 31 * 6);
    expect(w.company.level).toBe(5);
    expect(w.news.some((n) => n.text.includes('level 5'))).toBe(true);
  });

  it('brings bigger contracts', () => {
    const w = new World(generateMap('contracts', { size: 'medium' }));
    w.company.level = 5;
    runDays(w, 150);
    expect(w.contracts.length).toBeGreaterThan(0);
    for (const c of w.contracts) expect(c.amount).toBeGreaterThanOrEqual(CONTRACTS.sizes[4]!.min);
  });
});

describe('headquarters', () => {
  it('is free, needs level empty land and can be moved', () => {
    const map = flatMap(W, 16);
    setWater(map, 3, 3, WaterKind.Lake);
    map.heights[10 * W + 11] = 2;
    const w = new World(map);
    w.buildRoad(row(map, 6, 3, 9));
    const money = w.money;
    for (const at of [2 * W + 2, 5 * W + 5, 10 * W + 10, 15 * W + 5, 5 * W + 39]) expect(headquartersProblem(w, at), String(at)).not.toBeNull();
    const at = 10 * W + 20;
    expect(w.placeHeadquarters(at).ok).toBe(true);
    expect(w.money).toBe(money);
    expect(footprint(w, at).every((i) => map.occupant[i] === Occupant.Headquarters)).toBe(true);
    // One tile further, on part of its own ground.
    expect(w.placeHeadquarters(at + 1).ok).toBe(true);
    expect(map.occupant[at]).toBe(Occupant.None);
    expect([...map.occupant].filter((o) => o === Occupant.Headquarters)).toHaveLength(4);
    expect(w.undo()).toBe(true);
    expect(w.company.headquarters).toBe(at);
    expect(w.undo()).toBe(true);
    expect(w.company.headquarters).toBe(-1);
    expect([...map.occupant].filter((o) => o === Occupant.Headquarters)).toHaveLength(0);
  });

  it('finds room beside the tapped tile', () => {
    const w = new World(flatMap(W, 16));
    w.buildRoad(row(w.map, 6, 3, 9));
    expect(headquartersCorner(w, 5 * W + 5)).toBe(4 * W + 5);
  });

  it('keeps everything else off its ground, and is not demolished', () => {
    const w = new World(flatMap(W, 16));
    const at = 6 * W + 6;
    w.placeHeadquarters(at);
    expect(w.planRoad(row(w.map, 6, 3, 9)).ok).toBe(false);
    expect(w.buildRail(row(w.map, 7, 3, 9)).ok).toBe(false);
    expect(w.placeStation(row(w.map, 7, 4, 8)).ok).toBe(false);
    w.buildRoad(row(w.map, 5, 3, 9));
    expect(w.placeDepot(at).ok).toBe(false);
    expect(w.demolish([at])).toMatchObject({ ok: false, reason: expect.stringContaining('moved') });
  });
});

describe('saving', () => {
  it('keeps contracts, level and headquarters, and goes on the same', () => {
    const w = coalWorld(2);
    w.placeHeadquarters(10 * W + 5);
    const c = contract(w, { amount: 400 });
    w.acceptContract(c.id);
    runDays(w, 90);
    const again = loadGame(saveGameToString(w));
    expect(again.contracts).toEqual(w.contracts);
    expect(again.company).toEqual(w.company);
    runDays(w, 200);
    runDays(again, 200);
    expect(again.finance).toEqual(w.finance);
    expect(again.company).toEqual(w.company);
  });

  it('opens a game from before contracts', () => {
    const file = JSON.parse(saveGameToString(coalWorld(0)));
    for (const k of ['contracts', 'nextContractId', 'contractRng', 'company']) delete file.world[k];
    for (const l of ['thisMonth', 'lastMonth', 'thisYear', 'lastYear']) for (const k of ['contracts', 'fines']) delete file.world.finance[l][k];
    const w = loadGame(file);
    runDays(w, 400);
    expect(w.company.level).toBe(1);
    expect(Number.isFinite(ledgerTotal(w.finance.lastYear))).toBe(true);
    expect(w.nextContractId).toBeGreaterThan(0);
  });
});

describe('hills', () => {
  it('slow trucks down by a fifth on the way up only', () => {
    const map = flatMap(W, 16);
    for (let y = 0; y < 16; y++) for (let x = 20; x < W; x++) map.heights[y * W + x] = 2;
    const w = new World(map);
    w.finance.money = 1e6;
    w.buildRoad(row(map, 6, 3, 36));
    w.placeStop(6 * W + 5, 'bus');
    w.placeStop(6 * W + 34, 'bus');
    w.placeDepot(7 * W + 10);
    const bus = w.buyVehicle(0, 'bus')!;
    w.setRoute(bus.id, [...w.stops.keys()]);
    const speeds = new Map<string, number>();
    for (let t = 0; t < 60 * TICKS_PER_DAY; t++) {
      const [tile, from] = [bus.tile, bus.progress];
      w.step();
      if (bus.tile !== tile || bus.state !== 'driving' || bus.progress <= from || from === 0) continue;
      const [a, b] = [tile % W, bus.path[bus.pathIndex + 1]! % W];
      speeds.set(a === 19 && b === 20 ? 'up' : a === 20 && b === 19 ? 'down' : 'flat', bus.progress - from);
    }
    expect(speeds.get('up')! / speeds.get('flat')!).toBeCloseTo(0.8, 2);
    expect(speeds.get('down')! / speeds.get('flat')!).toBeCloseTo(1, 2);
  });
});
