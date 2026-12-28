import { describe, expect, it } from 'vitest';
import shipData from '../src/data/ships.json' with { type: 'json' };
import { generateMap } from '../src/mapgen/generator.ts';
import { WaterKind, type GameMap } from '../src/mapgen/types.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { spanClosed } from '../src/sim/drawbridges.ts';
import { industryInfo } from '../src/sim/economy.ts';
import { closeRig, maybeOpenRig, openRig } from '../src/sim/rigs.ts';
import { loadGame, saveGame, saveGameToString } from '../src/sim/save.ts';
import type { Stop, Vehicle } from '../src/sim/types.ts';
import { MODELS } from '../src/sim/vehicles.ts';
import { berthOf, bodyOf, canSail, isOpenWater, seaPath, spanAt } from '../src/sim/water.ts';
import { World } from '../src/sim/world.ts';
import { addIndustry, addTown, col, flatMap, row, setWater } from './helpers.ts';

const W = 40;
const H = 24;
const at = (x: number, y: number): number => y * W + x;

/** Land at the top and bottom with a sound from y 8 to 15, and a town on each side. */
function sound(change?: (map: GameMap) => void): World {
  const map = flatMap(W, H);
  for (let y = 8; y <= 15; y++) for (let x = 0; x < W; x++) setWater(map, x, y, WaterKind.Sea);
  addTown(map, 6, 5, 2000);
  addTown(map, 33, 18, 2000);
  change?.(map);
  const w = new World(map);
  w.finance.money = 5_000_000;
  return w;
}
const days = (w: World, n: number, each?: () => void): void => {
  for (let t = 0; t < n * TICKS_PER_DAY; t++) {
    w.step();
    each?.();
  }
};
const stopAt = (w: World, i: number): Stop => w.stops.get(w.stopAt[i]!)!;

/** Two harbours, a shipyard and a ferry between them. */
function ferryLine(w: World = sound()): { w: World; ship: Vehicle; a: Stop; b: Stop } {
  expect(w.placeHarbour(at(6, 8)).ok).toBe(true);
  expect(w.placeHarbour(at(33, 15)).ok).toBe(true);
  expect(w.placeShipyard(at(12, 8)).ok).toBe(true);
  const ship = w.buyVehicle([...w.depots.values()].find((d) => d.kind === 'ship')!.id, 'ferry')!;
  const [a, b] = [stopAt(w, at(6, 8)), stopAt(w, at(33, 15))];
  expect(w.setRoute(ship.id, [a.id, b.id]).ok).toBe(true);
  return { w, ship, a, b };
}

describe('harbours and shipyards', () => {
  it('stand in the water beside the land, also after a tap on the shore', () => {
    const w = sound();
    expect(w.planQuay(at(6, 7))).toEqual({ ok: true, tile: at(6, 8), dir: 4 });
    expect(w.planQuay(at(6, 8))).toEqual({ ok: true, tile: at(6, 8), dir: 4 });
    expect(w.planQuay(at(6, 15))).toEqual({ ok: true, tile: at(6, 15), dir: 1 });
    expect(w.planQuay(at(6, 11)).ok).toBe(false);
    expect(w.planQuay(at(6, 5)).ok).toBe(false);
    const before = w.money;
    expect(w.placeHarbour(at(6, 7)).cost).toBe(5000);
    expect(w.money).toBe(before - 5000);
    const s = stopAt(w, at(6, 8));
    expect(s.name).toBe('Town0 Harbour');
    expect(s.towns).toEqual([0]);
    expect(berthOf(w, at(6, 8))).toBe(at(6, 9));
  });

  it('keep the water in front free, and never close a passage', () => {
    const w = sound();
    w.placeHarbour(at(6, 8));
    expect(w.planQuay(at(6, 9)).ok).toBe(false);
    // Only one tile of water between two shores.
    const narrow = sound((m) => {
      for (const [x, y] of [[20, 8], [20, 9], [20, 10], [20, 12], [20, 13], [20, 14], [20, 15]] as const) {
        m.water[at(x, y)] = 0;
        m.heights[at(x, y)] = 1;
      }
    });
    expect(narrow.planQuay(at(20, 11))).toEqual({ ok: false, reason: 'It would block the way for ships' });
    const river = sound((m) => setWater(m, 20, 7, WaterKind.River));
    expect(river.planQuay(at(20, 7)).ok).toBe(false);
  });

  it('become part of a station they touch', () => {
    const w = sound((m) => addIndustry(m, 'coal_mine', 20, 3));
    w.buildRoad(col(w.map, 20, 5, 7));
    expect(w.placeStop(at(20, 7), 'truck').ok).toBe(true);
    const s = stopAt(w, at(20, 7));
    expect(w.placeHarbour(at(20, 8)).reason).toContain(s.name);
    expect(s.kinds).toEqual(['truck', 'dock']);
    expect(w.stopFits(s.id, 'freighter')).toBe(true);
    expect(w.stopFits(s.id, 'truck')).toBe(true);
  });

  it('can be removed and undone, but not with ships in them', () => {
    const { w, ship, a } = ferryLine();
    const yard = [...w.depots.values()].find((d) => d.kind === 'ship')!;
    expect(w.demolish([yard.tile]).ok).toBe(false);
    for (let n = 0; ship.state !== 'loading' && n < 5000; n++) w.step();
    expect(w.demolish([at(6, 8)]).reason).toBe('A ship is in the harbour');
    days(w, 4);
    expect(w.demolish([at(6, 8)]).ok).toBe(true);
    expect(w.quays.has(at(6, 8))).toBe(false);
    expect(ship.orders).toHaveLength(1);
    w.undo();
    expect(w.stops.has(a.id)).toBe(true);
    expect(w.quays.get(at(6, 8))).toBe(4);
    w.sellVehicle(ship.id);
    expect(w.demolish([yard.tile]).ok).toBe(true);
    expect(w.depots.size).toBe(0);
  });

  it('keep bridges away from the harbour and its water', () => {
    const w = sound((m) => {
      for (let x = 0; x < W; x++) for (const y of [13, 14, 15]) {
        m.water[at(x, y)] = 0;
        m.heights[at(x, y)] = 1;
      }
    });
    w.placeHarbour(at(6, 8));
    expect(w.planRoad(col(w.map, 6, 7, 13)).reason).toBe('A harbour is in the way');
    expect(w.planRoad(col(w.map, 7, 7, 13)).ok).toBe(true);
  });
});

