/**
 * Shores and harbours: sand, shallow water, foam, rocky rims, quays, boats.
 *
 * Shore pictures are named after where the other element is, seen from the
 * tile: `edges` uses the direction bits 1 = -v, 2 = +u, 4 = +v, 8 = -u and
 * `corners` 1 = (+u, -v), 2 = (+u, +v), 4 = (-u, +v), 8 = (-u, -v).
 */
import * as C from './colors.ts';
import { WATER_FRAMES } from './kinds.ts';
import { boulder, hash, plain } from './models.ts';
import { box, column, ellipsoid, face, gable, type Material, type Ramp, type Solid, type Texel } from './raster.ts';

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Distance from the marked edges and corners of a tile. */
function reach(edges: number, corners: number, a: number, b: number): number {
  let d = 99;
  if (edges & 1) d = Math.min(d, b);
  if (edges & 2) d = Math.min(d, 32 - a);
  if (edges & 4) d = Math.min(d, 32 - b);
  if (edges & 8) d = Math.min(d, a);
  if (corners & 1) d = Math.min(d, Math.hypot(32 - a, b));
  if (corners & 2) d = Math.min(d, Math.hypot(32 - a, 32 - b));
  if (corners & 4) d = Math.min(d, Math.hypot(a, 32 - b));
  if (corners & 8) d = Math.min(d, Math.hypot(a, b));
  return d;
}
/** A gentle wobble that fits from tile to tile. */
const wobble = (a: number, b: number): number => Math.sin((a / 16) * Math.PI) * 1.6 + Math.sin((b / 16) * Math.PI + 1) * 1.6 + Math.sin(((a + b) / 8) * Math.PI) * 0.8;
const grain = (a: number, b: number, s: number): number => hash(Math.floor(a / 2), Math.floor(b / 2), s);

const sand = (a: number, b: number, l = 0): Texel => [C.SHORE, -0.35 + l + (grain(a, b, 21) > 0.92 ? -0.9 : grain(a, b, 22) > 0.94 ? 0.7 : 0)];

/** Land tile with water at the marked sides: beach, rocky rim, green bank or quay edge. */
export const shore = {
  beach: (edges: number, corners: number): Material => (a, b) => {
    const d = reach(edges, corners, a, b) + wobble(a, b);
    const edge = 17 + (grain(a, b, 23) - 0.5) * 5;
    return d < edge ? sand(a, b, d < 3 ? -0.5 : 0) : null;
  },
  rim: (edges: number, corners: number): Material => (a, b) => {
    const d = reach(edges, corners, a, b) + wobble(a, b) * 0.8 + (grain(a, b, 24) - 0.5) * 5;
    return d < 6.5 ? [C.ROCK, -0.9 + (grain(a, b, 25) - 0.4) * 2.2] : null;
  },
  bank: (edges: number, corners: number): Material => (a, b) => {
    const d = reach(edges, corners, a, b) + wobble(a, b) * 0.4 + (grain(a, b, 26) - 0.5) * 2;
    return d < 2.4 ? [C.EARTH, -0.4 + (grain(a, b, 27) > 0.8 ? 1 : 0)] : null;
  },
  kerb: (edges: number, corners: number): Material => (a, b) => {
    const d = reach(edges, corners, a, b);
    return d < 3 ? [C.PAVING, 0.7 + (mod(a + b, 8) < 0.8 ? -1 : 0)] : d < 3.9 ? [C.PAVING, -2] : null;
  },
} as const;

/** Ground that spills onto a tile from one side (0-3: edges, 4-7: corners), thinning out. */
export const spill = (top: Material, part: number): Material => {
  const [edges, corners] = part < 4 ? [1 << part, 0] : [0, 1 << (part - 4)];
  return (a, b, ...rest) => {
    const d = reach(edges, corners, a, b) + wobble(a, b) * 1.1;
    // Clumps of two sizes, fewer and fewer the further in.
    const clump = hash(Math.floor(a / 5), Math.floor(b / 5), 41) * 0.55 + grain(a, b, 42) * 0.45;
    return d < 2 || (d < 21 && clump > 0.12 + ((d - 2) / 19) * 0.8) ? top(a, b, ...rest) : null;
  };
};

