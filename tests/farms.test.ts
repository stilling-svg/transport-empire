import { describe, expect, it } from 'vitest';
import cfg from '../src/data/mapgen.json' with { type: 'json' };
import { generateMap } from '../src/mapgen/generator.ts';
import { PRESETS, Terrain, type GameMap, type Industry } from '../src/mapgen/types.ts';
import { workingIndustries } from '../src/sim/economy.ts';
import { addIndustry } from '../src/sim/events.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { World } from '../src/sim/world.ts';
import { buildCoalLine } from './bot.ts';
import { flatMap } from './helpers.ts';

/** Forest and jungle tiles in the fields of a farm or right next to them. */
function treesNear(map: GameMap, farm: Industry): number {
  const r = cfg.farmlandRadius + 1;
  let n = 0;
  for (let y = farm.y - r; y <= farm.y + 1 + r; y++) {
    for (let x = farm.x - r; x <= farm.x + 1 + r; x++) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const t = map.terrain[y * map.width + x];
      if (t === Terrain.Forest || t === Terrain.Jungle) n++;
    }
  }
  return n;
}
const farms = (map: GameMap): Industry[] => map.industries.filter((i) => i.type === 'farm');

describe('farms', () => {
  it('have no forest or jungle around them on any map type', () => {
    for (const preset of Object.keys(PRESETS) as Array<keyof typeof PRESETS>) {
      for (let s = 0; s < 15; s++) {
        const map = generateMap(`farms-${s}`, { size: 'small', preset });
        expect(farms(map).length).toBeGreaterThan(0);
        for (const f of farms(map)) expect(treesNear(map, f)).toBe(0);
      }
    }
  });

  it('clear their surroundings when they open later, but not what the player built', () => {
    const map = flatMap(30, 30);
    map.terrain.fill(Terrain.Forest);
    const w = new World(map);
    const road = [12, 13, 14, 15].map((x) => 13 * 30 + x);
    w.buildRoad(road);
    const before = road.map((i) => map.terrain[i]);
    addIndustry(w, 'farm', 15 * 30 + 15);
    expect(treesNear(map, map.industries[0]!)).toBe(0);
    expect(road.map((i) => map.terrain[i])).toEqual(before);
    expect(map.terrain[2 * 30 + 2]).toBe(Terrain.Forest);
  });

  it('are cleared in games saved before the rule', () => {
    const w = new World(generateMap('farms-1', { size: 'small' }));
    const farm = farms(w.map)[0]!;
    w.map.terrain[(farm.y - 2) * w.map.width + farm.x] = Terrain.Forest;
    expect(treesNear(loadGame({ ...saveGame(w), version: 1 }).map, farm)).toBe(0);
  });
});

describe('working industries', () => {
  it('are only those linked by a route in use', () => {
    const w = new World(generateMap('bot-1', { size: 'medium' }));
    expect(workingIndustries(w).size).toBe(0);
    expect(buildCoalLine(w, 1)).not.toBeNull();
    for (let t = 0; t < 200; t++) w.step();
    const types = [...workingIndustries(w)].map((id) => w.map.industries[id]!.type).sort();
    expect(types).toContain('coal_mine');
    expect(types).toContain('power_station');
    expect(types.every((t) => t === 'coal_mine' || t === 'power_station')).toBe(true);
    // One stop alone is no route.
    w.vehicles[0]!.orders.length = 1;
    expect(workingIndustries(w).size).toBe(0);
  });
});
