/**
 * Where the masts of the power lines stand and how the wires hang. Lines run
 * from tile to tile; a mast stands on every second one, so a line drawn in
 * steps looks like a straight diagonal. There are no masts on roads, track or
 * buildings: the wires go over them.
 */
import { MASTS, WIRE } from '../art/kinds.ts';
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS } from '../sim/constants.ts';
import { hasTransformer } from '../sim/power.ts';
import type { World } from '../sim/world.ts';
import { HEIGHT_STEP, TILE_H, TILE_W } from './iso.ts';
import { pitsOf } from './pits.ts';
import { groundHeight } from './slopes.ts';
import type { MapView } from './view.ts';

const degree = (bits: number): number => DIRS.filter((d) => bits & d.bit).length;

export function hasMast(world: World, i: number): boolean {
  const bits = world.power[i]!;
  if (bits === 0 || world.roads[i] !== 0 || world.rails[i] !== 0 || world.map.occupant[i] !== Occupant.None || world.depotAt[i]! >= 0 || world.quays.has(i)) return false;
  if (hasTransformer(world, i)) return true;
  const { width } = world.map;
  return (degree(bits) !== 2 || (i % width + Math.floor(i / width)) % 2 === 0) && !pitsOf(world).has(i);
}

const isBuilding = (world: World, i: number): boolean => world.map.occupant[i] !== Occupant.None && world.roads[i] === 0;

/** The masts (or the house at the end) that the wires go to from a mast. */
export function wiresFrom(world: World, i: number): number[] {
  const { width, height } = world.map;
  const step = (a: number, d: (typeof DIRS)[number]): number => {
    if (a < 0) return -1;
    const x = (a % width) + d.dx;
    const y = Math.floor(a / width) + d.dy;
    return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x;
  };
  const out: number[] = [];
  /** A wire to a house or power station next to where a line ends. */
  const beside = (end: number): void => {
    if (out.some((j) => isBuilding(world, j))) return;
    const corners = DIRS.map((d, k) => step(step(end, d), DIRS[(k + 1) % 4]!));
    const side = [...DIRS.map((d) => step(end, d)), ...corners].find((j) => {
      if (j < 0 || world.power[j] !== 0 || !isBuilding(world, j)) return false;
      return world.map.occupant[j] === Occupant.Town || world.map.industries[world.map.occupantId[j]!]?.type === 'power_station';
    });
    if (side !== undefined) out.push(side);
  };
  for (const first of DIRS) {
    if ((world.power[i]! & first.bit) === 0) continue;
    let d: (typeof DIRS)[number] | undefined = first;
    let at = i;
    for (let n = 0; d && n < world.size; n++) {
      at = step(at, d);
      if (at < 0 || at === i) break;
      if (hasMast(world, at)) {
        out.push(at);
        break;
      }
      const from: number = d.opposite;
      d = DIRS.find((q) => q.bit !== from && (world.power[at]! & q.bit) !== 0);
      if (!d && isBuilding(world, at)) out.push(at);
      else if (!d) beside(at); // the line ends on a street
    }
  }
  // The last mast hands the power to the house or power station beside it.
  if (degree(world.power[i]!) === 1) beside(i);
  return out;
}

/** Middle of a tile in view space. */
function middle(world: World, view: MapView, i: number): { u: number; v: number } {
  const { width } = world.map;
  return view.pointToView((i % width) + 0.5, Math.floor(i / width) + 0.5);
}

/** Which way a mast faces in the view: along the wires, or halfway round a bend. */
export function mastFacing(world: World, view: MapView, i: number): number {
  const at = middle(world, view, i);
  const ways = wiresFrom(world, i).map((j) => {
    const p = middle(world, view, j);
    const l = Math.hypot(p.u - at.u, p.v - at.v) || 1;
    return [(p.u - at.u) / l, (p.v - at.v) / l] as const;
  });
  let [du, dv] = ways[0] ?? [1, 0];
  let best = 0;
  for (const a of ways) {
    for (const b of ways) {
      const l = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (l > best + 1e-6) [best, du, dv] = [l, a[0] - b[0], a[1] - b[1]];
    }
  }
  return ((Math.round((Math.atan2(dv, du) / Math.PI) * MASTS) % MASTS) + MASTS) % MASTS;
}

/** The wires as lines in world pixels: x, y, x, y ... for each piece that can be seen. */
export function wireLines(world: World, view: MapView): number[][] {
  const { map } = world;
  const base = (i: number): number => (groundHeight(world, i) - (map.water[i] !== WaterKind.None ? 0.5 : 0)) * HEIGHT_STEP;
  const hidden = (u: number, v: number, z: number): boolean => {
    for (let t = 0.5; t <= 5; t += 0.5) {
      const [a, b] = [Math.floor(u + t), Math.floor(v + t)];
      if (a >= view.viewWidth || b >= view.viewHeight) return false;
      const p = view.fromView(a, b);
      if (groundHeight(world, p.y * map.width + p.x) * HEIGHT_STEP > z + t * TILE_H) return true;
    }
    return false;
  };
  const out: number[][] = [];
  for (let i = 0; i < world.size; i++) {
    if (world.power[i] === 0 || !hasMast(world, i)) continue;
    const a = middle(world, view, i);
    const angle = (mastFacing(world, view, i) * Math.PI) / MASTS;
    const arm = [-Math.sin(angle) * WIRE.side, Math.cos(angle) * WIRE.side] as const;
    for (const j of wiresFrom(world, i)) {
      const mast = hasMast(world, j);
      if (mast && j < i) continue; // drawn from the other end
      const b = middle(world, view, j);
      let [eu, ev] = [arm[0] * 0.3, arm[1] * 0.3];
      if (mast) {
        const end = (mastFacing(world, view, j) * Math.PI) / MASTS;
        [eu, ev] = [-Math.sin(end) * WIRE.side, Math.cos(end) * WIRE.side];
        if (eu * arm[0] + ev * arm[1] < 0) [eu, ev] = [-eu, -ev];
      }
      const [za, zb] = [base(i) + WIRE.height, base(j) + (mast ? WIRE.height : WIRE.house)];
      const far = Math.hypot(b.u - a.u, b.v - a.v);
      for (const s of [-1, 1]) {
        let piece: number[] = [];
        const steps = 6;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const u = a.u + s * arm[0] + (b.u + s * eu - a.u - s * arm[0]) * t;
          const v = a.v + s * arm[1] + (b.v + s * ev - a.v - s * arm[1]) * t;
          const z = za + (zb - za) * t - Math.min(5, far * 0.9) * 4 * t * (1 - t);
          if (hidden(u, v, z)) {
            if (piece.length > 2) out.push(piece);
            piece = [];
          } else piece.push((u - v) * (TILE_W / 2), (u + v) * (TILE_H / 2) - z);
        }
        if (piece.length > 2) out.push(piece);
      }
    }
  }
  return out;
}