/** Clear, shallow water outside a beach. */
export const shallow = (edges: number, corners: number): Material => (a, b) => {
  const d = reach(edges, corners, a, b) + wobble(a, b) + (grain(a, b, 28) - 0.5) * 3;
  return d < 15 ? [C.SHALLOW, 0.4] : d < 25 ? [C.SHALLOW, -1] : null;
};

/** How far a beach slopes out into the water tile. */
const RUN = 8;
/** A line of foam along one side (0-3: edges, 4-7: corners), rolling in and out; `out` where the sand slopes out. */
export const foam = (part: number, out: boolean, k: number): Material => {
  const [edges, corners] = part < 4 ? [1 << part, 0] : [0, 1 << (part - 4)];
  const t = (k / WATER_FRAMES) * Math.PI * 2;
  return (a, b) => {
    const d = reach(edges, corners, a, b) - (out ? RUN - 1.2 : 0.4);
    const front = 1.9 + Math.sin(t + Math.sin((a / 16) * Math.PI) + Math.sin((b / 16) * Math.PI)) * 1.3 + wobble(a, b) * 0.25;
    if (d < 0 || d > front) return null;
    return d > front - 1.4 ? (hash(Math.floor(a / 3), Math.floor(b / 3), 29) > 0.2 ? [C.WHITE, 0.4] : null) : [C.SHALLOW, 0.8];
  };
};

/** Sand running down from the land behind into the water; `top` is the height of the land. */
export function slope(edges: number, corners: number, top: number): Solid {
  const h = (u: number, v: number): number => top * (1 - reach(edges, corners, u, v) / (RUN + wobble(u, v) * 0.35));
  return {
    box: [0, 0, 0, 32, 32, top],
    hit(o) {
      for (let z = top; z >= 0; z -= 0.25) {
        const [u, v] = [o[0] + z, o[1] + z];
        if (u < 0 || v < 0 || u >= 32 || v >= 32 || h(u, v) < z) continue;
        const wet = z < top * 0.3 ? -1.3 : z < top * 0.55 ? -0.5 : 0;
        return { t: z, n: [0, 0, 1], texel: sand(u, v, wet) };
      }
      return null;
    },
  };
}

/** Quay walls. */
export const quayWall: Material = (a, b) => {
  const row = Math.floor(b / 4);
  return [C.PAVING, (mod(b, 4) < 0.8 || mod(a + (row % 2) * 4, 8) < 0.8 ? -1.3 : 0) + (hash(Math.floor((a + (row % 2) * 4) / 8), row, 31) - 0.5) * 0.9 - 0.2];
};
export const pileWall: Material = (a, b) => [C.WOOD, mod(a, 5) < 1.2 ? -1.8 : (hash(Math.floor(a / 5), 1, 32) - 0.5) * 1.2 + (b > 6 ? 0.5 : -0.3)];

// ---------------------------------------------------------------------------
// Things

/** An upright block with any convex outline. */
function prism(ps: ReadonlyArray<readonly [number, number]>, z0: number, z1: number, side: Material, top: Material = side): Solid[] {
  const cu = ps.reduce((s, p) => s + p[0], 0) / ps.length;
  const cv = ps.reduce((s, p) => s + p[1], 0) / ps.length;
  const out = [face(ps.map((p) => [p[0], p[1], z1] as const), top, [0, 0, 1])];
  ps.forEach((p, i) => {
    const q = ps[(i + 1) % ps.length]!;
    out.push(face([[p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1]], side, [(p[0] + q[0]) / 2 - cu, (p[1] + q[1]) / 2 - cv, 0]));
  });
  return out;
}

