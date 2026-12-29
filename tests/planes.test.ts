import { beforeEach, describe, expect, it } from 'vitest';
import { Occupant, WaterKind } from '../src/mapgen/types.ts';
import { PLANES, airportTiles, planAirport, terminalTiles } from '../src/sim/airports.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { onRunway, pace } from '../src/sim/planes.ts';
import { HANGAR, along, ride } from '../src/sim/taxi.ts';
import { hasKind } from '../src/sim/stations.ts';
import type { Vehicle } from '../src/sim/types.ts';
import { MODELS } from '../src/sim/vehicles.ts';
import { World } from '../src/sim/world.ts';
import { between, glide, type Aloft } from '../src/render/planeView.ts';
import { addTown, flatMap, row, setWater } from './helpers.ts';

const W = 100;
const at = (x: number, y: number): number => y * W + x;

/** Two towns far apart with a lake and mountains between them, in 1935, with an airport each. */
function scene(year = 1935): { w: World; a: number; b: number; homeA: number; homeB: number } {
  const map = flatMap(W, 40);
  addTown(map, 12, 10, 1500);
  addTown(map, 88, 28, 1500);
  for (let y = 0; y < 40; y++) for (let x = 45; x < 50; x++) setWater(map, x, y, WaterKind.Lake);
  for (let y = 0; y < 40; y++) map.heights[at(60, y)] = 9;
  const w = new World(map);
  w.tick = ((year - 1930) * 365 + 4) * 30;
  w.finance.money = 5_000_000;
  expect(w.placeAirport(at(12, 17)).ok).toBe(true);
  expect(w.placeAirport(at(88, 35)).ok).toBe(true);
  const [homeA, homeB] = [...w.airports.keys()] as [number, number];
  return { w, a: w.stopAt[terminalTiles(w, w.airports.get(homeA)!)[0]!]!, b: w.stopAt[terminalTiles(w, w.airports.get(homeB)!)[0]!]!, homeA, homeB };
}

const run = (w: World, days: number, each?: () => void): void => {
  for (let k = 0; k < days * 30; k++) {
    w.step();
    each?.();
  }
};

/** Nothing two planes may never do. */
function safe(w: World): void {
  for (const id of w.airports.keys()) {
    const here = w.vehicles.filter((v) => v.flight?.airport === id);
    expect(here.filter(onRunway).length).toBeLessThanOrEqual(1);
    const stands = here.filter((v) => ['stand', 'wait', 'landing', 'takeoff', 'cross'].includes(v.flight!.phase) && v.flight!.stand >= 0).map((v) => v.flight!.stand);
    expect(new Set(stands).size).toBe(stands.length);
    expect(stands.length).toBeLessThanOrEqual(PLANES.stands);
  }
}

