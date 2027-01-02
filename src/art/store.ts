/**
 * The warehouses for trucks. The front with the gates faces +v. They are drawn
 * in layers, so trucks can be seen driving in: the inside, then what stands in
 * it, and over that the walls and the roof with holes where the gates are.
 */
import * as C from './colors.ts';
import { hash, plain, planks, seams, speckle, wheels } from './models.ts';
import { box, column, face, type Material, type Ramp, type Solid } from './raster.ts';

/** The building: from its back wall to its front, and its height up to the eaves. */
const [BACK, FRONT, EAVES, RISE] = [3, 25, 13, 6];
/** Free ends stand a little inside the tile. */
const INSET = 2;
/** The two gates: from, to, and how tall. */
export const GATES = [[6.5, 15], [17, 25.5]] as const;
const TALL = 10;
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const ridge = (BACK + FRONT) / 2;

const brick: Material = (a, b) => [C.BRICK, (hash(Math.floor((a + Math.floor(b / 2) * 2) / 4), Math.floor(b / 2), 61) - 0.5) * 1.1];
const wall: Material = (a, b) => (b < 1.6 ? [C.ROCK, 0] : b > EAVES - 1.3 ? [C.CREAM, 0] : brick(a, b));
const roof: Material = (a, b) => [C.ROOF_SLATE, (mod(a, 4) < 0.9 ? -0.9 : 0.1) + (mod(b, 5) < 0.6 ? -0.4 : 0)];
/** Windows high up in the back wall, `w` lit or not. */
const pane = (a: number, b: number): boolean => mod(a, 8) > 2 && mod(a, 8) < 6.2 && b > 5 && b < 10;
const rear: Material = (a, b) => {
  if (!pane(a, b)) return wall(a, b);
  return mod(mod(a, 8) - 2, 1.5) < 0.4 || Math.abs(b - 7.5) < 0.3 ? [C.WHITE, -0.6] : [C.GLASS, 0.4];
};

/** The floor, the yard in front, and the walls and shelves as seen through the gates. */
export function storeInside(lit: boolean, r: number): Solid[] {
  const l = lit ? 0 : -2;
  const [u0, u1] = [INSET + 0.3, 32 - INSET - 0.3];
  // The end wall on the far side.
  const far = r === 0 ? u0 : u1;
  const inner: Material = (a, b) => (lit && b > 8 && b < 9.2 && mod(a, 8) < 5 ? [C.GLOW, 2] : mod(a, 8) < 1 ? [C.WOOD, l - 0.5] : [C.BRICK, l - 0.4]);
  const goods = (r: Ramp): Material => (a, b) => [r, l + (mod(a, 3.2) < 0.6 || mod(b, 3) < 0.6 ? -1.2 : 0)];
  return [
    face([[u0, BACK, 0.1], [u1, BACK, 0.1], [u1, FRONT, 0.1], [u0, FRONT, 0.1]], (a, b) => [lit ? C.CREAM : C.PAVING, l - 0.6 + (hash(Math.floor(a / 3), Math.floor(b / 3), 62) - 0.5) * 0.5], [0, 0, 1]),
    face([[u0, BACK + 0.2, 0], [u1, BACK + 0.2, 0], [u1, BACK + 0.2, EAVES], [u0, BACK + 0.2, EAVES]], inner, [0, 1, 0]),
    face([[far, BACK, 0], [far, FRONT, 0], [far, FRONT, EAVES], [far, BACK, EAVES]], inner, [r === 0 ? 1 : -1, 0, 0]),
    ...box(3, BACK + 0.4, 0, 7, BACK + 4.5, 6, goods(C.WHEAT)), ...box(8, BACK + 0.4, 0, 14, BACK + 4, 4, goods(C.WOOD)),
    ...box(17, BACK + 0.4, 0, 22, BACK + 4.4, 7, goods(C.WOOD)), ...box(24, BACK + 0.4, 0, 29, BACK + 4, 5, goods(C.WHEAT)),
  ];
}

/** Goods in the yard on both sides of the gates. */
export function storeYard(): Solid[] {
  return [
    ...box(0.6, 26.4, 0, 4.8, 30.4, 0.8, planks(C.WOOD)), ...box(1, 26.8, 0.8, 4.4, 30, 3.8, planks(C.WHEAT)), ...box(1.4, 27.4, 3.8, 3.8, 29.6, 5.8, planks(C.WOOD)),
    ...box(27.2, 26.4, 0, 31.4, 30.4, 0.8, planks(C.WOOD)), ...box(27.6, 27, 0.8, 30.8, 29.8, 3.4, planks(C.WOOD)),
    column(26, 27, 0, 3.4, 1.3, 1.3, (_a, b) => [C.COMPANY, mod(b, 1.7) < 0.5 ? -1 : 0]),
  ];
}

/**
 * The walls that face the viewer after `r` quarter turns, and the roof.
 * `ends`: 1 = the hall goes on at u = 0, 2 = at u = 32.
 */
