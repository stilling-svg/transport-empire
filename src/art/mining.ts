/** The open pit beside a coal mine and its steam shovel, and the masts and lamps of the power lines. */
import * as C from './colors.ts';
import { hash, plain } from './models.ts';
import { barrel, box, column, face, place, type Material, type Ramp, type Solid } from './raster.ts';

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Middle of the 2x2 tiles. */
const MID = 32;
/** The steps of the pit from the top down: how far the wall's top and foot are from the middle, and how deep it goes. */
const BENCHES = [[28, 26.4, 5], [21, 19.4, 10], [14.4, 13, 15]] as const;
const RIM = 28;
const PIT_DEPTH = 15;

/** Eight-sided, a little uneven. */
const corner = (k: number, r: number): [number, number] => {
  const a = ((k + 0.5) * Math.PI) / 4;
  const wobble = 1 + (hash(k % 8, 3, 91) - 0.5) * 0.12;
  return [MID + Math.cos(a) * r * wobble * 1.06, MID + Math.sin(a) * r * wobble * 1.06];
};
const inside = (u: number, v: number, r: number): boolean => {
  for (let k = 0; k < 8; k++) {
    const [a, b] = [corner(k, r), corner(k + 1, r)];
    if ((b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0]) < 0) return false;
  }
  return true;
};

/** Things below the ground: seen only through the hole, and in the shadow of its edge. */
function sunk(solids: readonly Solid[]): Solid[] {
  return solids.map((s) => ({
    box: s.box,
    hit(o, d) {
      const t = -o[2] / d[2];
      if (inside(o[0] + d[0] * t, o[1] + d[1] * t, RIM)) return s.hit(o, d);
      // A ray towards the light that meets the ground on its way up.
      return d[2] < 1 && o[2] < -0.5 ? { t: 1, n: [0, 0, 1], texel: [C.EARTH, 0] } : null;
    },
  }));
}

const rubble = (a: number, b: number, s: number): number => (hash(Math.floor(a), Math.floor(b), s) - 0.5) * 1.7;
/** Soil at the top, then rock, then the seam of coal or ore. */
const strata = (seam: Ramp): Material[] => [
  (a, b) => [b > 3.4 ? C.EARTH : C.ROCK, rubble(a / 2, b, 92) - 0.2],
  (a, b) => [b < 2.6 + hash(Math.floor(a / 3), 1, 93) ? seam : C.ROCK, rubble(a / 2, b, 94)],
  (a, b) => [b > 4.2 ? C.ROCK : seam, rubble(a, b, 95) + 0.3],
];

/** A flat step at height z around a hole. */
function level(z: number, r: number, hole: number, mat: Material): Solid {
  return {
    box: [MID - r * 1.2, MID - r * 1.2, z, MID + r * 1.2, MID + r * 1.2, z],
    hit(o, d) {
      const t = (z - o[2]) / d[2];
      const [u, v] = [o[0] + d[0] * t, o[1] + d[1] * t];
      const texel = inside(u, v, r) && !(hole > 0 && inside(u, v, hole)) ? mat(u, v) : null;
      return texel && { t, n: [0, 0, 1], texel };
    },
  };
}

