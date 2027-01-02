/** The vehicles that come later: trucks, buses, vans, steel wagons and ships. They drive along +u, centred on (16, 16). */
import * as C from './colors.ts';
import { hull } from './coast.ts';
import { cargoOn, plain, seams, townCar, wheels, type Load } from './models.ts';
import { bar, shell } from './oil.ts';
import { barrel, box, column, place, type Material, type Ramp, type Solid } from './raster.ts';

const mod = (a: number, n: number): number => ((a % n) + n) % n;
type Freight = Load | 'oil' | 'fuel' | 'cars';
const axles = (at: readonly number[], r = 1.7, half = 2.6): Solid[] => at.flatMap((u) => wheels(u, u, 16, half, 99, r));
const lamps = (a: number, b: number): boolean => b < 1.6 && (a < 1.6 || a > 4.4);

/** What lies on a bed from `u0` to `u1` with its floor at `z`. */
function freight(load: Freight, u0: number, u1: number, z: number, side: Material): Solid[] {
  if (load === 'oil' || load === 'fuel') return shell(load, u0 - 0.2, u1 + 0.2, z + 3.4, 3.5);
  if (load === 'cars') return [...box(u0 - 1, 12.8, z, u1, 19.2, z + 1, plain(C.STEEL, 0.4)), ...place(townCar(2), (u0 + u1) / 2 - 16.4, 0, z + 0.8)];
  return [...box(u0, 12.5, z, u1, 19.5, z + 3.4, { top: plain(C.IRON, -0.6), v: side, u: side }), ...cargoOn(load, u0 + 0.3, u1 - 0.3, z + 3.4)];
}

/** Drover Truck (1942): a long bonnet, round wings and a steel-edged bed. */
export function drover(load: Freight): Solid[] {
  const cab: Material = (a, b) => (b > 3.6 && b < 6.6 && a > 0.6 && a < 3.4 ? [C.GLASS, 1.5] : [C.GREEN, 0.4]);
  const front: Material = (a, b) => (b > 3.8 && b < 6.6 && a > 0.7 && a < 5.3 ? [C.GLASS, 1.6] : [C.GREEN, 0.7]);
  const grille: Material = (a, b) => (lamps(a, b) ? [C.GLOW, 2] : mod(a, 1.4) < 0.7 ? [C.STEEL, 1.4] : [C.IRON, 0]);
  const side: Material = (_a, b) => (b > 2.6 ? [C.STEEL, 1] : [C.WOOD, mod(b, 1.3) < 0.5 ? -0.8 : 0.5]);
  return [
    ...axles([9, 12.6, 22.4]),
    ...box(6.4, 13, 1.7, 24.6, 19, 3, plain(C.IRON, 0.5)),
    ...box(17.6, 13, 2.6, 21.2, 19, 10.2, { top: plain(C.GREEN, 1), v: cab, u: front }),
    ...box(21.2, 13.8, 2.4, 25, 18.2, 6.4, { top: plain(C.GREEN, 1), v: plain(C.GREEN, 0.2), u: grille }),
    ...box(21, 12.8, 2.2, 24, 19.2, 3.8, plain(C.GREEN, 0)),
    ...freight(load, 6.6, 17, 3.2, side),
  ];
}

/** Mammoth Truck (1954): a flat-nosed tractor with a trailer on two axles. */
export function mammoth(load: Freight): Solid[] {
  const cab: Material = (a, b) => (b > 4.2 && b < 7.6 && a > 0.8 && a < 3.6 ? [C.GLASS, 1.6] : b > 2.4 && b < 3.2 ? [C.CREAM, 1] : [C.GREEN, 0.4]);
  const front: Material = (a, b) => (b > 4 && b < 7.8 && a > 0.6 && a < 5.8 ? [C.GLASS, 1.8] : lamps(a, b - 0.6) ? [C.GLOW, 2] : b > 2.4 && b < 3.2 ? [C.CREAM, 1.2] : [C.GREEN, 0.8]);
  const side: Material = (a, b) => (mod(a, 2.6) < 0.6 ? [C.STEEL, -0.2] : b > 2.8 ? [C.CREAM, 0.8] : [C.STEEL, 0.9]);
  return [
    ...axles([8, 11.2, 19.4, 23.4]),
    ...box(6, 13, 1.9, 24.8, 19, 3.2, plain(C.IRON, 0.6)),
    ...box(20.8, 12.8, 2, 25.2, 19.2, 11.4, { top: plain(C.GREEN, 1.2), v: cab, u: front }),
    column(20.2, 13.4, 3, 12.6, 0.5, 0.5, plain(C.STEEL, 1.6), plain(C.COAL)),
    ...freight(load, 6.1, 19.6, 3.6, side),
  ];
}