describe('airports', () => {
  it('open for business in 1935', () => {
    const w = new World(flatMap(W, 40));
    expect(w.placeAirport(at(20, 20)).reason).toContain('1935');
  });

  it('take 6 x 3 tiles that nothing else is built on', () => {
    const { w, homeA, a } = scene();
    const tiles = airportTiles(w, w.airports.get(homeA)!);
    expect(new Set(tiles).size).toBe(18);
    for (const t of tiles) expect(w.map.occupant[t]).toBe(Occupant.Airport);
    expect(w.stops.get(a)).toMatchObject({ towns: [0], industries: [] });
    expect(w.stops.get(a)!.name).toContain('Airport');
    expect(w.planRoad([tiles[0]! - 1, tiles[0]!]).ok).toBe(false);
    expect(w.planRail([tiles[0]! - 1, tiles[0]!]).ok).toBe(false);
    const other = planAirport(w, tiles[7]!);
    expect(other.ok).toBe(false);
  });

  it('level the ground at a price, but not on steep land or water', () => {
    const map = flatMap(W, 40);
    map.heights[at(20, 20)] = 2;
    const w = new World(map);
    w.tick = 6 * 365 * 30;
    // Hemmed in, so that it has to cover the higher tile.
    for (const t of [...row(map, 18, 10, 30), ...row(map, 22, 10, 30)]) map.occupant[t] = Occupant.Headquarters;
    const plan = planAirport(w, at(20, 20));
    expect(plan.ok && plan.cost).toBe(PLANES.airport + 17 * 150);
    expect(w.placeAirport(at(20, 20)).ok).toBe(true);
    const tiles = airportTiles(w, [...w.airports.values()][0]!);
    expect(new Set(tiles.map((t) => w.heightOf(t))).size).toBe(1);
    expect(w.demolish([tiles[3]!]).ok).toBe(true);
    for (const t of tiles) expect([w.heightOf(t), map.occupant[t], w.stopAt[t], w.depotAt[t]]).toEqual([map.heights[t], 0, -1, -1]);
    expect(w.airports.size + w.stops.size + w.depots.size).toBe(0);
    map.heights[at(20, 20)] = 9;
    expect(planAirport(w, at(20, 20)).ok).toBe(false);
  });

  it('become one station with a bus stop beside the terminal', () => {
    const { w, homeA, a } = scene();
    const p = w.airports.get(homeA)!;
    const back = terminalTiles(w, p);
    const beyond = back.map((t, k) => ({ t, n: airportTiles(w, p)[6 + k]! })).map(({ t, n }) => t + (t - n));
    expect(w.buildRoad(beyond).ok).toBe(true);
    expect(w.placeStop(beyond[2]!, 'bus').ok).toBe(true);
    const stop = w.stops.get(w.stopAt[beyond[2]!]!)!;
    expect(hasKind(stop, 'air') && hasKind(stop, 'bus')).toBe(true);
    expect(stop.id).toBe(a);
  });

  it('come and go with undo', () => {
    const { w, homeA } = scene();
    const tiles = airportTiles(w, w.airports.get(homeA)!);
    expect(w.demolish([tiles[0]!]).ok).toBe(true);
    w.undo();
    expect(w.airports.size).toBe(2);
    expect(w.map.occupant[tiles[5]!]).toBe(Occupant.Airport);
    const money = w.finance.money;
    w.buyVehicle(homeA, 'lapwing');
    w.undo(); // the second airport
    w.undo(); // the first, with its plane
    expect(w.airports.size + w.vehicles.length + w.stops.size).toBe(0);
    expect(w.map.occupant.includes(Occupant.Airport)).toBe(false);
    expect(w.finance.money).toBeGreaterThan(money);
  });

  it('stay away when a town has built on the land since', () => {
    const { w, homeA } = scene();
    const tiles = airportTiles(w, w.airports.get(homeA)!);
    w.demolish([tiles[0]!]);
    w.map.occupant[tiles[2]!] = Occupant.Town;
    w.undo();
    expect(w.airports.has(homeA) || w.depots.has(homeA)).toBe(false);
    expect(w.map.occupant[tiles[2]!]).toBe(Occupant.Town);
    expect(w.stopAt.filter((s) => s >= 0)).toHaveLength(5);
  });
});

