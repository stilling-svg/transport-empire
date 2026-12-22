/** Draws the style sample scene. Usage: node tools/art-sample.ts <out.rgba>; prints the size. */
import { writeFileSync } from 'node:fs';
import * as C from '../src/art/colors.ts';
import { STEP, groundTile, type GroundTile } from '../src/art/ground.ts';
import * as M from '../src/art/models.ts';
import { place, render, type Item, type Solid } from '../src/art/raster.ts';

// g grass, f field, r rock, s snow, w water, y yard, p paving, R road, T track, X crossing, B rail bridge
const MAP = [
  'gggggggssrgggg',
  'ggppRppgrrrggg',
  'ggppRppggrgggg',
  'RRRRRRRRRgggww',
  'ggppRppgRggwww',
  'ggppRppgRgwwwg',
  'ggggRgggRgwwgg',
  'TTTTXTTTXTBTTT',
  'ggggRgggRgwwyy',
  'gyygRRRRRgwwyy',
  'gyygggggRggwwg',
  'ggggyyggRgffgg',
  'ggggyyggRgffgg',
  'gggggggfRffggg',
];
const N = MAP.length;
const HEIGHT: Record<string, number> = { '7,0': 1, '8,0': 2, '9,0': 2, '8,1': 1, '9,1': 2, '10,1': 1, '9,2': 1, '10,0': 1, '7,1': 1 };
const at = (u: number, v: number) => MAP[v]?.[u] ?? 'g';
const isRoad = (u: number, v: number) => at(u, v) === 'R' || at(u, v) === 'X';
const height = (u: number, v: number) => (at(u, v) === 'w' || at(u, v) === 'B' ? -0.5 : (HEIGHT[`${u},${v}`] ?? 0));

const s0 = (u: number, v: number) => u * 7 + v * 13;
const items: Item[] = [];
const add = (solids: Solid[], u: number, v: number, turn = 0, big = false) =>
  items.push({ solids: place(solids, u * 32, v * 32, height(u, v) * STEP, turn, big ? 32 : 16) });

for (let v = 0; v < N; v++) {
  for (let u = 0; u < N; u++) {
    const c = at(u, v);
    const t: GroundTile = { kind: 'grass', h: height(u, v) };
    if (c === 'f') t.kind = 'field';
    if (c === 'r') t.kind = 'rock';
    if (c === 's') t.kind = 'snow';
    if (c === 'w' || c === 'B') t.kind = 'water';
    if (c === 'y') t.kind = 'yard';
    if (c === 'p') t.kind = 'paving';
    if (isRoad(u, v)) {
      t.road = (isRoad(u, v - 1) ? 1 : 0) | (isRoad(u + 1, v) ? 2 : 0) | (isRoad(u, v + 1) ? 4 : 0) | (isRoad(u - 1, v) || u === 0 ? 8 : 0);
      if (v === N - 1) t.road |= 4;
      t.town = v < 6 && u < 8;
    }
    if (c === 'T' || c === 'X') t.rail = 10;
    if (c === 'r' || c === 's') add(M.crag(s0(u, v), c === 's' ? 1.7 : 1, c === 's' ? 0.5 : 0.16), u, v);
    items.push({ ground: true, solids: groundTile(t, u, v, -1.5) });
    const s = s0(u, v);
    if (c === 'g' && M.hash(u, v, 1) > 0.52 && HEIGHT[`${u},${v}`] === undefined) {
      const many = M.hash(u, v, 2) > 0.5 ? 4 : 2;
      const trees: Solid[] = [];
      for (let k = 0; k < many; k++) {
        const x = 5 + (k % 2) * 14 + M.hash(u, v, 10 + k) * 8;
        const y = 5 + (k >> 1) * 14 + M.hash(u, v, 20 + k) * 8;
        const size = 0.85 + M.hash(u, v, 30 + k) * 0.35;
        trees.push(...((s + k) % 3 ? M.pine(x, y, size, s + k) : M.tree(x, y, size, s + k)));
      }
      add(trees, u, v);
    }
  }
}
// Rail bridge: the deck carries the track.
items.push({ solids: groundTile({ kind: 'yard', h: 0, rail: 10 }, 10, 7, 0).slice(0, 1) });
items.push({ solids: place(M.railBridge(), 320, 224, 0) });

// Town.
const homes: Array<[number, number, () => Solid[], number]> = [
  [2, 1, () => M.cottage(2), 0], [3, 1, () => M.townhouse(1, 2), 0], [5, 1, () => M.cottage(5), 0], [6, 1, () => M.cottage(4), 0],
  [2, 2, () => M.townhouse(4, 2), 0], [3, 2, () => M.townhouse(6, 3), 0], [5, 2, () => M.townhouse(2, 3), 0], [6, 2, () => M.townhouse(7, 2), 0],
  [2, 4, () => M.church(), 0], [3, 4, () => M.townhouse(3, 2), 3], [5, 4, () => M.townhouse(5, 2), 1], [6, 4, () => M.cottage(8), 0],
  [2, 5, () => M.cottage(3), 0], [3, 5, () => M.cottage(6), 0], [5, 5, () => M.cottage(0), 0], [6, 5, () => M.cottage(7), 0],
];
for (const [u, v, f, r] of homes) add(f(), u, v, r);
// Industries.
add(M.coalMine(), 1, 9, 0, true);
add(M.powerStation(), 4, 11, 0, true);
add(M.farm(), 12, 8, 0, true);
// Station north of the track.
add(M.platform(false, true), 5, 6);
add(M.platform(true, false), 6, 6);
add(M.platform(false, true), 7, 6);
// Crossing gates.
for (const u of [4, 8]) {
  // Arms lie across the road, one either side of the track.
  add([...place(M.gate(7, 8, 1), 0, 0, 0, 1), ...place(M.gate(7, 8, 1), 0, 0, 0, 3)], u, 7);
}
// Coal train leaving the station, steam behind it.
const train: Solid[][] = [M.steamLoco(), M.hopper(C.COAL), M.hopper(C.COAL), M.hopper(C.COAL), M.hopper(C.COAL)];
train.forEach((car, k) => add(car, 7.6 - (k === 0 ? 0 : 0.22 + k * 0.5), 7));
for (let k = 0; k < 5; k++) add(M.puff(20 - k * 7, 15 - k * 1.5, 18 + k * 4.5, 2.2 + k * 0.9), 7.6, 7);
// Passenger train on the far side.
[M.steamLoco(), M.coach(), M.coach()].forEach((car, k) => add(car, 12.6 - (k === 0 ? 0 : 0.22 + k * 0.5), 7));
// Smoke from the chimneys.
for (const [u, v, z, du] of [[4, 11, 90, 17], [4, 11, 90, 41], [1, 9, 57, 55]] as const) {
  for (let k = 0; k < 5; k++) add(M.puff(du + k * 5, 11 - k * 4, z + k * 5, 2.6 + k * 1.1, -0.4), u, v);
}
// Road traffic.
add(place(M.bus(), 0, 5, 0), 1.4, 3);
add(place(M.bus(), 0, -5, 0, 2), 6.3, 3);
add(place(M.truck(C.COAL), 0, 0, 0, 1), 8.16, 10.2);
add(place(M.truck(C.WHEAT), 0, 0, 0, 3), 7.84, 4.6);

const W = N * 64 + 24;
const H = N * 32 + 120;
const t0 = performance.now();
const img = render(items, -W / 2, -92, W, H);
writeFileSync(process.argv[2]!, img.data);
console.log(W, H, Math.round(performance.now() - t0));