/** Wayfarer Bus (1940): rounded, with a cream waist and a sign over the windscreen. */
export function wayfarer(): Solid[] {
  const side: Material = (a, b) => (b > 4.2 && b < 7.4 ? (mod(a - 0.8, 2.6) < 2 ? [C.GLASS, b > 6.2 ? 2 : 0.6] : [C.CREAM, 0.8]) : b > 2.6 && b < 4.2 ? [C.CREAM, 0.6] : [C.COMPANY, 0]);
  const front: Material = (a, b) => (b > 7.6 ? [C.IRON, a > 1.4 && a < 5.2 ? 0 : 1] : b > 4 ? [C.GLASS, 1.6] : lamps(a * 0.9, b) ? [C.GLOW, 2] : [C.COMPANY, 0.6]);
  return [
    ...wheels(10.2, 21.8, 16, 2.6, 11.6),
    ...box(6.8, 12.7, 1.5, 25, 19.3, 9, { top: plain(C.CREAM, 0.7), v: side, u: front }),
    ...box(7.6, 13.5, 9, 24.2, 18.5, 10.3, { top: plain(C.CREAM, 1.1), v: plain(C.CREAM, 0.2), u: plain(C.CREAM, 0.6) }),
  ];
}

/** Sunliner Bus (1952): long and silver, with windows up into the roof. */
export function sunliner(): Solid[] {
  const side: Material = (a, b) => (b > 3.8 && b < 7.8 ? (mod(a, 3.2) < 0.5 ? [C.STEEL, 1.6] : [C.GLASS, b > 6.4 ? 2.2 : 0.8]) : b > 2.2 && b < 3.4 ? [C.COMPANY, 0.8] : [C.STEEL, mod(b, 1) < 0.4 ? 0.6 : 1.5]);
  const front: Material = (a, b) => (b > 3.8 && b < 8.2 && a > 0.4 && a < 6.2 ? [C.GLASS, 1.8] : lamps(a * 0.9, b) ? [C.GLOW, 2] : [C.COMPANY, 0.8]);
  return [
    ...axles([9.4, 11.8, 22.4]),
    ...box(6.1, 12.7, 1.4, 25.5, 19.3, 9.8, { top: (a, b) => (b < 1.2 || b > 5.4 ? [C.GLASS, 2] : [C.STEEL, a > 8 && a < 13 ? 0.6 : 1.6]), v: side, u: front }),
    ...box(8, 14, 9.8, 15, 18, 10.8, plain(C.COMPANY, 0.6)),
  ];
}

/** Dispatch Van (1938): a taller box behind a short bonnet. */
export function dispatch(): Solid[] {
  const side: Material = (a, b) => (a > 11.4 && a < 14 && b > 4 && b < 6.8 ? [C.GLASS, 1.4] : b > 4 && b < 5.4 && a < 10 && a > 1 ? [C.GOLD, 1.2] : b < 1.2 ? [C.IRON, 1] : [C.COMPANY, 0.3]);
  return [
    ...wheels(10.6, 21.4, 16, 2.6, 10.8),
    ...box(7.4, 12.8, 1.6, 21.6, 19.2, 10.6, { top: plain(C.CREAM, 0.6), v: side, u: (a, b) => (b > 4.4 && b < 7.6 && a > 0.7 && a < 5.7 ? [C.GLASS, 1.5] : [C.COMPANY, 0.6]) }),
    ...box(21.6, 13.4, 1.6, 24.6, 18.6, 5.8, { top: plain(C.COMPANY, 0.9), v: plain(C.COMPANY, 0.2), u: (a, b) => (b < 2 && (a < 1.4 || a > 3.8) ? [C.GLOW, 2] : [C.STEEL, 0.6]) }),
  ];
}

