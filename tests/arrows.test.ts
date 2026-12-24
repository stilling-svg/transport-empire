import { describe, expect, it } from 'vitest';
import { Terrain, WaterKind, type GameMap } from '../src/mapgen/types.ts';
import { isDiagonal } from '../src/sim/diagonal.ts';
import { World } from '../src/sim/world.ts';
import { arrowStep } from '../src/ui/arrowPlan.ts';
import { addTown, col, flatMap, row, setWater } from './helpers.ts';

const W = 24;
const at = (x: number, y: number): number => y * W + x;
function world(prepare: (map: GameMap) => void = () => {}): World {
  const map = flatMap(W, W);
  prepare(map);
  const w = new World(map);
  w.finance.money = 1e6;
  return w;
}
const river = (from: number, to: number) => (map: GameMap): void => {
  for (let x = from; x <= to; x++) for (let y = 0; y < W; y++) setWater(map, x, y, WaterKind.River);
};

describe('build arrows', () => {
  it('build one tile straight on, at the same price as a drag', () => {
    const w = world();
    const s = arrowStep(w, 'road', at(5, 5), 1, 0);
    expect(s).toMatchObject({ ok: true, builds: true, bridge: false, path: [at(5, 5), at(6, 5)], cost: 200 });
    w.buildRoad(s.path);
    expect(arrowStep(w, 'road', at(6, 5), 1, 0).cost).toBe(100);
    // Walking along a road that is already there is free.
    expect(arrowStep(w, 'road', at(6, 5), -1, 0)).toMatchObject({ ok: true, builds: false, cost: 0 });
  });

  it('build clean diagonals, also straight on from a road', () => {
    for (const kind of ['road', 'rail'] as const) {
      for (const start of [row, col]) {
        const w = world();
        const build = (p: number[]): boolean => (kind === 'road' ? w.buildRoad(p) : w.buildRail(p)).ok;
        const map = w.map;
        expect(build(start(map, 5, 2, 5))).toBe(true);
        let tile = at(5, 5);
        for (let k = 0; k < 3; k++) {
          const s = arrowStep(w, kind, tile, 1, 1);
          expect(s.path).toHaveLength(3);
          expect(build(s.path)).toBe(true);
          tile = s.path[2]!;
        }
        expect(tile).toBe(at(8, 8));
        const layer = kind === 'road' ? w.roads : w.rails;
        let slanted = 0;
        for (let i = 0; i < W * W; i++) if (layer[i] !== 0 && isDiagonal(layer, W, i)) slanted++;
        expect(slanted).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('take the other way round a diagonal when the first is blocked', () => {
    const w = world((map) => addTown(map, 7, 4));
    const s = arrowStep(w, 'road', at(5, 5), 1, 1);
    expect(s).toMatchObject({ ok: true, path: [at(5, 5), at(5, 6), at(6, 6)] });
  });

  it('cross water with a whole bridge, and say so', () => {
    const w = world(river(6, 9));
    const s = arrowStep(w, 'road', at(5, 5), 1, 0);
    expect(s).toMatchObject({ ok: true, bridge: true });
    expect(s.path).toEqual(row(w.map, 5, 5, 10));
    w.buildRoad(s.path);
    expect(arrowStep(w, 'road', at(5, 5), 1, 0)).toMatchObject({ ok: true, bridge: false, builds: false });
  });

  it('refuse water that is too wide', () => {
    const s = arrowStep(world(river(6, 17)), 'road', at(5, 5), 1, 0);
    expect(s.ok).toBe(false);
    expect(s.reason).toMatch(/at most 10/);
  });

  it('cross a railway or a road straight over', () => {
    const w = world();
    w.buildRail(col(w.map, 6, 2, 9));
    expect(arrowStep(w, 'road', at(5, 5), 1, 0)).toMatchObject({ ok: true, path: row(w.map, 5, 5, 7) });
    w.buildRoad(row(w.map, 15, 2, 9));
    expect(arrowStep(w, 'rail', at(5, 14), 0, 1)).toMatchObject({ ok: true, path: col(w.map, 5, 14, 16) });
  });

  it('are blocked at the edge of the map and by houses', () => {
    const w = world((map) => addTown(map, 10, 10));
    expect(arrowStep(w, 'road', at(0, 5), -1, 0)).toMatchObject({ ok: false, reason: 'The edge of the map is in the way' });
    expect(arrowStep(w, 'road', at(W - 1, 5), 1, 1).ok).toBe(false);
    const house = [...Array(W * W).keys()].find((i) => w.map.occupant[i] !== 0 && w.roads[i] === 0)!;
    expect(arrowStep(w, 'road', house, 1, 0).startReason).toBe('Houses are in the way');
  });

  it('undo everything built in one press together', () => {
    const w = world((map) => (map.terrain[at(7, 5)] = Terrain.Forest));
    const money = w.finance.money;
    w.buildRoad(row(w.map, 2, 2, 4));
    const after = w.finance.money;
    w.buildRoad([at(5, 5), at(6, 5)]);
    for (let x = 6; x < 9; x++) {
      expect(w.buildRoad([at(x, 5), at(x + 1, 5)]).ok).toBe(true);
      w.joinUndo();
    }
    w.undo();
    expect(w.finance.money).toBe(after);
    expect(w.roads[at(5, 5)]! | w.roads[at(9, 5)]!).toBe(0);
    expect(w.map.terrain[at(7, 5)]).toBe(Terrain.Forest);
    expect(w.roads[at(3, 2)]).not.toBe(0);
    w.undo();
    expect(w.finance.money).toBe(money);
    expect(w.canUndo).toBe(false);
  });
});

it('a build arrow says so when there is only sea ahead', () => {
  const s = arrowStep(world(river(20, 23)), 'road', at(19, 5), 1, 0);
  expect(s).toMatchObject({ ok: false, reason: 'There is no land on the other side' });
});
