/** Ships and what belongs to them: harbours, shipyards, oil platforms and the opening spans of bridges. Water is at 0. */
import * as C from './colors.ts';
import { hull, quayWall } from './coast.ts';
import { cargoOn, hash, plain, roofing, seams, type Load } from './models.ts';
import { bar, derrick, plates } from './oil.ts';
import { barrel, box, column, ellipsoid, face, gable, place, type Material, type Ramp, type Solid } from './raster.ts';

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const DECK: Material = (a, b) => [C.WOOD, mod(b, 2) < 0.6 ? -0.4 : 0.9 + (hash(Math.floor(a / 5), Math.floor(b / 2), 51) - 0.5) * 0.5];
/** White walls with a row of round or square windows on every deck. */
const cabin = (deck: number, wall: Ramp = C.WHITE): Material => (a, b) => (mod(b, deck) > 1.3 && mod(b, deck) < 2.9 && mod(a, 2.4) > 0.8 && a > 0.6 ? [C.GLASS, 0.8] : [wall, mod(b, deck) < 0.5 ? -0.8 : 0.2]);
const block = (u0: number, v0: number, z0: number, u1: number, v1: number, z1: number, wall: Material, top: Material): Solid[] => box(u0, v0, z0, u1, v1, z1, { top, v: wall, u: wall });

/** A funnel in the company's colours. */
const funnel = (u: number, v: number, z: number, h: number, r = 1.5): Solid[] => [
  column(u, v, z, z + h, r, r, (_a, b) => [b > h - 1.6 ? C.COAL : b > h - 3 ? C.GOLD : C.COMPANY, 0.4], plain(C.COAL)),
];
const mast = (u: number, z: number, h: number): Solid[] => [column(u, 16, z, z + h, 0.45, 0.3, plain(C.WOOD, 0.8)), ...box(u - 0.25, 13.6, z + h - 2, u + 0.25, 18.4, z + h - 1.5, plain(C.WOOD, 0.4))];

/** Ships sail along +u and are centred on (16, 16). The ferry has two rows of windows and lifeboats. */
export function ferry(): Solid[] {
  return [
    ...hull(16, 16, 28, 10, 5, C.WHITE, DECK),
    ...block(5, 12.4, 5, 22, 19.6, 8.6, cabin(3.6), plain(C.CREAM, 0.6)),
    ...block(7, 13, 8.6, 20.5, 19, 12, cabin(3.4), plain(C.CREAM, 0.9)),
    ...block(17, 13.6, 12, 20, 18.4, 14.6, (_a, b) => (b > 0.8 && b < 2 ? [C.GLASS, 1.4] : [C.WOOD, 0.8]), plain(C.WHITE, 0.4)),
    ...funnel(12.5, 16, 12, 6.5, 1.8),
    ...mast(23.5, 5, 11),
    ...[9.5, 14].flatMap((u) => [12.2, 19.8].map((v) => barrel(u - 1.5, u + 1.5, v, 9.6, 0.9, true, plain(C.WOOD, 1.4), plain(C.WOOD, 0.4)))),
  ];
}

/** Freighter: an open hold amidships with the cargo in it, and the bridge aft. */
export function freighter(load: Load | 'cars' | 'mail'): Solid[] {
  const cargo =
    load === 'cars'
      ? [10.4, 15, 19.6].flatMap((u, k) => [...box(u, 13.6, 5.6, u + 3.6, 18.4, 7, plain([C.COMPANY, C.BLUEWALL, C.GREEN][k]!, 0.6)), ...box(u + 0.8, 14, 7, u + 2.6, 18, 8.2, plain(C.GLASS, 1))])
      : load === 'mail'
        ? [...cargoOn('food', 10, 17, 5.6), ...cargoOn('food', 17, 23.6, 5.6)]
        : load === 'none' ? [] : [...cargoOn(load, 10, 16.8, 5.6), ...cargoOn(load, 17, 23.6, 5.6)];
  return [
    ...hull(16, 16, 29, 10.5, 5.4, C.COMPANY, DECK),
    // The hold is dark when it is empty.
    ...box(9.8, 12.8, 5, 23.8, 19.2, 5.7, plain(C.IRON, load === 'none' ? -0.6 : 0.8)),
    ...cargo,
    ...block(3.4, 12.8, 5.4, 8.8, 19.2, 9.4, cabin(4), plain(C.WOOD, 1)),
    ...block(5.4, 13.4, 9.4, 8.6, 18.6, 12.4, (_a, b) => (b > 1 && b < 2.3 ? [C.GLASS, 1.4] : [C.CREAM, 0.4]), plain(C.CREAM, 0.8)),
    ...funnel(4.6, 16, 9.4, 5.4, 1.3),
    ...mast(16.9, 5, 14),
    ...bar([16.9, 16, 8], [22.6, 14.4, 15], 0.35, plain(C.GOLD, 0.4)),
    ...bar([16.9, 16, 8], [11.4, 17.6, 15], 0.35, plain(C.GOLD, 0.4)),
  ];
}