export function hull(u: number, v: number, long: number, wide: number, z: number, paint: Ramp, deck: Material): Solid[] {
  const l = long / 2;
  const w = wide / 2;
  const line = (k: number): Array<[number, number]> => [[u - l * k, v - w * 0.7 * k], [u + l * 0.45 * k, v - w * k], [u + l * k, v], [u + l * 0.45 * k, v + w * k], [u - l * k, v + w * 0.7 * k]];
  return [...prism(line(0.86), 0, z * 0.5, plain(C.IRON)), ...prism(line(1), z * 0.5, z, plain(paint), plain(paint, 1)), ...prism(line(0.8), z - 0.1, z + 0.1, deck, deck)];
}
const PAINTS: Ramp[] = [C.COMPANY, C.BLUEWALL, C.WHITE, C.GREEN];
const DECK: Material = (a, b) => [C.WOOD, mod(a, 3) < 0.9 ? -1.2 : b > 0 ? -0.2 : 0];
/** Boats lie along the edge at -v. 0-1: dinghies, 2: fishing boat, 3: sailing barge. */
export function boat(k: number): Solid[] {
  const paint = PAINTS[k % 4]!;
  if (k < 2) {
    return [
      ...hull(13 + k * 3, 6, 13, 5.4, 2.8, paint, DECK),
      ...box(12 + k * 3, 4.2, 2.6, 13.4 + k * 3, 7.8, 3.3, plain(C.WHEAT)),
      ...(k === 1 ? hull(10, 15, 11, 5, 2.6, C.WHEAT, DECK) : []),
    ];
  }
  if (k === 2) {
    const glass: Material = (a, b) => (b > 2.4 && b < 4.4 && mod(a, 3) > 0.8 ? [C.GLASS, 1] : [C.WHITE, 0]);
    return [
      ...hull(16, 8.5, 25, 9.5, 5, paint, DECK),
      ...box(8, 6, 5, 14.5, 11, 10.5, { top: plain(C.COMPANY), v: glass, u: glass }),
      column(18, 8.5, 5, 20, 0.6, 0.4, plain(C.WOOD, 0.6)),
      ...box(17.6, 8.2, 11, 25, 8.8, 11.9, plain(C.WOOD)),
      ...box(20, 6.6, 5, 23, 10, 6.8, plain(C.WHEAT)),
    ];
  }
  return [
    ...hull(16, 9, 28, 9.5, 5, C.WOOD, DECK),
    column(18, 9, 5, 31, 0.8, 0.4, plain(C.WOOD, 0.6)),
    face([[17, 9, 9], [6, 9, 10], [17, 9, 28]], (_a, b) => [C.CREAM, mod(b, 5) < 0.8 ? -0.8 : 0], [0, 1, 0]),
    face([[19, 9, 9], [29, 9, 8], [19, 9, 25]], plain(C.CREAM, 0.4), [0, 1, 0]),
    ...box(9, 6.6, 5, 14, 11.4, 7.4, plain(C.WOOD, 0.8)),
  ];
}

/** A wooden jetty from the shore at -v, with a dinghy. Water is at 0, the deck a little above. */
export function jetty(): Solid[] {
  const deck: Material = (_a, b) => [C.WOOD, mod(b, 3) < 0.8 ? -1 : 0.8];
  const out: Solid[] = [];
  for (const v of [4, 13, 22, 28]) for (const u of [12.4, 19.6]) out.push(column(u, v, 0, v > 20 ? 10 : 6, 0.9, 0.9, plain(C.WOOD, -0.5)));
  out.push(...box(12, 0, 4.6, 20, 28.5, 6, { top: deck, v: plain(C.WOOD, -0.6), u: plain(C.WOOD, -0.6) }));
  out.push(...box(12, 0, 6, 20, 2, 9, plain(C.WOOD)), ...box(12, 2, 6, 20, 4, 7.6, plain(C.WOOD, 0.4)));
  out.push(...hull(25.5, 16, 10, 5, 2.6, C.COMPANY, DECK));
  return out;
}

const lamp = (u: number, v: number): Solid[] => [
  column(u, v, 0, 14, 0.7, 0.5, plain(C.IRON, 0.5)),
  column(u, v, 13.4, 16, 1.1, 1.5, plain(C.GLOW, 1.4)),
  column(u, v, 16, 17.4, 1.8, 0, plain(C.IRON, 0.5)),
];
const bench = (u: number, v: number, alongU: boolean): Solid[] =>
  alongU
    ? [...box(u - 4, v - 1, 0, u + 4, v + 1, 2, plain(C.WOOD, 0.8)), ...box(u - 4, v - 1.4, 2, u + 4, v - 0.8, 4.2, plain(C.WOOD, 0.3))]
    : [...box(u - 1, v - 4, 0, u + 1, v + 4, 2, plain(C.WOOD, 0.8)), ...box(u - 1.4, v - 4, 2, u - 0.8, v + 4, 4.2, plain(C.WOOD, 0.3))];

