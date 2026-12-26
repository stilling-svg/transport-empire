/** The iron ore mine, the steel mill, the car factory, and what carries ore, steel and new cars. */
import * as C from './colors.ts';
import { GLOW_FRAMES } from './kinds.ts';
import { hash, plain, townCar } from './models.ts';
import { barrel, box, column, ellipsoid, face, gable, place, type Material, type Ramp, type Solid } from './raster.ts';

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const brickOf = (r: Ramp): Material => (a, b) => [r, (hash(Math.floor((a + Math.floor(b / 2) * 2) / 4), Math.floor(b / 2), 6) - 0.5) * 1.1];
const brick = brickOf(C.BRICK);
const boards: Material = (a, b) => [C.WOOD, mod(b, 3) < 0.9 ? -0.9 : (hash(Math.floor(a / 5), Math.floor(b / 3), 7) - 0.5) * 0.7];
/** Corrugated iron. */
const sheets = (r: Ramp, l = 0): Material => (a, b) => [r, l + (mod(a, 3) < 0.9 ? -0.8 : 0) + (hash(Math.floor(a / 6), Math.floor(b / 7), 8) > 0.8 ? -0.5 : 0)];
const heapOf = (r: Ramp, s: number): Material => (a, b) => [r, (hash(Math.floor(a), Math.floor(b), s) - 0.4) * 2.6];
/** Tall windows in a wall, some of them lit. */
const glazed = (wall: Material, step: number, low: number, high: number): Material => (a, b, ...rest) => {
  if (b < low || b > high || mod(a, step) < step * 0.4) return wall(a, b, ...rest);
  if (mod(b - low, 3.4) < 0.6) return [C.IRON, 1.4];
  return hash(Math.floor(a / step), Math.floor((b - low) / 3.4), 9) > 0.7 ? [C.GLOW, 1] : [C.GLASS, 0.9];
};

function bar(from: readonly [number, number, number], to: readonly [number, number, number], half: number, mat: Material): Solid[] {
  const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / 1.1));
  const out: Solid[] = [];
  for (let k = 0; k <= n; k++) {
    const [u, v, z] = [0, 1, 2].map((i) => from[i]! + ((to[i]! - from[i]!) * k) / n) as [number, number, number];
    out.push(...box(u - half, v - half, z - half, u + half, v + half, z + half, mat));
  }
  return out;
}

/** Iron ore mine on 2x2 tiles: a steel headframe, a crusher house, a conveyor to the loading bunker, and red heaps. */
export function ironMine(): Solid[] {
  const steel = plain(C.STEEL, 0.4);
  const out: Solid[] = [];
  // The headframe: four legs that meet at the top, two long stays and one big wheel.
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) out.push(...bar([16 + a * 7, 17 + b * 6, 0], [16 + a * 3, 17 + b * 3, 42], 0.8, steel));
  out.push(...bar([34, 14, 0], [18, 14.5, 42], 0.9, steel), ...bar([34, 20, 0], [18, 19.5, 42], 0.9, steel));
  for (const z of [11, 22, 33]) {
    const r = 7 - (z / 42) * 4;
    out.push(...box(16 - r, 17 - r, z, 16 + r, 17 - r + 1, z + 1, steel), ...box(16 - r, 17 + r - 1, z, 16 + r, 17 + r, z + 1, steel));
    out.push(...box(16 - r, 17 - r, z, 17 - r, 17 + r, z + 1, steel), ...box(15 + r, 17 - r, z, 16 + r, 17 + r, z + 1, steel));
  }
  out.push(...box(11, 12, 42, 21, 22, 43.4, boards));
  const spokes: Material = (x, y) => {
    const d = Math.hypot(x, y);
    if (d > 5.6 || d < 1.5) return [C.COMPANY, 0.6];
    return Math.abs(x) < 0.7 || Math.abs(y) < 0.7 || Math.abs(Math.abs(x) - Math.abs(y)) < 0.7 ? [C.COMPANY, 0.1] : null;
  };
  out.push(barrel(15.8, 18.2, 16, 49, 7, false, plain(C.COMPANY, 0.6), spokes));
  // Winding house.
  const wall = glazed(brickOf(C.CREAM), 6, 4, 11);
  out.push(...box(37, 7, 0, 58, 24, 15, { top: plain(C.ROOF_SLATE), v: wall, u: wall }));
  out.push(...gable(37, 7, 58, 24, 15, 7, true, (a) => [C.ROOF_SLATE, mod(a, 4) < 0.8 ? -0.9 : 0], brickOf(C.CREAM), 1.5));
  out.push(column(54, 9.5, 8, 40, 2.8, 2.1, (_a, b) => [b > 25 && b < 29 ? C.CREAM : C.BRICK, 0.2]), column(54, 9.5, 40, 41.6, 2.6, 2.6, plain(C.IRON), plain(C.COAL)));
  // The conveyor from the shaft up to the bunker on stilts.
  const rusty = sheets(C.ORE, 0.6);
  out.push(...bar([19, 27, 7], [37, 45, 21], 2, rusty));
  for (const [u, v, h] of [[25, 33, 10], [31, 39, 15]] as const) out.push(...box(u, v, 0, u + 1, v + 1, h, steel));
  for (const u of [37, 55]) for (const v of [38, 53]) out.push(...box(u, v, 0, u + 2, v + 2, 10, steel));
  out.push(...box(36, 37, 10, 58, 56, 24, { top: rusty, v: rusty, u: rusty }), ...gable(36, 37, 58, 56, 24, 5, true, sheets(C.STEEL), rusty, 1.2));
  for (const u of [42, 50]) out.push(...box(u, 45, 7.4, u + 4, 49, 10, plain(C.IRON, 1)));
  out.push(column(47, 47, 0, 4.4, 6, 1, heapOf(C.ORE, 11)));
  // Heaps of ore, and a row of tipping wagons.
  out.push(column(12, 47, 0, 11.5, 10.5, 1, heapOf(C.ORE, 12)), column(24, 56, 0, 6.5, 6.5, 0.6, heapOf(C.ORE, 13)), column(6, 33, 0, 5, 4.6, 0.6, heapOf(C.ROCK, 14)));
  for (const u of [22.5, 29.5]) out.push(...box(u, 28, 1, u + 5.6, 32, 4.4, plain(C.GREEN, 0.4)), ellipsoid(u + 2.8, 30, 4.4, 2.6, 1.6, heapOf(C.ORE, 15)));
  return out;
}