/** Tanker: tank domes and pipes on a low deck, the bridge aft. Oil in black, fuel in cream like the lorries. */
export function tanker(kind: 'oil' | 'fuel'): Solid[] {
  const body = kind === 'oil' ? C.COAL : C.CREAM;
  return [
    ...hull(16, 16, 29, 10.5, 4.6, kind === 'oil' ? C.IRON : C.GREEN, plain(C.ORE, 0.4)),
    ...[11.5, 16.4, 21.3].map((u) => column(u, 16, 4.4, 7.6, 2.3, 2.1, plain(body, 0.8), plain(body, 1.6))),
    barrel(9, 24.4, 13, 5.6, 0.45, true, plain(C.STEEL, 1), plain(C.STEEL)),
    barrel(9, 24.4, 19, 5.6, 0.45, true, plain(C.COMPANY, 1), plain(C.COMPANY)),
    ...box(9.4, 15.6, 7.8, 24, 16.4, 8.3, plain(C.STEEL, 1.4)),
    ...block(3, 12.8, 4.6, 8.4, 19.2, 9, cabin(4.4), plain(C.WOOD, 1)),
    ...block(5, 13.4, 9, 8.2, 18.6, 12.2, (_a, b) => (b > 1 && b < 2.4 ? [C.GLASS, 1.4] : [C.WHITE, 0.2]), plain(C.WHITE, 0.8)),
    ...funnel(4.4, 16, 9, 5.6, 1.4),
    ...mast(25, 4.6, 9),
  ];
}

/** Foam round the bow and behind a ship that sails along +u; `k` is the moment. */
export function wake(k: number): Solid[] {
  const foamy: Material = (a, b) => {
    const [x, y] = [a - 24, Math.abs(b - 14)];
    const arm = Math.abs(y - (3.4 + (12 - Math.min(12, x)) * 0.36));
    if (x > 12) return Math.abs(y - (16.5 - x) * 0.95) < 1.2 && y < 4.6 ? [C.WHITE, 0.6] : null;
    const fade = hash(Math.floor((a + k * 3) / 2), Math.floor(b / 2), 52);
    if (arm < 0.9 && fade > 0.25 + Math.max(0, -x) / 34) return [C.WHITE, 0.4];
    return x < -10 && y < 2.6 && fade > 0.55 + Math.max(0, -x - 10) / 40 ? [C.WATER, 2.4] : null;
  };
  return [face([[-10, 2, 0.05], [34, 2, 0.05], [34, 30, 0.05], [-10, 30, 0.05]], (a, b, ...r) => foamy(a, b, ...r), [0, 0, 1])];
}

/** The level of quays above the water. */
const QUAY = 7;
const bollard = (u: number, v: number): Solid[] => [column(u, v, QUAY, QUAY + 2.2, 1, 1, plain(C.IRON)), column(u, v, QUAY + 2.2, QUAY + 2.9, 1.5, 1.5, plain(C.IRON, 0.8))];
const pavement: Material = (a, b) => [C.PAVING, (mod(a, 8) < 0.7 || mod(b, 8) < 0.7 ? -0.7 : 0.3) + (hash(Math.floor(a / 8), Math.floor(b / 8), 53) - 0.5) * 0.5];