/** What stands on a quay tile with water at `edges`: 0 railing and lamp, 1 working quay, 2 bench and tree. */
export function promenade(edges: number, k: number): Solid[] {
  const out: Solid[] = [];
  /** A point `along` the edge and `inn` from it. */
  const at = (e: number, along: number, inn: number): [number, number] => (e === 1 ? [along, inn] : e === 2 ? [32 - inn, along] : e === 4 ? [along, 32 - inn] : [inn, along]);
  const on = [1, 2, 4, 8].filter((e) => edges & e);
  for (const e of on) {
    if (k === 1) {
      for (const a of [7, 25]) {
        const [u, v] = at(e, a, 3);
        out.push(column(u, v, 0, 2.6, 1.2, 1.2, plain(C.IRON)), column(u, v, 2.6, 3.4, 1.7, 1.7, plain(C.IRON, 0.6)));
      }
      continue;
    }
    for (const a of [0.8, 8.5, 16, 23.5, 31.2]) {
      const [u, v] = at(e, a, 1.6);
      out.push(...box(u - 0.5, v - 0.5, 0, u + 0.5, v + 0.5, 5.2, plain(C.WHITE)));
    }
    for (const z of [2.4, 4.6]) {
      const [p, q] = [at(e, 0, 1.3), at(e, 32, 1.9)];
      out.push(...box(Math.min(p[0], q[0]), Math.min(p[1], q[1]), z, Math.max(p[0], q[0]), Math.max(p[1], q[1]), z + 0.7, plain(C.WHITE, 0.4)));
    }
  }
  const e = on[0] ?? 0;
  if (e === 0) return k === 1 ? out : [...out, ...lamp(7, 7)];
  const alongU = e === 1 || e === 4;
  if (k === 0) out.push(...lamp(...at(e, 16, 4.5)));
  if (k === 1) {
    const [u, v] = at(e, 9, 25);
    out.push(...box(u - 3, v - 3, 0, u + 3, v + 3, 5, plain(C.WHEAT, -0.3)), ...box(u - 2, v - 2.4, 5, u + 2, v + 1.6, 8.6, plain(C.WOOD, 0.6)));
    const [x, y] = at(e, 20, 26);
    out.push(column(x, y, 0, 5, 2.2, 2.2, (_a, b) => [b > 1 && b < 1.8 ? C.IRON : C.WOOD, 0.5]), column(x + 4, y, 0, 5, 2.2, 2.2, plain(C.WOOD, 0.3)));
  }
  if (k === 2) {
    out.push(...bench(...at(e, 11, 24), alongU));
    const [u, v] = at(e, 25, 25);
    out.push(column(u, v, 0, 2.4, 3.2, 3.2, plain(C.PAVING)), column(u, v, 2, 9, 0.8, 0.7, plain(C.WOOD)), ellipsoid(u, v, 12, 4.4, 4.6, (a, b) => [C.FOLIAGE, (grain(a, b, 33) - 0.5) * 1.6]));
  }
  return out;
}

/** A brick warehouse with its loading doors towards the water at +v. */
export function warehouse(): Solid[] {
  const brick = (a: number, b: number): Texel => [C.BRICK, (hash(Math.floor((a + Math.floor(b / 2) * 2) / 4), Math.floor(b / 2), 34) - 0.5) * 1.1];
  const front: Material = (a, b) => {
    const x = mod(a - 1.5, 9);
    if (a > 1.5 && x < 6 && b < 9) return [C.GREEN, mod(x, 3) < 0.7 ? -1 : 0.4];
    if (a > 1.5 && x > 1 && x < 5 && b > 13 && b < 18) return [hash(Math.floor((a - 1.5) / 9), 1, 35) > 0.5 ? C.GLOW : C.GLASS, 0.4];
    return b > 10.6 && b < 11.6 ? [C.CREAM, 0] : brick(a, b);
  };
  const side: Material = (a, b) => (mod(a, 7) > 2.5 && mod(a, 7) < 5 && mod(b, 10) > 4 && mod(b, 10) < 8 ? [C.GLASS, 0.6] : brick(a, b));
  const roof: Material = (a, b) => [C.ROOF_SLATE, (mod(b, 2.5) < 0.9 ? -0.8 : 0) + (hash(Math.floor(a / 3), Math.floor(b / 2.5), 36) - 0.5) * 0.7];
  return [
    ...box(2, 3, 0, 30, 21, 20, { top: plain(C.ROOF_SLATE), v: front, u: side }),
    ...gable(2, 3, 30, 21, 20, 9, true, roof, brick, 1),
    ...box(14.8, 20, 22, 17.2, 26, 23.4, plain(C.WOOD)),
    ...box(15.6, 24.6, 14, 16.4, 25.4, 22, plain(C.IRON)),
    ...box(13.6, 23, 11, 18.4, 27, 14.6, plain(C.WHEAT)),
  ];
}

