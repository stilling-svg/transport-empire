/**
 * Every picture the game uses, by name. tools/build-atlas.ts draws them all
 * into src/assets/atlas.png. To use art from somewhere else, replace pictures
 * in that file (atlas.json says where each one is) and leave the names alone.
 *
 * Names end in the view: `.0`-`.3` are quarter turns as seen on screen.
 */
import * as S from './coast.ts';
import * as C from './colors.ts';
import { STEP, cliff, land, rail, railCrossing, road, waves } from './ground.ts';
import { BLENDS, BOATS, CLUMPS, CORNERS, EDGE_CROSSINGS, GATE_FRAMES, LEAF_FRAMES, WAKES, HEADINGS, HOUSES, ITEMS, MANY_LINES, PEOPLE, PERIOD, PROMENADES, PUFFS, PUMP_FRAMES, FLAMES, GLOW_FRAMES, HEADQUARTERS, RAIL_BRIDGES, REEDS, ROAD_BRIDGES, SHORES, SHOVEL_FRAMES, SPINS, MASTS, TOWN_CARS, WATER_FRAMES, type Kind, type Soil } from './kinds.ts';
import * as M from './models.ts';
import { ramps } from './ramps.ts';
import * as P from './mining.ts';
import * as H from './headquarters.ts';
import * as O from './oil.ts';
import * as V from './ships.ts';
import * as A from './airport.ts';
import * as T from './steel.ts';
import * as F from './fleet.ts';
import * as W from './store.ts';
import { face, pitched, place, type Material, type Solid } from './raster.ts';

export interface Entry {
  name: string;
  /** Drawn in tile space; pixel (0, 0) is the tile's top corner. */
  solids: Solid[];
  /** Flat ground: no outline, and edges grow a little to hide seams. */
  ground?: boolean;
  /** No outline (rock that blends into rock). */
  soft?: boolean;
  /** How see-through the picture is (1 = solid). */
  alpha?: number;
  /** Keep the empty edges, so all pictures of a moving thing have the same size. */
  fixed?: boolean;
  /** Also draw the shadow on the ground as `<name>.s` (or baked in, for vehicles). */
  shadow?: 'separate' | 'baked';
}

/** Ramps climb 8 units over the 32 of a tile; a little more shows better. */
const PITCH = 0.3;
const LOADS = ['coal', 'grain', 'wood', 'food', 'planks', 'ore', 'steel', 'none'] as const;

const floor = (mat: Material): Solid[] => [face([[0, 0, 0], [32, 0, 0], [32, 32, 0], [0, 32, 0]], mat, [0, 0, 1])];

function clump(kind: keyof typeof CLUMPS, k: number): Solid[] {
  const out: Solid[] = [];
  const r = (i: number) => M.hash(k, i, kind.length * 31);
  const spot = (i: number, n: number): [number, number] => [5 + (i % n) * (22 / Math.max(1, n - 1)) * 0.75 + r(i * 3) * 5, 5 + Math.floor(i / n) * 13 + r(i * 3 + 1) * 6];
  switch (kind) {
    case 'forest':
      for (let i = 0; i < 4 + (k % 2); i++) {
        const [u, v] = i < 4 ? spot(i, 2) : [17, 16];
        const size = 0.85 + r(i * 3 + 2) * 0.35;
        out.push(...((i + k) % 3 ? M.pine(u, v, size, i + k * 5) : M.tree(u, v, size, i * 3 + k)));
      }
      break;
    case 'jungle':
      for (let i = 0; i < 4; i++) {
        const [u, v] = spot(i, 2);
        const size = 0.85 + r(i * 3 + 2) * 0.3;
        out.push(...((i + k) % 3 === 0 ? M.palm(u, v, size, i + k) : M.jungleTree(u, v, size, i + k * 3)));
      }
      break;
    case 'desert':
      if (k < 3) out.push(...M.cactus(12 + r(1) * 8, 12 + r(2) * 8, 0.8 + r(3) * 0.4));
      if (k > 1) out.push(...M.boulder(8 + r(4) * 14, 10 + r(5) * 14, 2.5 + r(6) * 2, k));
      break;
    case 'rough':
      if (k !== 1) out.push(...M.bush(8 + r(1) * 14, 8 + r(2) * 14, 3 + r(3), k + 1));
      if (k !== 2) out.push(...M.boulder(8 + r(4) * 14, 8 + r(5) * 14, 2 + r(6) * 1.6, k));
      break;
    case 'crag':
      out.push(...M.crag(k + 1, 0.4 + (k % 3) * 0.2, 0));
      break;
    case 'sea_rocks':
      return S.seaRocks(k);
    case 'beach_thing':
      return S.beachThing(k);
    case 'peak':
      out.push(...M.crag(k + 11, 1 + (k % 3) * 0.35, 0.6));
      break;
  }
  return out;
}

