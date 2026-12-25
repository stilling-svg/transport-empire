import { describe, expect, it } from 'vitest';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { MASTS, SHOVEL_FRAMES } from '../src/art/kinds.ts';
import { generateMap } from '../src/mapgen/generator.ts';
import { DEFAULT_SETTINGS, Occupant, WaterKind } from '../src/mapgen/types.ts';
import { pitsOf, refreshPits } from '../src/render/pits.ts';
import { hasMast, mastFacing, wireLines, wiresFrom } from '../src/render/powerLines.ts';
import { tileObject } from '../src/render/tilePictures.ts';
import { MapView } from '../src/render/view.ts';
import { World } from '../src/sim/world.ts';
import { tidyPaths } from '../src/ui/dragPath.ts';
import { addIndustry, addTown, flatMap, row } from './helpers.ts';

const frames = atlas.frames as Record<string, unknown>;

describe('coal pits', () => {
  it('lie next to nearly every mine, on free and level ground', () => {
    let mines = 0;
    let pits = 0;
    for (let s = 0; s < 15; s++) {
      const map = generateMap(`pit${s}`, { ...DEFAULT_SETTINGS, size: 'small' });
      const w = new World(map);
      const found = pitsOf(w);
      mines += map.industries.filter((i) => i.type === 'coal_mine').length;
      pits += found.size / 4;
      for (const [i, p] of found) {
        expect([map.occupant[i], map.water[i], w.roads[i]]).toEqual([Occupant.None, WaterKind.None, 0]);
        expect(map.heights[i]).toBe(map.heights[p.y * map.width + p.x]);
        const mine = map.industries[p.industry]!;
        expect(Math.max(Math.abs(mine.x - p.x), Math.abs(mine.y - p.y))).toBeLessThanOrEqual(3);
      }
    }
    expect(pits).toBeGreaterThan(mines * 0.85);
  });

  it('give way to what the player builds, at the usual price', () => {
    const map = flatMap(16, 16);
    addIndustry(map, 'coal_mine', 7, 7);
    const w = new World(map);
    const pit = [...pitsOf(w).values()][0]!;
    const line = row(map, pit.y, pit.x, pit.x + 1);
    expect(w.planRoad(line).cost).toBe(200);
    expect(w.buildRoad(line).ok).toBe(true);
    const changed = refreshPits(w);
    expect(changed).toContain(line[0]);
    for (const i of pitsOf(w).keys()) expect(w.roads[i]).toBe(0);
    w.industryStats[0]!.closed = true;
    refreshPits(w);
    expect(pitsOf(w).size).toBe(0);
  });

  it('have pictures from all sides', () => {
    for (let r = 0; r < 4; r++) {
      expect(frames[`open_pit.${r}`]).toBeDefined();
      for (let k = 0; k < SHOVEL_FRAMES; k++) expect(frames[`shovel.${r}.${k}`]).toBeDefined();
    }
  });
});

describe('masts and wires', () => {
  const W = 20;
  const setup = (): World => {
    const map = flatMap(W, W);
    addIndustry(map, 'power_station', 1, 5);
    addTown(map, 16, 5);
    const w = new World(map);
    w.finance.money = 1e6;
    return w;
  };

  it('stand on every second tile, never on roads, and reach the houses', () => {
    const w = setup();
    w.buildRoad([2, 3, 4, 5, 6, 7, 8].map((y) => y * W + 9));
    const line = row(w.map, 5, 3, 14);
    expect(w.buildPower(line).ok).toBe(true);
    const masts = line.filter((i) => hasMast(w, i));
    expect(masts.map((i) => i % W)).toEqual([3, 5, 7, 11, 13]);
    // Every mast is joined to its neighbours, and the ends to the buildings.
    expect(wiresFrom(w, line[4]!).map((i) => i % W).sort((a, b) => a - b)).toEqual([5, 11]);
    expect(wiresFrom(w, line[0]!)).toContain(5 * W + 2);
    // The line ends on a street, so the last wire goes to a house beside it.
    const last = wiresFrom(w, masts.at(-1)!).find((i) => i % W > 13)!;
    expect([w.map.occupant[last], w.roads[last]]).toEqual([Occupant.Town, 0]);
    for (const r of [0, 1, 2, 3] as const) {
      const lines = wireLines(w, new MapView(W, W, r));
      expect(lines).toHaveLength((masts.length - 1 + 2) * 2);
      expect(lines.flat().every(Number.isFinite)).toBe(true);
    }
  });

  it('run straight along a slanted drag, with pictures for every direction', () => {
    const w = setup();
    const path = tidyPaths([...Array(8).keys()].flatMap((k) => [(8 + k) * W + 3 + k, (8 + k) * W + 4 + k]), W)[0]!;
    expect(w.buildPower(path).ok).toBe(true);
    const inner = path.filter((i) => hasMast(w, i)).slice(1, -1);
    const facing = new Set(inner.map((i) => mastFacing(w, new MapView(W, W), i)));
    expect([...facing]).toEqual([1]);
    for (let k = 0; k < MASTS; k++) expect(frames[`mast.${k}`]).toBeDefined();
  });

  it('light up the houses and streets of a town with power', () => {
    const map = generateMap('lamps', { ...DEFAULT_SETTINGS, size: 'small' });
    const w = new World(map);
    const names = (): Set<string> => {
      const out = new Set<string>();
      const view = new MapView(map.width, map.height);
      for (let v = 0; v < map.height; v++) for (let u = 0; u < map.width; u++) {
        const o = tileObject(w, view, u, v);
        if (o) out.add(o.name);
      }
      return out;
    };
    const lit = (s: Set<string>): string[] => [...s].filter((n) => n.includes('.lit.') || n.startsWith('street_lamp'));
    expect(lit(names())).toEqual([]);
    for (const s of w.townStats) s.powered = true;
    const now = lit(names());
    expect(now.some((n) => n.startsWith('street_lamp'))).toBe(true);
    expect(now.some((n) => n.startsWith('cottage'))).toBe(true);
    for (const n of now) {
      expect(frames[n], n).toBeDefined();
      expect(frames[`${n.replace('.lit', '')}.s`], n).toBeDefined();
    }
  });
});

describe('transformer stations', () => {
  it('are drawn from all sides, with a mast that every wire goes to', () => {
    const map = flatMap(20, 20);
    addIndustry(map, 'power_station', 1, 5);
    addTown(map, 16, 5);
    const w = new World(map);
    const line = row(w.map, 5, 3, 13);
    w.buildPower(line);
    const at = 5 * 20 + 8; // not one of the tiles that has a mast anyway
    expect(hasMast(w, at)).toBe(false);
    expect(w.placeTransformer(at).ok).toBe(true);
    expect(hasMast(w, at)).toBe(true);
    expect(wiresFrom(w, at).map((i) => i % 20).sort((a, b) => a - b)).toEqual([7, 9]);
    for (const r of [0, 1, 2, 3] as const) {
      const view = new MapView(20, 20, r);
      const { u, v } = view.toView(8, 5);
      const o = tileObject(w, view, u, v)!;
      expect(o.name).toBe('transformer');
      for (const n of [o.name, `${o.name}.s`, ...o.over!]) expect(frames[n], n).toBeDefined();
    }
  });
});
