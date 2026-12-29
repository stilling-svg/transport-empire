/** Airports and planes (all original). Buildings face the runway at +v; planes point along +u and are centred on (16, 16). */
import * as C from './colors.ts';
import { SPINS } from './kinds.ts';
import { bricks, hash, plain, roofing, seams, windows } from './models.ts';
import { barrel, box, column, ellipsoid, face, gable, type Material, type Ramp, type Solid } from './raster.ts';

const mod = (a: number, n: number): number => ((a % n) + n) % n;

// ---------------------------------------------------------------------------
// The ground

/** Concrete slabs with stains. */
const slabs: Material = (a, b) => [C.PAVING, (mod(a, 16) < 0.8 || mod(b, 16) < 0.8 ? -0.8 : 0) + (hash(Math.floor(a / 16), Math.floor(b / 16), 71) - 0.5) * 0.5 + (hash(Math.floor(a), Math.floor(b), 72) > 0.93 ? -0.5 : 0)];

/** A piece of runway along u: 0 and 2 are its ends (at the high and the low side of u), 1 is between them. */
export const runway = (part: number): Material => (a, b) => {
  const out = part === 0 ? 32 - a : a; // from the outer end
  const wear = (hash(Math.floor(a / 2), Math.floor(b / 2), 73) - 0.5) * 0.4;
  if (b < 2 || b > 30) return [C.GRASS, wear];
  if (b < 3.4 || b > 28.6) return [C.PAVING, 1.4];
  if (part !== 1) {
    if (out < 1.4) return [C.PAVING, 1.4];
    if (out > 3 && out < 13 && mod(b - 4.6, 3.8) < 2.1 && Math.abs(b - 16) > 1.4) return [C.WHITE, 0.4];
    if (out > 20 && Math.abs(b - 16) < 0.9) return [C.WHITE, 0.2];
  } else if (mod(a, 16) < 9 && Math.abs(b - 16) < 0.9) return [C.WHITE, 0.2];
  // Rubber where the wheels touch down.
  return [C.ASPHALT, wear + (Math.abs(b - 11) < 1.6 || Math.abs(b - 21) < 1.6 ? -0.5 : 0.1)];
};

/** The apron; with `stand` the yellow line a plane follows to its place. */
export const apron = (stand: boolean): Material => (a, b) => {
  if (stand && b > 10 && Math.abs(a - 16) < 0.8) return [C.GOLD, 0.6];
  if (stand && Math.abs(b - 10) < 0.8 && Math.abs(a - 16) < 5) return [C.GOLD, 0.6];
  if (b > 27.6 && b < 28.8) return [C.GOLD, mod(a, 6) < 3.4 ? 0.4 : -0.4];
  return slabs(a, b);
};

// ---------------------------------------------------------------------------
// Buildings

const glazing: Material = (a, b) => (mod(a, 3.4) < 0.7 || mod(b, 4) < 0.7 ? [C.STEEL, 0.6] : [C.GLASS, 0.6 + (hash(Math.floor(a / 3.4), Math.floor(b / 4), 74) - 0.5)]);

/** The main building: a long white hall with a clock over the doors. */
export function terminal(): Solid[] {
  const wall = windows((_a, b) => [b < 1.5 ? C.BRICK : C.CREAM, 0.3], { len: 20, height: 12, lit: 0.4, seed: 75 });
  const front: Material = (a, b) => (b > 1.6 && b < 9 ? glazing(a, b) : [C.CREAM, 0.5]);
  return [
    ...box(1, 4, 0, 31, 24, 12, { top: plain(C.STEEL, 0.4), v: front, u: wall }),
    ...box(0.4, 3.4, 12, 31.6, 24.6, 13.2, plain(C.WHITE, 0.6)),
    // The middle stands higher, with the name board.
    ...box(9, 5, 13, 23, 25.6, 19, { top: plain(C.STEEL, 0.6), v: (a, b) => (b > 1.4 && b < 4.2 && a > 1.4 && a < 12.6 ? [mod(a, 2.6) < 1.8 && b > 2 && b < 3.6 ? C.CREAM : C.COMPANY, 0.4] : [C.CREAM, 0.6]), u: plain(C.CREAM, 0) }),
    ...box(8.4, 4.4, 19, 23.6, 26.2, 20, plain(C.WHITE, 0.8)),
    ...box(10, 24, 8.4, 22, 29, 9.4, plain(C.COMPANY, 0.6)),
    ...[10.6, 21.4].map((u) => column(u, 28.4, 0, 8.4, 0.5, 0.5, plain(C.STEEL, 0.6))),
  ];
}

