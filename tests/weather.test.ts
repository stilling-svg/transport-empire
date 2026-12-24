import { describe, expect, it } from 'vitest';
import * as C from '../src/art/colors.ts';
import { SEASONAL, TABLE, colourTable, looksAt, tableIndex, type Look } from '../src/art/seasons.ts';
import data from '../src/data/weather.json' with { type: 'json' };
import { completeSettings, type GameMap } from '../src/mapgen/types.ts';
import { dateOf } from '../src/sim/calendar.ts';
import { farmFactor, isWarm, roadSpeedFactor, seasonOf, weatherAt, type WeatherKind } from '../src/sim/weather.ts';
import { World } from '../src/sim/world.ts';
import { addIndustry, flatMap, row } from './helpers.ts';

const on = (seed: string, preset: 'temperate' | 'desert' | 'jungle' = 'temperate'): GameMap => ({ ...flatMap(), seed, settings: completeSettings({ preset }) });

/** Days of each kind of weather over 30 years. */
function count(map: GameMap): Record<WeatherKind, number> {
  const n = { clear: 0, cloudy: 0, rain: 0, storm: 0, snow: 0 };
  for (let d = 0; d < 30 * 365; d++) n[weatherAt(map, d).kind]++;
  return n;
}

describe('weather', () => {
  it('is the same for the same seed and different for others', () => {
    const list = (seed: string): string => Array.from({ length: 1500 }, (_, d) => weatherAt(on(seed), d).kind[0]).join('');
    expect(list('a')).toBe(list('a'));
    expect(list('a')).not.toBe(list('b'));
  });

  it('is dry most of the time, and snow only falls in winter', () => {
    for (const seed of ['a', 'b', 'c']) {
      const n = count(on(seed));
      const wet = (n.rain + n.storm + n.snow) / (30 * 365);
      expect(wet).toBeGreaterThan(0.1);
      expect(wet).toBeLessThan(0.35);
      expect(n.snow).toBeGreaterThan(100);
      expect(n.storm).toBeGreaterThan(50);
    }
    // A spell that starts in February may last into March.
    for (let d = 0; d < 4000; d++) if (weatherAt(on('a'), d).kind === 'snow') expect([11, 0, 1, 2]).toContain(dateOf(d).month);
  });

  it('has no snow on desert and jungle maps, and little rain in the desert', () => {
    expect(isWarm(on('a', 'desert')) && isWarm(on('a', 'jungle')) && !isWarm(on('a'))).toBe(true);
    const desert = count(on('a', 'desert'));
    expect(desert.snow + count(on('a', 'jungle')).snow).toBe(0);
    expect(desert.rain + desert.storm).toBeLessThan(0.08 * 30 * 365);
  });

  it('slows road vehicles in snow and storms, but not in the first year', () => {
    const map = on('a');
    for (let d = 0; d < 4000; d++) {
      const { kind } = weatherAt(map, d);
      const want = d < 365 ? 1 : kind === 'snow' ? 0.8 : kind === 'storm' ? 0.9 : 1;
      expect(roadSpeedFactor(map, d)).toBe(want);
    }
  });

  it('really makes a bus slower in snow', () => {
    const run = (snow: boolean): number => {
      const map = on('a');
      const w = new World(map);
      w.finance.money = 1e6;
      w.buildRoad(row(map, 5, 1, 14));
      w.placeStop(5 * 16 + 1);
      w.placeStop(5 * 16 + 14);
      w.placeDepot(4 * 16 + 7);
      const v = w.buyVehicle(0, 'bus')!;
      w.setRoute(v.id, [...w.stops.keys()]);
      let d = 400;
      while ((weatherAt(map, d).kind === 'snow' && weatherAt(map, d + 6).kind === 'snow') !== snow) d++;
      if (!snow) while (![0, 6].every((k) => ['clear', 'cloudy', 'rain'].includes(weatherAt(map, d + k).kind))) d++;
      w.tick = d * 30;
      let ticks = 0;
      while (v.tile !== 5 * 16 + 12 && v.tile !== 5 * 16 + 2 && ticks < 2000) {
        w.step();
        ticks++;
      }
      return ticks;
    };
    expect(run(true)).toBeGreaterThan(run(false) * 1.1);
  });
});

describe('the farming year', () => {
  it('gives as much grain in a year as before', () => {
    expect(data.farmByMonth.reduce((a, b) => a + b, 0)).toBeCloseTo(12);
    expect(farmFactor(20)).toBe(1); // January 1930
    expect(farmFactor(365 + 20)).toBe(0.5);
    expect(farmFactor(365 + 250)).toBe(1.75);
  });

  it('only touches farms', () => {
    const made = (type: 'farm' | 'coal_mine', day: number): number => {
      const map = flatMap();
      addIndustry(map, type, 5, 5);
      const w = new World(map);
      w.tick = day * 30;
      w.industryStats[0]!.producedThisMonth = 0;
      const before = w.industryStats[0]!.producedThisMonth;
      for (let t = 0; t < 30 * 20; t++) w.step();
      return w.industryStats[0]!.producedThisMonth - before;
    };
    const [jan, sep] = [365 + 1, 365 + 244];
    expect(made('farm', sep)).toBeGreaterThan(made('farm', jan) * 2.5);
    expect(Math.abs(made('coal_mine', sep) - made('coal_mine', jan))).toBeLessThanOrEqual(1);
  });

  it('knows the seasons', () => {
    expect([10, 100, 200, 300, 350].map(seasonOf)).toEqual(['winter', 'spring', 'summer', 'autumn', 'winter']);
  });
});

describe('season colours', () => {
  it('only change what is meant to change', () => {
    const seasonal = new Set(SEASONAL.flat());
    const at = new Map<number, number>();
    for (const c of seasonal) {
      expect(at.has(tableIndex(c))).toBe(false);
      at.set(tableIndex(c), c);
    }
    for (const ramp of Object.values(C) as Array<readonly number[]>) {
      for (const c of ramp) if (!seasonal.has(c)) expect(at.has(tableIndex(c)), `0x${c.toString(16)}`).toBe(false);
    }
    for (const look of ['spring', 'summer', 'autumn', 'winter'] as Look[]) {
      const table = colourTable(look);
      for (let i = 0; i < TABLE * TABLE; i++) if (table[i * 4 + 3] !== 0) expect(at.has(i)).toBe(true);
    }
  });

  it('glide from season to season without jumps', () => {
    for (const warm of [false, true]) {
      const weight = (d: number): Record<string, number> => {
        const { from, to, mix } = looksAt(d, d % 365, warm);
        const out: Record<string, number> = { spring: 0, summer: 0, autumn: 0, winter: 0 };
        out[from]! += 1 - mix;
        out[to]! += mix;
        return out;
      };
      for (let d = 1; d < 365 * 3; d++) {
        const [a, b] = [weight(d - 1), weight(d)];
        for (const k of Object.keys(a)) expect(Math.abs(a[k]! - b[k]!), `${k} on day ${d}`).toBeLessThan(0.06);
        if (warm) expect(b.winter! + b.autumn!).toBe(0);
      }
    }
    expect(looksAt(5, 5, false).from).toBe('spring');
    expect(looksAt(370, 5, false)).toEqual({ from: 'winter', to: 'winter', mix: 0 });
    expect(looksAt(650, 285, false).from).toBe('autumn');
  });
});
