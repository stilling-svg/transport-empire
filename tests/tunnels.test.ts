import { describe, expect, it } from 'vitest';
import { Occupant, WaterKind, type GameMap } from '../src/mapgen/types.ts';
import { generateMap } from '../src/mapgen/generator.ts';
import { visiblePart } from '../src/render/tunnelView.ts';
import { carPlace } from '../src/render/vehiclePath.ts';
import { MapView, type Rotation } from '../src/render/view.ts';
import { findRoadPath } from '../src/sim/pathfinding.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { MAX_TUNNEL } from '../src/sim/tunnels.ts';
import { World } from '../src/sim/world.ts';
import { col, flatMap, row, setWater } from './helpers.ts';

const W = 40;
const at = (x: number, y: number): number => y * W + x;

/** Flat land at height 1 with a steep ridge from x = 15 to 20. */
function ridge(change: (map: GameMap) => void = () => {}): World {
  const map = flatMap(W, 24);
  for (let y = 0; y < 24; y++) for (let x = 15; x <= 20; x++) map.heights[at(x, y)] = 5;
  map.towns.push({ id: 0, name: 'Ashby', x: 3, y: 3, population: 400 }, { id: 1, name: 'Brook', x: 36, y: 20, population: 400 });
  for (const [x, y, id] of [[6, 8, 0], [7, 8, 0], [30, 8, 1], [31, 8, 1]] as const) {
    map.occupant[at(x, y)] = Occupant.Town;
    map.occupantId[at(x, y)] = id;
  }
  change(map);
  const w = new World(map);
  w.finance.money = 1e7;
  return w;
}

/** The ridge with a road or railway through it on y = 10 and stops at both ends. */
function line(kind: 'road' | 'rail'): World {
  const w = ridge();
  expect(w.buildTunnel(kind, at(14, 10), at(18, 10)).ok).toBe(true);
  for (const p of [row(w.map, 10, 4, 14), row(w.map, 10, 21, 33)]) expect((kind === 'road' ? w.buildRoad(p) : w.buildRail(p)).ok).toBe(true);
  if (kind === 'road') {
    w.placeStop(at(6, 10));
    w.placeStop(at(31, 10));
    w.placeDepot(at(9, 11));
  } else {
    w.placeStation(row(w.map, 10, 5, 7));
    w.placeStation(row(w.map, 10, 30, 32));
    w.placeDepot(at(9, 11), 'rail');
  }
  expect(w.stops.size).toBe(2);
  expect(w.depots.size).toBe(1);
  return w;
}