/** The lower wing beside it, with crates and barrows for mail. */
export function wing(): Solid[] {
  const front: Material = (a, b) => (b > 2 && b < 7 && mod(a, 7) > 1 && mod(a, 7) < 5.6 ? [C.GLASS, 0.8] : b > 8 ? [C.COMPANY, 0] : [C.CREAM, 0.3]);
  return [
    ...box(1, 6, 0, 24, 21, 9.4, { top: plain(C.STEEL, 0.3), v: front, u: front }),
    ...box(0.6, 5.6, 9.4, 24.4, 21.4, 10.4, plain(C.WHITE, 0.5)),
    ...box(5, 9, 10.4, 9, 13, 13, plain(C.STEEL, 0)),
    ...box(26, 9, 0, 30, 13, 3.4, plain(C.WOOD, 0.8)),
    ...box(26.4, 14, 0, 29.6, 17, 2.8, plain(C.WHEAT, 0.2)),
    ...box(12, 24, 1, 17, 27, 2, plain(C.IRON, 0.6)),
    ...box(12.6, 24.4, 2, 16.4, 26.6, 4, plain(C.GREEN, 0.6)),
  ];
}

/** The control tower. */
export function tower(): Solid[] {
  const brick = bricks(C.BRICK);
  const cab: Material = (a, b) => (b > 1 && b < 5 && mod(a, 3) > 0.6 ? [C.GLASS, 1.2] : [C.WHITE, 0.4]);
  return [
    ...box(5, 7, 0, 27, 24, 7, { top: plain(C.STEEL, 0.3), v: (a, b) => (b > 2 && b < 5 && mod(a, 6) > 2 ? [C.GLASS, 0.6] : brick(a, b)), u: brick }),
    ...box(11, 10, 7, 21, 20, 27, { top: plain(C.STEEL), v: (a, b) => (a > 4 && a < 6 && mod(b, 6) > 2 ? [C.GLASS, 0.8] : [C.CREAM, 0.3]), u: plain(C.CREAM, 0) }),
    ...box(9, 8, 27, 23, 22, 28, plain(C.STEEL, 0.6)),
    ...box(10, 9, 28, 22, 21, 34, { top: plain(C.STEEL), v: cab, u: cab }),
    ...box(9.2, 8.2, 34, 22.8, 21.8, 35.4, plain(C.COMPANY, 0.6)),
    column(16, 15, 35.4, 44, 0.45, 0.3, plain(C.IRON, 0.6)),
    ellipsoid(16, 15, 44.4, 0.9, 0.9, plain(C.STOP, 0.8)),
  ];
}

/** Fuel tanks, and a wind sock on a pole. */
export function fuelYard(): Solid[] {
  const tank: Material = (_a, b) => (b > 3 && b < 5 ? [C.COMPANY, 0.4] : [C.WHITE, 0.3]);
  return [
    column(10, 12, 0, 9, 5.2, 5.2, tank, plain(C.STEEL, 0.8)),
    column(21.5, 10, 0, 7, 4.4, 4.4, tank, plain(C.STEEL, 0.8)),
    column(27, 25, 0, 17, 0.5, 0.4, plain(C.WHITE, 0.6)),
    ...[0, 1, 2, 3].map((k) => barrel(18.6 + k * 2, 20.6 + k * 2, 25, 16.2 - (3 - k) * 0.5, 1 + k * 0.25, true, plain(k % 2 ? C.WHITE : C.STOP, 0.8), plain(C.STOP, 0))),
  ];
}

/** The hangar, open towards the field. */
export function hangar(): Solid[] {
  const side: Material = (a, b) => (b > 6 && b < 9.6 && mod(a, 6) > 1.4 ? [C.GLASS, 0.6] : seams(C.STEEL, 3)(a, b));
  const mouth: Material = (a, b) => (a > 3 && a < 27 && b < 12 ? [C.COAL, b < 1 ? 0.8 : 0.2] : a > 3 && a < 27 && b < 13.4 ? [C.GOLD, 0.2] : seams(C.STEEL, 3)(a, b));
  return [
    ...box(1, 2, 0, 31, 28, 14, { top: plain(C.ROOF_SLATE), v: mouth, u: side }),
    ...gable(1, 2, 31, 28, 14, 7, false, roofing(C.ROOF_SLATE, 3), (a, b) => (b > 1 && b < 4 && a > 10 && a < 20 ? [C.COMPANY, 0.5] : seams(C.STEEL, 3)(a, b)), 1),
  ];
}

