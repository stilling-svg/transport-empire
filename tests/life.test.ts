import { describe, expect, it } from 'vitest';
import { GATE_FRAMES, HEADINGS, ITEMS, PEOPLE, PERIOD, PUFFS, TOWN_CARS, WATER_FRAMES } from '../src/art/kinds.ts';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { generateMap } from '../src/mapgen/generator.ts';
import { filledWagons, loadingLook } from '../src/render/loading.ts';
import { TownLife, crowd } from '../src/render/townLife.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { World } from '../src/sim/world.ts';
import { buildCoalLine } from './bot.ts';

describe('loading and unloading', () => {
  const empty = { load: 0, loadTick: 0, loadFrom: -1 };
  const coal = { load: 80, loadTick: 10, loadFrom: 5 };

  it('empties and fills the wagons one at a time', () => {
    const steps = (before: typeof coal, now: typeof coal): number[] =>
      Array.from({ length: 101 }, (_, k) => loadingLook(k / 100, before, now, 80, 4).filled);
    const on = steps(empty, coal);
    expect([on[0], on[100]]).toEqual([0, 4]);
    for (let k = 1; k <= 100; k++) expect(on[k]! - on[k - 1]!).toBeLessThanOrEqual(1);
    const off = steps(coal, empty);
    expect([off[0], off[100]]).toEqual([4, 0]);
    // New cargo at the same stop: everything off first, then on.
    const swap = steps(coal, { load: 40, loadTick: 99, loadFrom: 9 });
    expect([swap[0], Math.min(...swap), swap[100]]).toEqual([4, 0, 2]);
  });

  it('leaves cargo alone that stays on board', () => {
    expect(loadingLook(0.1, coal, coal, 80, 4)).toEqual({ filled: 4, busy: -1, out: false });
    expect(loadingLook(0, { ...coal, load: 20 }, coal, 80, 4).filled).toBe(1);
  });

  it('counts partly filled wagons as loaded', () => {
    expect([0, 1, 20, 21, 80].map((n) => filledWagons(n, 80, 4))).toEqual([0, 1, 1, 2, 4]);
  });
});

describe('town life', () => {
  it('fills bigger towns with more people and cars', () => {
    expect(crowd(2000).people).toBeGreaterThan(crowd(300).people);
    expect(crowd(2000).cars).toBeGreaterThan(crowd(300).cars);
  });

  it('stays on the streets, moves smoothly and never touches the game', () => {
    const w = new World(generateMap('life', { size: 'small' }));
    const before = JSON.stringify([w.finance.money, w.vehicles.length, [...w.roads]]);
    const { width } = w.map;
    for (const town of w.map.towns) {
      const life = new TownLife(w, town.id);
      life.update(0.05, []);
      expect(life.walkers.length).toBeGreaterThan(3);
      for (let t = 0; t < 400; t++) {
        const last = new Map(life.walkers.map((a) => [a, a.place]));
        life.update(0.05, []);
        for (const a of life.walkers) {
          if (!a.quay) expect(w.roads[Math.floor(a.place.y) * width + Math.floor(a.place.x)]).not.toBe(0);
          const p = last.get(a);
          if (p) expect(Math.hypot(a.place.x - p.x, a.place.y - p.y)).toBeLessThan(0.1);
        }
      }
    }
    expect(JSON.stringify([w.finance.money, w.vehicles.length, [...w.roads]])).toBe(before);
  });

  it('gives way to real vehicles', () => {
    const w = new World(generateMap('life', { size: 'small' }));
    const life = new TownLife(w, 0);
    life.update(0.05, []);
    const car = life.walkers.find((a) => a.car)!;
    const { x, y, dx, dy } = car.place;
    life.update(0.05, [{ x: x + dx * 0.4, y: y + dy * 0.4, dx, dy }]);
    expect(Math.hypot(car.place.x - x, car.place.y - y)).toBe(0);
  });
});

it('has every picture for moving things', () => {
  const frames = new Set(Object.keys(atlas.frames));
  const want: string[] = [];
  for (let k = 1; k < WATER_FRAMES; k++) for (let i = 0; i < PERIOD.water; i++) for (let j = 0; j < PERIOD.water; j++) want.push(`water.${k}.${i}.${j}`);
  for (let k = 0; k < PUFFS; k++) want.push(`puff.${k}`);
  for (let k = 0; k < PEOPLE; k++) want.push(`person.${k}`);
  for (const i of ITEMS) want.push(`item.${i}`);
  for (let c = 0; c < TOWN_CARS; c++) for (let h = 0; h < HEADINGS; h++) want.push(`town_car.${c}.${h}`);
  for (const t of [0, 1]) for (const s of [0, 1]) for (let k = 0; k < GATE_FRAMES; k++) want.push(`gate.${t}.${s}.${k}`);
  expect(want.filter((n) => !frames.has(n))).toEqual([]);
});

it('notes payments for the map without piling them up', () => {
  const w = new World(generateMap('bot-1', { size: 'medium' }));
  buildCoalLine(w, 2);
  for (let t = 0; t < 400 * TICKS_PER_DAY; t++) w.step();
  expect(w.deliveries.length).toBeGreaterThan(0);
  expect(w.deliveries.length).toBeLessThanOrEqual(50);
  expect(w.deliveries.every((d) => d.amount > 0)).toBe(true);
});
