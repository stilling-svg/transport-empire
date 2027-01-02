/** The oil field with its nodding pumps, the refinery and its flame, and what carries oil and fuel. */
import * as C from './colors.ts';
import { PUMP_FRAMES } from './kinds.ts';
import { hash, plain } from './models.ts';
import { barrel, box, column, ellipsoid, face, gable, place, type Material, type Ramp, type Solid } from './raster.ts';

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const brick: Material = (a, b) => [C.BRICK, (hash(Math.floor((a + Math.floor(b / 2) * 2) / 4), Math.floor(b / 2), 5) - 0.5) * 1.1];
const boards: Material = (a, b) => [C.WOOD, mod(a, 3) < 0.8 ? -0.9 : (hash(Math.floor(a / 3), Math.floor(b / 5)) - 0.5) * 0.7];
/** Riveted plates of a tank. */
export const plates = (r: Ramp, band: Ramp | null, top: number): Material => (a, b) =>
  band && b > top - 4.4 && b < top - 1.6 ? [band, 0.3] : [r, (mod(b, 5) < 0.7 ? -0.8 : 0) + (mod(a + Math.floor(b / 5) * 3, 7) < 0.6 ? -0.5 : 0)];

/** A straight bar from one point to another, made of small blocks. */
export function bar(from: readonly [number, number, number], to: readonly [number, number, number], half: number, mat: Material): Solid[] {
  const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / 1.1));
  const out: Solid[] = [];
  for (let k = 0; k <= n; k++) {
    const [u, v, z] = [0, 1, 2].map((i) => from[i]! + ((to[i]! - from[i]!) * k) / n) as [number, number, number];
    out.push(...box(u - half, v - half, z - half, u + half, v + half, z + half, mat));
  }
  return out;
}

/** A pump jack along u over a well; `turn` (0-1) is how far round its crank is. */
function pumpJack(u: number, v: number, turn: number): Solid[] {
  const angle = turn * Math.PI * 2;
  const tilt = Math.sin(angle) * 0.34;
  const [pu, pz] = [u, 13.5];
  const red = plain(C.COMPANY, 0.4);
  const dark = plain(C.IRON, 0.6);
  const at = (d: number): [number, number, number] => [pu + Math.cos(tilt) * d, v, pz + Math.sin(tilt) * d];
  const [head, tail] = [at(9), at(-8)];
  const crank: [number, number, number] = [u - 8, v, 4.6];
  const pin: [number, number, number] = [crank[0] + Math.cos(angle) * 2, v, crank[2] + Math.sin(angle) * 2.6];
  return [
    ...box(u - 12, v - 3, 0, u + 11.5, v + 3, 1.2, plain(C.PAVING, 0.3)),
    // The stand, the beam with its curved head, and the crank with its weight.
    ...bar([u - 3, v - 2, 1.2], [u, v - 0.6, 13], 0.6, dark), ...bar([u + 3, v - 2, 1.2], [u, v - 0.6, 13], 0.6, dark),
    ...bar([u - 3, v + 2, 1.2], [u, v + 0.6, 13], 0.6, dark), ...bar([u + 3, v + 2, 1.2], [u, v + 0.6, 13], 0.6, dark),
    ...bar(tail, head, 1.1, red),
    ...box(head[0] - 0.4, v - 1.3, head[2] - 3.6, head[0] + 1.8, v + 1.3, head[2] + 1.8, plain(C.GOLD, 0.5)),
    ...bar(tail, pin, 0.5, dark),
    ...box(u - 12, v - 2.4, 1.2, u - 9.6, v + 2.4, 5.4, plain(C.GREEN, 0.5)),
    barrel(v - 1.7, v + 1.7, crank[0], crank[2], 2.2, false, dark, plain(C.STEEL, 0.2)),
    ...box(pin[0] - 1.4, v - 2.2, pin[2] - 1.4, pin[0] + 1.4, v + 2.2, pin[2] + 1.4, plain(C.COMPANY, -0.4)),
    // The rod down into the well.
    column(u + 9.7, v, 3, head[2] - 3, 0.4, 0.4, plain(C.STEEL, 1.2)),
    column(u + 9.7, v, 1.2, 4.2, 1.5, 1, plain(C.IRON, 1.4)),
  ];
}

