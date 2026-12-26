import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { Occupant, type GameMap, type IndustryType } from '../src/mapgen/types.ts';
import { crowd } from '../src/render/townLife.ts';
import { inStore, newIndustryStats, produceDaily, unloadAndLoad, workingIndustries } from '../src/sim/economy.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { growthRate, newTownStats, recordTownCargo } from '../src/sim/towns.ts';
import type { Stop, Vehicle } from '../src/sim/types.ts';
import type { CargoId } from '../src/sim/cargo.ts';
import { World } from '../src/sim/world.ts';

const NEW: IndustryType[] = ['steel_mill', 'iron_mine', 'car_factory'];

function withoutSteel(map: GameMap): GameMap {
  while (NEW.includes(map.industries.at(-1)!.type)) {
    const { id } = map.industries.pop()!;
    map.occupantId.forEach((other, i) => {
      if (map.occupant[i] !== Occupant.Industry || other !== id) return;
      map.occupant[i] = Occupant.None;
      map.occupantId[i] = -1;
    });
  }
  return map;
}

/** A stop of one tile that reaches exactly these industries, without any building. */
function stopAt(world: World, id: number, industries: number[]): Stop {
  const stop = { id, name: `S${id}`, tiles: [id], kinds: ['truck'], industries, towns: [], waiting: {} } as unknown as Stop;
  world.stops.set(id, stop);
  world.stopAt[id] = id;
  return stop;
}
const truck = (cargo: CargoId, load: number, stops: Stop[]): Vehicle =>
  ({ id: 0, model: 'truck', cargo, load, capacity: 20, loadFrom: 500, loadTick: 0, tile: stops[0]!.id, state: 'driving', orders: stops.map((s) => ({ stopId: s.id, fullLoad: false })), profitThisYear: 0 }) as unknown as Vehicle;

function setUp(): { world: World; id: (t: IndustryType) => number } {
  const world = new World(generateMap('steel', { size: 'medium' }));
  return { world, id: (t) => world.map.industries.find((i) => i.type === t)!.id };
}

describe('steel', () => {
  it('has the whole chain on every map, each part in reach of the next', () => {
    for (const [size, n] of [['small', [1, 1, 1]], ['medium', [2, 3, 2]]] as const) {
      for (const preset of ['temperate', 'desert', 'mountains', 'islands'] as const) {
        for (let s = 0; s < 12; s++) {
          const map = generateMap(`steel-${s}`, { size, preset });
          const [mills, mines, plants] = NEW.map((t) => map.industries.filter((i) => i.type === t));
          expect([mills!.length, mines!.length, plants!.length]).toEqual(n);
          const near = (a: { x: number; y: number }, list: Array<{ x: number; y: number }>): boolean => list.some((b) => Math.hypot(a.x - b.x, a.y - b.y) <= 41);
          for (const m of mills!) expect(near(m, map.industries.filter((i) => i.type === 'coal_mine'))).toBe(true);
          for (const m of [...mines!, ...plants!]) expect(near(m, mills!)).toBe(true);
          for (const p of plants!) expect(near(p, map.towns)).toBe(true);
        }
      }
    }
  });

  it('needs coal and ore: 1 t of each makes 2 t of steel, and the rest waits', () => {
    const { world, id } = setUp();
    const mill = id('steel_mill');
    const stop = stopAt(world, 5, [mill]);
    unloadAndLoad(world, truck('coal', 20, [stop]), stop);
    produceDaily(world);
    expect([inStore(world, mill, 'coal'), inStore(world, mill, 'ore')]).toEqual([20, 0]);
    expect(world.industryStats[mill]!.producedThisMonth).toBe(0);
    unloadAndLoad(world, truck('ore', 12, [stop]), stop);
    expect(inStore(world, mill, 'ore')).toBe(12);
    produceDaily(world);
    expect([inStore(world, mill, 'coal'), inStore(world, mill, 'ore')]).toEqual([8, 0]);
    expect(world.industryStats[mill]!.producedThisMonth).toBe(24);
    expect(world.industryStats[mill]!.receivedThisMonth).toBe(32);
  });

  it('makes cars from steel 1:1', () => {
    const { world, id } = setUp();
    const plant = id('car_factory');
    const stop = stopAt(world, 5, [plant]);
    world.vehicles.push(truck('cars', 0, [stop]));
    unloadAndLoad(world, truck('steel', 20, [stop]), stop);
    produceDaily(world);
    expect(stop.waiting.cars).toBe(20);
  });

  it('gives coal to the buyer with the least in store when a stop reaches two', () => {
    const { world, id } = setUp();
    const [power, mill] = [id('power_station'), id('steel_mill')];
    const stop = stopAt(world, 5, [power, mill]);
    for (let k = 0; k < 4; k++) unloadAndLoad(world, truck('coal', 20, [stop]), stop);
    expect([inStore(world, power, 'coal'), inStore(world, mill, 'coal')]).toEqual([40, 40]);
  });

  it('works only while both coal and ore are brought', () => {
    const { world, id } = setUp();
    const [coal, ore, mill] = [id('coal_mine'), id('iron_mine'), id('steel_mill')];
    const [a, b, c] = [stopAt(world, 5, [coal]), stopAt(world, 6, [ore]), stopAt(world, 7, [mill])];
    world.vehicles.push(truck('coal', 0, [a, c]));
    expect([...workingIndustries(world)]).toEqual([coal]);
    world.vehicles.push(truck('ore', 0, [b, c]));
    expect([...workingIndustries(world)].sort((x, y) => x - y)).toEqual([coal, ore, mill].sort((x, y) => x - y));
  });

  it('makes towns that get cars grow faster and fills their streets', () => {
    const { world } = setUp();
    const before = growthRate(newTownStats());
    recordTownCargo(world, [0], 'cars', 120, true);
    const s = world.townStats[0]!;
    s.carsLastMonth = s.carsThisMonth;
    expect(growthRate(s)).toBeCloseTo(before + 0.0015, 6);
    expect(s.carsTotal).toBe(120);
    expect(crowd(700, 0).cars).toBe(3);
    expect(crowd(700, 120).cars).toBe(7);
    expect(crowd(700, 1e6).cars).toBe(10);
  });

  it('turns up in time in games saved before there was steel', () => {
    let whole = 0;
    for (let s = 0; s < 6; s++) {
      const old = JSON.parse(JSON.stringify(saveGame(new World(withoutSteel(generateMap(`old-${s}`, { size: 'medium' }))))));
      for (const t of old.world.townStats) for (const k of ['carsThisMonth', 'carsLastMonth', 'carsTotal']) delete t[k];
      for (const i of old.world.industryStats) delete i.secondStock;
      const w = loadGame(old);
      expect(w.townStats[0]!.carsTotal).toBe(0);
      expect(w.industryStats[0]!.secondStock).toBe(newIndustryStats(0).secondStock);
      while (w.day < 365 * 6) w.step();
      const have = (t: IndustryType) => w.map.industries.filter((i) => i.type === t);
      if (NEW.some((t) => have(t).length === 0)) continue;
      whole++;
      expect(have('iron_mine').some((a) => have('steel_mill').some((b) => Math.hypot(a.x - b.x, a.y - b.y) <= 45))).toBe(true);
    }
    expect(whole).toBeGreaterThanOrEqual(4);
  });
});
