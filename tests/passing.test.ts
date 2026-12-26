import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { inDepot } from '../src/sim/trains.ts';
import type { Vehicle } from '../src/sim/types.ts';
import { carPlace } from '../src/render/vehiclePath.ts';
import { World } from '../src/sim/world.ts';
import { col, flatMap, row } from './helpers.ts';

const W = 72;
const Y = 10;
const at = (x: number, y = Y): number => y * W + x;

/** A single line along row 10 with a 3-tile station at each of `stations` and a depot beside the first. */
function line(stations: number[]): World {
  const w = new World(flatMap(W, 24));
  w.finance.money = 1e8;
  const last = stations[stations.length - 1]!;
  expect(w.buildRail(row(w.map, Y, 1, last + 3)).ok).toBe(true);
  for (const x of stations) expect(w.placeStation(row(w.map, Y, x, x + 2)).ok).toBe(true);
  expect(w.placeDepot(at(6, Y - 1), 'rail').ok).toBe(true);
  return w;
}

const ids = (w: World): number[] => [...w.stops.values()].map((s) => s.id);
const train = (w: World, wagons: number, route: number[]): Vehicle => {
  const t = w.buyTrain([...w.depots.keys()][0]!, 'coal', wagons)!;
  expect(w.setRoute(t.id, route).ok).toBe(true);
  return t;
};

/** Runs the game and checks that no two trains are ever on the same tile. */
function run(w: World, days: number, each: () => void = () => {}): void {
  for (let k = 0; k < days * TICKS_PER_DAY; k++) {
    w.step();
    each();
    if (k % 5 !== 0) continue;
    const seen = new Set<number>();
    for (const t of w.vehicles) {
      if (inDepot(w, t)) continue;
      for (const i of [t.tile, ...t.trail]) {
        expect(seen.has(i)).toBe(false);
        seen.add(i);
      }
    }
  }
}

describe('the passing track tool', () => {
  it('lays a second track with a switch at each end for the price of normal track', () => {
    const w = line([2, 40]);
    const drag = row(w.map, Y, 14, 23);
    const plan = w.planSiding(drag);
    expect(plan).toMatchObject({ ok: true, cost: 10 * 200, wagons: 11 });
    expect(w.buildSiding(drag)).toMatchObject({ ok: true, cost: 2000 });
    // Not joined to the main track in between.
    const side = plan.path[1]! - drag[0]!;
    for (let k = 1; k < 9; k++) expect([w.rails[drag[k]!], w.rails[drag[k]! + side]]).toEqual([10, 10]);
    expect(w.undo()).toBe(true);
    expect(w.rails[drag[4]! + side]).toBe(0);
  });

  it('lies on the side the finger strays to, and on the free side otherwise', () => {
    const w = line([2, 40]);
    expect(w.planSiding([...row(w.map, Y, 14, 23), at(23, Y + 1)]).path).toContain(at(18, Y + 1));
    expect(w.planSiding([...row(w.map, Y, 14, 23), at(23, Y - 1)]).path).toContain(at(18, Y - 1));
    w.buildRail(col(w.map, 18, Y + 1, Y + 4));
    expect(w.planSiding(row(w.map, Y, 14, 23)).path).toContain(at(18, Y - 1));
    // Backwards works as well.
    expect(w.planSiding(row(w.map, Y, 14, 23).reverse()).ok).toBe(true);
  });

  it('says what is wrong', () => {
    const w = line([2, 40]);
    expect(w.planSiding(row(w.map, 15, 14, 20)).reason).toBe('Start on the track that needs a passing track');
    expect(w.planSiding(row(w.map, Y, 14, 16)).reason).toBe('Drag at least 4 tiles along the track');
    expect(w.planSiding(row(w.map, Y, 38, 43)).reason).toBe('Not along a platform');
    expect(w.planSiding(row(w.map, Y, 43, 50)).reason).toBe('A passing track needs straight track all the way');
    w.buildSiding(row(w.map, Y, 14, 23));
    expect(w.planSiding(row(w.map, Y, 12, 26)).reason).toBe('There is a junction on this piece of track');
  });
});