describe('ships', () => {
  it('take passengers between two towns and earn money', () => {
    const { w, ship, a, b } = ferryLine();
    const earned = w.finance.totalProfit;
    days(w, 200);
    expect(ship.arrivals).toBeGreaterThan(5);
    expect(w.delivered.passengers).toBeGreaterThan(100);
    expect(ship.profitThisYear).toBeGreaterThan(0);
    expect(w.finance.totalProfit).toBeGreaterThan(earned);
    expect([a.id, b.id]).toContain(ship.lastStopId);
  });

  it('go to the shipyard for service and are bought only there', () => {
    const { w, ship } = ferryLine();
    days(w, 150);
    expect(ship.lastServiceDay).toBeGreaterThan(100);
    const yard = [...w.depots.values()][0]!;
    expect(w.buyVehicle(yard.id, 'bus')).toBeNull();
    expect(w.buyProblem(yard.id, 'train')).not.toBeNull();
  });

  it('keep to the water, off the corners of the land', () => {
    const w = sound((m) => {
      for (let y = 8; y <= 13; y++) {
        m.water[at(20, y)] = 0;
        m.heights[at(20, y)] = 1;
      }
    });
    const path = seaPath(w, at(10, 9), at(30, 9))!;
    expect(path).not.toBeNull();
    for (let k = 1; k < path.length; k++) expect(canSail(w, path[k - 1]!, path[k]!)).toBe(true);
    expect(canSail(w, at(19, 13), at(20, 14))).toBe(false);
    expect(path.some((i) => i === at(20, 14) || i === at(20, 15))).toBe(true);
  });

  it('do not find a way between two lakes', () => {
    const w = sound((m) => {
      for (let y = 8; y <= 15; y++) {
        m.water[at(20, y)] = 0;
        m.heights[at(20, y)] = 1;
      }
    });
    expect(bodyOf(w, at(10, 10))).not.toBe(bodyOf(w, at(30, 10)));
    expect(seaPath(w, at(10, 10), at(30, 10))).toBeNull();
    const { ship } = ferryLine(w);
    days(w, 60);
    expect(ship.state).toBe('lost');
  });

  it('lie one at a time at a harbour, and all get their turn', () => {
    const { w, ship, a, b } = ferryLine();
    const yard = ship.depotId;
    for (let k = 0; k < 5; k++) w.setRoute(w.buyVehicle(yard, 'ferry')!.id, [a.id, b.id]);
    days(w, 240, () => {
      for (const berth of [at(6, 9), at(33, 14)]) expect(w.vehicles.filter((v) => v.loadingAt >= 0 && v.tile === berth).length).toBeLessThanOrEqual(1);
    });
    for (const v of w.vehicles) expect(v.arrivals).toBeGreaterThan(3);
  });

  it('are shared out between the harbours of one station', () => {
    const { w, ship, a, b } = ferryLine();
    expect(w.placeHarbour(at(7, 8)).ok).toBe(true);
    expect(a.tiles).toHaveLength(2);
    for (let k = 0; k < 4; k++) w.setRoute(w.buyVehicle(ship.depotId, 'ferry')!.id, [a.id, b.id]);
    const used = new Set<number>();
    days(w, 150, () => {
      for (const v of w.vehicles) if (v.loadingAt === a.id) used.add(v.tile);
    });
    expect([...used].sort((x, y) => x - y)).toEqual([at(6, 9), at(7, 9)]);
  });

  it('can be copied, and go on the same after loading a save', () => {
    const { w, ship } = ferryLine();
    expect(w.copyVehicle(ship.id, 3).ids).toHaveLength(3);
    days(w, 70);
    const copy = loadGame(saveGameToString(w));
    days(w, 90);
    days(copy, 90);
    expect(saveGame(copy).world).toEqual(saveGame(w).world);
  });
});