/** A wooden drilling tower that gets narrower towards the top. */
export function derrick(cu: number, cv: number): Solid[] {
  const top = 50;
  const [foot, crown] = [8, 1.8];
  const half = (z: number): number => foot + ((crown - foot) * z) / top;
  const out: Solid[] = [];
  const wood = plain(C.WOOD, 0.7);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) out.push(...bar([cu + a * foot, cv + b * foot, 0], [cu + a * crown, cv + b * crown, top], 0.7, wood));
  // Crossed bracing on the four sides.
  const lace = (w0: number, w1: number): Material => (a, b) => {
    const step = 8;
    const width = w0 + ((w1 - w0) * b) / top;
    const x = (a - w0 / 2) / width + 0.5;
    const p = mod(b, step) / step;
    if (x < 0 || x > 1) return null;
    return mod(b, step) < 0.9 || Math.abs(x - p) * width < 0.7 || Math.abs(1 - x - p) * width < 0.7 ? [C.WOOD, 0.3] : null;
  };
  const m = lace(foot * 2, crown * 2);
  const slope = foot - crown;
  for (const s of [-1, 1]) {
    out.push(face([[cu - foot, cv + s * foot, 0], [cu + foot, cv + s * foot, 0], [cu + foot, cv + s * crown, top], [cu - foot, cv + s * crown, top]], m, [0, s * top, slope]));
    out.push(face([[cu + s * foot, cv - foot, 0], [cu + s * foot, cv + foot, 0], [cu + s * crown, cv + foot, top], [cu + s * crown, cv - foot, top]], m, [s * top, 0, slope]));
  }
  out.push(...box(cu - half(top) - 1, cv - half(top) - 1, top, cu + half(top) + 1, cv + half(top) + 1, top + 1.4, plain(C.WOOD, 1.2)));
  out.push(...box(cu - 1.4, cv - 1, top + 1.4, cu + 1.4, cv + 1, top + 4, plain(C.IRON, 1)));
  out.push(column(cu, cv, 0, top, 0.5, 0.5, plain(C.STEEL, 0.4)));
  return out;
}

const drum = (u: number, v: number, z: number, r: Ramp): Solid => column(u, v, z, z + 3.8, 1.7, 1.7, (_a, b) => [r, mod(b, 1.9) < 0.6 ? -1 : 0.2], plain(r, 0.9));

/** Oil field on 2x2 tiles at picture `k` of its movement: derrick, two nodding pumps, a tank and an engine shed. */
export function oilField(k: number): Solid[] {
  const t = k / PUMP_FRAMES;
  return [
    ...derrick(15, 14),
    ...pumpJack(44, 14, t),
    ...pumpJack(20, 50, t + 0.45),
    // The tank for what comes up, with a pipe from each well.
    column(49, 46, 0, 13, 9, 9, plates(C.STEEL, C.COMPANY, 13), (a, b) => [C.STEEL, 0.6 + (mod(a + b, 6) < 0.8 ? -0.7 : 0)]),
    column(49, 46, 13, 14.6, 8.6, 1.2, plain(C.STEEL, 0.8)),
    barrel(14, 38, 53.7, 1, 0.8, false, plain(C.IRON, 1.4), plain(C.IRON, 1)),
    barrel(31, 41, 47, 1, 0.8, true, plain(C.IRON, 1.4), plain(C.IRON, 1)),
    // The shed of the engine.
    ...box(24, 24, 0, 36, 33, 8, { top: boards, v: (a, b) => (a > 4 && a < 8 && b < 6 ? [C.WOOD, -2.2] : boards(a, b)), u: boards }),
    ...gable(24, 24, 36, 33, 8, 4.4, true, (a) => [C.STEEL, mod(a, 3) < 0.8 ? -0.9 : 0.1], boards, 1),
    ...[[6, 30], [9.6, 31.4], [6.6, 34], [57, 30], [59.6, 33]].map(([u, v]) => drum(u!, v!, 0, C.IRON)),
    // Spilt oil.
    face([[24, 41, 0.06], [36, 41, 0.06], [36, 60, 0.06], [24, 60, 0.06]], (a, b) => (Math.hypot((a - 6) / 5.4, (b - 9) / 6) + hash(Math.floor(a), Math.floor(b), 7) * 0.35 < 1 ? [C.COAL, hash(Math.floor(a / 2), Math.floor(b), 8) > 0.8 ? 2 : 0.4] : null), [0, 0, 1]),
  ];
}

