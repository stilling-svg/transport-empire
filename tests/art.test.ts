import { describe, expect, it } from 'vitest';
import { BLENDS, FLAMES, GLOW_FRAMES, HEADINGS, ITEMS, PUMP_FRAMES, RAIL_BRIDGES, ROAD_BRIDGES } from '../src/art/kinds.ts';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { generateMap } from '../src/mapgen/generator.ts';
import { WaterKind } from '../src/mapgen/types.ts';
import { tutorialMap } from '../src/mapgen/tutorialMap.ts';
import { bridgeKind, groundPieces, tileObject } from '../src/render/tilePictures.ts';
import { carPlace, pointOnChain } from '../src/render/vehiclePath.ts';
import { MapView, type Rotation } from '../src/render/view.ts';
import { World } from '../src/sim/world.ts';
import { ExpandingBot, buildCoalLine } from './bot.ts';
import { col, flatMap, row, setWater } from './helpers.ts';

const frames = new Set(Object.keys(atlas.frames));

/** Names of pictures the map asks for that the atlas does not have. */
function missing(w: World): string[] {
  const out = new Set<string>();
  for (const r of [0, 1, 2, 3] as Rotation[]) {
    const view = new MapView(w.map.width, w.map.height, r);
    for (let v = 0; v < view.viewHeight; v++) {
      for (let u = 0; u < view.viewWidth; u++) {
        const names = groundPieces(w, view, u, v).map((p) => p[0]);
        const o = tileObject(w, view, u, v);
        if (o) names.push(o.name, `${o.name}.s`);
        // Low things may have no visible shadow.
        for (const n of names) if (!frames.has(n) && !n.endsWith('.s')) out.add(n);
      }
    }
  }
  return [...out];
}