describe('building tunnels', () => {
  it('goes from the foot of a hill to the other side for 2000 a tile', () => {
    const w = ridge();
    const plan = w.planTunnel('road', at(14, 10), at(16, 11));
    expect(plan.tiles).toEqual(row(w.map, 10, 14, 21));
    expect(plan.cost).toBe(8 * 2000);
    const money = w.money;
    expect(w.buildTunnel('road', at(14, 10), at(16, 11))).toMatchObject({ ok: true, cost: 16000 });
    expect(w.money).toBe(money - 16000);
    expect(findRoadPath(w.roads, W, 24, at(14, 10), at(21, 10))?.length).toBe(8);
    expect(w.tunnelAt(at(21, 10))).toEqual(row(w.map, 10, 21, 14));
    // Nothing is built on the ridge itself.
    for (let x = 15; x <= 20; x++) expect(w.roads[at(x, 10)]).toBe(0);
  });

  it('explains why it cannot be built', () => {
    const reason = (change: (m: GameMap) => void, from = 14, before?: (w: World) => void): string | undefined => {
      const w = ridge(change);
      before?.(w);
      return w.planTunnel('road', at(from, 10), at(from + 3, 10)).reason;
    };
    expect(reason(() => {})).toBeUndefined();
    expect(reason(() => {}, 12)).toContain('foot of a hill');
    expect(reason((m) => (m.heights[at(21, 10)] = 0))).toContain('lower');
    expect(reason((m) => setWater(m, 17, 10, WaterKind.Lake))).toContain('water');
    expect(reason((m) => setWater(m, 21, 10, WaterKind.River))).toContain('water');
    expect(reason((m) => (m.occupant[at(21, 10)] = Occupant.Town))).toContain('Houses');
    expect(reason((m) => { for (let x = 15; x < 15 + MAX_TUNNEL; x++) m.heights[at(x, 10)] = 5; })).toContain('at most');
    expect(reason(() => {}, 14, (w) => w.buildRail(col(w.map, 21, 8, 12)))).toContain('Track');
    expect(reason(() => {}, 14, (w) => w.buildRoad(col(w.map, 14, 8, 12)))).toContain('straight into');
    // Another tunnel along the ridge, crossing below.
    expect(reason((m) => { for (let x = 15; x <= 20; x++) { m.heights[at(x, 7)] = 3; m.heights[at(x, 14)] = 3; } }, 14, (w) => {
      expect(w.buildTunnel('rail', at(17, 7), at(17, 10)).ok).toBe(true);
    })).toContain('Another tunnel');
  });

  it('leaves what stands on the hill alone', () => {
    const w = ridge((m) => {
      m.occupant[at(17, 10)] = Occupant.Town;
      m.occupantId[at(17, 10)] = 0;
    });
    w.buildRoad(col(w.map, 18, 8, 12));
    const before = w.roads[at(18, 10)];
    expect(w.buildTunnel('road', at(14, 10), at(18, 10)).ok).toBe(true);
    expect(w.map.occupant[at(17, 10)]).toBe(Occupant.Town);
    expect(w.roads[at(18, 10)]).toBe(before);
    // The road on the hill and the one below do not meet.
    expect(findRoadPath(w.roads, W, 24, at(18, 10), at(14, 10))).toBeNull();
    expect(w.buildRail(col(w.map, 19, 8, 12)).ok).toBe(true);
  });

  it('only lets a road straight out of the entrance', () => {
    const w = ridge();
    w.buildTunnel('road', at(14, 10), at(18, 10));
    expect(w.planRoad(row(w.map, 10, 10, 14)).ok).toBe(true);
    expect(w.planRoad(col(w.map, 14, 10, 13)).ok).toBe(false);
    expect(w.planRoad(col(w.map, 14, 8, 12)).ok).toBe(false);
    expect(w.planRail(col(w.map, 14, 8, 12)).ok).toBe(false);
    w.buildRoad(row(w.map, 10, 10, 14));
    expect(w.placeStop(at(14, 10)).ok).toBe(false);
    expect(w.placeDepot(at(14, 11)).ok).toBe(false);
  });

  it('is removed as a whole, and undo brings it back', () => {
    const w = ridge();
    w.buildTunnel('road', at(14, 10), at(18, 10));
    w.buildRoad(row(w.map, 10, 10, 14));
    expect(w.demolish([at(21, 10)]).ok).toBe(true);
    expect(w.portal.every((b) => b === 0)).toBe(true);
    expect(w.roads.slice(w.size).every((b) => b === 0)).toBe(true);
    expect(w.roads[at(14, 10)]).toBe(8); // the road up to it stays
    expect(w.roads[at(21, 10)]).toBe(0);
    w.undo();
    expect(findRoadPath(w.roads, W, 24, at(10, 10), at(21, 10))).not.toBeNull();
    w.undo();
    w.undo();
    expect(w.portal.every((b) => b === 0)).toBe(true);
    expect(w.money).toBe(1e7);
  });

  it('can be built in many places on real maps', () => {
    let found = 0;
    for (const seed of ['t-1', 't-2', 't-3']) {
      const w = new World(generateMap(seed, { size: 'small', preset: 'mountains' }));
      const { width } = w.map;
      for (let i = 0; i < w.size - width; i++) if (i % width < width - 1 && (w.planTunnel('road', i, i + 1).ok || w.planTunnel('rail', i, i + width).ok)) found++;
    }
    expect(found).toBeGreaterThan(100);
  });
});