/** A quay with a shed and a crane; ships lie in front of it at +v. */
export function harbour(): Solid[] {
  const wall: Material = (a, b) => (a > 3 && a < 8 && b < 6 ? [C.GREEN, mod(a, 1.7) < 0.5 ? -1 : 0.3] : b > 6.6 && b < 7.4 ? [C.CREAM, 0] : [C.BRICK, (hash(Math.floor((a + Math.floor(b / 2) * 2) / 3), Math.floor(b / 2), 54) - 0.5) * 1.1]);
  return [
    ...box(0, 0, 0, 32, 26, QUAY, { top: pavement, v: quayWall, u: quayWall }),
    ...box(0, 24.6, QUAY, 32, 26, QUAY + 0.7, plain(C.PAVING, 1.4)),
    ...[3, 16, 29].flatMap((u) => bollard(u, 23)),
    // Fenders and a ladder on the wall.
    ...[7, 12, 20, 25].flatMap((u) => box(u - 0.6, 26, 1.4, u + 0.6, 26.8, QUAY - 0.6, plain(C.WOOD, -0.2))),
    ...block(2, 2.5, QUAY, 17, 13, QUAY + 9, wall, plain(C.ROOF_SLATE)),
    ...gable(2, 2.5, 17, 13, QUAY + 9, 4.6, true, roofing(C.ROOF_TILES, 3), wall, 1.1),
    // The crane on its rails.
    ...[[20.5, 9], [27.5, 9], [20.5, 17], [27.5, 17]].flatMap(([u, v]) => box(u! - 0.7, v! - 0.7, QUAY, u! + 0.7, v! + 0.7, QUAY + 9, plain(C.STEEL, 0.2))),
    ...box(19.5, 8, QUAY + 9, 28.5, 18, QUAY + 10.4, plain(C.STEEL, 0.9)),
    ...block(21, 9, QUAY + 10.4, 27, 15, QUAY + 15.6, (a, b) => (b > 1.8 && b < 4 && a > 1 && a < 5 ? [C.GLASS, 1.2] : [C.COMPANY, 0.2]), plain(C.ROOF_SLATE, 0.6)),
    ...bar([24, 14, QUAY + 13], [24, 30, QUAY + 27], 0.75, (a) => [mod(a, 3) < 1.5 ? C.GOLD : C.IRON, 0.5]),
    ...box(23.8, 29.6, QUAY + 9, 24.2, 30, QUAY + 27, plain(C.IRON)),
    ...box(22.4, 28.4, QUAY + 5.6, 25.6, 31.2, QUAY + 9, plain(C.WHEAT, 0.2)),
    // Goods waiting on the quay.
    ...box(5, 16, QUAY, 9, 20, QUAY + 3.6, plain(C.WHEAT, -0.2)), ...box(9.6, 16.6, QUAY, 12.6, 19.6, QUAY + 2.8, plain(C.WOOD, 0.8)),
    column(14.6, 18, QUAY, QUAY + 3.4, 1.4, 1.4, plain(C.BLUEWALL, 0.4)),
  ];
}

/** A shipyard: a hall open to the water at +v, with a new ship on the slipway. */
export function shipyard(): Solid[] {
  const side: Material = (a, b) => (b > 7 && b < 12 && mod(a, 6) > 1.6 && mod(a, 6) < 5 ? [C.GLASS, 0.8] : [C.BRICK, (hash(Math.floor((a + Math.floor(b / 2) * 2) / 4), Math.floor(b / 2), 55) - 0.5) * 1.1]);
  const mouth: Material = (a, b) => (a > 5 && a < 21 && b < 13 ? [C.COAL, 0.3] : b > 13 && b < 14.4 ? [C.GOLD, 0.2] : side(a, b));
  const slip: Material = (a, b) => [C.WOOD, mod(b, 3) < 0.9 ? -1.2 : Math.abs(a - 5) < 0.7 || Math.abs(a - 11) < 0.7 ? 1.6 : 0.3];
  return [
    ...box(0, 0, 0, 32, 17, QUAY, { top: pavement, v: quayWall, u: quayWall }),
    ...box(3, 1.5, QUAY, 29, 15, QUAY + 16, { top: plain(C.ROOF_SLATE), v: mouth, u: side }),
    ...gable(3, 1.5, 29, 15, QUAY + 16, 6, true, seams(C.STEEL, 3), side, 1),
    // The slipway down into the water, and the bow of the ship on it.
    face([[8, 14, QUAY], [24, 14, QUAY], [24, 31, 0.3], [8, 31, 0.3]], slip, [0, QUAY, 17]),
    face([[24, 14, QUAY], [24, 31, 0.3], [24, 14, 0]], plain(C.WOOD, -0.8), [1, 0, 0]),
    ...place(hull(16, 16, 22, 8, 6, C.COMPANY, DECK), 0, 1, 5.4, 1),
    ...[[5, 26], [27, 26]].flatMap(([u, v]) => [column(u!, v!, 0, 10, 0.9, 0.9, plain(C.WOOD, 0.2)), column(u!, v!, 10, 11, 1.3, 0.6, plain(C.WHITE, 0.4))]),
    // A small crane beside the hall.
    column(28.6, 12.6, QUAY + 16, QUAY + 30, 0.8, 0.7, plain(C.GOLD, 0.2)),
    ...bar([28.6, 12.6, QUAY + 29], [17, 22, QUAY + 29], 0.55, plain(C.GOLD, 0.6)),
    ...box(18.4, 20.4, QUAY + 17, 18.8, 20.8, QUAY + 29, plain(C.IRON)),
  ];
}

