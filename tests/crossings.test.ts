import { describe, expect, it } from 'vitest';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { isGreen, signalsOf } from '../src/render/signals.ts';
import { groundPieces } from '../src/render/tilePictures.ts';
import { crossingAt, refreshTurns, turnsAt } from '../src/render/trackCrossings.ts';
import { carPlace, pointOnChain } from '../src/render/vehiclePath.ts';
import { MapView } from '../src/render/view.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { World } from '../src/sim/world.ts';
import { col, flatMap, row } from './helpers.ts';

const W = 40;
const at = (x: number, y: number): number => y * W + x;
/** A diagonal: `n` steps down and to the right (or left). */
const stairs = (x: number, y: number, n: number, dx: 1 | -1): number[] => {
  const out = [at(x, y)];
  for (let k = 0; k < n; k++) {
    x += dx;
    out.push(at(x, y));
    y++;
    out.push(at(x, y));
  }
  return out;
};
const names = new Set(Object.keys((atlas as { frames?: object }).frames ?? atlas));

function open(): World {
  const w = new World(flatMap(W, W));
  w.finance.money = 1e8;
  return w;
}
const lay = (w: World, ...lines: number[][]): World => {
  for (const l of lines) expect(w.buildRail(l).ok).toBe(true);
  return w;
};