/** An open pit for coal or ore on 2x2 tiles, dug in steps, with a track, tipping wagons and heaps. */
export function openPit(seam: Ramp = C.COAL): Solid[] {
  const layers = strata(seam);
  const deep: Solid[] = [];
  BENCHES.forEach(([top, foot, depth], n) => {
    const above = n === 0 ? 0 : -BENCHES[n - 1]![2];
    for (let k = 0; k < 8; k++) {
      const [a, b] = [corner(k, top), corner(k + 1, top)];
      const [p, q] = [corner(k, foot), corner(k + 1, foot)];
      const inwards = [2 * MID - a[0] - b[0], 2 * MID - a[1] - b[1]] as const;
      const wall = face([[p[0], p[1], -depth], [q[0], q[1], -depth], [b[0], b[1], above], [a[0], a[1], above]], layers[n]!, [inwards[0], inwards[1], 12]);
      // Walls on the near side face away and are hidden by the ground.
      deep.push({ box: wall.box, hit: (o, d) => (d[2] === 1 && d[0] * inwards[0] + d[1] * inwards[1] <= 0 ? null : wall.hit(o, d)) });
    }
    const ramp = [C.EARTH, C.ROCK, seam][n]!;
    const hole = BENCHES[n + 1]?.[0] ?? 0;
    deep.push(level(-depth, foot, hole, (a, b) => [ramp, rubble(a / 2, b / 2, 96 + n) * 0.7 - (n === 2 ? -0.5 : 0.6)]));
  });
  const deck = -BENCHES[1][2];
  const bed: Material = (a, b) => (b > 0.6 && b < 1.4) || (b > 3.6 && b < 4.4) ? [C.STEEL, 0.8] : mod(a, 2.4) < 1.1 ? [C.WOOD, 0.2] : null;
  // The track on the middle step, with tipping wagons full of coal.
  deep.push(face([[22, 13.4, deck + 0.15], [42, 13.4, deck + 0.15], [42, 18.4, deck + 0.15], [22, 18.4, deck + 0.15]], bed, [0, 0, 1]));
  for (const u of [24, 30.5]) {
    deep.push(...box(u, 14, deck + 1, u + 5, 17.8, deck + 3.8, plain(C.COMPANY)));
    deep.push(...box(u + 0.6, 14.5, deck + 3.6, u + 4.4, 17.3, deck + 5, (a, b) => [seam, rubble(a, b, 99) + 0.8]));
  }
  // Loose coal, and a ladder up the wall.
  deep.push(column(37, 27, -PIT_DEPTH, -PIT_DEPTH + 4.5, 4.4, 0.4, (a, b) => [seam, rubble(a, b, 100) + 0.6]));
  for (const u of [14.4, 16.8]) deep.push(...box(5.6, u + 14, -5, 6.4, u + 14.6, 1.2, plain(C.WOOD, 1)));
  for (let k = 0; k < 4; k++) deep.push(...box(5.8, 28.6, -4 + k * 1.4, 6.3, 31.2, -3.5 + k * 1.4, plain(C.WOOD, 1.2)));

  const out = sunk(deep);
  // The trodden edge around the hole.
  for (let k = 0; k < 8; k++) {
    const [a, b, q, p] = [corner(k, RIM), corner(k + 1, RIM), corner(k + 1, RIM + 2.6), corner(k, RIM + 2.6)];
    out.push(face([[a[0], a[1], 0.05], [b[0], b[1], 0.05], [q[0], q[1], 0.05], [p[0], p[1], 0.05]], (s, t) => (t > 1.4 && hash(Math.floor(s / 1.5), 1, 97 + k) > 0.55 ? null : [C.EARTH, rubble(s, t, 98) - 0.4]), [0, 0, 1]));
  }
  // Spoil heaps in two corners, and coal ready for the mine.
  const soil: Material = (a, b) => [C.EARTH, rubble(a / 1.5, b, 101)];
  out.push(column(57.5, 6.5, 0, 7.5, 6, 0.6, soil), column(6.5, 57.5, 0, 6, 5.6, 0.6, soil), column(6, 6, 0, 6.5, 5.6, 0.6, (a, b) => [seam, rubble(a, b, 102) + 0.7]));
  return out;
}