/** Colour of hot steel; `k` 0 is cold. */
const hot = (k: number, a: number, b: number, s: number): [Ramp, number] =>
  k === 0 ? [C.IRON, 0.8 + (hash(Math.floor(a), Math.floor(b), s) - 0.5)] : [hash(Math.floor(a / 1.5), Math.floor(b / 1.5), s + k * 7) > 0.62 ? C.COMPANY : C.GLOW, [0, 1.6, 2.6, 0.9][k % 4]! + (hash(Math.floor(a), Math.floor(b), s + k) - 0.5)];

/** Steel mill on 2x2 tiles: blast furnace with its hoist and hot stoves, and the casting hall. `k` 1-3 are moments with glowing steel, 0 is cold. */
export function steelMill(k: number): Solid[] {
  const out: Solid[] = [];
  const shell: Material = (a, b) => [mod(b, 9) < 1.2 ? C.IRON : C.ORE, (mod(b, 9) < 1.2 ? 1.6 : 0.2) + (mod(a + Math.floor(b / 9) * 4, 8) < 0.6 ? -0.6 : 0)];
  // The furnace gets wider, then narrower, with a gangway and pipes at the top.
  out.push(column(17, 17, 0, 9, 9.5, 9.5, brick), column(17, 17, 9, 22, 8, 9.4, shell), column(17, 17, 22, 50, 9.4, 5.6, shell));
  out.push(column(17, 17, 50, 51.4, 8, 8, plain(C.GOLD, 0.2)), column(17, 17, 51.4, 58, 4, 3, plain(C.IRON, 1.4)));
  out.push(...box(12, 15.6, 58, 22, 18.4, 60, plain(C.STEEL, 0.6)), column(12.6, 17, 48, 64, 1.1, 1.1, plain(C.IRON, 1.6)), column(21.4, 17, 48, 64, 1.1, 1.1, plain(C.IRON, 1.6)));
  // The slanting hoist that fills it from the bunkers.
  out.push(...bar([17, 57, 2], [17, 24, 53], 1.7, (a, b) => [mod(a + b, 3) < 1 ? C.IRON : C.STEEL, 0.4]));
  for (const [v, h] of [[46, 17], [36, 33]] as const) for (const u of [14.6, 18.4]) out.push(...box(u, v, 0, u + 1, v + 1, h, plain(C.IRON, 1.4)));
  out.push(...box(14.6, 38, 31, 19.4, 42, 34.6, plain(C.COMPANY, 0.4)));
  // Three hot stoves with domes, and the gas main.
  for (const u of [33, 43.5, 54]) {
    out.push(column(u, 9, 0, 33, 4.5, 4.5, (_a, b) => [C.STEEL, 0.2 + (mod(b, 6) < 0.8 ? -1 : 0)]), ellipsoid(u, 9, 33, 4.5, 4, plain(C.STEEL, 0.8)));
    out.push(column(u, 9, 24, 26, 4.8, 4.8, plain(C.COMPANY, 0.4)));
  }
  out.push(barrel(20, 56, 15, 29, 1.6, true, plain(C.STEEL, 0.6), plain(C.STEEL)));
  // The casting hall with a lantern roof and a wide gate in front and at the side.
  const wall = glazed(brick, 5.5, 9, 18);
  const front: Material = (a, b, ...rest) => (a > 9 && a < 21 && b < 13 ? (a < 10 || a > 20 || b > 12 ? [C.IRON, 1.4] : hot(k, a, b, 21)) : wall(a, b, ...rest));
  out.push(...box(27, 20, 0, 60, 45, 22, { top: plain(C.ROOF_SLATE), v: front, u: front }), ...gable(27, 20, 60, 45, 22, 7, true, (a) => [C.ROOF_SLATE, mod(a, 4) < 0.8 ? -0.9 : 0], brick, 1.4));
  const lantern: Material = (a) => (mod(a, 4) < 1 ? [C.IRON, 1.4] : k === 0 ? [C.GLASS, 0.8] : [C.GLOW, 0.4 + (k % 2)]);
  out.push(...box(32, 29.5, 27, 55, 35.5, 32, { top: plain(C.ROOF_SLATE, 0.6), v: lantern, u: lantern }));
  for (const u of [39, 52]) out.push(column(u, 24, 24, 62, 2.8, 2, (_a, b) => (b > 32 ? [C.COMPANY, 0] : [C.BRICK, 0.2])), column(u, 24, 62, 63.6, 2.6, 2.6, plain(C.IRON), plain(C.COAL)));
  // The runner of molten iron from the furnace, and slabs cooling in the yard.
  out.push(face([[25, 26.4, 0.2], [27.4, 26.4, 0.2], [27.4, 47, 0.2], [25, 47, 0.2]], (a, b) => hot(k, a, b, 22), [0, 0, 1]));
  for (const [n, u] of [31, 38, 45, 52].entries()) {
    const skin: Material = (a, b) => (n === (k + 1) % 4 || k === 0 ? [C.STEEL, 0.4] : hot(k, a, b, 23 + n));
    out.push(...box(u, 50, 0, u + 4.4, 59, 2.6, plain(C.STEEL, 0.4)), ...box(u, 50, 2.6, u + 4.4, 59, 4.4, skin));
  }
  // Coal and ore ready for the hoist.
  out.push(column(7, 50, 0, 7.5, 6, 0.6, heapOf(C.COAL, 24)), column(7, 38, 0, 7, 5.6, 0.6, heapOf(C.ORE, 25)), column(25, 56, 0, 4.4, 4, 0.6, heapOf(C.ORE, 26)));
  return out;
}
export const turnedMill = (k: number, r: number): Solid[] => place(steelMill(k % GLOW_FRAMES), 0, 0, 0, r, 32);

