/** The company's headquarters on 2x2 tiles: from a wooden office to an art deco tower (all original). */
import * as C from './colors.ts';
import { bricks, planks, plain, roofing, seams, speckle, tree, walls } from './models.ts';
import { box, column, ellipsoid, face, gable, pyramid, type Material, type Ramp, type Solid } from './raster.ts';

/** A company flag on a pole. */
const flag = (u: number, v: number, z: number, height: number): Solid[] => [
  column(u, v, z, z + height, 0.6, 0.5, plain(C.WHITE)),
  face([[u, v, z + height - 6], [u + 9, v, z + height - 6], [u + 9, v, z + height], [u, v, z + height]], (a) => [C.COMPANY, a % 4 < 2 ? 0.4 : 0], [0, 1, 0]),
];

/** A clock on a wall `len` wide, with its middle at height `at`. */
const clock = (wall: Material, len: number, at: number, r = 3.4): Material => (a, b) => {
  const [x, y] = [a - len / 2, b - at];
  const d = Math.hypot(x, y);
  if (d > r + 0.8) return wall(a, b);
  if (d > r) return [C.GOLD, 0];
  if ((Math.abs(x) < 0.6 && y > 0 && y < r - 0.8) || (Math.abs(y) < 0.6 && x > 0 && x < r - 1.4)) return [C.COAL, 0];
  return [C.WHITE, 1];
};

/** The company's red board with a row of light letters. */
const board = (u0: number, u1: number, v: number, z: number): Solid[] =>
  box(u0, v, z, u1, v + 1, z + 5, (a, b) => [b > 1.5 && b < 3.5 && a > 2 && a < u1 - u0 - 2 && a % 3 < 2 ? C.CREAM : C.COMPANY, 0.4]);

/** Strips of glass between piers, all the way up. */
const piers = (wall: Ramp, seed: number): Material => (a, b) => {
  const x = a % 5;
  if (x < 2.2) return [wall, x < 0.7 ? 0.8 : 0.2];
  if (b % 8 < 2.4) return [C.ROOF_COPPER, -0.6];
  return (Math.floor(a / 5) * 7 + Math.floor(b / 8) * 5 + seed) % 6 === 0 ? [C.GLOW, 0.4] : [C.GLASS, b % 8 > 6.5 ? 1.2 : 0];
};