/** Refinery on 2x2 tiles: two tall columns, tanks, a boiler house, pipes and a flare. */
export function refinery(): Solid[] {
  const out: Solid[] = [];
  const steel: Material = (a, b) => [C.STEEL, 0.4 + (mod(b, 6) < 0.8 ? -1 : 0) + (mod(a, 5) < 0.5 ? -0.4 : 0)];
  // The columns, with gangways round them.
  for (const [u, v, h, r] of [[12, 12, 60, 4.6], [27, 11, 46, 4]] as const) {
    out.push(column(u, v, 0, 3, r + 1.6, r + 1.6, plain(C.PAVING, 0.4)), column(u, v, 3, h, r, r, steel), ellipsoid(u, v, h, r, 2.6, plain(C.STEEL, 0.9)));
    for (let z = 16; z < h - 3; z += 14) out.push(column(u, v, z, z + 1, r + 1.7, r + 1.7, plain(C.GOLD, 0.2)));
    out.push(column(u, v, h - 6, h - 3.4, r + 0.2, r + 0.2, plain(C.COMPANY, 0.4)));
    out.push(column(u + r + 1, v + 1.6, 3, h - 4, 0.8, 0.8, plain(C.IRON, 1.4)));
  }
  // Boiler house and its chimney.
  const wall: Material = (a, b) => (b > 4 && b < 11 && mod(a, 6) > 2.4 && a > 2 ? [mod(Math.floor(a / 6), 3) ? C.GLASS : C.GLOW, 0.8] : brick(a, b));
  out.push(...box(38, 5, 0, 59, 21, 15, { top: plain(C.ROOF_SLATE), v: wall, u: wall }), ...gable(38, 5, 59, 21, 15, 6, true, (a) => [C.ROOF_SLATE, mod(a, 4) < 0.8 ? -0.9 : 0], brick, 1.4));
  out.push(column(55, 10, 0, 44, 3, 2.1, (a, b) => (b > 38 ? [C.COMPANY, 0] : brick(a, b))), column(55, 10, 44, 45.6, 2.7, 2.7, plain(C.IRON), plain(C.COAL)));
  // Storage tanks.
  for (const [u, v, r, h] of [[15, 49, 10, 15], [37, 51, 9, 12]] as const) {
    out.push(column(u, v, 0, h, r, r, plates(C.WHITE, C.COMPANY, h), plain(C.WHITE, 0.4)), column(u, v, h, h + 1.6, r - 0.4, 1, plain(C.WHITE, 0.2)));
    out.push(...box(u + r * 0.7, v + r * 0.7, 0, u + r * 0.7 + 1, v + r * 0.7 + 1, h + 2, plain(C.IRON, 1)));
  }
  // Lying drums and the pipes between it all.
  for (const v of [28, 34.6]) {
    out.push(barrel(40, 57, v, 5, 2.8, true, (a) => [C.CREAM, mod(a, 5) < 0.7 ? -1 : 0.2], plain(C.CREAM, 0.6)));
    for (const u of [43, 52]) out.push(...box(u, v - 2, 0, u + 1.6, v + 2, 3, plain(C.PAVING, -0.4)));
  }
  for (const [v, z, r] of [[27, 7, C.STEEL], [29.4, 7, C.COMPANY], [28.2, 9.2, C.STEEL]] as const) out.push(barrel(5, 40, v, z, 0.9, true, plain(r, 0.6), plain(r, 0.2)));
  for (const u of [8, 20, 32]) out.push(...box(u, 25.6, 0, u + 1, 30.8, 6, (a, b) => (a < 1 || a > 4 || b > 5 ? [C.IRON, 1.2] : null)));
  for (const u of [12, 27]) out.push(barrel(15, 28, u, 7.4, 0.9, false, plain(C.STEEL, 0.6), plain(C.STEEL)));
  for (const u of [15, 34]) out.push(barrel(29, 42, u, 7, 0.9, false, plain(C.COMPANY, 0.6), plain(C.COMPANY)));
  // The flare; its flame is drawn apart, while the refinery works.
  out.push(column(56, 54, 0, 2, 3, 3, plain(C.PAVING, 0.4)), column(56, 54, 2, 52, 1.1, 0.8, plain(C.IRON, 1.4)), column(56, 54, 51, 54, 1.7, 1.7, plain(C.IRON, 0.8), plain(C.COAL)));
  for (const [du, dv] of [[-5, 3], [4.5, 4.5], [2, -6]] as const) out.push(...bar([56 + du, 54 + dv, 0], [56, 54, 32], 0.25, plain(C.IRON, 1.6)));
  return out;
}

