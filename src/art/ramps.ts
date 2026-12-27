/**
 * Ramps: roads and track that climb one step. They lie on the lower tile, and
 * its ground is tilted with them.
 *
 * Shapes: `f<high>.<low>` slopes evenly from the low side to the high side of a
 * tile (direction bits as in ground.ts); `h<sides>` is level in the middle and
 * climbs to every side in `sides`.
 */
import * as C from './colors.ts';
import { STEP, land, rail, railCrossing, road } from './ground.ts';
import { EDGE_CROSSINGS, TWINS } from './kinds.ts';
import { hash } from './models.ts';
import type { Material, Solid } from './raster.ts';

/** How far a point is from the side with this direction bit. */
const from = (bit: number, u: number, v: number): number => (bit === 1 ? v : bit === 2 ? 32 - u : bit === 4 ? 32 - v : u);
const OPPOSITE: Record<number, number> = { 1: 4, 2: 8, 4: 1, 8: 2 };
const BITS = [1, 2, 4, 8] as const;

export function rampShape(bits: number, high: number): string {
  const single = BITS.includes(high as 1);
  const low = bits & ~high;
  if (single && low === 0) return `f${high}.${OPPOSITE[high]}`;
  if (single && BITS.includes(low as 1)) return `f${high}.${low}`;
  return `h${high}`;
}

/** Height of the ramp from 0 to 1. */
function rise(shape: string): (u: number, v: number) => number {
  const [a, b] = shape.slice(1).split('.').map(Number) as [number, number?];
  if (shape[0] === 'f') {
    return (u, v) => {
      const [up, down] = [from(a, u, v), from(b!, u, v)];
      return down / Math.max(1e-6, up + down);
    };
  }
  const sides = BITS.filter((bit) => a & bit);
  return (u, v) => Math.max(0, ...sides.map((bit) => 1 - from(bit, u, v) / 16));
}

const bank: Material = (a, b) => [hash(Math.floor(a / 3), Math.floor(b / 2), 6) > 0.8 ? C.EARTH : C.MEADOW, -1.1 + (hash(Math.floor(a), Math.floor(b), 7) - 0.5) * 1.2];

/** The tilted surface of a tile, painted with `top`; `side` is what shows below it at the front. */
function surface(shape: string, top: Material, side: Material | null): Solid {
  const h = rise(shape);
  const z0 = (u: number, v: number): number => h(u, v) * STEP;
  return {
    box: [0, 0, 0, 32, 32, STEP],
    hit(o) {
      for (let z = STEP; z >= -0.2; z -= 0.2) {
        // Half a pixel wider than the tile, so no line shows where two tiles meet.
        const [p, q] = [o[0] + z, o[1] + z];
        if (p < -0.6 || q < -0.6 || p >= 32.6 || q >= 32.6) continue;
        const [u, v] = [Math.max(0, Math.min(31.99, p)), Math.max(0, Math.min(31.99, q))];
        if (z0(u, v) < z - 0.1) continue;
        // Well below the surface where the line of sight enters: the side of the ramp.
        if (z0(u, v) > z + 0.9) {
          const alongU = 32 - v < 32 - u;
          const texel = side && side(alongU ? u : v, z);
          return texel && { t: z, n: alongU ? [0, 1, 0] : [1, 0, 0], texel };
        }
        const [du, dv] = [(z0(Math.min(31.9, u + 1), v) - z0(Math.max(0.1, u - 1), v)) / 2, (z0(u, Math.min(31.9, v + 1)) - z0(u, Math.max(0.1, v - 1))) / 2];
        const l = Math.hypot(du, dv, 1);
        const texel = top(u, v);
        return texel && { t: z, n: [-du / l, -dv / l, 1 / l], texel };
      }
      return null;
    },
  };
}

/** All ramp pictures: the ground, and the road, street or track on it. */
export function ramps(): Array<{ name: string; solids: Solid[] }> {
  const out: Array<{ name: string; solids: Solid[] }> = [];
  const shapes = new Set<string>();
  for (let bits = 1; bits < 16; bits++) {
    for (let high = 1; high < 16; high++) {
      if ((high & ~bits) !== 0) continue;
      const shape = rampShape(bits, high);
      shapes.add(shape);
      const looks: Array<[string, Material]> = [[`road.${bits}`, road(bits, false)], [`street.${bits}`, road(bits, true)], [`rail.${bits}`, rail(bits, false)]];
      for (const line of [3, 6, 9, 12]) {
        const branch = bits & ~line;
        if ((bits & line) !== line || branch === 15 - line) continue;
        const name = branch ? `d${line}+${branch}` : `d${line}`;
        looks.push([`road.${name}`, road(bits, false, line)], [`street.${name}`, road(bits, true, line)], [`rail.${name}`, rail(bits, false, line)]);
      }
      for (const [pairs] of EDGE_CROSSINGS) if ((pairs[0] | pairs[1]) === bits) looks.push([`rail.x${pairs.join('-')}`, railCrossing(pairs)]);
      if (bits === 15) for (const pair of TWINS) looks.push([`rail.x${pair.join('-')}`, railCrossing(pair)]);
      for (const [name, mat] of looks) out.push({ name: `${name}.${shape}`, solids: [surface(shape, mat, null)] });
    }
  }
  for (const shape of shapes) {
    for (const kind of ['grass', 'paving', 'desert', 'rock'] as const) out.push({ name: `ramp.${kind}.${shape}`, solids: [surface(shape, land(kind, 0, 0), bank)] });
  }
  return out;
}
