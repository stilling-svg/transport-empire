import { describe, expect, it } from 'vitest';
import { WaterKind, type GameMap } from '../src/mapgen/types.ts';
import { groundPieces, tileObject } from '../src/render/tilePictures.ts';
import { MapView } from '../src/render/view.ts';
import { MAX_BRIDGE } from '../src/sim/bridges.ts';
import { findRoadPath } from '../src/sim/pathfinding.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { World } from '../src/sim/world.ts';
import { straightened } from '../src/ui/dragPath.ts';
import { col, flatMap, row, setWater } from './helpers.ts';

const W = 40;
const at = (x: number, y: number): number => y * W + x;

/** Land at height 1 with a sound of `wide` sea tiles from x = 12. */
function sound(wide: number, change: (map: GameMap) => void = () => {}): World {
  const map = flatMap(W, 24);
  for (let y = 0; y < 24; y++) for (let x = 12; x < 12 + wide; x++) setWater(map, x, y, WaterKind.Sea);
  map.towns.push({ id: 0, name: 'Ashby', x: 3, y: 3, population: 400 });
  change(map);
  const w = new World(map);
  w.finance.money = 1e7;
  return w;
}

describe('long bridges', () => {
  it('cross the sea and lakes for 1000 a tile', () => {
    for (const kind of [WaterKind.Sea, WaterKind.Lake]) {
      const w = sound(6, (m) => { for (let x = 12; x < 18; x++) setWater(m, x, 10, kind); });
      const plan = w.planRoad(row(w.map, 10, 11, 18));
      expect(plan).toMatchObject({ ok: true, cost: 6 * 1000 + 2 * 100 });
      expect(w.buildRoad(row(w.map, 10, 11, 18)).ok).toBe(true);
      expect(findRoadPath(w.roads, W, 24, at(11, 10), at(18, 10))?.length).toBe(8);
      expect(w.buildRail(row(w.map, 12, 11, 18)).ok).toBe(true);
    }
  });

  it('have a flat deck level with the higher bank', () => {
    const w = sound(5, (m) => {
      m.heights[at(11, 10)] = 4;
      m.heights[at(17, 10)] = 3;
    });
    expect(w.buildRail(row(w.map, 10, 11, 17)).ok).toBe(true);
    for (let x = 12; x < 17; x++) expect(w.heightOf(at(x, 10))).toBe(4);
    const pieces = groundPieces(w, new MapView(W, 24, 0), 14, 10).map(([name, down]) => [name.split('.')[0], down]);
    expect(pieces.filter(([n]) => n === 'pier').length).toBe(4);
    expect(pieces).toContainEqual(['bridge', -4]);
    expect(tileObject(w, new MapView(W, 24, 0), 14, 10)).toMatchObject({ front: 'u', lift: 4 });
  });

  it('explain why they cannot be built', () => {
    const reason = (w: World, path: number[]): string | undefined => w.planRoad(path).reason;
    expect(reason(sound(MAX_BRIDGE), row(flatMap(W, 24), 10, 11, 12 + MAX_BRIDGE))).toBeUndefined();
    expect(reason(sound(MAX_BRIDGE + 1), row(flatMap(W, 24), 10, 11, 13 + MAX_BRIDGE))).toContain('at most 10');
    const w = sound(5);
    expect(reason(w, row(w.map, 10, 11, 14))).toContain('other side');
    expect(reason(w, row(w.map, 10, 14, 17))).toContain('start on land');
    expect(reason(w, [...row(w.map, 10, 11, 14), ...row(w.map, 11, 14, 17)])).toContain('straight');
    expect(reason(sound(5, (m) => (m.heights[at(11, 10)] = 5)), row(w.map, 10, 11, 17))).toContain('same height');
  });

  it('do not cross or branch', () => {
    const w = sound(5, (m) => { for (let x = 12; x < 17; x++) for (const y of [8, 12]) { m.water[at(x, y)] = 0; m.heights[at(x, y)] = 1; } });
    expect(w.buildRoad(row(w.map, 10, 11, 17)).ok).toBe(true);
    expect(w.planRoad(col(w.map, 14, 8, 12)).reason).toContain('Another bridge');
    expect(w.planRail(col(w.map, 14, 8, 12)).reason).toContain('Another bridge');
    expect(w.planRail(row(w.map, 10, 11, 17)).ok).toBe(false);
    // Driving on over the same bridge is fine and free.
    expect(w.planRoad(row(w.map, 10, 9, 19))).toMatchObject({ ok: true, cost: 400 });
  });

  it('are removed as a whole, and undo brings them back', () => {
    const w = sound(5, (m) => (m.heights[at(11, 10)] = 2));
    w.buildRoad(row(w.map, 10, 11, 17));
    expect(w.demolish([at(14, 10)]).ok).toBe(true);
    for (let x = 12; x < 17; x++) {
      expect(w.roads[at(x, 10)]).toBe(0);
      expect(w.heightOf(at(x, 10))).toBe(0);
    }
    w.undo();
    expect(w.heightOf(at(14, 10))).toBe(2);
    expect(findRoadPath(w.roads, W, 24, at(11, 10), at(17, 10))).not.toBeNull();
  });

  it('carry traffic and stay while something is on them, also after loading', () => {
    const w = sound(8);
    w.buildRoad(row(w.map, 10, 4, 30));
    w.placeStop(at(5, 10));
    w.placeStop(at(29, 10));
    w.placeDepot(at(8, 11));
    const v = w.buyVehicle(0, 'bus')!;
    w.setRoute(v.id, [...w.stops.keys()]);
    while (v.tile !== at(15, 10)) w.step();
    const far = w.demolish([at(18, 10)]);
    expect(far).toMatchObject({ ok: false, reason: 'A vehicle is on the bridge' });
    const b = loadGame(JSON.parse(JSON.stringify(saveGame(w))));
    for (let t = 0; t < 2000; t++) {
      w.step();
      b.step();
    }
    expect(v.arrivals).toBeGreaterThan(1);
    expect(b.vehicles).toEqual(w.vehicles);
    expect(b.level).toEqual(w.level);
  });

  it('from older saves keep lying at the water', () => {
    const w = sound(1);
    w.buildRoad(row(w.map, 10, 11, 13));
    w.level.set(w.map.heights);
    delete (w as unknown as Record<string, unknown>).level;
    const b = loadGame({ ...saveGame(w), version: 4 });
    expect(b.heightOf(at(12, 10))).toBe(0);
    expect(b.planRoad(row(b.map, 10, 9, 15)).ok).toBe(true);
  });
});