describe('planes', () => {
  let s: ReturnType<typeof scene>;
  let v: Vehicle;
  beforeEach(() => {
    s = scene();
    v = s.w.buyVehicle(s.homeA, 'lapwing')!;
  });

  it('are bought at airports, when their time has come', () => {
    expect(v.mail!.capacity).toBe(MODELS.lapwing.mail);
    expect(s.w.buyVehicle(s.homeA, 'cormorant')).toBeNull();
    expect(s.w.buyVehicle(s.homeA, 'bus')).toBeNull();
    s.w.tick = (28 * 365 + 20) * 30;
    expect(s.w.buyVehicle(s.homeA, 'cormorant')).not.toBeNull();
    expect(s.w.buyVehicle(s.homeA, 'kittiwake')).not.toBeNull();
  });

  it('fly straight over water and mountains and are paid for passengers and mail', () => {
    expect(s.w.setRoute(v.id, [s.a, s.b]).ok).toBe(true);
    const seen = new Set<string>();
    let top = 0;
    run(s.w, 150, () => {
      seen.add(v.flight!.phase);
      top = Math.max(top, v.flight!.height);
      safe(s.w);
    });
    for (const phase of ['stand', 'wait', 'takeoff', 'air', 'landing']) expect(seen).toContain(phase);
    expect(top).toBeGreaterThan(9);
    expect(s.w.delivered.passengers).toBeGreaterThan(30);
    expect(s.w.delivered.mail).toBeGreaterThan(5);
    expect(v.profitThisYear).toBeGreaterThan(0);
    // Service at home about every 120 days.
    expect(v.reliability).toBeGreaterThan(0.5);
  });

  it('take turns on the runway and find room again', () => {
    for (let k = 0; k < 7; k++) expect(s.w.buyVehicle(s.homeA, 'lapwing')).not.toBeNull();
    for (let k = 0; k < 6; k++) expect(s.w.buyVehicle(s.homeB, 'lapwing')).not.toBeNull();
    for (const p of s.w.vehicles) s.w.setRoute(p.id, [s.a, s.b]);
    const circled = new Set<number>();
    run(s.w, 400, () => {
      safe(s.w);
      for (const p of s.w.vehicles) if (p.flight!.phase === 'hold') circled.add(p.id);
    });
    expect(circled.size).toBeGreaterThan(0);
    expect(Math.min(...s.w.vehicles.map((p) => p.arrivals))).toBeGreaterThan(5);
  });

  it('never stop in the air, whatever breaks', () => {
    s.w.setRoute(v.id, [s.a, s.b]);
    let repaired = false;
    run(s.w, 1500, () => {
      v.reliability = Math.min(v.reliability, 0.2);
      if (v.brokenTicks > 0) {
        expect(v.flight!.phase).toBe('wait');
        repaired = true;
      }
    });
    expect(repaired).toBe(true);
    expect(v.arrivals).toBeGreaterThan(40);
  });

  it('change course in the air when the route changes or the airport goes', () => {
    expect(s.w.placeAirport(at(50 + 25, 10)).ok).toBe(true);
    const c = [...s.w.stops.keys()].at(-1)!;
    s.w.setRoute(v.id, [s.b, c]);
    run(s.w, 5);
    expect(v.flight!.phase).toBe('air');
    const x = v.flight!.x;
    s.w.setRoute(v.id, [c, s.b]);
    expect(v.flight!.x).toBe(x);
    expect(v.flight!.phase).toBe('air');
    const third = [...s.w.airports.values()].at(-1)!;
    expect(v.flight!.airport).toBe(third.id);
    // Gone while it is on its way: the one stop left is no route, so it goes home.
    expect(s.w.demolish([airportTiles(s.w, third)[0]!]).ok).toBe(true);
    run(s.w, 40);
    expect(v).toMatchObject({ state: 'idle', flight: { phase: 'hangar', airport: s.homeA } });
  });

  it('cannot lose the airport they belong to or stand at', () => {
    const tiles = airportTiles(s.w, s.w.airports.get(s.homeA)!);
    expect(s.w.demolish([tiles[0]!]).ok).toBe(false);
    s.w.setRoute(v.id, [s.b, s.a]);
    let refused = false;
    run(s.w, 60, () => {
      if (v.flight!.phase !== 'stand' || v.flight!.airport !== s.homeB) return;
      if (!refused) refused = !s.w.demolish([airportTiles(s.w, s.w.airports.get(s.homeB)!)[0]!]).ok;
    });
    expect(refused).toBe(true);
  });

  it('are serviced, copied, replaced and sold like other vehicles', () => {
    s.w.setRoute(v.id, [s.a, s.b]);
    const copy = s.w.copyVehicle(v.id, 2);
    expect(copy.ids).toHaveLength(2);
    run(s.w, 60);
    expect(s.w.vehicles.every((p) => p.arrivals > 0)).toBe(true);
    s.w.tick = 19 * 365 * 30;
    for (const p of s.w.vehicles) p.lastServiceDay = s.w.day;
    expect(s.w.replaceVehicle(v.id, 'cormorant').ok).toBe(true);
    run(s.w, 80);
    expect(v).toMatchObject({ model: 'cormorant', capacity: MODELS.cormorant.capacity, mail: { capacity: MODELS.cormorant.mail } });
    expect(v.arrivals).toBeGreaterThan(1);
    expect(s.w.sellVehicle(v.id).ok).toBe(true);
  });

  it('go on exactly the same after saving and loading', () => {
    const other = s.w.buyVehicle(s.homeB, 'lapwing')!;
    for (const p of [v, other]) s.w.setRoute(p.id, [s.a, s.b]);
    run(s.w, 9);
    expect(v.flight!.phase).toBe('air');
    const back = loadGame(JSON.parse(JSON.stringify(saveGame(s.w))));
    expect(back.airports).toEqual(s.w.airports);
    run(back, 120);
    run(s.w, 120);
    expect(back.vehicles).toEqual(s.w.vehicles);
    expect(back.finance.money).toBe(s.w.finance.money);
  });
});