/** Express Van (1950): all box, with its windscreen at the very front. */
export function express(): Solid[] {
  const side: Material = (a, b) => (a > 14.2 && a < 17.2 && b > 4.4 && b < 7.6 ? [C.GLASS, 1.6] : b > 3.2 && b < 5 ? [C.COMPANY, 0.6] : a > 3 && a < 8 && b > 6 && b < 8 ? [C.GOLD, 1.2] : [C.WHITE, 0.3]);
  return [
    ...wheels(10, 22, 16, 2.6, 12),
    ...box(6.6, 12.7, 1.5, 25, 19.3, 11, { top: seams(C.WHITE, 4.6), v: side, u: (a, b) => (b > 4.2 && b < 8 && a > 0.5 && a < 6.1 ? [C.GLASS, 1.8] : lamps(a * 0.9, b) ? [C.GLOW, 2] : [C.COMPANY, 0.6]) }),
  ];
}

/** Steel open wagon: high ribbed sides. */
export function steelOpen(load: Load): Solid[] {
  const side: Material = (a, b) => [C.BLUEWALL, mod(a, 3.4) < 0.8 ? 1.4 : b > 5 ? 0.9 : -0.3];
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.6, 13, 2, 23.4, 19, 3.2, plain(C.IRON)),
    ...box(8.6, 12.3, 3.2, 23.4, 19.7, 8.8, { top: plain(C.IRON, -0.4), v: side, u: side }),
    ...cargoOn(load, 9.3, 22.7, 8.8),
  ];
}
/** Steel box wagon: smooth sides, a big sliding door and a silver roof. */
export function steelBox(body: Ramp, door: Ramp): Solid[] {
  const side: Material = (a, b) => (a > 4 && a < 10.6 ? [door, a < 4.6 || a > 10 || b > 8 ? -0.8 : mod(a, 3.3) < 0.5 ? 0 : 0.8] : b > 7.4 ? [C.STEEL, 1.4] : [body, 0.4]);
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.4, 12.3, 2.3, 23.6, 19.7, 11.6, { top: seams(C.STEEL, 3), v: side, u: (_a, b) => (b > 7.4 ? [C.STEEL, 1.4] : [body, 0.4]) }),
    ...box(8.4, 13.6, 11.6, 23.6, 18.4, 12.6, seams(C.STEEL, 3)),
  ];
}
/** Steel passenger coach: one long band of windows in cream. */
export function steelCoach(): Solid[] {
  const side: Material = (a, b) => (b > 3.6 && b < 7.4 ? (mod(a, 3.6) < 0.5 ? [C.CREAM, 0.6] : [C.GLOW, 0.6]) : b > 7.4 ? [C.CREAM, 1] : b > 2.6 ? [C.GOLD, 1] : [C.COMPANY, 0.2]);
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.4, 12.3, 2.3, 23.6, 19.7, 11, { top: plain(C.STEEL, 0.8), v: side, u: side }),
    ...box(8.4, 13.3, 11, 23.6, 18.7, 12.4, plain(C.STEEL, 1.2)),
  ];
}
/** Steel tank wagon: a fatter tank with a walkway along the top. */
export function steelTank(kind: 'oil' | 'fuel'): Solid[] {
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.6, 13, 2, 23.4, 19, 3.4, plain(C.STEEL, 0)),
    ...shell(kind, 8.6, 23.4, 7.8, 4.1),
    ...box(9.6, 15.2, 11.8, 22.4, 16.8, 12.3, plain(C.STEEL, 1.4)),
  ];
}
/** Steel car carrier: two decks. */
export function steelCarrier(loaded: boolean): Solid[] {
  const out = [...wheels(11, 21, 16, 3, 10, 1.9), ...box(8.4, 12.5, 2.2, 23.6, 19.5, 3.4, plain(C.BLUEWALL, 0.4))];
  for (const u of [8.6, 15.7, 22.8]) for (const v of [12.5, 18.9]) out.push(...box(u, v, 3.4, u + 0.6, v + 0.6, 9, plain(C.STEEL, 0.8)));
  out.push(...box(8.4, 12.5, 9, 23.6, 19.5, 9.8, plain(C.BLUEWALL, 1)));
  if (loaded) out.push(...place(townCar(0), 0, 0, 3), ...place(townCar(2), 0, 0, 9.4));
  return out;
}