/** Checks that something following `line` over the map keeps to one straight line from start to end. */
function straight(w: World, line: readonly number[]): void {
  const way = { layer: w.rails, width: W, heights: w.level, crosses: true };
  const chain = [...line].reverse();
  const points = Array.from({ length: (chain.length - 3) * 10 }, (_, k) => pointOnChain(chain, 1.5 + k / 10, way));
  const [p, q] = [points[0]!, points[points.length - 1]!];
  const l = Math.hypot(q.x - p.x, q.y - p.y);
  points.forEach((r, k) => {
    expect(Math.abs((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / l).toBeLessThan(1e-6);
    if (k > 0) expect(Math.hypot(r.x - points[k - 1]!.x, r.y - points[k - 1]!.y)).toBeLessThan(0.11);
  });
}

/** Every picture of the ground exists, from all four sides. */
function pictures(w: World): string[] {
  const out: string[] = [];
  for (const r of [0, 1, 2, 3] as const) {
    const view = new MapView(W, W, r);
    for (let u = 0; u < W; u++) for (let v = 0; v < W; v++) for (const [n] of groundPieces(w, view, u, v)) if (n.startsWith('rail')) out.push(n);
  }
  expect(out.filter((n) => !names.has(n))).toEqual([]);
  return out;
}

describe('tracks across each other', () => {
  it('straight over straight: drawn as a cross, and trains go straight on', () => {
    const [a, b] = [row({ width: W } as never, 14, 6, 30), col({ width: W } as never, 14, 6, 24)];
    const w = lay(open(), a, b);
    expect(crossingAt(w.rails, W, at(14, 14))).toEqual([5, 10]);
    straight(w, a);
    straight(w, b);
    expect(pictures(w)).toContain('rail.15');
  });

  it('a diagonal over a straight track, both ways round', () => {
    for (const dx of [1, -1] as const) {
      for (const across of [row({ width: W } as never, 14, 6, 30), col({ width: W } as never, 20, 6, 30)]) {
        const d = stairs(20 - dx * 5, 9, 12, dx);
        const w = lay(open(), across, d);
        const on = [...new Set([...across, ...d])].filter((i) => crossingAt(w.rails, W, i));
        expect(on.length).toBe(2);
        straight(w, across);
        straight(w, d.slice(1));
        expect(pictures(w).filter((n) => n.startsWith('rail.x')).length).toBe(8);
      }
    }
  });

  it('two diagonals', () => {
    for (const shift of [0, 1, 2, 3]) {
      const [a, b] = [stairs(10, 10, 10, 1), stairs(20 + shift, 10, 10, -1)];
      const w = lay(open(), a, b);
      expect(a.filter((i) => b.includes(i)).length).toBe(2);
      for (const i of a.filter((t) => b.includes(t))) expect(crossingAt(w.rails, W, i)).not.toBeNull();
      straight(w, a.slice(1));
      straight(w, b.slice(1));
      expect(pictures(w).filter((n) => n.startsWith('rail.x')).length).toBe(8);
    }
  });

  it('switches stay switches', () => {
    const main = row({ width: W } as never, 14, 6, 30);
    // Passing tracks on both sides that begin next to each other.
    const w = lay(open(), main, [at(12, 14), at(12, 13), at(13, 13), at(14, 13), at(15, 13), at(15, 14)], [at(13, 14), at(13, 15), at(14, 15), at(15, 15), at(16, 15), at(16, 14)]);
    for (const i of main) expect(crossingAt(w.rails, W, i)).toBeNull();
    // A diagonal that joins a straight track.
    const j = lay(open(), main, stairs(10, 9, 5, 1));
    for (const i of main) expect(crossingAt(j.rails, W, i)).toBeNull();
  });

  it('crossings on slopes have pictures too', () => {
    const w = open();
    for (let y = 0; y < W; y++) for (let x = 20; x < W; x++) w.map.heights[at(x, y)] = w.level[at(x, y)] = 2;
    for (let k = 0; k < 4; k++) lay(w, stairs(12 + k, 10, 8, 1));
    lay(w, row(w.map, 14, 6, 30));
    pictures(w);
  });

  it('a curve is drawn where a train turns, and goes when no train uses it', () => {
    const w = lay(open(), row(open().map, 14, 6, 30), col(open().map, 14, 6, 24));
    expect(w.placeStation(row(w.map, 14, 6, 8)).ok).toBe(true);
    expect(w.placeStation(col(w.map, 14, 22, 24)).ok).toBe(true);
    expect(w.placeDepot(at(10, 13), 'rail').ok).toBe(true);
    refreshTurns(w);
    expect(turnsAt(w, at(14, 14))).toEqual([]);
    const t = w.buyTrain([...w.depots.keys()][0]!, 'coal', 2)!;
    expect(w.setRoute(t.id, [...w.stops.keys()]).ok).toBe(true);
    const changed: number[] = [];
    for (let k = 0; k < 40 * TICKS_PER_DAY; k++) {
      w.step();
      changed.push(...refreshTurns(w));
    }
    expect(changed).toEqual([at(14, 14)]);
    expect(turnsAt(w, at(14, 14))).toEqual([12]); // west and south
    expect(pictures(w).some((n) => /^rail\.x5-10\+\d+$/.test(n))).toBe(true);
    w.vehicles.length = 0;
    w.tick += 500 * TICKS_PER_DAY;
    expect(refreshTurns(w)).toEqual([at(14, 14)]);
    expect(turnsAt(w, at(14, 14))).toEqual([]);
  });
});

describe('signals at passing tracks', () => {
  it('stand at both ends of both tracks, on the ground beside the rails', () => {
    const w = lay(open(), row(open().map, 14, 2, 36));
    expect(signalsOf(w)).toEqual([]);
    expect(w.buildSiding([...row(w.map, 14, 14, 23), at(23, 15)]).ok).toBe(true);
    const signals = signalsOf(w);
    expect(signals.map((s) => s.tile).sort((a, b) => a - b)).toEqual([at(15, 14), at(22, 14), at(14, 15), at(23, 15)].sort((a, b) => a - b));
    const way = { layer: w.rails, width: W, heights: w.level, crosses: true };
    for (const s of signals) {
      expect(isGreen(w, s)).toBe(true);
      // Clear of the trains on its own track.
      const chain = [s.out, ...s.track];
      for (let d = 0; d < 2; d += 0.05) {
        const p = pointOnChain(chain, d, way);
        expect(Math.hypot(p.x - s.x, p.y - s.y)).toBeGreaterThan(0.25);
      }
    }
  });

  it('are red for the train that waits and green for the one that may go', () => {
    const w = lay(open(), row(open().map, 14, 2, 36));
    for (const x of [3, 34]) expect(w.placeStation(row(w.map, 14, x, x + 2)).ok).toBe(true);
    expect(w.placeDepot(at(7, 13), 'rail').ok).toBe(true);
    expect(w.buildSiding([...row(w.map, 14, 14, 23), at(23, 15)]).ok).toBe(true);
    const [a, b] = [...w.stops.keys()] as [number, number];
    const depot = [...w.depots.keys()][0]!;
    w.setRoute(w.buyTrain(depot, 'coal', 3)!.id, [b, a]);
    for (let k = 0; k < 20 * TICKS_PER_DAY; k++) w.step();
    w.setRoute(w.buyTrain(depot, 'coal', 3)!.id, [a, b]);
    const signals = signalsOf(w);
    let [red, green] = [0, 0];
    for (let k = 0; k < 300 * TICKS_PER_DAY; k++) {
      w.step();
      for (const v of w.vehicles) {
        // The signal at the end of the track the train is on, for its direction.
        const s = signals.find((q) => {
          const i = q.track.indexOf(v.tile);
          return i >= 0 && v.trail.length > 0 && q.track.indexOf(v.trail[0]!) > i;
        });
        if (!s) continue;
        if (v.holding && v.state === 'lost') {
          expect(isGreen(w, s)).toBe(false);
          red++;
        } else if (v.state === 'driving' && !v.holding) {
          expect(isGreen(w, s)).toBe(true);
          green++;
        }
      }
      // Never green at both tracks of one end while a train has the switch.
      for (const out of new Set(signals.map((s) => s.out))) {
        if (w.railReserved[out]! >= 0) expect(signals.filter((s) => s.out === out && isGreen(w, s)).length).toBeLessThan(2);
      }
    }
    expect(red).toBeGreaterThan(0);
    expect(green).toBeGreaterThan(0);
  });

  it('a train keeps to the track where a diagonal crosses its line', () => {
    const w = lay(open(), row(open().map, 14, 2, 36), stairs(12, 9, 12, 1));
    for (const x of [3, 34]) expect(w.placeStation(row(w.map, 14, x, x + 2)).ok).toBe(true);
    expect(w.placeDepot(at(7, 13), 'rail').ok).toBe(true);
    const t = w.buyTrain([...w.depots.keys()][0]!, 'coal', 4)!;
    expect(w.setRoute(t.id, [...w.stops.keys()].reverse()).ok).toBe(true);
    const way = { layer: w.rails, width: W, heights: w.level, crosses: true };
    for (let k = 0; k < 60 * TICKS_PER_DAY; k++) {
      w.step();
      if (t.arrivals === 0 || t.goingToDepot) continue;
      const cars = Array.from({ length: 5 }, (_, c) => carPlace(t, c, way));
      for (const p of cars) expect(p.y).toBeCloseTo(14.5, 6);
      for (let c = 1; c < 5; c++) expect(Math.abs(cars[c]!.x - cars[c - 1]!.x)).toBeCloseTo(0.5, 5);
    }
  });
});