/** A steam shovel seen from its own middle; `t` is how far it has swung from the coal (0) to the wagon (1). */
export function steamShovel(t: number, load: Ramp = C.COAL): Solid[] {
  const dark = plain(C.IRON, 0.4);
  const out: Solid[] = [];
  // Crawler tracks stand still, the house turns.
  for (const v of [11.6, 18]) out.push(...box(11, v, 0, 21, v + 2.4, 2.4, (a) => [C.IRON, mod(a, 1.6) < 0.7 ? 1.4 : 0]));
  const top: Solid[] = [];
  const cab: Material = (a, b) => (a > 1.4 && a < 4 && b > 2.6 && b < 5 ? [C.GLASS, 1] : [C.COMPANY, 0.3]);
  top.push(...box(10, 12.4, 2.6, 19.4, 19.6, 9.4, { top: plain(C.ROOF_SLATE, 0.6), v: cab, u: cab }));
  top.push(...box(9.6, 12, 9.2, 19.8, 20, 10, plain(C.CREAM, 0.4)));
  top.push(column(11.8, 16, 10, 14.6, 1, 0.9, dark));
  // The jib, and the dipper on its stick: low at the coal, high over the wagon.
  const reach = 9.5;
  for (let k = 0; k <= 9; k++) top.push(...box(19 + (reach * k) / 9, 15.2, 4 + k * 1.05, 20.2 + (reach * k) / 9, 16.8, 5.3 + k * 1.05, plain(C.GOLD, 0.4)));
  const [bu, bz] = [27.5 + t * 2, 0.6 + t * 7];
  for (let k = 0; k <= 6; k++) top.push(...box(23 + ((bu - 23) * k) / 6, 15.5, 8 + ((bz + 2 - 8) * k) / 6, 24 + ((bu - 23) * k) / 6, 16.5, 9 + ((bz + 2 - 8) * k) / 6, plain(C.WOOD, 0.8)));
  top.push(...box(28.4, 15.8, bz + 3, 28.8, 16.2, 14, dark));
  top.push(...box(bu, 13.9, bz, bu + 3.4, 18.1, bz + 3.2, { top: plain(load, 1), v: plain(C.STEEL), u: plain(C.STEEL, 0.4) }));
  out.push(...place(top, 0, 0, 0, -0.75 + t * 1.5));
  return out;
}

/** A lattice mast for a power line along u; the wires hang at `WIRE_HEIGHT`, half a crossarm to each side. */
export function mast(): Solid[] {
  const lattice: Material = (a, b) => {
    const x = mod(b, 5) / 5;
    const across = a / 4;
    return a < 0.8 || a > 3.2 || Math.abs(across - x) < 0.17 || Math.abs(1 - across - x) < 0.17 ? [C.STEEL, 0.3] : null;
  };
  const out: Solid[] = [...box(13, 13, 0, 19, 19, 1.4, plain(C.PAVING, 0.4))];
  out.push(...box(14, 14, 1.4, 18, 18, 34, { top: plain(C.STEEL, 0.5), v: lattice, u: lattice }));
  out.push(...box(15.3, 15.3, 34, 16.7, 16.7, 39, plain(C.STEEL, 0.5)));
  out.push(...box(15.2, 8.4, 34, 16.8, 23.6, 35.4, plain(C.STEEL, 0.7)));
  for (const v of [9, 23]) out.push(column(16, v, 31.4, 34, 1, 1, (_a, b) => [C.WHITE, b < 1 ? -1 : 0.6]));
  return out;
}