export function storeShell(ends: number, r: number): Solid[] {
  const u0 = ends & 1 ? 0 : INSET;
  const u1 = ends & 2 ? 32 : 32 - INSET;
  const r0 = ends & 1 ? 0 : u0 - 1;
  const r1 = ends & 2 ? 32 : u1 + 1;
  const out: Solid[] = [];
  const gates = r === 0 || r === 3;
  const front: Material = (a, b) => {
    const u = a + u0;
    for (const [g0, g1] of GATES) {
      if (u > g0 && u < g1 && b < TALL) return null;
      if (u > g0 - 0.9 && u < g1 + 0.9 && b < TALL + 0.9) return [C.CREAM, 0.2];
    }
    return wall(u, b);
  };
  const eave = 0.35;
  const drop = (1.2 * RISE) / (ridge - BACK);
  const at = EAVES + eave;
  if (gates) {
    out.push(face([[u0, FRONT, 0], [u1, FRONT, 0], [u1, FRONT, EAVES], [u0, FRONT, EAVES]], front, [0, 1, 0]));
    // A canopy in the company's colour over the gates, and a lamp between them.
    out.push(...box(GATES[0][0] - 1.5, FRONT, TALL + 0.9, GATES[1][1] + 1.5, FRONT + 2.2, TALL + 1.8, (a) => [C.COMPANY, mod(a, 4) < 2 ? 0.9 : -0.3]));
    out.push(...box(15.4, FRONT, 6.6, 16.6, FRONT + 0.9, 8.2, plain(C.GLOW, 1)));
  } else {
    out.push(face([[32, BACK, 0], [0, BACK, 0], [0, BACK, EAVES], [32, BACK, EAVES]], (a, b) => (a < 32 - u1 || a > 32 - u0 ? null : rear(a, b)), [0, -1, 0]));
  }
  // The end wall towards the viewer.
  const right = r < 2;
  if (!(ends & (right ? 2 : 1))) {
    const u = right ? u1 : u0;
    const gable: Material = (a, b) => {
      const v = BACK + a;
      if (b > EAVES + RISE * (1 - Math.abs(v - ridge) / (ridge - BACK))) return null;
      if (Math.hypot(v - ridge, b - EAVES) < 2.2) return Math.hypot(v - ridge, b - EAVES) > 1.5 ? [C.CREAM, 0.3] : [C.GLASS, 0.6];
      if (b > 4.5 && b < 9 && mod(a, 7.3) > 2.4 && mod(a, 7.3) < 5.6) return [C.GLASS, b > 8 ? 1.2 : 0.2];
      return wall(a, b);
    };
    out.push(face([[u, BACK, 0], [u, FRONT, 0], [u, FRONT, EAVES + RISE], [u, BACK, EAVES + RISE]], gable, [right ? 1 : -1, 0, 0]));
  }
  out.push(
    face([[r0, FRONT + 1.2, at - drop], [r1, FRONT + 1.2, at - drop], [r1, ridge, at + RISE], [r0, ridge, at + RISE]], roof, [0, 1, 1]),
    face([[r0, BACK - 1.2, at - drop], [r1, BACK - 1.2, at - drop], [r1, ridge, at + RISE], [r0, ridge, at + RISE]], roof, [0, -1, 1]),
  );
  // A long skylight along the ridge, which joins up in a long hall.
  const s0 = ends & 1 ? 0 : 6;
  const s1 = ends & 2 ? 32 : 26;
  out.push(...box(s0, ridge - 2.6, EAVES + RISE - 1.4, s1, ridge + 2.6, EAVES + RISE + 1.8, { top: seams(C.STEEL, 4), v: (a) => (mod(a, 4) < 0.8 ? [C.WHITE, 0] : [C.GLASS, 1]), u: plain(C.STEEL, 0.2) }));
  return out;
}

/** Light in the windows at the back (`u0`, `u1` as the shell). */
export function storeGlow(ends: number): Solid[] {
  const [u0, u1] = [ends & 1 ? 0 : INSET, ends & 2 ? 32 : 32 - INSET];
  return [face([[32, BACK - 0.1, 0], [0, BACK - 0.1, 0], [0, BACK - 0.1, EAVES], [32, BACK - 0.1, EAVES]], (a, b) => (a < 32 - u1 || a > 32 - u0 || !pane(a, b) ? null : mod(mod(a, 8) - 2, 1.5) < 0.4 || Math.abs(b - 7.5) < 0.3 ? [C.WHITE, 0] : [C.GLOW, 1.4]), [0, -1, 0])];
}

/** The roller shutter of a gate, `open` from 0 to 1. */
export function shutter(side: 0 | 1, open: number): Solid[] {
  const [u0, u1] = GATES[side];
  const low = open * (TALL - 1);
  return [face([[u0, FRONT - 0.4, low], [u1, FRONT - 0.4, low], [u1, FRONT - 0.4, TALL], [u0, FRONT - 0.4, TALL]], (a, b) => [C.STEEL, b < 0.8 ? -1.6 : mod(b + low, 1.9) < 0.6 ? -0.9 : a < 0.6 || a > u1 - u0 - 0.6 ? -0.5 : 0.5], [0, 1, 0])];
}

/** A forklift driving along +u, with its forks in front. */
export function forklift(): Solid[] {
  return [
    ...wheels(13.4, 17.6, 16, 1.6, 4.2, 1.1),
    ...box(11.8, 14.2, 0.9, 17.6, 17.8, 3.4, { top: plain(C.IRON, 0.6), v: speckle(C.GOLD, 63, 0.4), u: plain(C.GOLD, 0.2) }),
    ...box(11.8, 14.4, 3.4, 13.4, 17.6, 4.6, plain(C.GOLD, 0.4)),
    column(14.8, 16, 3.4, 6, 1, 0.8, plain(C.BLUEWALL, 0.6)), column(14.8, 16, 6, 7.4, 0.9, 0.7, plain(C.SAND, 1)),
    ...box(13, 14.3, 8, 17, 17.7, 8.5, plain(C.IRON, 1)),
    ...box(17.6, 14.6, 0.6, 18.2, 15.2, 8.6, plain(C.IRON, 0.8)), ...box(17.6, 16.8, 0.6, 18.2, 17.4, 8.6, plain(C.IRON, 0.8)),
    ...box(18.2, 14.7, 0.6, 21.4, 15.3, 1, plain(C.STEEL)), ...box(18.2, 16.7, 0.6, 21.4, 17.3, 1, plain(C.STEEL)),
  ];
}
