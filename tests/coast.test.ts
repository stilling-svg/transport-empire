import { describe, expect, it } from 'vitest';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { CLUMPS, SHORES, WATER_FRAMES, BOATS, REEDS, PROMENADES } from '../src/art/kinds.ts';
import { generateMap } from '../src/mapgen/generator.ts';
import { PRESETS, Terrain, WaterKind } from '../src/mapgen/types.ts';
import { harboursOf, quayLength, refreshHarbours, shoreOf } from '../src/render/coast.ts';
import { TownLife } from '../src/render/townLife.ts';
import { World } from '../src/sim/world.ts';

const worldOf = (seed: string, preset: keyof typeof PRESETS = 'temperate'): World => new World(generateMap(seed, { size: 'medium', preset }));

describe('shores', () => {
  it('has every picture', () => {
    const frames = new Set(Object.keys(atlas.frames));
    const want: string[] = ['jetty', 'warehouse', 'crane'].flatMap((n) => [0, 1, 2, 3].map((r) => `${n}.${r}`));
    for (const [e, c] of SHORES) {
      for (const k of ['beach', 'rim', 'bank', 'kerb', 'shallow']) want.push(`${k}.${e}.${c}`);
      if (!(e & 6) && !(c & 2)) want.push(`slope.0.${e}.${c}`, `slope.1.${e}.${c}`);
    }
    for (let k = 0; k < WATER_FRAMES; k++) for (let p = 0; p < 8; p++) want.push(`foam.${k}.${p}.0`, `foam.${k}.${p}.1`);
    for (let r = 0; r < 4; r++) {
      for (let k = 0; k < BOATS; k++) want.push(`boat.${k}.${r}`);
      for (let k = 0; k < REEDS; k++) want.push(`reeds.${k}.${r}`);
    }
    for (let e = 0; e < 16; e++) for (let k = 0; k < PROMENADES; k++) if (e || k !== 1) want.push(`quay.${e}.${k}`);
    for (const k of ['sea_rocks', 'beach_thing'] as const) for (let i = 0; i < CLUMPS[k]; i++) want.push(`${k}.${i}`);
    expect(want.filter((n) => !frames.has(n))).toEqual([]);
  });

  it('are finished everywhere, with both beaches and cliffs on every map type', () => {
    for (const preset of Object.keys(PRESETS) as Array<keyof typeof PRESETS>) {
      const w = worldOf('shore', preset);
      const { width, water, terrain } = w.map;
      const count: Record<string, number> = {};
      for (let i = 0; i < water.length; i++) {
        const kind = shoreOf(w, i);
        const x = i % width;
        const besideWater = [x > 0 && i - 1, x < width - 1 && i + 1, i - width, i + width].some((j) => j !== false && (water[j] ?? 0) !== WaterKind.None);
        if (water[i] === WaterKind.None && besideWater) expect(kind).not.toBe('');
        if (water[i] !== WaterKind.None) expect(kind).toBe('');
        if (kind === 'beach') expect(terrain[i]).not.toBe(Terrain.Rock);
        count[kind] = (count[kind] ?? 0) + 1;
      }
      expect(count.beach).toBeGreaterThan(30);
      expect(count.cliff).toBeGreaterThan(30);
    }
  });
});

describe('harbour fronts', () => {
  it('lie at the water by most towns, on free land, and change nothing in the game', () => {
    let towns = 0;
    let withHarbour = 0;
    for (let s = 0; s < 10; s++) {
      const w = worldOf(`harbour-${s}`);
      const before = JSON.stringify([w.finance.money, [...w.map.terrain], [...w.map.occupant], [...w.roads]]);
      const { quays, jetties } = harboursOf(w);
      for (const [i, q] of quays) {
        expect(w.map.water[i]).toBe(WaterKind.None);
        expect(shoreOf(w, i)).toBe('quay');
        if (q.prop !== 'none') expect(w.roads[i]! + w.rails[i]! + w.map.occupant[i]!).toBe(0);
      }
      for (const [water, land] of jetties) {
        expect(w.map.water[water]).not.toBe(WaterKind.None);
        expect(quays.has(land)).toBe(true);
      }
      towns += w.map.towns.length;
      withHarbour += new Set([...quays.values()].map((q) => q.town)).size;
      expect(JSON.stringify([w.finance.money, [...w.map.terrain], [...w.map.occupant], [...w.roads]])).toBe(before);
    }
    expect(withHarbour / towns).toBeGreaterThan(0.5);
  });

  it('give way when the player builds there, at the usual price', () => {
    const w = worldOf('harbour-1');
    w.finance.money = 1e6;
    const { width } = w.map;
    const { quays } = harboursOf(w);
    const pair = [...quays].filter(([, q]) => q.prop !== 'none').map(([i]) => [i, i + 1]).find(([a, b]) => quays.has(b!) && quays.get(b!)!.prop !== 'none' && (a! + 1) % width !== 0)!;
    const plan = w.planRoad(pair);
    expect(plan.ok).toBe(true);
    w.buildRoad(pair);
    const changed = refreshHarbours(w);
    for (const i of pair) {
      expect(changed).toContain(i);
      expect(harboursOf(w).quays.has(i)).toBe(false);
    }
  });

  it('grow with the town', () => {
    expect(quayLength(2000)).toBeGreaterThan(quayLength(700));
    const w = worldOf('harbour-2');
    const size = (): number => [...harboursOf(w).quays.values()].filter((q) => q.prop !== 'none').length;
    for (const t of w.map.towns) t.population = 300;
    refreshHarbours(w);
    const small = size();
    for (const t of w.map.towns) t.population = 2500;
    refreshHarbours(w);
    expect(size()).toBeGreaterThan(small);
    expect([...harboursOf(w).quays.values()].some((q) => q.prop === 'crane')).toBe(true);
  });

  it('have people strolling on them, never in the water', () => {
    const w = worldOf('harbour-1');
    const id = [...harboursOf(w).quays.values()].find((q) => q.prop === 'promenade')!.town;
    const life = new TownLife(w, id);
    for (let t = 0; t < 400; t++) {
      life.update(0.05, []);
      for (const p of life.walkers.filter((a) => a.quay)) {
        expect(w.map.water[Math.floor(p.place.y) * w.map.width + Math.floor(p.place.x)]).toBe(WaterKind.None);
      }
    }
    expect(life.walkers.some((a) => a.quay)).toBe(true);
  });
});