const DECK: Material = (_a, b) => [C.WOOD, mod(b, 2) < 0.6 ? -0.2 : 1];
const cabin = (deck: number, wall: Ramp = C.WHITE): Material => (a, b) => (mod(b, deck) > 1.2 && mod(b, deck) < 3 && mod(a, 2.8) > 0.6 ? [C.GLASS, 1] : [wall, mod(b, deck) < 0.5 ? -0.6 : 0.4]);
const block = (u0: number, v0: number, z0: number, u1: number, v1: number, z1: number, wall: Material, top: Material): Solid[] => box(u0, v0, z0, u1, v1, z1, { top, v: wall, u: wall });
const funnel = (u: number, z: number, h: number, r: number): Solid[] => [column(u, 16, z, z + h, r, r * 0.9, (_a, b) => [b > h - 1.4 ? C.COAL : b > h - 2.8 ? C.WHITE : C.COMPANY, 0.5], plain(C.COAL))];

/** Gannet Ferry (1950): three decks and a low, wide funnel. */
export function gannet(): Solid[] {
  return [
    ...hull(16, 16, 31, 11, 5.4, C.BLUEWALL, DECK),
    ...block(3.6, 11.8, 5.4, 24.4, 20.2, 9, cabin(3.6), plain(C.WHITE, 0.8)),
    ...block(5.4, 12.4, 9, 22.6, 19.6, 12.6, cabin(3.6), plain(C.WHITE, 1)),
    ...block(15, 13, 12.6, 20.4, 19, 15.8, cabin(3.2, C.CREAM), plain(C.WHITE, 1.2)),
    ...funnel(10.6, 12.6, 5.4, 2.3),
    column(21.4, 16, 12.6, 20, 0.4, 0.3, plain(C.STEEL, 1)),
  ];
}
/** Albatross Freighter (1950): a long hold between two cranes, and a tall white bridge aft. */
export function albatross(load: Load | 'cars' | 'mail'): Solid[] {
  const goods: Solid[] = load === 'none' ? [] : load === 'cars' ? [9.6, 14.4, 19.2].flatMap((u, k) => place(townCar(k), u - 13.4, 0, 5.2)) : [...cargoOn(load === 'mail' ? 'food' : load, 9.4, 17, 6.8), ...cargoOn(load === 'mail' ? 'food' : load, 17.2, 25, 6.8)];
  const crane = (u: number): Solid[] => [column(u, 16, 6, 17, 0.7, 0.6, plain(C.GOLD, 0.4)), ...bar([u, 16, 16.4], [u + 5, 17.4, 13], 0.4, plain(C.GOLD, 0.8))];
  return [
    ...hull(16, 16, 31.5, 11.5, 5.8, C.GREEN, DECK),
    ...box(9.2, 12.2, 5.4, 25.2, 19.8, 6.9, plain(C.STEEL, load === 'none' ? -0.8 : 0.6)),
    ...goods,
    ...crane(8.8), ...crane(17),
    ...block(2.6, 12.2, 5.8, 7.8, 19.8, 10, cabin(4), plain(C.WHITE, 0.8)),
    ...block(3.6, 12.8, 10, 7.6, 19.2, 14, cabin(4), plain(C.WHITE, 1)),
    ...funnel(4.4, 14, 4.4, 1.5),
  ];
}
/** Puffin Tanker (1950): a flat red deck with pipes, and the bridge aft. */
export function puffin(kind: 'oil' | 'fuel'): Solid[] {
  const body = kind === 'oil' ? C.COAL : C.CREAM;
  return [
    ...hull(16, 16, 31.5, 11.5, 5, kind === 'oil' ? C.IRON : C.BLUEWALL, plain(C.ORE, 0.8)),
    ...[10.6, 15, 19.4, 23.8].map((u) => column(u, 16, 4.8, 7.4, 2.1, 2, plain(body, 0.8), plain(body, 1.8))),
    ...[12.4, 19.6].map((v) => barrel(8.6, 26, v, 6, 0.5, true, plain(C.STEEL, 1.2), plain(C.STEEL))),
    ...box(8.6, 15.6, 7.8, 25.6, 16.4, 8.4, plain(C.STEEL, 1.6)),
    ...block(2.6, 12.2, 5, 7.8, 19.8, 9.4, cabin(4.2), plain(C.WHITE, 0.8)),
    ...block(3.6, 12.8, 9.4, 7.6, 19.2, 13.4, cabin(4), plain(C.WHITE, 1)),
    ...funnel(4.4, 13.4, 4.6, 1.5),
  ];
}