describe('bridges that open', () => {
  /** A road (or track) bridge across the sound at x 20, with a bus going over it. */
  function crossed(): { w: World; ship: Vehicle; bus: Vehicle; span: readonly number[] } {
    const w = sound();
    expect(w.buildRoad(col(w.map, 20, 6, 17)).ok).toBe(true);
    w.placeStop(at(20, 6));
    w.placeStop(at(20, 17));
    w.buildRoad(row(w.map, 7, 20, 22));
    expect(w.placeDepot(at(22, 6)).ok).toBe(true);
    const bus = w.buyBus(w.depotAt[at(22, 6)]!)!;
    w.setRoute(bus.id, [w.stopAt[at(20, 6)]!, w.stopAt[at(20, 17)]!]);
    const { ship } = ferryLine(w);
    return { w, ship, bus, span: spanAt(w, at(20, 11)) ?? spanAt(w, at(20, 12))! };
  }

  it('have one span near the middle, where ships go straight through', () => {
    const { w, span } = crossed();
    expect(span).toHaveLength(1);
    const x = span[0]! % W;
    expect(x).toBe(20);
    expect(canSail(w, span[0]! - 1, span[0]!)).toBe(true);
    expect(canSail(w, span[0]! - 1 - W, span[0]!)).toBe(false);
    expect(canSail(w, at(19, 9), at(20, 9))).toBe(false);
  });

  it('open for ships, and nothing is ever on an open span', () => {
    const { w, ship, bus, span } = crossed();
    let opened = 0;
    let waited = 0;
    days(w, 300, () => {
      const b = [...w.drawbridges.values()][0];
      if (!b) return;
      if (b.lift > 0) {
        opened++;
        expect(bus.tile).not.toBe(span[0]);
        if (bus.path[bus.pathIndex + 1] === span[0]) {
          waited++;
          expect(bus.progress).toBeLessThanOrEqual(0.24);
        }
      }
      if (ship.tile === span[0]) expect(b.lift).toBe(1);
    });
    expect(opened).toBeGreaterThan(0);
    expect(waited).toBeGreaterThan(0);
    expect(ship.arrivals).toBeGreaterThan(5);
    expect(bus.arrivals).toBeGreaterThan(20);
  });

  it('hold back trains, and two bridges side by side open together', () => {
    const w = sound();
    expect(w.buildRail(col(w.map, 20, 2, 21)).ok).toBe(true);
    expect(w.buildRoad(col(w.map, 21, 6, 17)).ok).toBe(true);
    expect(w.placeStation(col(w.map, 20, 3, 5)).ok).toBe(true);
    expect(w.placeStation(col(w.map, 20, 18, 20)).ok).toBe(true);
    expect(w.placeDepot(at(20, 1), 'rail').ok).toBe(true);
    const train = w.buyTrain(w.depotAt[at(20, 1)]!, 'coal', 5)!;
    expect(w.setRoute(train.id, [w.stopAt[at(20, 3)]!, w.stopAt[at(20, 18)]!]).ok).toBe(true);
    const { ship } = ferryLine(w);
    const span = spanAt(w, at(20, 11)) ?? spanAt(w, at(20, 12))!;
    expect(span).toHaveLength(2);
    let held = 0;
    days(w, 300, () => {
      const b = [...w.drawbridges.values()][0];
      if (!b || b.lift === 0) return;
      expect(train.trail.includes(span[0]!) || train.tile === span[0]).toBe(false);
      if (train.state === 'driving' && train.path[train.pathIndex + 1] === span[0] && spanClosed(w, span[0]!)) held++;
    });
    expect(ship.arrivals).toBeGreaterThan(5);
    expect(train.arrivals).toBeGreaterThan(10);
    expect(held).toBeGreaterThan(0);
  });

  it('let road traffic through between many ships', () => {
    const { w, ship, bus } = crossed();
    w.placeHarbour(at(7, 8));
    w.placeHarbour(at(34, 15));
    const orders = ship.orders.map((o) => o.stopId);
    for (let k = 0; k < 7; k++) w.setRoute(w.buyVehicle(ship.depotId, 'ferry')!.id, orders);
    days(w, 400);
    expect(bus.arrivals).toBeGreaterThan(15);
    for (const v of w.vehicles) expect(v.arrivals).toBeGreaterThan(4);
  });

  it('block ships where there is no room to open, and free them when removed', () => {
    const w = sound((m) => {
      // Rocks on one side of the whole bridge.
      for (let y = 8; y <= 15; y++) {
        m.water[at(18, y)] = 0;
        m.heights[at(18, y)] = 1;
      }
    });
    w.buildRoad(col(w.map, 19, 6, 17));
    expect(spanAt(w, at(19, 11))).toBeUndefined();
    expect(isOpenWater(w, at(19, 11))).toBe(false);
    w.demolish([at(19, 11)]);
    expect(isOpenWater(w, at(19, 11))).toBe(true);
  });
});