/** An oil platform on 2x2 tiles; its landing is in the front corner, where ships come to it at +v. */
export function oilRig(): Solid[] {
  const top = 20;
  const deck: Material = (a, b) => [C.STEEL, (mod(a, 6) < 0.6 || mod(b, 6) < 0.6 ? -1 : 0) + (hash(Math.floor(a / 6), Math.floor(b / 6), 56) - 0.5) * 0.6];
  const rim: Material = (a, b) => (b > 1 && b < 2.6 ? [mod(a, 4) < 2 ? C.GOLD : C.IRON, 0.4] : [C.STEEL, -0.6]);
  const leg = (u: number, v: number): Solid[] => [column(u, v, 0, top, 2, 1.8, (_a, b) => [b < 3 ? C.ORE : C.STEEL, 0]), column(u, v, 0, 0.3, 3.4, 3.4, plain(C.WHITE, 0.2))];
  const [a, b] = [11, 49];
  return [
    ...[[a, a], [b, a], [a, b], [b, b]].flatMap(([u, v]) => leg(u!, v!)),
    // Bracing between the legs on the sides that show.
    ...bar([a, b, 3], [b, b, top - 2], 0.6, plain(C.STEEL, -0.4)), ...bar([b, b, 3], [a, b, top - 2], 0.6, plain(C.STEEL, -0.4)),
    ...bar([b, a, 3], [b, b, top - 2], 0.6, plain(C.STEEL, -0.7)), ...bar([b, b, 3], [b, a, top - 2], 0.6, plain(C.STEEL, -0.7)),
    ...box(6, 6, top, 54, 54, top + 4, { top: deck, v: rim, u: rim }),
    ...place(derrick(20, 20), 0, 0, top + 4),
    // Quarters, tanks and the crane.
    ...block(33, 9, top + 4, 51, 22, top + 14, cabin(5), plain(C.CREAM, 0.6)),
    ...block(37, 11, top + 14, 48, 20, top + 18, cabin(4, C.CREAM), plain(C.COMPANY, 0.4)),
    column(43, 32, top + 4, top + 15, 5.4, 5.4, plates(C.WHITE, C.COMPANY, 11), plain(C.WHITE, 0.4)),
    column(18, 44, top + 4, top + 12, 5, 5, plates(C.STEEL, C.COMPANY, 8), plain(C.STEEL, 0.9)),
    barrel(28, 40, 44, top + 6.4, 2.2, true, plain(C.CREAM, 0.2), plain(C.CREAM, 0.8)),
    column(49, 47, top + 4, top + 16, 1.4, 1.2, plain(C.GOLD, 0.2)),
    ...bar([49, 47, top + 15], [40, 62, top + 24], 0.7, plain(C.GOLD, 0.6)),
    ...box(39.8, 61.6, top + 4, 40.2, 62, top + 24, plain(C.IRON)),
    // The flare on its boom.
    ...bar([8, 34, top + 4], [-1, 36, top + 26], 0.6, plain(C.IRON, 1.4)),
    column(-1, 36, top + 25, top + 28, 1.2, 1.2, plain(C.IRON, 0.8), plain(C.COAL)),
    // The landing with its stairs.
    ...box(42, 54, 4, 60, 63, 5.6, { top: DECK, v: plain(C.WOOD, -0.6), u: plain(C.WOOD, -0.6) }),
    ...[[43.4, 61.6], [58.6, 61.6], [58.6, 55]].map(([u, v]) => column(u!, v!, 0, 9, 0.9, 0.9, plain(C.WOOD, 0.2))),
    ...bar([56, 56, 5.6], [52, 53, top], 1, (x) => [C.STEEL, mod(x, 2) < 1 ? 0.8 : -0.6]),
    ellipsoid(56.4, 58, 7, 1.5, 1.5, plain(C.COMPANY, 0.4)),
  ];
}