/** A transformer station on one tile. The mast of the line stands in the middle. */
export function transformerStation(): Solid[] {
  const out: Solid[] = [];
  const tank = plain(C.GREEN, 0.5);
  // Two transformers with cooling fins and white insulators.
  for (const [u, v] of [[4.5, 19.5], [20, 5.5]] as const) {
    out.push(...box(u, v, 0, u + 8, v + 6.5, 1, plain(C.PAVING, 0.6)));
    out.push(...box(u + 1, v + 1, 1, u + 7, v + 5.5, 8, { top: plain(C.GREEN, 1.4), v: (a) => [C.GREEN, mod(a, 2) < 1 ? 1.2 : -0.8], u: tank }));
    out.push(column(u + 4, v + 1.8, 8, 10.4, 1.1, 1.1, plain(C.STEEL, 0.6)));
    for (const k of [0, 1, 2]) out.push(column(u + 2 + k * 2, v + 4, 8, 11, 0.7, 0.5, (_a, b) => [C.WHITE, mod(b, 1.4) < 0.7 ? 1 : -0.6]));
  }
  // The switch house, with a warning sign on the door.
  const wall: Material = (a, b) => {
    if (a > 2.6 && a < 5.6 && b < 5.6) return b > 3 && b < 4.6 && a > 3.4 && a < 4.8 ? [C.GOLD, 1.6] : [C.IRON, 0.6];
    return [C.BRICK, mod(b, 1.6) < 0.4 ? -1 : 0.4];
  };
  out.push(...box(19.5, 20, 0, 28, 27.5, 8, { top: plain(C.ROOF_SLATE), v: wall, u: wall }));
  out.push(...box(18.8, 19.3, 8, 28.7, 28.2, 9.2, plain(C.ROOF_SLATE, 0.8)));
  // A wire fence with a gap for the gate.
  const mesh: Material = (a, b) => (mod(a, 5) < 0.8 || b > 4 || mod(a + b, 2) < 0.6 ? [C.STEEL, 0.4] : null);
  const gate: Material = (a, b, ...rest) => (a > 12 && a < 19 ? null : (mesh as (a: number, b: number, ...r: unknown[]) => ReturnType<Material>)(a, b, ...rest));
  out.push(
    face([[1.5, 30.5, 0], [30.5, 30.5, 0], [30.5, 30.5, 4.8], [1.5, 30.5, 4.8]], gate, [0, 1, 0]),
    face([[1.5, 1.5, 0], [30.5, 1.5, 0], [30.5, 1.5, 4.8], [1.5, 1.5, 4.8]], mesh, [0, 1, 0]),
    face([[30.5, 1.5, 0], [30.5, 30.5, 0], [30.5, 30.5, 4.8], [30.5, 1.5, 4.8]], mesh, [1, 0, 0]),
    face([[1.5, 1.5, 0], [1.5, 30.5, 0], [1.5, 30.5, 4.8], [1.5, 1.5, 4.8]], mesh, [1, 0, 0]),
  );
  return out;
}

/** An electric street lamp at the back of a street along u. */
export function streetLamp(): Solid[] {
  const iron = plain(C.GREEN, 0.4);
  return [
    column(16, 2.4, 0, 1.6, 1.5, 1.1, iron),
    column(16, 2.4, 1.6, 18, 0.7, 0.6, iron),
    barrel(2.4, 7, 16, 18, 0.6, false, iron, iron),
    column(16, 6.6, 15.4, 17.6, 1.9, 1.1, plain(C.GLOW, 1.8)),
    column(16, 6.6, 17.4, 18.6, 2.3, 0.6, iron),
  ];
}

/** A mast beside track along u, with an arm over the rails that holds the wires. */
export function catenaryMast(): Solid[] {
  const iron = plain(C.STEEL, -0.4);
  return [
    ...box(15, 1.6, 0, 17.4, 4, 1.4, plain(C.PAVING, 0.2)),
    ...box(15.6, 2.2, 1.4, 16.8, 3.4, 25, iron),
    ...box(15.8, 3.4, 22.6, 16.6, 16.4, 23.4, iron),
    ...box(15.8, 3.4, 18.4, 16.6, 15.6, 19, iron),
    column(16.2, 16, 18, 22.6, 0.6, 0.6, plain(C.CREAM, 0.6)),
  ];
}

/** A plain pole in the middle of a tile, beside a track that crosses it diagonally. */
export function catenaryPole(): Solid[] {
  return [...box(14.8, 14.8, 0, 17.2, 17.2, 1.4, plain(C.PAVING, 0.2)), ...box(15.4, 15.4, 1.4, 16.6, 16.6, 24, plain(C.STEEL, -0.4))];
}
