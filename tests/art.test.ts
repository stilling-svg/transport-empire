import { describe, expect, it } from 'vitest';
import { HEADINGS } from '../src/art/kinds.ts';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { generateMap } from '../src/mapgen/generator.ts';
import { tutorialMap } from '../src/mapgen/tutorialMap.ts';
import { groundPieces, tileObject } from '../src/render/tilePictures.ts';
import { pointOnChain } from '../src/render/vehiclePath.ts';
import { MapView, type Rotation } from '../src/render/view.ts';
import { World } from '../src/sim/world.ts';
import { ExpandingBot, buildCoalLine } from './bot.ts';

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
    for (const t of ['road_depot', 'train_depot']) for (let r = 0; r < 4; r++) want.push(`${t}.${r}`);
    want.push('cross.5', 'cross.10', 'crossing.0', 'crossing.1', 'bridge.road.0', 'bridge.road.1', 'bridge.rail.0', 'bridge.rail.1');
    const cars = ['bus', 'van', 'coach', 'kestrel', 'falcon', 'swift', 'wagon.passengers', 'wagon.mail', 'wagon.food', 'wagon.planks'];
    for (const c of ['coal', 'grain', 'wood', 'food', 'planks', 'none']) cars.push(`truck.${c}`);
    for (const c of ['coal', 'grain', 'wood', 'none']) cars.push(`open.${c}`);
    for (const c of cars) for (let k = 0; k < HEADINGS; k++) want.push(`${c}.${k}`);
    expect(want.filter((n) => !frames.has(n))).toEqual([]);
  });
});

describe('vehicle movement', () => {
  const W = 8;
  const flat = new Uint8Array(W * W);

  it('runs straight and passes through tile centres', () => {
    const chain = [12, 11, 10];
    const p = pointOnChain(chain, 0.75, W, flat);
    expect(p.x).toBeCloseTo(3.75, 6);
    expect(p.y).toBeCloseTo(1.5, 6);
    expect(p.dx).toBeGreaterThan(0);
  });

  it('follows bends without jumps and turns a quarter circle', () => {
    // East along row 1, then south along column 4, then west along row 3.
    const chain = [27, 28, 20, 12, 11, 10];
    let last = pointOnChain(chain, chain.length - 1, W, flat);
    for (let d = chain.length - 1; d >= 0; d -= 0.02) {
      const p = pointOnChain(chain, d, W, flat);
      expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(0.03);
      expect(Math.hypot(p.dx, p.dy)).toBeCloseTo(1, 5);
      last = p;
    }
    const middle = pointOnChain(chain, 3, W, flat);
    expect(middle.dx).toBeCloseTo(middle.dy, 6); // halfway round the bend
  });

  it('climbs gradually', () => {
    const heights = new Uint8Array(W * W);
    heights[11] = 2;
    expect(pointOnChain([11, 10], 0.25, W, heights).h).toBeCloseTo(1.5, 6);
  });
});