export function headquarters(level: number): Solid[] {
  const slab = (r: Ramp): Solid[] => box(3, 3, 0, 61, 61, 1, plain(r, 0.2));
  switch (level) {
    case 1: {
      const wood = planks(C.WOOD);
      return [
        ...box(12, 12, 0, 44, 34, 13, walls(wood, 32, 22, 13, { door: 7, sill: 4, lit: 0.4, seed: 2 })),
        ...gable(12, 12, 44, 34, 13, 9, true, roofing(C.ROOF_TILES, 3), wood, 2),
        ...box(35, 16, 16, 38, 19, 28, bricks(C.BRICK)),
        ...board(18, 38, 34, 9.5),
        ...flag(50, 40, 0, 30),
        ...box(10, 44, 0, 17, 51, 6, planks(C.WOOD)),
        ...box(18, 46, 0, 24, 52, 5, planks(C.WOOD)),
        ...box(12, 45, 6, 17, 50, 10, planks(C.WOOD)),
        ...tree(52, 16, 1, 3),
      ];
    }
    case 2: {
      const brick = bricks(C.BRICK);
      return [
        ...box(8, 10, 0, 46, 36, 24, walls(brick, 38, 26, 24, { door: 19, sill: 4, lit: 0.35, trim: C.CREAM, seed: 4, h: 6 })),
        ...box(7.5, 9.5, 23, 46.5, 36.5, 24.5, plain(C.CREAM, 0.4)),
        ...gable(8, 10, 46, 36, 24.5, 11, true, roofing(C.ROOF_SLATE, 2), brick, 2),
        ...box(13, 14, 28, 17, 17, 41, brick),
        ...box(37, 14, 28, 41, 17, 41, brick),
        ...board(16, 38, 36, 10.5),
        // The cart shed.
        ...box(46, 12, 0, 59, 32, 12, { top: seams(C.ROOF_TILES, 3), u: planks(C.WOOD), v: (a, b) => (a > 2 && a < 11 && b < 9 ? [C.GREEN, a % 3 < 1 ? -0.8 : 0] : planks(C.WOOD)(a, b)) }),
        ...flag(52, 46, 0, 36),
        ...tree(14, 50, 1.05, 5),
        ...tree(30, 53, 0.9, 7),
      ];
    }
    case 3: {
      const stone = speckle(C.CREAM, 5);
      const front = walls(stone, 50, 26, 36, { door: 25, sill: 4, lit: 0.35, seed: 6, h: 6 });
      const tower = clock(stone, 14, 51);
      return [
        ...slab(C.PAVING),
        ...box(7, 10, 0, 57, 36, 36, front),
        ...box(6.5, 9.5, 12, 57.5, 36.5, 13.2, plain(C.WHITE, 0.3)),
        ...box(6, 9, 35, 58, 37, 37, plain(C.WHITE, 0.5)),
        ...gable(7, 10, 57, 36, 37, 9, true, roofing(C.ROOF_TILES, 6), stone, 1),
        ...box(25, 24, 0, 39, 38, 57, { top: stone, u: tower, v: (a, b) => (b < 9 && a > 4 && a < 10 ? [C.WOOD, b > 8 ? 1 : 0] : tower(a, b)) }),
        ...box(24, 23, 56, 40, 39, 58, plain(C.WHITE, 0.5)),
        ...pyramid(25, 24, 39, 38, 58, 14, roofing(C.ROOF_COPPER, 2)),
        ...flag(32, 31, 70, 14),
        ...board(9, 23, 36, 13.5),
        ...board(41, 55, 36, 13.5),
        ...tree(13, 51, 0.95, 5),
        ...tree(51, 51, 0.95, 9),
      ];
    }
    case 4: {
      const brick = bricks(C.BRICK);
      const o = { sill: 4, lit: 0.4, trim: C.CREAM, h: 6, seed: 8 } as const;
      const tower = clock(walls(brick, 18, 18, 66, { ...o, sill: 4, height: 50 }).u, 18, 59, 4.2);
      return [
        ...slab(C.PAVING),
        ...box(6, 8, 0, 58, 32, 46, walls(brick, 52, 24, 46, { ...o, door: 34 })),
        ...box(6, 32, 0, 26, 54, 46, walls(brick, 20, 22, 46, o)),
        ...box(5.5, 7.5, 11.5, 58.5, 32.5, 13, plain(C.CREAM, 0.5)),
        ...box(5.5, 32, 11.5, 26.5, 54.5, 13, plain(C.CREAM, 0.5)),
        ...box(5, 7, 45, 59, 33, 47.5, plain(C.CREAM, 0.6)),
        ...box(5, 33, 45, 27, 55, 47.5, plain(C.CREAM, 0.6)),
        ...gable(6, 8, 58, 32, 47.5, 10, true, roofing(C.ROOF_COPPER, 3), brick, 0),
        ...gable(6, 28, 26, 54, 47.5, 10, false, roofing(C.ROOF_COPPER, 3), brick, 0),
        // The clock tower where the wings meet.
        ...box(24, 26, 0, 42, 44, 68, { top: brick, u: tower, v: tower }),
        ...box(23, 25, 67, 43, 45, 69.5, plain(C.CREAM, 0.6)),
        ...pyramid(24, 26, 42, 44, 69.5, 18, roofing(C.ROOF_COPPER, 1)),
        ...flag(33, 35, 85, 14),
        ...board(42, 57, 32, 13.5),
        ...tree(48, 50, 1, 5),
        ...tree(56, 44, 0.8, 9),
      ];
    }
    default: {
      const side = piers(C.CREAM, 1);
      const step = (inset: number, z0: number, z1: number, seed: number): Solid[] => [
        ...box(inset, inset, z0, 64 - inset, 64 - inset, z1, { top: plain(C.PAVING, 0.4), u: piers(C.CREAM, seed), v: piers(C.CREAM, seed + 3) }),
        ...box(inset - 0.6, inset - 0.6, z1 - 0.5, 64.6 - inset, 64.6 - inset, z1 + 1.2, plain(C.WHITE, 0.5)),
      ];
      const crown = clock(side, 20, 13, 5);
      return [
        ...slab(C.PAVING),
        ...step(7, 0, 30, 1),
        ...step(13, 31, 62, 5),
        ...step(19, 63, 88, 2),
        ...box(22, 22, 89, 42, 42, 108, { top: plain(C.ROOF_COPPER), u: crown, v: crown }),
        ...box(21.4, 21.4, 107.5, 42.6, 42.6, 109.5, plain(C.GOLD, 0.4)),
        ...pyramid(23, 23, 41, 41, 109.5, 15, seams(C.ROOF_COPPER, 3)),
        column(32, 32, 121, 136, 1.2, 0.4, plain(C.GOLD, 0.6)),
        // The entrance with its canopy and the company's name.
        ...box(24, 57, 0, 40, 58, 12, (a, b) => [Math.abs(a - 8) < 4 && b < 10 ? C.GLOW : C.GOLD, a % 2 < 1 ? -0.4 : 0.4]),
        ...box(22, 57, 11, 42, 62, 13, plain(C.COMPANY, 0.4)),
        ...board(18, 46, 57, 22),
        ...[[11, 60], [53, 60]].flatMap(([u, v]) => [column(u!, v!, 0, 4, 2.2, 2.6, plain(C.ROCK)), ellipsoid(u!, v!, 6.5, 3.2, 3.6, plain(C.FIR, 0.6))]),
      ];
    }
  }
}