describe('passing tracks', () => {
  it('without one, two trains that want to swap places wait for ever', () => {
    const w = line([2, 60]);
    const [a, b] = ids(w);
    const t1 = train(w, 5, [b!, a!]);
    run(w, 60);
    const t2 = train(w, 5, [a!, b!]);
    run(w, 200);
    const before = t1.arrivals + t2.arrivals;
    run(w, 200);
    expect(t1.arrivals + t2.arrivals).toBe(before);
  });

  for (const how of ['the tool', 'hand-laid track'] as const) {
    it(`let two trains on one line pass each other (${how})`, () => {
      const w = line([2, 60]);
      if (how === 'the tool') expect(w.buildSiding(row(w.map, Y, 28, 35)).ok).toBe(true);
      else expect(w.buildRail([at(28), ...row(w.map, Y + 1, 28, 35), at(35)]).ok).toBe(true);
      const [a, b] = ids(w);
      const trains = [train(w, 3, [b!, a!])];
      run(w, 20);
      trains.push(train(w, 3, [a!, b!]));
      let waited = 0;
      run(w, 700, () => {
        for (const t of trains) {
          if (!t.holding || t.state !== 'lost') continue;
          waited++;
          // It stands clear of both switches.
          for (const i of [t.tile, ...t.trail]) expect([at(28), at(35)]).not.toContain(i);
        }
      });
      expect(waited).toBeGreaterThan(0);
      for (const t of trains) expect(t.arrivals).toBeGreaterThan(8);
    });
  }

  it('hold a waiting train on the track: before the bend, or following it if there is no room', () => {
    for (const last of [35, 30]) {
      const w = line([2, 60]);
      const side = row(w.map, Y + 1, 28, last);
      expect(w.buildRail([at(28), ...side, at(last)]).ok).toBe(true);
      const [a, b] = ids(w);
      train(w, 5, [b!, a!]); // 3 tiles
      run(w, 20);
      train(w, 5, [a!, b!]);
      const way = { layer: w.rails, width: W, heights: w.level };
      let waited = 0;
      let [x, y] = [0, 0];
      run(w, 500, () => {
        for (const t of w.vehicles) {
          if (!t.holding || !side.includes(t.tile)) continue;
          const p = carPlace(t, 0, way);
          const bend = w.rails[t.tile] !== 10;
          if (t.state === 'lost') {
            waited++;
            expect(bend).toBe(last === 30);
            // In the bend the engine has turned towards the main line and is not past the middle.
            if (bend) expect([Math.abs(p.dx) > 0.1 && p.dy < -0.1, Math.abs(p.x - (t.tile % W) - 0.5) < 0.3]).toEqual([true, true]);
          }
          // It rolls to its place without a jump.
          if (x > 0) expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(0.2);
          [x, y] = [p.x, p.y];
          return;
        }
        x = 0;
      });
      expect(waited).toBeGreaterThan(0);
    }
  });

  it('that are too short for a train are not used', () => {
    const w = line([2, 60]);
    expect(w.buildRail([at(30), ...row(w.map, Y + 1, 30, 31), at(31)]).ok).toBe(true);
    const [a, b] = ids(w);
    const t1 = train(w, 5, [b!, a!]); // 3 tiles
    run(w, 60);
    const t2 = train(w, 5, [a!, b!]);
    run(w, 200);
    expect(t1.holding || t2.holding).toBeFalsy();
  });

  it('keep a level crossing clear if there is room beside it', () => {
    const w = line([2, 60]);
    w.buildRoad(col(w.map, 34, 4, 18));
    expect(w.buildSiding(row(w.map, Y, 24, 36)).ok).toBe(true);
    const [a, b] = ids(w);
    train(w, 3, [b!, a!]);
    run(w, 20);
    train(w, 3, [a!, b!]);
    let waited = 0;
    run(w, 500, () => {
      for (const t of w.vehicles) {
        if (!t.holding || t.state !== 'lost') continue;
        waited++;
        for (const i of [t.tile, ...t.trail]) expect(w.roads[i]).toBe(0);
      }
    });
    expect(waited).toBeGreaterThan(0);
  });

  it('keep a busy line moving: three trains, three stations, two passing tracks and a depot', () => {
    const w = line([2, 30, 58]);
    expect(w.buildSiding(row(w.map, Y, 12, 20)).ok).toBe(true);
    expect(w.buildSiding(row(w.map, Y, 40, 48)).ok).toBe(true);
    const [a, b, c] = ids(w);
    const trains: Vehicle[] = [];
    for (const [k, route] of [[a!, c!], [c!, a!], [a!, b!, c!, b!]].entries()) {
      trains.push(train(w, 1 + k, route));
      run(w, 15);
    }
    // Every train gets somewhere in every half year, for four years.
    for (let half = 0; half < 8; half++) {
      const before = trains.map((t) => t.arrivals);
      run(w, 182);
      trains.forEach((t, k) => expect(t.arrivals).toBeGreaterThan(before[k]!));
    }
  });

  it('saved while a train waits, the game goes on in the same way', () => {
    const w = line([2, 60]);
    w.buildSiding(row(w.map, Y, 28, 35));
    const [a, b] = ids(w);
    const t = train(w, 3, [b!, a!]);
    run(w, 20);
    train(w, 3, [a!, b!]);
    for (let k = 0; k < 20000 && !w.vehicles.some((v) => v.holding && v.state === 'lost'); k++) w.step();
    expect(w.vehicles.some((v) => v.holding && v.state === 'lost')).toBe(true);
    const copy = loadGame(JSON.parse(JSON.stringify(saveGame(w))));
    for (let k = 0; k < 3000; k++) {
      w.step();
      copy.step();
    }
    expect(copy.vehicles.map((v) => [v.tile, v.arrivals])).toEqual(w.vehicles.map((v) => [v.tile, v.arrivals]));
    expect(t.arrivals).toBeGreaterThan(0);
  });
});