// ---------------------------------------------------------------------------
// Planes

/** A flat wing from the middle (a) to the tip (b) on both sides; sweep moves the tip back. */
function wings(u0: number, u1: number, span: number, z: number, sweep: number, tip: number, rise: number, mat: Material): Solid[] {
  return [1, -1].flatMap((s) => {
    const ps = [[u1, 16, z], [u1 - sweep, 16 + s * span, z + rise], [u1 - sweep - tip, 16 + s * span, z + rise], [u0, 16, z]] as const;
    const low = ps.map(([a, b, c]) => [a, b, c - 0.7] as const);
    return [face(ps, mat, [0, 0, 1]), face([low[0]!, low[1]!, ps[1], ps[0]], plain(C.STEEL, 0), [1, 0, 0]), face([low[1]!, low[2]!, ps[2], ps[1]], mat, [0, s, 0])];
  });
}

/** An upright tail fin in the company's colour. */
const fin = (u0: number, u1: number, z: number, height: number, sweep: number, mat: Material): Solid[] => [
  face([[u0, 16.3, z], [u1, 16.3, z], [u1 - sweep, 16.3, z + height], [u0 - sweep * 0.5, 16.3, z + height]], mat, [0, 1, 0]),
  face([[u0, 15.7, z], [u1, 15.7, z], [u1 - sweep, 15.7, z + height], [u0 - sweep * 0.5, 15.7, z + height]], mat, [0, -1, 0]),
];

const wheels = (us: ReadonlyArray<readonly [number, number]>): Solid[] => us.map(([u, v]) => column(u, v, 0, 1.6, 0.8, 0.8, plain(C.COAL, 0.4)));

/** A propeller seen from the front: standing still, or (`spin` 0 and up) a blurred disc with its blades at one of their places. */
function propeller(u: number, v: number, z: number, r: number, spin: number): Solid[] {
  if (spin < 0) return [...box(u + 0.4, v - 0.35, z - r, u + 0.8, v + 0.35, z + r, plain(C.IRON, 0.8)), ...box(u + 0.4, v - r, z - 0.35, u + 0.8, v + r, z + 0.35, plain(C.IRON, 0.8))];
  const blur: Material = (a, b) => {
    const [x, y] = [a - r, b - r];
    const d = Math.hypot(x, y);
    if (d > r) return null;
    if (d < 0.7) return [C.STEEL, 0.8];
    // How far behind the nearest blade: it leaves a fading trail.
    const behind = mod(Math.atan2(y, x) / (Math.PI / 2) - spin / SPINS, 1);
    if (behind < 0.3) return [C.STEEL, 1.6 - behind * 3];
    return d > r - 0.7 ? [C.IRON, 1.6] : null;
  };
  // Seen from both sides.
  return [[1, 0, 0], [-1, 0, 0]].map((n) => face([[u + 0.6, v - r, z - r], [u + 0.6, v + r, z - r], [u + 0.6, v + r, z + r], [u + 0.6, v - r, z + r]], blur, n as [number, number, number]));
}

/** A round engine with its propeller at the front. */
const engine = (u: number, v: number, z: number, r: number, len: number, blades: number, spin: number, body: Ramp = C.STEEL): Solid[] => [
  barrel(u - len, u, v, z, r, true, plain(body, 0.4), plain(C.IRON, 0.4)),
  ...propeller(u, v, z, blades, spin),
];

const cabin = (body: Ramp, from: number, to: number, step: number, low: number, high: number): Material => (a, b) => (a > from && a < to && b > low && b < high && mod(a, step) < step * 0.55 ? [C.GLASS, 0.6] : Math.abs(b - low + 0.9) < 0.6 ? [C.COMPANY, 0.4] : [body, 0.5]);