export function catalog(): Entry[] {
  const out: Entry[] = [];
  // Land.
  for (const kind of Object.keys(PERIOD) as Kind[]) {
    const n = PERIOD[kind];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push({ name: `land.${kind}.${i}.${j}`, solids: floor(land(kind, i, j)), ground: true });
  }
  for (const kind of BLENDS.slice(1)) for (let part = 0; part < 8; part++) out.push({ name: `blend.${kind}.${part}`, solids: floor(S.spill(land(kind, 0, 0), part)), ground: true });
  // The first moment of the moving water is the still picture above.
  for (let k = 1; k < WATER_FRAMES; k++) {
    for (let j = 0; j < PERIOD.water; j++) for (let i = 0; i < PERIOD.water; i++) out.push({ name: `water.${k}.${i}.${j}`, solids: floor(waves(i, j, k)), ground: true });
  }
  // Shores.
  for (const [e, c] of SHORES) {
    for (const kind of ['beach', 'rim', 'bank', 'kerb'] as const) out.push({ name: `${kind}.${e}.${c}`, solids: floor(S.shore[kind](e, c)), ground: true });
    out.push({ name: `shallow.${e}.${c}`, solids: floor(S.shallow(e, c)), ground: true, alpha: 0.55 });
    // Only slopes from the land behind can be seen.
    if ((e & 6) === 0 && (c & 2) === 0) for (const [k, top] of [STEP / 2, STEP * 1.5].entries()) out.push({ name: `slope.${k}.${e}.${c}`, solids: [S.slope(e, c, top)], ground: true });
  }
  for (let k = 0; k < WATER_FRAMES; k++) {
    for (let part = 0; part < 8; part++) {
      for (const far of [0, 1]) out.push({ name: `foam.${k}.${part}.${far}`, solids: floor(S.foam(part, far === 1, k)), ground: true, alpha: 0.75, fixed: true });
    }
  }
  for (let bits = 1; bits < 16; bits++) {
    out.push({ name: `road.${bits}`, solids: floor(road(bits, false)), ground: true });
    out.push({ name: `street.${bits}`, solids: floor(road(bits, true)), ground: true });
    out.push({ name: `rail.${bits}`, solids: floor(rail(bits, false)), ground: true });
  }
  for (const bits of [3, 6, 9, 12]) {
    out.push({ name: `road.d${bits}`, solids: floor(road(bits, false, bits)), ground: true });
    out.push({ name: `street.d${bits}`, solids: floor(road(bits, true, bits)), ground: true });
    out.push({ name: `rail.d${bits}`, solids: floor(rail(bits, false, bits)), ground: true });
  }
  // Something branching off a diagonal, such as the way into a depot.
  for (const line of [3, 6, 9, 12]) {
    for (const branch of [1, 2, 4, 8]) {
      if (line & branch) continue;
      out.push({ name: `road.d${line}+${branch}`, solids: floor(road(line | branch, false, line)), ground: true });
      out.push({ name: `street.d${line}+${branch}`, solids: floor(road(line | branch, true, line)), ground: true });
      out.push({ name: `rail.d${line}+${branch}`, solids: floor(rail(line | branch, false, line)), ground: true });
    }
  }
  // Tracks across each other, also with the curves that trains use there.
  for (let mask = 1; mask < 16; mask++) {
    const turns = CORNERS.filter((_, k) => mask & (1 << k));
    out.push({ name: `rail.x5-10+${turns.join('-')}`, solids: floor(railCrossing([5, 10], turns)), ground: true });
  }
  for (const lines of MANY_LINES) out.push({ name: `rail.x${lines.join('-')}`, solids: floor(railCrossing(lines)), ground: true });
  for (const [pairs, turn] of EDGE_CROSSINGS) {
    out.push({ name: `rail.x${pairs.join('-')}`, solids: floor(railCrossing(pairs)), ground: true });
    out.push({ name: `rail.x${pairs.join('-')}+${turn}`, solids: floor(railCrossing(pairs, [turn])), ground: true });
  }
  for (const r of ramps()) out.push({ ...r, ground: true });
  for (const bits of [5, 10]) out.push({ name: `cross.${bits}`, solids: floor(rail(bits, true)), ground: true });
  // Steps in the terrain, hanging down from the front edges of a tile.
  for (const soil of ['earth', 'stone', 'sand', 'sea', 'quay', 'piles'] as Soil[]) {
    for (let row = 0; row < 3; row++) {
      for (const [h, size] of [[STEP, ''], [STEP / 2, '.half']] as const) {
        const m = cliff(soil, row);
        out.push({ name: `cliff.left.${soil}.${row}${size}`, ground: true, solids: [face([[0, 32, -h], [32, 32, -h], [32, 32, 0], [0, 32, 0]], m, [0, 1, 0])] });
        out.push({ name: `cliff.right.${soil}.${row}${size}`, ground: true, solids: [face([[32, 32, -h], [32, 0, -h], [32, 0, 0], [32, 32, 0]], m, [1, 0, 0])] });
      }
    }
  }
  // Things standing on one tile that look the same from every side.
  for (const kind of Object.keys(CLUMPS) as Array<keyof typeof CLUMPS>) {
    for (let k = 0; k < CLUMPS[kind]; k++) out.push({ name: `${kind}.${k}`, solids: clump(kind, k), shadow: 'separate', soft: kind === 'crag' || kind === 'peak' });
  }
  // Buildings, from all four sides.
  const turned = (name: string, solids: Solid[], big = false): void => {
    for (let r = 0; r < 4; r++) out.push({ name: `${name}.${r}`, solids: place(solids, 0, 0, 0, r, big ? 32 : 16), shadow: 'separate' });
  };
  for (let k = 0; k < HOUSES.cottage; k++) turned(`cottage.${k}`, M.cottage(k));
  for (let k = 0; k < HOUSES.town2; k++) turned(`town2.${k}`, M.townhouse(k + 1, 2));
  for (let k = 0; k < HOUSES.town3; k++) turned(`town3.${k}`, M.townhouse(k + 4, 3));
  for (let k = 0; k < HOUSES.town4; k++) turned(`town4.${k}`, M.townhouse(k * 5 + 2, 4));
  // The same houses with electric light; their shadows are those above.
  const lit = (name: string, solids: Solid[]): void => {
    for (let r = 0; r < 4; r++) out.push({ name: `${name}.lit.${r}`, solids: place(solids, 0, 0, 0, r) });
  };
  for (let k = 0; k < HOUSES.cottage; k++) lit(`cottage.${k}`, M.cottage(k, 0.9));
  for (let k = 0; k < HOUSES.town2; k++) lit(`town2.${k}`, M.townhouse(k + 1, 2, 0.75));
  for (let k = 0; k < HOUSES.town3; k++) lit(`town3.${k}`, M.townhouse(k + 4, 3, 0.75));
  for (let k = 0; k < HOUSES.town4; k++) lit(`town4.${k}`, M.townhouse(k * 5 + 2, 4, 0.75));
  for (const r of [0, 3]) out.push({ name: `street_lamp.${r}`, solids: place(P.streetLamp(), 0, 0, 0, r), shadow: 'separate' });
  for (const r of [0, 3]) out.push({ name: `catenary.${r}`, solids: place(P.catenaryMast(), 0, 0, 0, r), shadow: 'separate' });
  out.push({ name: 'catenary.d', solids: P.catenaryPole(), shadow: 'separate' });
  // Seen the same from all sides, so nothing ever stands in front of its mast.
  out.push({ name: 'transformer', solids: place(P.transformerStation(), 0, 0, 0, 2), shadow: 'separate' });
  for (let r = 0; r < MASTS; r++) out.push({ name: `mast.${r}`, solids: place(P.mast(), 0, 0, 0, r / 2), shadow: 'separate' });
  for (const [name, seam] of [['open_pit', C.COAL], ['ore_pit', C.ORE]] as const) {
    for (let r = 0; r < 4; r++) out.push({ name: `${name}.${r}`, solids: place(P.openPit(seam), 0, 0, 0, r, 32), shadow: 'separate', soft: true });
  }
  turned('church', M.church());
  for (let k = 1; k <= HEADQUARTERS; k++) turned(`headquarters.${k}`, H.headquarters(k), true);
  turned('coal_mine', M.coalMine(), true);
  turned('power_station', M.powerStation(), true);
  turned('farm', M.farm(), true);
  turned('food_factory', M.foodFactory(), true);
  turned('forest_camp', M.lumberCamp(), true);
  turned('sawmill', M.sawmill(), true);
  turned('oil_field', O.oilField(0), true);
  // The whole field again with the pumps moved on; its shadow stays.
  for (let k = 1; k < PUMP_FRAMES; k++) for (let r = 0; r < 4; r++) out.push({ name: `oil_field.${r}.${k}`, solids: O.turnedField(k, r) });
  turned('refinery', O.refinery(), true);
  turned('iron_mine', T.ironMine(), true);
  turned('steel_mill', T.steelMill(0), true);
  for (let k = 1; k < GLOW_FRAMES; k++) for (let r = 0; r < 4; r++) out.push({ name: `steel_mill.${r}.${k}`, solids: T.turnedMill(k, r) });
  turned('car_factory', T.carFactory(), true);
  turned('oil_rig', V.oilRig(), true);
  turned('harbour', V.harbour());
  turned('shipyard', V.shipyard());
  for (let k = 0; k < BOATS; k++) turned(`boat.${k}`, S.boat(k));
  for (let k = 0; k < REEDS; k++) for (let r = 0; r < 4; r++) out.push({ name: `reeds.${k}.${r}`, solids: place(S.reeds(k), 0, 0, 0, r), soft: true });
  turned('jetty', S.jetty());
  turned('warehouse', S.warehouse());
  turned('crane', S.crane());
  for (let e = 0; e < 16; e++) for (let k = 0; k < PROMENADES; k++) if (e || k !== 1) out.push({ name: `quay.${e}.${k}`, solids: S.promenade(e, k), shadow: 'separate' });
  turned('bus_stop', M.busStop());
  turned('loading_bay', M.loadingBay());
  turned('road_depot', M.roadDepot());
  // Warehouses: inside and yard, then walls and roof (with the shadow), for a hall that goes on at neither end, either or both.
  for (let r = 0; r < 4; r++) {
    const gates = r === 0 || r === 3;
    out.push({ name: `store_in.${r}`, solids: place([...(gates ? W.storeInside(false, r) : []), ...W.storeYard()], 0, 0, 0, r) });
    for (let ends = 0; ends < 4; ends++) {
      out.push({ name: `store.${ends}.${r}`, solids: place(W.storeShell(ends, r), 0, 0, 0, r), soft: ends !== 0, shadow: 'separate' });
      if (!gates) out.push({ name: `store_glow.${ends}.${r}`, solids: place(W.storeGlow(ends), 0, 0, 0, r), soft: true });
    }
    if (!gates) continue;
    out.push({ name: `store_lit.${r}`, solids: place(W.storeInside(true, r), 0, 0, 0, r), soft: true });
    for (const side of [0, 1] as const) for (let k = 0; k < GATE_FRAMES; k++) out.push({ name: `shutter.${r}.${side}.${k}`, solids: place(W.shutter(side, k / (GATE_FRAMES - 1)), 0, 0, 0, r), soft: true });
  }
  turned('train_depot', M.trainDepot());
  for (const kind of ['plain', 'canopy', 'house'] as const) turned(`platform.${kind}`, M.platform(kind));
  // Roofs over stations with several platforms: the end that faces the viewer has a gable.
  for (const r of [0, 3]) {
    for (const [part, end] of [['mid', null], ['end', r === 0 ? 32 : 0]] as const) {
      out.push({ name: `hall.${part}.${r}`, solids: place(M.hall(end, false), 0, 0, 0, r), soft: true });
      out.push({ name: `hall_glass.${part}.${r}`, solids: place(M.hall(end, true), 0, 0, 0, r), soft: true, alpha: 0.45 });
    }
  }
  for (const r of [0, 3]) {
    for (const [way, kinds] of [['road', ROAD_BRIDGES], ['rail', RAIL_BRIDGES]] as const) {
      for (const kind of kinds) {
        out.push({ name: `pier.${way}.${kind}.${r}`, solids: place(M.pier(kind, way === 'rail'), 0, 0, 0, r) });
        out.push({ name: `bridge.${way}.${kind}.${r}`, solids: place(M.bridge(kind, way === 'rail', false), 0, 0, 0, r) });
        out.push({ name: `bridge_front.${way}.${kind}.${r}`, solids: place(M.bridge(kind, way === 'rail', true), 0, 0, 0, r) });
      }
    }
  }
  for (const r of [0, 3]) for (const kind of RAIL_BRIDGES) {
    out.push({ name: `legs.${kind}.${r}`, solids: place(M.legs(kind), 0, 0, 0, r) });
    out.push({ name: `flyover.${kind}.${r}`, solids: place(M.bridge(kind, true, false, true), 0, 0, 0, r) });
  }
  turned('portal.road', M.portal(false));
  turned('portal.rail', M.portal(true));
  turned('crossing', M.crossing());
  for (const r of [0, 3]) {
    for (const side of [0, 1] as const) {
      for (let k = 0; k < GATE_FRAMES; k++) out.push({ name: `gate.${r === 0 ? 0 : 1}.${side}.${k}`, solids: place(M.gate(side, k / (GATE_FRAMES - 1)), 0, 0, 0, r) });
    }
  }
  // Bridges that open.
  for (const r of [0, 3]) {
    out.push({ name: `seam.${r}`, solids: place(floor(V.seam), 0, 0, 0, r), ground: true });
    for (const way of ['road', 'rail']) for (const side of [0, 1] as const) {
      for (let k = 0; k < LEAF_FRAMES; k++) out.push({ name: `leaf.${way}.${r === 0 ? 0 : 1}.${side}.${k}`, solids: place(V.leaf(way === 'rail', side, k / (LEAF_FRAMES - 1)), 0, 0, 0, r) });
    }
  }
  // Small things; the origin is the point on the ground below them.
  const small = (name: string, solids: Solid[], more: Partial<Entry> = {}): void => void out.push({ name, solids: place(solids, -16, -16), ...more });
  for (let r = 0; r < 4; r++) for (let k = 0; k < GATE_FRAMES; k++) small(`signal.${r}.${k}`, place(M.signal(k / (GATE_FRAMES - 1)), 0, 0, 0, r));
  for (const go of [0, 1]) small(`light.${go}`, M.lightSignal(go === 1));
  for (let k = 0; k < PEOPLE; k++) small(`person.${k}`, M.person(k), { soft: true });
  for (const kind of ITEMS) small(`item.${kind}`, kind === 'oil' || kind === 'fuel' ? O.oilBarrel(kind) : kind === 'ore' || kind === 'steel' || kind === 'cars' ? T.heavyItem(kind) : M.item(kind));
  for (let r = 0; r < 4; r++) small(`forklift.${r}`, place(W.forklift(), 0, 0, 0, r));
  for (let k = 0; k < FLAMES; k++) small(`flame.${k}`, O.flame(k), { soft: true });
  for (let k = 0; k < PUFFS; k++) small(`puff.${k}`, M.puff(k), { soft: true, alpha: 0.8 - k * 0.15 });
  for (const [name, load] of [['shovel', C.COAL], ['ore_shovel', C.ORE]] as const) {
    for (let r = 0; r < 4; r++) for (let k = 0; k < SHOVEL_FRAMES; k++) small(`${name}.${r}.${k}`, place(P.steamShovel(k / (SHOVEL_FRAMES - 1), load), 0, 0, 0, r));
  }
  // Vehicles in eight headings, level and going up (`.u`) or down (`.d`) a ramp; the origin is the point on the ground below the middle.
  const moving = (name: string, solids: Solid[]): void => {
    for (let k = 0; k < HEADINGS; k++) {
      for (const [tilt, angle] of [['', 0], ['.u', PITCH], ['.d', -PITCH]] as const) {
        out.push({ name: `${name}.${k}${tilt}`, solids: place(place(angle ? pitched(solids, angle) : solids, 0, 0, 0, (k * 4) / HEADINGS), -16, -16), shadow: 'baked' });
      }
    }
  };
  for (let k = 0; k < TOWN_CARS; k++) moving(`town_car.${k}`, M.townCar(k));
  moving('bus', M.bus());
  moving('coach', M.metroCoach());
  moving('van', M.van());
  for (const load of LOADS) {
    moving(`truck.${load}`, M.lorry(load));
    moving(`open.${load}`, M.openWagon(load));
  }
  moving('kestrel', M.steamLoco());
  moving('falcon', M.dieselLoco());
  moving('heron', M.heronLoco());
  moving('swift', M.electricLoco());
  moving('wagon.passengers', M.passengerCar());
  moving('wagon.mail', M.boxcar(C.GREEN, C.GOLD));
  moving('wagon.food', M.boxcar(C.CREAM, C.COMPANY));
  moving('wagon.planks', M.boxcar(C.WOOD, C.WHEAT));
  for (const kind of ['oil', 'fuel'] as const) {
    moving(`truck.${kind}`, O.tankLorry(kind));
    moving(`wagon.${kind}`, O.tankWagon(kind));
  }
  // The models of later years.
  for (const name of ['wayfarer', 'sunliner', 'dispatch', 'express'] as const) moving(name, F[name]());
  for (const load of [...LOADS, 'oil', 'fuel', 'cars'] as const) {
    moving(`drover.${load}`, F.drover(load));
    moving(`mammoth.${load}`, F.mammoth(load));
  }
  for (const load of LOADS) moving(`steel_open.${load}`, F.steelOpen(load));
  moving('steel_wagon.passengers', F.steelCoach());
  moving('steel_wagon.mail', F.steelBox(C.GREEN, C.GOLD));
  moving('steel_wagon.food', F.steelBox(C.CREAM, C.COMPANY));
  moving('steel_wagon.planks', F.steelBox(C.WOOD, C.WHEAT));
  for (const kind of ['oil', 'fuel'] as const) moving(`steel_wagon.${kind}`, F.steelTank(kind));
  moving('steel_carrier.cars', F.steelCarrier(true));
  moving('steel_carrier.none', F.steelCarrier(false));
  // Airports: the ground from all sides, and the buildings.
  for (let r = 0; r < 4; r++) {
    for (const k of [0, 1, 2]) out.push({ name: `runway.${k}.${r}`, solids: place(floor(A.runway(k)), 0, 0, 0, r), ground: true });
    for (const [name, stand] of [['apron', false], ['stand', true]] as const) out.push({ name: `${name}.${r}`, solids: place(floor(A.apron(stand)), 0, 0, 0, r), ground: true });
  }
  for (const [name, solids] of [['tower', A.tower()], ['terminal', A.terminal()], ['air_wing', A.wing()], ['fuel_yard', A.fuelYard()], ['hangar', A.hangar()]] as const) turned(name, solids);
  // Planes with their shadow apart, for it stays on the ground.
  for (const [name, solids] of [['lapwing', A.lapwing()], ['cormorant', A.cormorant()], ['kittiwake', A.kittiwake()]] as const) {
    for (let k = 0; k < HEADINGS; k++) {
      for (const [tilt, angle] of [['', 0], ['.u', 0.2], ['.d', -0.14]] as const) {
        const flying = (s: Solid[]): Solid[] => place(place(angle ? pitched(s, angle) : s, 0, 0, 0, (k * 4) / HEADINGS), -16, -16);
        out.push({ name: `${name}.${k}${tilt}`, solids: flying(solids), ...(tilt ? {} : { shadow: 'separate' as const }) });
        if (name !== 'kittiwake') for (let spin = 0; spin < SPINS; spin++) out.push({ name: `${name}.${k}${tilt}.p${spin}`, solids: flying(A[name](spin)) });
      }
    }
  }
  // Ships stay level.
  for (let k = 0; k < HEADINGS; k++) {
    const afloat = (name: string, solids: Solid[], more: Partial<Entry> = {}): void => void out.push({ name: `${name}.${k}`, solids: place(place(solids, 0, 0, 0, (k * 4) / HEADINGS), -16, -16), ...more });
    afloat('ferry', V.ferry());
    for (const load of [...LOADS, 'cars', 'mail'] as const) afloat(`freighter.${load}`, V.freighter(load));
    for (const kind of ['oil', 'fuel'] as const) afloat(`tanker.${kind}`, V.tanker(kind));
    afloat('gannet', F.gannet());
    for (const load of [...LOADS, 'cars', 'mail'] as const) afloat(`albatross.${load}`, F.albatross(load));
    for (const kind of ['oil', 'fuel'] as const) afloat(`puffin.${kind}`, F.puffin(kind));
    for (let w = 0; w < WAKES; w++) afloat(`wake.${w}`, V.wake(w), { ground: true, alpha: 0.7 });
  }
  moving('truck.cars', T.carLorry());
  moving('carrier.cars', T.carWagon(true));
  moving('carrier.none', T.carWagon(false));
  return out;
}