describe('oil platforms', () => {
  it('deliver oil by tanker to a refinery at the coast', () => {
    const w = sound((m) => addIndustry(m, 'refinery', 33, 4));
    const id = openRig(w, at(14, 11));
    const rig = [...w.stops.values()].find((s) => s.rig === id)!;
    expect(rig.kinds).toEqual(['dock']);
    expect(w.placeHarbour(at(33, 8)).ok).toBe(true);
    expect(w.placeShipyard(at(25, 8)).ok).toBe(true);
    const tanker = w.buyVehicle([...w.depots.keys()][0]!, 'tanker', 'oil')!;
    expect(w.setRoute(tanker.id, [rig.id, w.stopAt[at(33, 8)]!]).ok).toBe(true);
    days(w, 300);
    expect(w.delivered.oil).toBeGreaterThan(100);
    // The landing belongs to the platform.
    expect(w.demolish([rig.tile]).ok).toBe(false);
    closeRig(w, id);
    expect(w.stops.has(rig.id)).toBe(false);
    expect(tanker.orders).toHaveLength(1);
  });

  it('stay when the player undoes something from before they opened', () => {
    const w = sound();
    w.placeHarbour(at(6, 8));
    const id = openRig(w, at(14, 11));
    w.undo();
    expect(w.quays.has(at(6, 8))).toBe(false);
    const rig = [...w.stops.values()].find((s) => s.rig === id)!;
    expect(w.stopAt[rig.tile]).toBe(rig.id);
    expect(berthOf(w, rig.tile)).toBe(at(15, 13));
  });

  it('open from 1940 on maps with enough water, always with a refinery ships can reach', () => {
    let opened = 0;
    for (const seed of ['rig-1', 'rig-2', 'rig-3']) {
      const w = new World(generateMap(seed, { size: 'medium', preset: 'islands' }));
      for (let k = 0; k < 24; k++) maybeOpenRig(w);
      expect(w.map.industries.some((i) => i.type === 'oil_rig')).toBe(false);
      w.tick = 10.5 * 365 * TICKS_PER_DAY;
      for (let k = 0; k < 400; k++) maybeOpenRig(w);
      const rigs = w.map.industries.filter((i) => i.type === 'oil_rig');
      expect(rigs.length).toBeLessThanOrEqual(shipData.rigs.max.medium);
      opened += rigs.length;
      for (const r of rigs) {
        const berth = berthOf(w, (r.y + 1) * w.map.width + r.x + 1);
        const near = w.map.industries.filter((i) => i.type === 'refinery').some((q) => {
          for (let y = q.y - 4; y <= q.y + 5; y++) for (let x = q.x - 4; x <= q.x + 5; x++) {
            const plan = x >= 0 && y >= 0 && x < w.map.width && y < w.map.height ? w.planQuay(y * w.map.width + x) : null;
            if (plan?.ok && Math.max(Math.abs((plan.tile % w.map.width) - q.x), 0) <= 5 && seaPath(w, berth, plan.tile)) return true;
          }
          return false;
        });
        expect(near).toBe(true);
      }
    }
    expect(opened).toBeGreaterThan(2);
  });
});

it('ships cost and carry what the design says', () => {
  expect(MODELS.ferry.capacity).toBe(100);
  expect(MODELS.freighter.capacity).toBe(150);
  expect(MODELS.tanker.cargo).toEqual(['oil', 'fuel']);
  expect(industryInfo('oil_rig').produces).toEqual(['oil']);
});