/** Lapwing: a small high-wing plane with three engines in corrugated metal. */
export function lapwing(spin = -1): Solid[] {
  const side = cabin(C.STEEL, 5, 16, 2.6, 2.2, 3.8);
  return [
    ...box(6, 13.8, 2.2, 23, 18.2, 6.6, { top: (a) => [C.STEEL, mod(a, 2) < 0.7 ? 0.2 : 1], v: side, u: (a, b) => (b > 2.2 && a > 0.6 && a < 3.8 ? [C.GLASS, 0.8] : [C.STEEL, 0.8]) }),
    ...box(1, 14.8, 3.6, 6, 17.2, 6.2, plain(C.STEEL, 0.6)),
    ...engine(26, 16, 4.4, 1.7, 3.4, 3.4, spin),
    ...wings(13, 19, 15, 7, 1.6, 3.6, 0.6, (a, b) => [b > 11.6 ? C.COMPANY : C.STEEL, mod(a, 2) < 0.6 ? 0.2 : 0.9]),
    ...engine(20.4, 9.4, 5.4, 1.4, 3.6, 3, spin),
    ...engine(20.4, 22.6, 5.4, 1.4, 3.6, 3, spin),
    ...wings(0.6, 3.6, 5, 6, 0.8, 1.6, 0, plain(C.STEEL, 0.9)),
    ...fin(0, 4, 6, 5, 1.8, plain(C.COMPANY, 0.4)),
    ...wheels([[18, 12.8], [18, 19.2], [2.6, 16]]),
  ];
}

/** Cormorant: a sleek airliner with four engines on low wings. */
export function cormorant(spin = -1): Solid[] {
  const body = cabin(C.WHITE, 5, 25, 2.2, 1.5, 2.9);
  return [
    ...box(3, 13.8, 2.4, 27, 18.2, 6.4, { top: plain(C.WHITE, 1), v: body, u: plain(C.WHITE, 0.6) }),
    ellipsoid(27, 16, 4.4, 2.3, 2.1, (_a, _b) => [C.WHITE, 0.8]),
    ...box(26.2, 14.6, 5, 28.4, 17.4, 6.2, plain(C.GLASS, 0.8)),
    ...box(-2, 14.8, 3.8, 3, 17.2, 6.2, plain(C.WHITE, 0.6)),
    ...wings(11, 18.4, 18, 3.4, 3.6, 3, 1.4, (_a, b) => [b > 15 ? C.COMPANY : C.STEEL, 0.9]),
    ...[[8.6, 19.2, 4.2], [3, 18, 4.7]].flatMap(([d, u, z]) => [...engine(u!, 16 - d!, z!, 1.3, 4.6, 2.7, spin), ...engine(u!, 16 + d!, z!, 1.3, 4.6, 2.7, spin)]),
    ...wings(-2.6, 1.6, 6.4, 5.4, 1.4, 1.8, 0.3, plain(C.STEEL, 0.9)),
    ...fin(-2.6, 2.4, 6, 6.4, 2.6, (_a, b) => [b > 2 && b < 3.4 ? C.WHITE : C.COMPANY, 0.4]),
    ...wheels([[14, 12], [14, 20], [25, 16]]),
  ];
}

/** Kittiwake Jet: swept wings with the engines below them. */
export function kittiwake(): Solid[] {
  const body = cabin(C.WHITE, 4, 28, 1.8, 1.8, 3);
  return [
    ...box(1, 13.6, 2.6, 30, 18.4, 7, { top: plain(C.WHITE, 1), v: body, u: plain(C.WHITE, 0.6) }),
    ellipsoid(30, 16, 4.7, 2.5, 2.3, plain(C.WHITE, 0.8)),
    ...box(29.4, 14.6, 5.4, 31.6, 17.4, 6.7, plain(C.GLASS, 0.8)),
    ...box(-5, 14.8, 4.2, 1, 17.2, 6.8, plain(C.WHITE, 0.6)),
    ...wings(8, 18.6, 18, 3.4, 10.4, 2.8, 1.6, (_a, b) => [b > 15.4 ? C.COMPANY : C.STEEL, 1]),
    ...[[6.4, 16.4], [11.6, 13]].flatMap(([d, u]) => [16 - d!, 16 + d!].map((v) => barrel(u! - 5.4, u!, v, 2.6, 1.25, true, plain(C.STEEL, 0.8), plain(C.COAL, 0.4)))),
    ...wings(-4.6, 0.4, 7, 6.2, 3.6, 1.6, 0.3, plain(C.STEEL, 1)),
    ...fin(-5, 1, 6.6, 7.6, 4, (_a, b) => [b > 4.6 ? C.WHITE : C.COMPANY, 0.4]),
    ...wheels([[11, 12.8], [11, 19.2], [27, 16]]),
  ];
}