describe('dragging over water', () => {
  it('gives a straight line when the finger strays a little', () => {
    const raw = [...row(flatMap(W, 24), 10, 5, 10), ...row(flatMap(W, 24), 11, 10, 16)];
    const lines = straightened(raw, W);
    expect(lines).toContainEqual(row(flatMap(W, 24), 10, 5, 16));
    expect(lines[0]).toEqual([...row(flatMap(W, 24), 10, 5, 16), at(16, 11)]);
  });
});

describe('train halls', () => {
  /** Platforms of four tiles from x = 5 on these rows. */
  function platforms(...rows: number[]): World {
    const w = sound(1);
    for (const y of rows) {
      expect(w.buildRail(row(w.map, y, 3, 10)).ok).toBe(true);
      expect(w.placeStation(row(w.map, y, 5, 8)).ok).toBe(true);
    }
    return w;
  }

  it('cover platforms side by side, from every side', () => {
    const w = platforms(14, 15);
    for (const r of [0, 1, 2, 3] as const) {
      const view = new MapView(W, 24, r);
      let ends = 0;
      let houses = 0;
      for (const y of [14, 15]) {
        for (let x = 5; x <= 8; x++) {
          const { u, v } = view.toView(x, y);
          const o = tileObject(w, view, u, v)!;
          expect(o.over?.length).toBe(2);
          if (o.over![0]!.includes('.end.')) ends++;
          if (o.name.includes('house')) houses++;
        }
      }
      expect([ends, houses]).toEqual([2, 1]);
    }
  });

  it('leave single platforms in the open', () => {
    const view = new MapView(W, 24, 0);
    const w = platforms(14, 17);
    expect(tileObject(w, view, 6, 14)!.over).toBeUndefined();
    // The roof goes again with the second platform.
    const two = platforms(14, 15);
    two.dirty.clear();
    two.demolish(row(two.map, 15, 5, 8));
    expect(two.dirty.has(at(6, 14))).toBe(true);
    expect(tileObject(two, view, 6, 14)!.over).toBeUndefined();
  });
});