/**
 * One half of an opening span along u, hinged at the edge of the tile
 * (`side` 0: at u = 0, 1: at u = 32) and lifted by `t` from 0 to 1. Its deck is at 0.
 */
export function leaf(rail: boolean, side: 0 | 1, t: number): Solid[] {
  const angle = t * 1.25;
  const s = side === 0 ? 1 : -1;
  const at = (d: number, up: number): [number, number] => [side * 32 + s * (d * Math.cos(angle) - up * Math.sin(angle)), d * Math.sin(angle) + up * Math.cos(angle)];
  const ramp = rail ? C.STEEL : C.GREEN;
  const top: Material = rail
    ? (a, b) => (Math.abs(a - 6) < 0.8 || Math.abs(a - 12) < 0.8 ? [C.STEEL, 1.6] : mod(b, 3.4) < 1.4 && a > 3.6 && a < 14.4 ? [C.WOOD, 0.2] : [C.BALLAST, -1])
    : (a, b) => (Math.abs(a - 9) < 0.5 && mod(b, 6) < 3 ? [C.WHITE, 0] : [C.ASPHALT, a < 1.4 || a > 16.6 ? 1.2 : 0]);
  const quad = (d0: number, d1: number, u0: number, u1: number, v: number, m: Material): Solid => {
    const [p, q, r, w] = [at(d0, u0), at(d1, u0), at(d1, u1), at(d0, u1)];
    return face([[p[0], v, p[1]], [q[0], v, q[1]], [r[0], v, r[1]], [w[0], v, w[1]]], m, [0, v > 16 ? 1 : -1, 0]);
  };
  const plate = (up: number, m: Material, facing: number): Solid => {
    const [p, q] = [at(0, up), at(16, up)];
    return face([[p[0], 7, p[1]], [p[0], 25, p[1]], [q[0], 25, q[1]], [q[0], 7, q[1]]], m, [-s * Math.sin(angle) * facing, 0, Math.cos(angle) * facing]);
  };
  const truss: Material = (a, b) => (b < 1 || b > 4 || mod(a, 4) < 0.8 || Math.abs(mod(a, 4) - b * 0.8) < 0.5 ? [ramp, 0.8] : null);
  const [e0, e1] = [at(16, -2.4), at(16, 0)];
  return [
    plate(0, (a, b, ...r) => top(a, b, ...r), 1),
    plate(-2.4, (a, b) => [ramp, mod(b, 5) < 1 || mod(a, 6) < 1 ? 0.6 : -0.9], -1),
    ...[7, 25].flatMap((v) => [quad(0, 16, -2.4, 0, v, plain(ramp, 0.2)), quad(0, 16, 0, 5, v, truss)]),
    face([[e0[0], 7, e0[1]], [e0[0], 25, e0[1]], [e1[0], 25, e1[1]], [e1[0], 7, e1[1]]], (a) => [mod(a, 4) < 2 ? C.COMPANY : C.WHITE, 0.4], [s * Math.cos(angle), 0, Math.sin(angle)]),
  ];
}

/** What shows where a bridge opens: the seam in the middle, hinges, and stripes along the sides. */
export const seam: Material = (a, b) => {
  if (b < 7 || b > 25) return null;
  if (Math.abs(a - 16) < 0.7) return [C.IRON, 0];
  if (a < 1.2 || a > 30.8) return [C.IRON, 0.6];
  return (b < 9 || b > 23) && (a < 7 || a > 25) ? [mod(a + b, 3) < 1.5 ? C.GOLD : C.IRON, 0.4] : null;
};