/** Car factory on 2x2 tiles: a hall with a saw-tooth roof, a white office with a clock, and new cars in rows. */
export function carFactory(): Solid[] {
  const out: Solid[] = [];
  const wall = glazed(brick, 6, 5, 13);
  out.push(...box(4, 5, 0, 44, 33, 16, { top: plain(C.ROOF_SLATE), v: wall, u: wall }));
  // Each tooth: glass that faces one way, slate that slopes down the other.
  for (const u of [4, 14, 24, 34]) {
    const pane: Material = (a, b) => (mod(a, 4) < 0.8 || b < 0.8 ? [C.IRON, 1.6] : [C.GLASS, 1.8]);
    const end: Material = brick;
    out.push(face([[u + 9.9, 5, 16], [u + 9.9, 33, 16], [u + 9.9, 33, 23], [u + 9.9, 5, 23]], pane, [1, 0, 0]));
    out.push(face([[u, 5, 16], [u, 33, 16], [u + 9.9, 33, 23], [u + 9.9, 5, 23]], (a) => [C.ROOF_SLATE, 0.5 + (mod(a, 4) < 0.8 ? -0.9 : 0)], [-7, 0, 9.9]));
    for (const [v, s] of [[33, 1], [5, -1]] as const) out.push(face([[u, v, 16], [u + 9.9, v, 16], [u + 9.9, v, 23], [u + 9.8, v, 23]], end, [0, s, 0]), face([[u, v, 16], [u + 9.9, v, 16], [u + 9.9, v, 23], [u, v, 16.1]], end, [0, s, 0]));
  }
  // The office with its clock tower.
  const smart = glazed(plain(C.CREAM, 0.5), 5, 3, 16);
  out.push(...box(46, 5, 0, 60, 27, 20, { top: plain(C.PAVING, 0.4), v: smart, u: smart }), ...box(45.4, 4.4, 20, 60.6, 27.6, 21.6, plain(C.COMPANY, 0.4)));
  const dial: Material = (a, b) => {
    const d = Math.hypot(a - 4, b - 11);
    return d < 3 ? (Math.abs(a - 4) < 0.5 && b > 11 ? [C.IRON, 0] : [C.WHITE, 1]) : [C.CREAM, 0.6];
  };
  out.push(...box(49, 11, 21, 57, 19, 37, { top: plain(C.CREAM), v: dial, u: dial }), ...box(48.4, 10.4, 37, 57.6, 19.6, 38.6, plain(C.COMPANY, 0.6)), column(53, 15, 38.6, 49, 0.5, 0.4, plain(C.STEEL, 0.6)));
  out.push(...box(53.4, 14.8, 45, 58.4, 15.2, 48.4, plain(C.COMPANY, 0.8)));
  out.push(column(9, 9, 16, 42, 2.6, 2, (_a, b) => (b > 21 ? [C.CREAM, 0.4] : [C.BRICK, 0.2])), column(9, 9, 42, 43.4, 2.5, 2.5, plain(C.IRON), plain(C.COAL)));
  // The yard: paving with white lines, and new cars side by side.
  out.push(face([[4, 36, 0.06], [61, 36, 0.06], [61, 61, 0.06], [4, 61, 0.06]], (a, b) => (mod(a, 9.4) < 0.7 && Math.abs(b - 12.5) > 1.4 ? [C.WHITE, 0.4] : [C.ASPHALT, 0.6 + (hash(Math.floor(a / 2), Math.floor(b / 2), 27) - 0.5) * 0.5]), [0, 0, 1]));
  for (let row = 0; row < 2; row++) {
    for (let n = 0; n < 6; n++) {
      if (hash(n, row, 28) < 0.16) continue;
      out.push(...place(townCar(n + row * 3), n * 9.4 + 9 - 16, row * 13 + 42 - 16, 0, 1));
    }
  }
  return out;
}