/** A harbour crane reaching over the water at +v. */
export function crane(): Solid[] {
  const out: Solid[] = [];
  const steel = plain(C.STEEL, 0.2);
  for (const u of [9, 23]) for (const v of [9, 23]) out.push(...box(u - 1, v - 1, 0, u + 1, v + 1, 13, steel));
  out.push(...box(7.5, 7.5, 13, 24.5, 24.5, 15, plain(C.STEEL, 0.8)));
  out.push(...box(11, 9, 15, 21, 20, 23, { top: plain(C.ROOF_SLATE, 0.5), v: (a, b) => (b > 3 && b < 6.5 && a > 1.5 && a < 8.5 ? [C.GLASS, 1] : [C.COMPANY, 0]), u: plain(C.COMPANY) }));
  for (let k = 0; k < 24; k++) {
    const v = 19 + k * 0.85;
    const z = 20 + k * 0.95;
    out.push(...box(14.6, v, z, 17.4, v + 1.2, z + 1.4, plain(k % 4 < 2 ? C.GOLD : C.IRON, 0.4)));
  }
  out.push(...box(15.7, 38.6, 14, 16.3, 39.2, 43, plain(C.IRON)), ...box(13.5, 36.4, 10, 18.5, 41.4, 14, plain(C.WOOD, 0.6)));
  return out;
}

/** Reeds along the shore at -v. */
export function reeds(k: number): Solid[] {
  const out: Solid[] = [];
  for (let i = 0; i < 17; i++) {
    const u = 2 + hash(i, k, 37) * 28;
    const v = 1.5 + hash(i, k, 38) * 6;
    const h = 5 + hash(i, k, 39) * 5;
    out.push(column(u, v, 0, h, 0.7, 0.3, plain(i % 3 ? C.FOLIAGE : C.HEATHER, 0.6)));
    if (i % 4 === 0) out.push(column(u, v, h, h + 2, 0.8, 0.8, plain(C.WOOD)));
  }
  return out;
}

/** Rocks in the water below a cliff. */
export function seaRocks(k: number): Solid[] {
  const r = (i: number): number => hash(k, i, 41);
  const out: Solid[] = [];
  for (let i = 0; i < 2 + (k % 3); i++) {
    const [u, v, s] = [6 + r(i * 3) * 20, 6 + r(i * 3 + 1) * 20, 2.6 + r(i * 3 + 2) * 3.2];
    out.push(column(u, v, 0, 0.3, s * 1.45, s * 1.45, plain(C.WHITE, 0)), ...boulder(u, v, s, k + i));
  }
  return out;
}

/** Things lying on a beach. */
export function beachThing(k: number): Solid[] {
  const tent = (u: number, v: number, stripe: Ramp): Solid[] => {
    const cloth: Material = (a) => [mod(a, 3) < 1.5 ? stripe : C.WHITE, 0.4];
    return [...box(u, v, 0, u + 7, v + 7, 8, { top: cloth, v: (a, b) => (a > 2.4 && a < 4.8 && b < 6 ? [C.IRON, 0] : cloth(a, b)), u: cloth }), ...gable(u, v, u + 7, v + 7, 8, 4, true, cloth, cloth, 0.6)];
  };
  switch (k) {
    case 0:
      return [...tent(9, 9, C.COMPANY), ...tent(19, 13, C.BLUEWALL)];
    case 1:
      return hull(16, 16, 14, 6, 3, C.BLUEWALL, DECK);
    case 2:
      return [...box(9, 15, 0, 23, 17, 1.6, plain(C.BALLAST, 1)), ...box(17, 11, 0, 18.4, 15, 1.3, plain(C.BALLAST, 0.6))];
    case 3:
      return [...boulder(12, 17, 3, 4), ...boulder(20, 13, 2, 7)];
    default:
      return [column(16, 16, 0, 10, 0.4, 0.4, plain(C.WOOD, 1)), column(16, 16, 9, 12, 7, 0.4, (a) => [mod(a, 5) < 2.5 ? C.GOLD : C.WHITE, 0.6]), ...box(12, 20, 0, 20, 23.6, 0.6, plain(C.COMPANY, 1))];
  }
}