describe('picture atlas', () => {
  it('has a picture for everything on every map type, from all four sides', () => {
    for (const preset of ['temperate', 'desert', 'jungle', 'mountains', 'islands'] as const) {
      const w = new World(generateMap(`art-${preset}`, { size: 'small', preset }));
      w.finance.money = 5e6;
      buildCoalLine(w, 1);
      const bot = new ExpandingBot(w);
      for (let m = 0; m < 13; m++) bot.monthly();
      expect(missing(w)).toEqual([]);
    }
    expect(missing(new World(tutorialMap()))).toEqual([]);
  });

  it('has every road and rail shape, stop, depot and vehicle', () => {
    const want: string[] = [];
    for (let b = 1; b < 16; b++) want.push(`road.${b}`, `street.${b}`, `rail.${b}`);
    for (const t of ['bus_stop', 'loading_bay', 'platform.house', 'platform.canopy', 'platform.plain']) want.push(`${t}.0`, `${t}.3`);
    for (let r = 0; r < 4; r++) {
      want.push(...['runway.0', 'runway.1', 'runway.2', 'apron', 'stand', 'tower', 'terminal', 'air_wing', 'fuel_yard', 'hangar'].map((n) => `${n}.${r}`));
    }
    for (const m of ['lapwing', 'cormorant', 'kittiwake']) for (let h = 0; h < 8; h++) want.push(`${m}.${h}`, `${m}.${h}.u`, `${m}.${h}.d`, `${m}.${h}.s`);
    for (const m of ['lapwing', 'cormorant']) for (let h = 0; h < 8; h++) for (const t of ['', '.u', '.d']) for (let p = 0; p < 3; p++) want.push(`${m}.${h}${t}.p${p}`);
    for (const k of [1, 2, 3]) want.push(`mammoth.coal.3.u@${k}`, `drover.none.0@${k}`, `sunliner.6@${k}`, `wayfarer.1.d@${k}`);
    for (const k of [1, 2, 3]) want.push(`bus_stop.0@${k}`, `loading_bay.3@${k}`, `road_depot.2@${k}`, `bus.5.u@${k}`, `coach.0@${k}`, `truck.none.1.d@${k}`, `truck.cars.7@${k}`, `truck.fuel.2@${k}`);
    for (let r = 0; r < 4; r++) {
      want.push(`store_in.${r}`, `store_in.${r}@2`, `forklift.${r}`);
      for (let ends = 0; ends < 4; ends++) want.push(`store.${ends}.${r}`, `store.${ends}.${r}.s`, `store.${ends}.${r}@1`, ...(r === 1 || r === 2 ? [`store_glow.${ends}.${r}`] : []));
      if (r === 0 || r === 3) for (const side of [0, 1]) for (let k = 0; k < 5; k++) want.push(`store_lit.${r}`, `shutter.${r}.${side}.${k}`);
    }
    for (const t of ['road_depot', 'train_depot']) for (let r = 0; r < 4; r++) want.push(`${t}.${r}`);
    for (const b of [3, 6, 9, 12]) want.push(`road.d${b}`, `street.d${b}`, `rail.d${b}`);
    want.push('cross.5', 'cross.10', 'crossing.0', 'crossing.1');
    for (let r = 0; r < 4; r++) want.push(`portal.road.${r}`, `portal.rail.${r}`);
    for (const r of [0, 3]) for (const part of ['mid', 'end']) want.push(`hall.${part}.${r}`, `hall_glass.${part}.${r}`);
    for (const part of ['bridge', 'bridge_front', 'pier']) {
      for (const r of [0, 3]) {
        for (const kind of ROAD_BRIDGES) want.push(`${part}.road.${kind}.${r}`);
        for (const kind of RAIL_BRIDGES) want.push(`${part}.rail.${kind}.${r}`);
      }
    }
    const cars = ['bus', 'van', 'coach', 'kestrel', 'falcon', 'swift', 'wagon.passengers', 'wagon.mail', 'wagon.food', 'wagon.planks', 'wagon.oil', 'wagon.fuel', 'open.ore', 'open.steel', 'carrier.cars', 'carrier.none'];
    for (const c of ['coal', 'grain', 'wood', 'food', 'planks', 'oil', 'fuel', 'ore', 'steel', 'cars', 'none']) cars.push(`truck.${c}`, `drover.${c}`, `mammoth.${c}`);
    for (const m of ['wayfarer', 'sunliner', 'dispatch', 'express', 'steel_carrier.cars', 'steel_carrier.none']) cars.push(m);
    for (const c of ['coal', 'grain', 'wood', 'ore', 'steel', 'none']) cars.push(`steel_open.${c}`);
    for (const c of ['passengers', 'mail', 'food', 'planks', 'oil', 'fuel']) cars.push(`steel_wagon.${c}`);
    for (const c of ['coal', 'grain', 'wood', 'none']) cars.push(`open.${c}`);
    for (const c of cars) for (let k = 0; k < HEADINGS; k++) for (const tilt of ['', '.u', '.d']) want.push(`${c}.${k}${tilt}`);
    for (let k = 1; k < PUMP_FRAMES; k++) for (let r = 0; r < 4; r++) want.push(`oil_field.${r}.${k}`);
    for (let k = 1; k < GLOW_FRAMES; k++) for (let r = 0; r < 4; r++) want.push(`steel_mill.${r}.${k}`);
    for (let r = 0; r < 4; r++) want.push(`ore_pit.${r}`, `ore_shovel.${r}.0`);
    for (let k = 0; k < FLAMES; k++) want.push(`flame.${k}`);
    for (const kind of BLENDS.slice(1)) for (let part = 0; part < 8; part++) want.push(`blend.${kind}.${part}`);
    for (const i of ITEMS) want.push(`item.${i}`);
    expect(want.filter((n) => !frames.has(n))).toEqual([]);
  });
});