describe('on the ground', () => {
  const places = [HANGAR, 0, 1, 2, 3];
  const spot = (p: number): [number, number] => (p === HANGAR ? [PLANES.length - 1, 1.4] : [1 + p, 1]);

  it('planes roll forwards all the way, evenly, from their place and to their place', () => {
    for (const pace of [0.27, 0.42, 0.63]) {
      for (const kind of ['takeoff', 'landing', 'cross'] as const) {
        for (const way of [1, -1]) {
          for (const from of places) {
            for (const to of kind === 'cross' ? places.filter((p) => p !== from) : [from]) {
              const r = ride(kind, from, to, way, pace);
              if (kind !== 'landing') expect([along(r, 0).a, along(r, 0).b]).toEqual(spot(from));
              if (kind !== 'takeoff') expect(Math.hypot(along(r, r.ticks).a - spot(to)[0], along(r, r.ticks).b - spot(to)[1])).toBeLessThan(0.01);
              for (let t = 1; t <= r.ticks; t++) {
                const [was, now] = [along(r, t - 1), along(r, t)];
                const step = [now.a - was.a, now.b - was.b] as const;
                const d = Math.hypot(...step);
                expect(d).toBeLessThan(pace * 1.05);
                if (d > 1e-3) expect((step[0] * now.da + step[1] * now.db) / d).toBeGreaterThan(0.85);
                // No sudden turns.
                expect(was.da * now.da + was.db * now.db).toBeGreaterThan(0.6);
              }
            }
          }
        }
      }
    }
  });

  it('planes use the hangar door for service and leave the terminal again', () => {
    const s = scene();
    const v = s.w.buyVehicle(s.homeA, 'lapwing')!;
    s.w.setRoute(v.id, [s.a, s.b]);
    const seen: string[] = [];
    run(s.w, 200, () => {
      const f = v.flight!;
      // Due for service while it is away from home.
      if (f.phase === 'stand' && f.airport === s.homeB) v.lastServiceDay = s.w.day - 500;
      const now = `${f.phase}${f.stand < 0 ? '-' : ''}`;
      if (seen.at(-1) !== now) seen.push(now);
    });
    // Out of the hangar to the terminal, and later down and straight in for service.
    expect(seen).toContain('cross');
    expect(seen).toContain('landing-');
    for (const [k, now] of seen.entries()) if (now === 'stand' && k > 0) expect(['cross', 'landing', 'wait']).toContain(seen[k - 1]);
  });

  it('show one amount for passengers and mail', () => {
    const s = scene();
    const v = s.w.buyVehicle(s.homeA, 'lapwing')!;
    s.w.setRoute(v.id, [s.a, s.b]);
    let shown = 0;
    run(s.w, 150, () => {
      const now = s.w.deliveries.splice(0);
      expect(now.length).toBeLessThanOrEqual(1);
      shown += now.reduce((sum, d) => sum + d.amount, 0);
    });
    expect(shown).toBe(s.w.finance.thisYear.income);
    expect(s.w.delivered.mail).toBeGreaterThan(0);
  });
});

describe('the picture of a plane', () => {
  /** Follows planes of one model for a while and checks each step. */
  const watch = (model: 'lapwing' | 'cormorant' | 'kittiwake', count: number): { circled: boolean; tilts: number[] } => {
    const s = scene(1959);
    const planes = Array.from({ length: count }, (_, k) => s.w.buyVehicle(k % 2 ? s.homeB : s.homeA, model)!);
    for (const p of planes) s.w.setRoute(p.id, [s.a, s.b]);
    const last = new Map<number, Aloft>();
    const steps = new Map<number, number>();
    const tilts = new Set<number>();
    let circled = false;
    const speed = pace(planes[0]!);
    run(s.w, 250, () => {
      for (const p of planes) {
        if (p.flight!.phase === 'hold') circled = true;
        const was = last.get(p.id);
        const now = glide(s.w, p, was);
        if (!now) {
          last.delete(p.id);
          steps.delete(p.id);
          continue;
        }
        if (was) {
          const step = Math.hypot(now.x - was.x, now.y - was.y);
          // Never faster than it flies (but for a little catching up), and no jerks.
          expect(step).toBeLessThan(speed * 1.61);
          expect(Math.abs(step - (steps.get(p.id) ?? step))).toBeLessThan(speed * 0.5);
          expect(Math.abs(now.h - was.h)).toBeLessThan(1);
          steps.set(p.id, step);
          // Between two ticks it is between the two places.
          const half = between(was, now, 0.5);
          expect(half.x).toBeCloseTo((was.x + now.x) / 2);
        }
        expect(Math.hypot(now.dx, now.dy)).toBeCloseTo(1);
        tilts.add(now.tilt);
        last.set(p.id, now);
      }
    });
    return { circled, tilts: [...tilts].sort() };
  };

  it('moves evenly from the hangar to the other airport and back', () => {
    for (const model of ['lapwing', 'cormorant', 'kittiwake'] as const) expect(watch(model, 1).tilts).toEqual([-1, 0, 1]);
  });

  it('moves evenly in a queue for the runway too', () => {
    expect(watch('lapwing', 8).circled || watch('cormorant', 8).circled).toBe(true);
  });
});