/** The flame of the flare, standing on (16, 16). */
export function flame(k: number): Solid[] {
  const lean = [0, 0.9, -0.5, 0.5][k % 4]!;
  const tall = [7, 8.6, 6.4, 8][k % 4]!;
  return [
    ellipsoid(16, 16, 1.6, 2, 2.4, plain(C.GLOW, 0)),
    ellipsoid(16 + lean * 0.6, 16, tall * 0.5, 1.7, tall * 0.34, plain(C.GOLD, 1.4)),
    ellipsoid(16 + lean, 16 - lean * 0.4, tall * 0.8, 1, tall * 0.3, plain(C.COMPANY, 1.6)),
    ellipsoid(16.4, 16.4, 2, 1.4, 2.2, plain(C.GLOW, 2.4)),
  ];
}

/** Black for crude oil, the company's red and cream for fuel. */
export const COATS = { oil: [C.IRON, C.GOLD], fuel: [C.CREAM, C.COMPANY] } as const;
const wheels = (at: readonly number[], half: number, r: number): Solid[] =>
  at.flatMap((u) => [-1, 1].map((s) => barrel(16 + s * half - 0.7, 16 + s * half + 0.7, u, r, r, false, plain(C.IRON), (x, y) => [Math.hypot(x, y) < 0.8 ? C.STEEL : C.IRON, 0])));
export const shell = (kind: keyof typeof COATS, u0: number, u1: number, z: number, r: number): Solid[] => {
  const [body, stripe] = COATS[kind];
  const mid = (u1 - u0) / 2;
  const skin: Material = (a) => (Math.abs(a - mid) < 1.4 ? [stripe, 0.6] : [body, mod(a, 4) < 0.6 ? -0.9 : 0.7]);
  return [barrel(u0, u1, 16, z, r, true, skin, plain(body, 0.8)), column((u0 + u1) / 2, 16, z + r - 0.5, z + r + 1.5, 1.4, 1.2, plain(C.STEEL, 0.4))];
};

export function tankLorry(kind: keyof typeof COATS): Solid[] {
  const cab: Material = (a, b) => (b > 3.5 && b < 6.5 && a > 0.8 ? [C.GLASS, 1.4] : [C.GREEN, 0.6]);
  return [
    ...wheels([10.5, 21.5], 2.6, 1.7),
    ...box(7.5, 13, 1.6, 24, 19, 3.2, plain(C.IRON, 0.5)),
    ...box(18.5, 13, 2.6, 23.2, 19, 10, { top: plain(C.GREEN, 0.4), v: cab, u: cab }),
    ...shell(kind, 7.2, 18, 6.6, 3.3),
  ];
}
export function tankWagon(kind: keyof typeof COATS): Solid[] {
  return [
    ...wheels([11, 21], 3, 1.9),
    ...box(8.8, 13, 2, 23.2, 19, 3.4, plain(C.IRON, 0.4)),
    ...shell(kind, 9, 23, 7.2, 3.6),
  ];
}
export const oilBarrel = (kind: keyof typeof COATS): Solid[] => [drum(16, 16, 0, kind === 'oil' ? C.IRON : C.COMPANY)];
export const turnedField = (k: number, r: number): Solid[] => place(oilField(k), 0, 0, 0, r, 32);