describe('vehicle movement', () => {
  const W = 8;
  const heights0 = new Uint8Array(W * W);
  const flat = { layer: new Uint8Array(W * W), width: W, heights: heights0 };

  it('runs straight and passes through tile centres', () => {
    const chain = [12, 11, 10];
    const p = pointOnChain(chain, 0.75, flat);
    expect(p.x).toBeCloseTo(3.75, 6);
    expect(p.y).toBeCloseTo(1.5, 6);
    expect(p.dx).toBeGreaterThan(0);
  });

  it('follows bends without jumps and turns a quarter circle', () => {
    // East along row 1, then south along column 4, then west along row 3.
    const chain = [27, 28, 20, 12, 11, 10];
    let last = pointOnChain(chain, chain.length - 1, flat);
    for (let d = chain.length - 1; d >= 0; d -= 0.02) {
      const p = pointOnChain(chain, d, flat);
      expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(0.03);
      expect(Math.hypot(p.dx, p.dy)).toBeCloseTo(1, 5);
      last = p;
    }
    const middle = pointOnChain(chain, 3, flat);
    expect(middle.dx).toBeCloseTo(middle.dy, 6); // halfway round the bend
  });

  it('climbs gradually', () => {
    const heights = new Uint8Array(W * W);
    heights[11] = 2;
    expect(pointOnChain([11, 10], 0.25, { ...flat, heights }).h).toBeCloseTo(1.5, 6);
  });

  it('keeps every car of a train of any length moving evenly, also when it turns back', () => {
    for (let wagons = 1; wagons <= 11; wagons++) for (const diagonal of [false, true]) {
      const w = new World(flatMap(40, 40));
      w.finance.money = 1e7;
      // A line with a bend and a platform at each end.
      const line = [...row(w.map, 5, 1, 25), ...col(w.map, 25, 6, 30)];
      if (diagonal) {
        line.length = 14;
        for (let k = 1; k <= 10; k++) line.push((5 + k - 1) * 40 + 14 + k, (5 + k) * 40 + 14 + k);
        line.push(...col(w.map, 24, 16, 30));
      }
      expect(w.buildRail(line).ok).toBe(true);
      w.placeStation(row(w.map, 5, 1, 6));
      w.placeStation(col(w.map, diagonal ? 24 : 25, 25, 30));
      expect(w.placeDepot(6 * 40 + 12, 'rail').ok).toBe(true);
      const depot = [...w.depots.values()][0]!;
      const train = w.buyTrain(depot.id, 'coal', wagons)!;
      w.setRoute(train.id, [...w.stops.values()].map((s) => ({ stopId: s.id, fullLoad: false })));
      let last: Array<{ x: number; y: number }> = [];
      for (let t = 0; t < 4000 && train.arrivals < 4; t++) {
        w.step();
        train.reliability = 1;
        train.brokenTicks = 0;
        const now = Array.from({ length: wagons + 1 }, (_, k) => carPlace(train, k, { layer: w.rails, width: 40, heights: w.map.heights }));
        if (train.arrivals > 0) {
          for (let k = 0; k <= wagons; k++) {
            // Turning back swaps the locomotive to the other end.
            const from = [last[k]!, last[wagons - k]!].map((q) => Math.hypot(q.x - now[k]!.x, q.y - now[k]!.y));
            const step = train.pathIndex === 0 ? Math.min(...from) : from[0]!;
            expect(step, `${wagons} wagons, car ${k}, tick ${t}`).toBeLessThan(0.2);
            if (k > 0) {
              const gap = Math.hypot(now[k]!.x - now[k - 1]!.x, now[k]!.y - now[k - 1]!.y);
              expect(gap, `${wagons} wagons, gap before car ${k}, tick ${t}`).toBeGreaterThan(0.35);
              expect(gap).toBeLessThan(0.51);
            }
          }
        }
        last = now;
      }
      expect(train.arrivals).toBe(4);
    }
  });
});

describe('bridges', () => {
  /** A river of `wide` tiles from x = 8, with a road and a railway across it on every other row. */
  function crossed(wide: number): World {
    const map = flatMap(24, 24);
    for (let y = 0; y < 24; y++) for (let x = 8; x < 8 + wide; x++) setWater(map, x, y, WaterKind.River);
    const w = new World(map);
    w.finance.money = 1e7;
    for (let y = 1; y < 23; y += 2) {
      if (y % 4 === 1) w.buildRoad(row(map, y, 6, 12));
      else w.buildRail(row(map, y, 6, 12));
    }
    return w;
  }

  it('come in different kinds', () => {
    const w = crossed(1);
    const kinds = new Set<string>();
    for (let y = 1; y < 23; y += 2) kinds.add(bridgeKind(w, y * 24 + 8));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });

  it('look the same from end to end', () => {
    const w = crossed(3);
    for (let y = 1; y < 23; y += 2) expect(new Set([8, 9, 10].map((x) => bridgeKind(w, y * 24 + x))).size).toBe(1);
  });

  it('are masonry near a town', () => {
    const w = crossed(1);
    w.map.towns.push({ id: 0, name: 'Ashby', x: 6, y: 12, population: 400 });
    for (const y of [5, 9, 13, 17]) expect(['stone', 'brick']).toContain(bridgeKind(w, y * 24 + 8));
    expect(bridgeKind(w, 11 * 24 + 8)).toBe('stone');
  });

  it('have a railing in front of the traffic', () => {
    const w = crossed(1);
    const view = new MapView(24, 24, 0);
    expect(tileObject(w, view, 8, 5)).toMatchObject({ front: 'u' });
    expect(tileObject(w, view, 7, 5)).toBeNull();
  });
});
