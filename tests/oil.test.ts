import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { Occupant, Terrain, type GameMap } from '../src/mapgen/types.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { growthRate, newTownStats, recordTownCargo } from '../src/sim/towns.ts';
import { World } from '../src/sim/world.ts';

/** A map as it was before there was oil: oil and later industries come last in the list. */
function withoutOil(map: GameMap): GameMap {
  while (['oil_field', 'refinery', 'steel_mill', 'iron_mine', 'car_factory'].includes(map.industries.at(-1)!.type)) {
    const { id } = map.industries.pop()!;
    map.occupantId.forEach((other, i) => {
      if (map.occupant[i] !== Occupant.Industry || other !== id) return;
      map.occupant[i] = Occupant.None;
      map.occupantId[i] = -1;
    });
  }
  return map;
}

describe('oil', () => {
  it('is on every map, with each field in reach of a refinery', () => {
    for (const [size, fields, refineries] of [['small', 2, 1], ['medium', 3, 2]] as const) {
      for (const preset of ['temperate', 'desert', 'islands'] as const) {
        for (let s = 0; s < 15; s++) {
          const map = generateMap(`oil-${s}`, { size, preset });
          const wells = map.industries.filter((i) => i.type === 'oil_field');
          const plants = map.industries.filter((i) => i.type === 'refinery');
          expect([wells.length, plants.length]).toEqual([fields, refineries]);
          for (const a of wells) expect(plants.some((b) => Math.hypot(a.x - b.x, a.y - b.y) <= 40)).toBe(true);
        }
      }
    }
  });

  it('is placed after everything else, so older seeds keep their other industries', () => {
    const map = generateMap('order', { size: 'medium' });
    const late = ['refinery', 'refinery', 'oil_field', 'oil_field', 'oil_field', 'steel_mill', 'steel_mill', 'iron_mine', 'iron_mine', 'iron_mine', 'car_factory', 'car_factory'];
    expect(map.industries.slice(-late.length).map((i) => i.type)).toEqual(late);
  });

  it('lies in the desert when there is one', () => {
    let near = 0;
    for (let s = 0; s < 10; s++) {
      const map = generateMap(`sand-${s}`, { size: 'medium', preset: 'desert' });
      for (const f of map.industries.filter((i) => i.type === 'oil_field')) {
        let sand = 0;
        for (let y = f.y - 1; y <= f.y + 2; y++) for (let x = f.x - 1; x <= f.x + 2; x++) if (map.terrain[y * map.width + x] === Terrain.Desert) sand++;
        if (sand > 0) near++;
      }
    }
    expect(near).toBeGreaterThanOrEqual(24); // of 30
  });

  it('makes towns that get fuel grow faster', () => {
    const w = new World(generateMap('fuel', { size: 'small' }));
    const before = growthRate(newTownStats());
    recordTownCargo(w, [0], 'fuel', 20, true);
    const s = w.townStats[0]!;
    s.fuelLastMonth = s.fuelThisMonth;
    expect(growthRate(s)).toBeCloseTo(before + 0.0015, 6);
  });

  it('turns up in time in games saved before there was oil', () => {
    let both = 0;
    for (let s = 0; s < 6; s++) {
      const old = JSON.parse(JSON.stringify(saveGame(new World(withoutOil(generateMap(`old-${s}`, { size: 'medium' }))))));
      for (const t of old.world.townStats) {
        delete t.fuelThisMonth;
        delete t.fuelLastMonth;
      }
      const w = loadGame(old);
      expect(w.townStats[0]!.fuelLastMonth).toBe(0);
      while (w.day < 365 * 10) w.step();
      const wells = w.map.industries.filter((i) => i.type === 'oil_field');
      const plants = w.map.industries.filter((i) => i.type === 'refinery');
      if (wells.length === 0 || plants.length === 0) continue;
      both++;
      expect(wells.some((a) => plants.some((b) => Math.hypot(a.x - b.x, a.y - b.y) <= 45))).toBe(true);
    }
    expect(both).toBeGreaterThanOrEqual(4);
  });
});