const wheels = (at: readonly number[], half: number, r: number): Solid[] =>
  at.flatMap((u) => [-1, 1].map((s) => barrel(16 + s * half - 0.7, 16 + s * half + 0.7, u, r, r, false, plain(C.IRON), (x, y) => [Math.hypot(x, y) < 0.8 ? C.STEEL : C.IRON, 0])));

/** A low truck and a low wagon for new cars. */
export function carLorry(): Solid[] {
  const cab: Material = (a, b) => (b > 3.5 && b < 6.5 && a > 0.8 ? [C.GLASS, 1.4] : [C.GREEN, 0.6]);
  return [
    ...wheels([9.5, 22], 2.6, 1.7),
    ...box(5.5, 13, 1.6, 24.6, 19, 3.2, plain(C.IRON, 0.5)),
    ...box(5.2, 12.8, 3.2, 19, 19.2, 4.2, boards),
    ...box(19.6, 13, 2.6, 24.2, 19, 10, { top: plain(C.GREEN, 0.4), v: cab, u: cab }),
    ...place(townCar(1), 12.2 - 16, 0, 4),
  ];
}
export function carWagon(loaded: boolean): Solid[] {
  const out = [...wheels([11, 21], 3, 1.9), ...box(8.6, 12.6, 2.4, 23.4, 19.4, 4, plain(C.IRON, 0.6)), ...box(8.8, 12.8, 4, 23.2, 19.2, 4.8, boards)];
  for (const u of [8.8, 22.6]) for (const v of [12.8, 18.6]) out.push(...box(u, v, 4.8, u + 0.6, v + 0.6, 8.4, plain(C.COMPANY, 0.4)));
  if (loaded) out.push(...place(townCar(0), 0, 0, 4.6));
  return out;
}

/** One piece of cargo, standing on (16, 16). */
export function heavyItem(kind: 'ore' | 'steel' | 'cars'): Solid[] {
  if (kind === 'ore') return [ellipsoid(16, 16, 1, 2, 1.7, plain(C.ORE, 1))];
  if (kind === 'steel') return box(12.5, 15, 0, 19.5, 17, 1.8, (_a, b) => [C.STEEL, mod(b, 1.8) < 0.6 ? -0.8 : 1.4]);
  // A car, smaller than those on the streets, so that a row of them fits on a platform.
  return [...box(12.8, 14.6, 0.4, 19.2, 17.4, 2.4, plain(C.BLUEWALL, 0.6)), ...box(13.4, 14.8, 2.4, 16.8, 17.2, 4.4, { top: plain(C.BLUEWALL, 1), v: plain(C.GLASS, 1.4), u: plain(C.GLASS, 1.4) })];
}