describe('driving through tunnels', () => {
  it('takes buses to the other side', () => {
    const w = line('road');
    const v = w.buyVehicle(0, 'bus')!;
    expect(w.setRoute(v.id, [...w.stops.keys()]).ok).toBe(true);
    let under = 0;
    let refused = 0;
    for (let t = 0; t < 6000; t++) {
      w.step();
      if (v.tile < w.size) continue;
      under++;
      if (refused === 0 && !w.demolish([at(14, 10)]).ok) refused++;
    }
    expect(under).toBeGreaterThan(50);
    expect(refused).toBe(1);
    expect(v.arrivals).toBeGreaterThan(3);
    expect(w.delivered.passengers).toBeGreaterThan(0);
  });

  it('takes trains to the other side, one at a time', () => {
    const w = line('rail');
    const trains = [w.buyTrain(0, 'passengers', 4)!, w.buyTrain(0, 'passengers', 4)!];
    for (const v of trains) expect(w.setRoute(v.id, [...w.stops.keys()]).ok).toBe(true);
    const inside = (v: (typeof trains)[number]): boolean => [v.tile, ...v.trail].some((t) => t >= w.size);
    let under = 0;
    for (let t = 0; t < 9000; t++) {
      w.step();
      const n = trains.filter(inside).length;
      expect(n).toBeLessThanOrEqual(1);
      under += n;
    }
    expect(under).toBeGreaterThan(50);
    expect(w.delivered.passengers).toBeGreaterThan(0);
  });

  it('goes on after saving and loading, also from saves without tunnels', () => {
    const w = line('road');
    const v = w.buyVehicle(0, 'bus')!;
    w.setRoute(v.id, [...w.stops.keys()]);
    while (v.tile < w.size) w.step();
    const b = loadGame(JSON.parse(JSON.stringify(saveGame(w))));
    for (let t = 0; t < 900; t++) {
      w.step();
      b.step();
    }
    expect(b.vehicles).toEqual(w.vehicles);

    const old = ridge();
    old.buildRoad(row(old.map, 10, 2, 14));
    const short = old as unknown as Record<string, unknown>;
    for (const k of ['roads', 'rails', 'railReserved'] as const) short[k] = old[k].slice(0, old.size);
    delete short.portal;
    const save = { ...saveGame(old), version: 3 };
    const c = loadGame(save);
    expect(c.roads.length).toBe(c.size * 2);
    expect(c.roads[at(5, 10)]).toBe(old.roads[at(5, 10)]);
    expect(c.railReserved.every((r) => r === -1)).toBe(true);
    expect(c.buildTunnel('road', at(14, 10), at(18, 10)).ok).toBe(true);
  });

  it('shows vehicles up to the mouth and hides them inside', () => {
    const w = line('road');
    const v = w.buyVehicle(0, 'bus')!;
    w.setRoute(v.id, [...w.stops.keys()]);
    const way = { layer: w.roads, width: W, heights: w.map.heights, tunnelHeight: w.tunnelHeight };
    for (const r of [0, 1, 2, 3] as Rotation[]) {
      const view = new MapView(W, 24, r);
      const seen = { all: 0, part: 0, hidden: 0 };
      for (let t = 0; t < 1500; t++) {
        w.step();
        const p = carPlace(v, 0, way);
        expect(p.h).toBeLessThanOrEqual(1);
        const { u, v: b } = view.pointToView(p.x, p.y);
        const part = visiblePart(w, view, p, u, b);
        const inside = p.x > 15.2 && p.x < 20.8;
        if (inside) expect(part).toBe('hidden');
        else if (p.x < 14 || p.x > 22) expect(part).toBeNull();
        seen[part === null ? 'all' : part === 'hidden' ? 'hidden' : 'part']++;
      }
      for (const n of Object.values(seen)) expect(n).toBeGreaterThan(0);
    }
  });
});
