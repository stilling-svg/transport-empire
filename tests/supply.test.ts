import { describe, expect, it } from 'vitest';
import industries from '../src/data/industries.json' with { type: 'json' };
import { generateMap } from '../src/mapgen/generator.ts';
import { farFromSupply } from '../src/mapgen/supply.ts';
import type { GameMap } from '../src/mapgen/types.ts';
import { World } from '../src/sim/world.ts';

const info = industries as unknown as Record<string, { produces: string[]; accepts: string[] }>;
/** Free tiles between the closest source and buyer of raw goods, not counting closed industries. */
function closest(map: GameMap, closed: (id: number) => boolean = () => false): number {
  let min = Infinity;
  for (const a of map.industries) {
    if (info[a.type]!.accepts.length > 0 || closed(a.id)) continue;
    for (const b of map.industries) {
      if (closed(b.id) || !info[a.type]!.produces.some((c) => info[b.type]!.accepts.includes(c))) continue;
      min = Math.min(min, Math.hypot(a.x - b.x, a.y - b.y) - 2);
    }
  }
  return min;
}

describe('sources and the industries they supply', () => {
  it('keep 10 tiles apart on every kind of map', () => {
    for (const [size, n] of [['small', 40], ['medium', 25], ['large', 3]] as const) {
      for (const preset of ['temperate', 'desert', 'jungle', 'mountains', 'islands'] as const) {
        for (let s = 0; s < n; s++) expect(closest(generateMap(`far-${s}`, { size, preset }))).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('keep apart when new ones open during the game', () => {
    for (let s = 0; s < 4; s++) {
      const w = new World(generateMap(`later-${s}`, { size: 'medium' }));
      const start = w.map.industries.length;
      while (w.day < 365 * 12) w.step();
      expect(w.map.industries.length).toBeGreaterThan(start);
      expect(closest(w.map, (id) => w.industryStats[id]!.closed)).toBeGreaterThanOrEqual(10);
    }
  });

  it('may lie next to industries they do not supply, and factories next to each other', () => {
    const mine = [{ type: 'coal_mine' as const, x: 10, y: 10 }];
    expect(farFromSupply('power_station', 14, 10, mine)).toBe(false);
    expect(farFromSupply('steel_mill', 14, 10, mine)).toBe(false);
    expect(farFromSupply('power_station', 22, 10, mine)).toBe(true);
    expect(farFromSupply('iron_mine', 14, 10, mine)).toBe(true);
    expect(farFromSupply('car_factory', 14, 10, [{ type: 'steel_mill', x: 10, y: 10 }])).toBe(true);
  });
});
