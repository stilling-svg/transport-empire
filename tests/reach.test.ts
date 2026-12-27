import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { Occupant } from '../src/mapgen/types.ts';
import { borderLines } from '../src/render/reachLayer.ts';
import { TILE_H, TILE_W } from '../src/render/iso.ts';
import { MapView } from '../src/render/view.ts';
import type { StopKind } from '../src/sim/cargo.ts';
import { reachArea, reached } from '../src/sim/reach.ts';
import { stopCatchment } from '../src/sim/stations.ts';
import { World } from '../src/sim/world.ts';
import { flatMap } from './helpers.ts';

const W = 40;
const at = (x: number, y: number): number => y * W + x;

describe('what a stop reaches', () => {
  it('is 3 tiles around road stops and 4 around platforms, and stops at the edge of the map', () => {
    const map = flatMap(W, W);
    expect(reachArea(map, [at(20, 20)], ['bus']).size).toBe(7 * 7);
    expect(reachArea(map, [at(20, 20)], ['truck']).size).toBe(7 * 7);
    expect(reachArea(map, [at(20, 20), at(21, 20)], ['rail', 'rail']).size).toBe(10 * 9);
    expect(reachArea(map, [at(0, 0)], ['bus']).size).toBe(4 * 4);
  });

  it('shows exactly the towns and industries the station serves', () => {
    for (const seed of ['reach-1', 'reach-2', 'reach-3']) {
      const world = new World(generateMap(seed, { size: 'small' }));
      let found = 0;
      for (let i = 0; i < world.size; i += 7) {
        for (const kind of ['truck', 'rail'] as StopKind[]) {
          const seen = reached(world, reachArea(world.map, [i], [kind]), [kind]);
          expect({ towns: seen.towns, industries: seen.industries }).toEqual(stopCatchment(world.map, { tiles: [i], kinds: [kind] }));
          found += seen.industries.length + seen.towns.length;
        }
      }
      expect(found).toBeGreaterThan(20);
    }
  });

  it('lights up only houses for a bus stop, and never a closed industry', () => {
    const world = new World(generateMap('reach-1', { size: 'small' }));
    const ind = world.map.industries[0]!;
    const next = [ind.y * world.map.width + ind.x];
    const truck = reachArea(world.map, next, ['truck']);
    expect(reached(world, truck, ['truck']).industries).toContain(ind.id);
    const bus = reached(world, truck, ['bus']);
    expect(bus.industries).toEqual([]);
    expect(bus.tiles.every((i) => world.map.occupant[i] === Occupant.Town)).toBe(true);
    world.industryStats[ind.id]!.closed = true;
    expect(reached(world, truck, ['truck']).industries).not.toContain(ind.id);
  });
});

describe('the yellow border', () => {
  const map = flatMap(W, W);

  it('is one closed line around the whole area from all four sides', () => {
    const area = reachArea(map, [at(20, 20), at(21, 20)], ['truck', 'truck']);
    for (const r of [0, 1, 2, 3] as const) {
      const lines = borderLines(area, new MapView(W, W, r), () => 1);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toHaveLength(2 * 2 * (8 + 7));
    }
  });

  it('follows the ground: every piece runs along a tile or straight up', () => {
    const area = reachArea(map, [at(20, 20)], ['rail']);
    const [line] = borderLines(area, new MapView(W, W), (i) => (i % W > 20 ? 4 : 1));
    for (let k = 0; k < line!.length; k += 2) {
      const dx = Math.abs(line![(k + 2) % line!.length]! - line![k]!);
      const dy = Math.abs(line![(k + 3) % line!.length]! - line![k + 1]!);
      expect((dx === TILE_W / 2 && dy === TILE_H / 2) || (dx === 0 && dy > 0)).toBe(true);
    }
  });

  it('draws areas apart as separate lines', () => {
    const area = new Set([...reachArea(map, [at(5, 5)], ['bus']), ...reachArea(map, [at(30, 30)], ['bus'])]);
    expect(borderLines(area, new MapView(W, W), () => 1)).toHaveLength(2);
  });
});
