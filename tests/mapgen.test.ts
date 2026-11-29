import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { Rng } from '../src/mapgen/rng.ts';
import {
  MAP_DIMENSIONS,
  PRESETS,
  Terrain,
  completeSettings,
  normalizeMix,
  type GameMap,
  type MapSettings,
  type MapSize,
  type PresetId,
  type TerrainMix,
  type TownAmount,
} from '../src/mapgen/types.ts';
import { validateMap } from '../src/mapgen/validate.ts';

const SIZES: MapSize[] = ['small', 'medium', 'large'];

/**
 * Long synchronous loops block the test worker and make Vitest time out while
 * reporting progress, so the long tests hand control back now and then.
 */
const breather = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const settingsFor = (size: MapSize): MapSettings => completeSettings({ size, towns: 'normal' });

/** Measured terrain shares of a map in %. */
function shares(map: GameMap): TerrainMix {
  const n = map.terrain.length;
  const c = { water: 0, mountains: 0, forest: 0, jungle: 0, desert: 0 };
  for (let i = 0; i < n; i++) {
    const t = map.terrain[i];
    if (map.water[i]) c.water++;
    else if (t === Terrain.Rock) c.mountains++;
    else if (t === Terrain.Forest) c.forest++;
    else if (t === Terrain.Jungle) c.jungle++;
    else if (t === Terrain.Desert) c.desert++;
  }
  return {
    water: (c.water / n) * 100,
    mountains: (c.mountains / n) * 100,
    forest: (c.forest / n) * 100,
    jungle: (c.jungle / n) * 100,
    desert: (c.desert / n) * 100,
  };
}

describe('Rng', () => {
  it('is deterministic for the same seed', () => {
    const a = new Rng('hello');
    const b = new Rng('hello');
    for (let i = 0; i < 1000; i++) expect(a.nextUint32()).toBe(b.nextUint32());
  });

  it('differs between seeds', () => {
    expect(new Rng('a').nextUint32()).not.toBe(new Rng('b').nextUint32());
  });

  it('keeps int() within bounds', () => {
    const r = new Rng('bounds');
    for (let i = 0; i < 10_000; i++) {
      const v = r.int(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
    }
  });
});

describe('generateMap', () => {
  it('produces an identical map for the same seed and settings', () => {
    for (const size of SIZES) {
      const a = generateMap('aarhus', settingsFor(size));
      const b = generateMap('aarhus', settingsFor(size));
      expect(a.usedSeed).toBe(b.usedSeed);
      expect(a.heights).toEqual(b.heights);
      expect(a.terrain).toEqual(b.terrain);
      expect(a.water).toEqual(b.water);
      expect(a.occupant).toEqual(b.occupant);
      expect(a.towns).toEqual(b.towns);
      expect(a.industries).toEqual(b.industries);
    }
  });

  it('produces different maps for different seeds', () => {
    const a = generateMap('one', settingsFor('medium'));
    const b = generateMap('two', settingsFor('medium'));
    expect(a.heights).not.toEqual(b.heights);
  });

  it('uses the right dimensions', () => {
    for (const size of SIZES) {
      const m = generateMap('dims', settingsFor(size));
      expect(m.width).toBe(MAP_DIMENSIONS[size]);
      expect(m.heights.length).toBe(m.width * m.height);
    }
  });

  for (const size of SIZES) {
    it(`generates 1000 valid ${size} maps`, async () => {
      for (let s = 0; s < 1000; s++) {
        if (s % 10 === 0) await breather();
        const map = generateMap(`test-${s}`, settingsFor(size));
        const errors = validateMap(map);
        expect(errors, `seed test-${s}`).toEqual([]);
        expect(map.industries.some((i) => i.type === 'coal_mine')).toBe(true);
        expect(map.industries.some((i) => i.type === 'power_station')).toBe(true);
        expect(map.industries.some((i) => i.type === 'farm')).toBe(true);
        expect(map.industries.some((i) => i.type === 'food_factory')).toBe(true);
        expect(map.industries.some((i) => i.type === 'forest')).toBe(true);
        expect(map.industries.some((i) => i.type === 'sawmill')).toBe(true);
      }
    });
  }

  it('generates valid maps for every map type, size and number of towns', async () => {
    const towns: TownAmount[] = ['few', 'normal', 'many'];
    for (const size of SIZES) {
      for (const preset of Object.keys(PRESETS) as Exclude<PresetId, 'custom'>[]) {
        for (const town of towns) {
          await breather();
          const seeds = size === 'large' ? 2 : 6;
          for (let s = 0; s < seeds; s++) {
            const map = generateMap(`combo-${s}`, { size, preset, towns: town });
            expect(validateMap(map), `${size} ${preset} ${town} ${s}`).toEqual([]);
          }
        }
      }
    }
  });

  it('generates valid maps for random terrain mixes', async () => {
    const rng = new Rng('random-mixes');
    for (let s = 0; s < 150; s++) {
      if (s % 10 === 0) await breather();
      const mix = normalizeMix({
        water: rng.int(0, 60),
        mountains: rng.int(0, 70),
        forest: rng.int(0, 60),
        jungle: rng.int(0, 70),
        desert: rng.int(0, 85),
      });
      const size = (['small', 'medium'] as const)[s % 2]!;
      const map = generateMap(`mix-${s}`, { size, mix });
      expect(validateMap(map), JSON.stringify(mix)).toEqual([]);
    }
  });

  it('roughly matches the chosen terrain shares', () => {
    for (const preset of Object.keys(PRESETS) as Exclude<PresetId, 'custom'>[]) {
      const target = PRESETS[preset];
      const got = shares(generateMap('shares', { size: 'medium', preset }));
      // Lakes and rivers add a little water; everything else is close.
      expect(got.water, `${preset} water`).toBeGreaterThanOrEqual(target.water - 3);
      expect(got.water, `${preset} water`).toBeLessThanOrEqual(target.water + 12);
      for (const k of ['mountains', 'forest', 'jungle', 'desert'] as const) {
        expect(Math.abs(got[k] - target[k]), `${preset} ${k}`).toBeLessThanOrEqual(6);
      }
    }
  });

  it('keeps sliders within the limits', () => {
    const m = normalizeMix({ water: 90, mountains: 50, forest: 40, jungle: 0, desert: 0 }, 'water');
    expect(m.water).toBe(60);
    expect(m.water + m.mountains + m.forest + m.jungle + m.desert).toBeLessThanOrEqual(85);
    const d = normalizeMix({ water: 20, mountains: 20, forest: 20, jungle: 20, desert: 80 }, 'desert');
    expect(d.desert).toBe(80);
    expect(d.water + d.mountains + d.forest + d.jungle + d.desert).toBeLessThanOrEqual(85);
  });

  it('generates a large map in under 3 seconds', () => {
    const start = performance.now();
    generateMap('speed', settingsFor('large'));
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
