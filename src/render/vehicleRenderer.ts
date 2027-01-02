/** Draws road vehicles and trains at their interpolated positions every frame. */
import { Container, Graphics } from 'pixi.js';
import { ITEMS, WAKES } from '../art/kinds.ts';
import vehicleData from '../data/vehicles.json' with { type: 'json' };
import { TICKS_PER_DAY } from '../sim/constants.ts';
import { MODELS } from '../sim/vehicles.ts';
import type { Vehicle } from '../sim/types.ts';
import { ontoDeck } from '../sim/flyover.ts';
import { isShip } from '../sim/shipModels.ts';
import { between, glide, spinOf, type Aloft } from './planeView.ts';
import { follow, type Afloat } from './shipView.ts';
import { canTilt } from './slopes.ts';
import type { World } from '../sim/world.ts';
import { frame } from './atlas.ts';
import { HEIGHT_STEP, TILE_H, TILE_W } from './iso.ts';
import { headingOf, type Sprite } from './life.ts';
import { filledWagons, loadingLook, type Before } from './loading.ts';
import type { MapRenderer, ViewRect } from './mapRenderer.ts';
import { LiveMesh, QuadList } from './quads.ts';
import { BAY_OFFSET, StoreView, inGateway, warehouseOf, type Bay, type Docked } from './storeView.ts';
import { warehouseFacing } from './tilePictures.ts';
import type { Obstacle } from './townLife.ts';
import { visiblePart } from './tunnelView.ts';
import { carPlace, middleOf, type Way } from './vehiclePath.ts';

/** How far to the right of the centre line road vehicles drive, in tiles. */
const LANE_OFFSET = 0.11;
/** How long it takes to change to the other lane, in ticks. */
const LANE_CHANGE_TICKS = TICKS_PER_DAY * 0.12;

const LOADING_TICKS = vehicleData.loadingDays * TICKS_PER_DAY;

/** What the renderer remembers about a vehicle to show it loading. */
interface Memory extends Before {
  /** When it arrived at the stop it is standing at, or -1. */
  since: number;
  /** Where it was across the road, and when. */
  lane: number;
  laneTick: number;
  /** The warehouse it is at, or -1, which gate it uses, and whether it has turned to drive out. */
  store: number;
  bay: Bay;
  out: boolean;
}

const OPEN_WAGON: readonly string[] = vehicleData.trains.wagons.open.cargo;

/** Picture of car `k` of a vehicle (0 = the vehicle or locomotive itself); the first `filled` wagons are loaded. */
function carPicture(v: Vehicle, k: number, filled: number): string {
  const { model } = v;
  if (model !== 'train') {
    const info = MODELS[model];
    // Nobody can see whether a tank is full.
    if (v.cargo === 'oil' || v.cargo === 'fuel') return `${model}.${v.cargo}`;
    return info.stop === 'truck' || model === 'freighter' || model === 'albatross' ? `${model}.${filled > 0 ? v.cargo : 'none'}` : model;
  }
  if (k === 0) return v.loco;
  const steel = v.steel ? 'steel_' : '';
  // Mail vans come right behind the locomotive.
  if (v.mail && k <= v.mail.wagons) return `${steel}wagon.mail`;
  if (v.cargo === 'cars') return `${steel}carrier.${k <= filled ? 'cars' : 'none'}`;
  if (OPEN_WAGON.includes(v.cargo)) return `${steel}open.${k <= filled ? v.cargo : 'none'}`;
  return `${steel}wagon.${v.cargo}`;
}

/** The tracks and roads as the vehicles drive on them. */
function waysOf(world: World): { track: Way; road: Way } {
  const { width } = world.map;
  const { level: heights, tunnelHeight } = world;
  const flat = (i: number): boolean => !canTilt(world, i);
  return { track: { layer: world.rails, width, heights, tunnelHeight, flat, crosses: true, strokes: world.strokes }, road: { layer: world.roads, width, heights, tunnelHeight, flat } };
}

export class VehicleRenderer {
  readonly layer = new Container();
  private readonly live = new LiveMesh();
  private readonly quads = new QuadList();
  private readonly signs = new Graphics();
  /** Last drawn world positions, for tapping vehicles. */
  private positions = new Map<number, { x: number; y: number }>();
  private readonly memory = new Map<number, Memory>();
  private readonly afloat = new Map<number, Afloat>();
  /** Planes at the last two ticks; they are drawn `part` of the way between these. */
  private readonly aloft = new Map<number, { was?: Aloft; now: Aloft }>();
  private readonly stores = new StoreView();
  private part = 1;
  private drewAny = false;
  /** Road vehicles as last drawn (in map tiles), for the town traffic to avoid. */
  readonly obstacles: Obstacle[] = [];
  /** Chimneys of the steam engines as last drawn. */
  readonly funnels: Array<{ x: number; y: number }> = [];

  constructor() {
    this.layer.addChild(this.live.mesh, this.signs);
  }

  /** Notes where the planes are; to be called after each tick. */
  track(world: World): void {
    for (const v of world.vehicles) {
      if (!v.flight) continue;
      const was = this.aloft.get(v.id)?.now;
      const now = glide(world, v, was);
      if (!now) this.aloft.delete(v.id);
      else if (now !== was) this.aloft.set(v.id, { was, now });
    }
  }

  /** How much of the next tick has passed (0 to 1). */
  setPart(part: number): void {
    this.part = part;
  }

  private planeAt(world: World, v: Vehicle): Aloft | null {
    let p = this.aloft.get(v.id);
    if (!p) {
      const now = glide(world, v, undefined);
      if (!now) return null;
      this.aloft.set(v.id, (p = { now }));
    }
    return between(p.was, p.now, this.part);
  }

  /**
   * Draws all vehicles together with `extras` (people, gates ...). With
   * `animate`, cargo is seen moving at the stops. Returns true if any vehicle
   * is on screen.
   */
  update(world: World, map: MapRenderer, view: ViewRect, extras: readonly Sprite[] = [], animate = false): boolean {
    const mapView = map.view;
    const { heights } = world.map;
    const { track, road } = waysOf(world);
    const cars: Sprite[] = [];
    this.obstacles.length = 0;
    this.funnels.length = 0;
    this.positions.clear();
    this.signs.clear();
    // Vehicles loading on the same stop tile are drawn side by side.
    const loaders = new Map<number, number>();
    const docked = new Map<number, Docked[]>();
    const bays = this.takenBays();
    for (const vehicle of world.vehicles) {
      let slot = 0;
      if (vehicle.loadingAt >= 0) {
        slot = loaders.get(vehicle.tile) ?? 0;
        loaders.set(vehicle.tile, slot + 1);
      }
      if (vehicle.state === 'idle' || vehicle.state === 'servicing') continue;
      if (isShip(vehicle)) {
        this.drawShip(world, mapView, view, vehicle, cars, animate);
        continue;
      }
      if (vehicle.flight) {
        this.drawPlane(world, mapView, view, vehicle, cars, animate);
        continue;
      }
      const train = vehicle.model === 'train';
      const wagons = train ? vehicle.wagons : 1;
      const since = this.remember(vehicle, world.tick);
      const store = train ? null : warehouseOf(world, vehicle);
      const bay = this.bayOf(vehicle, store, bays);
      if (store) slot = 0;
      const lane = train ? 0 : this.laneOf(vehicle, world.tick, store, bay);
      const t = since < 0 || !animate ? 1 : (world.tick - since) / LOADING_TICKS;
      const look = loadingLook(t, this.memory.get(vehicle.id)!, vehicle, vehicle.capacity, wagons);
      if (store) {
        const at: Docked = { bay, inside: store.phase === 'inside', ...(look.busy >= 0 ? { busy: { id: vehicle.id, cargo: vehicle.cargo, out: look.out } } : {}) };
        const list = docked.get(store.tile);
        if (list) list.push(at);
        else docked.set(store.tile, [at]);
      }
      const filled = since < 0 ? filledWagons(vehicle.load, vehicle.capacity, wagons) : look.filled;
      for (let k = 0; k <= (train ? vehicle.wagons : 0); k++) {
        const p = carPlace(vehicle, k, train ? track : road);
        // Inside the depot building.
        if (world.depotAt[p.tile]! >= 0) continue;
        const { u, v } = mapView.pointToView(p.x - p.dy * lane, p.y + p.dx * lane);
        const { du, dv } = mapView.stepToView(p.dx, p.dy);
        const part = visiblePart(world, mapView, p, u, v);
        if (part === 'hidden') {
          // Only the sign of a breakdown shows, on the hill above.
          const top = heights[world.surface(p.tile)]!;
          if (k === 0 && vehicle.brokenTicks > 0) this.drawWarning((u - v) * (TILE_W / 2), (u + v) * (TILE_H / 2) - top * HEIGHT_STEP);
          continue;
        }
        if (!train && store?.phase !== 'inside') this.obstacles.push({ x: p.x - p.dy * lane, y: p.y + p.dx * lane, dx: p.dx, dy: p.dy });
        const x = (u - v) * (TILE_W / 2) + 7 * slot;
        const y = (u + v) * (TILE_H / 2) - p.h * HEIGHT_STEP - 3.5 * slot;
        // A tap on a warehouse is for the warehouse, also with a truck in it.
        if (k === 0 && store?.phase !== 'inside') this.positions.set(vehicle.id, { x, y: y - 4 });
        if (x < view.x - 20 || x > view.x + view.width + 20 || y < view.y - 20 || y > view.y + view.height + 20) continue;
        if (k === 0 && vehicle.brokenTicks > 0) this.drawWarning(x, y);
        const car: Sprite = { picture: `${carPicture(vehicle, k, filled)}.${headingOf(du, dv)}${p.tilt}${vehicle.owner ? `@${vehicle.owner}` : ''}`, u, v, h: p.h, x, y, clip: part ?? undefined, high: train && (p.tile >= world.size || ontoDeck(world, p.tile) !== 0) };
        if (store && p.tile === store.tile) {
          const at = mapView.toView(p.tile % world.map.width, Math.floor(p.tile / world.map.width));
          cars.push(...inGateway(warehouseFacing(world, mapView, p.tile), at.u, at.v, car));
        } else cars.push(car);
        if (vehicle.loco === 'kestrel' && train && k === 0 && !part && (vehicle.state === 'driving' && vehicle.brokenTicks === 0)) {
          this.funnels.push({ x: x + (du - dv) * 3.5, y: y + (du + dv) * 1.75 - 8 });
        }
        if (!store && look.busy >= 0 && look.busy === (train ? k - 1 : 0)) this.carry(cars, vehicle, k, look.out, world.tick, { x, y, u, v, h: p.h, du, dv });
      }
    }
    const any = cars.length > 0;
    this.stores.add(cars, world, mapView, view, docked, animate);
    cars.push(...extras);
    // What is on a railway bridge comes after what is below it.
    cars.sort((a, b) => Number(a.sky ?? false) - Number(b.sky ?? false) || a.u + a.v + (a.high ? 1.2 : 0) - b.u - b.v - (b.high ? 1.2 : 0));
    this.quads.clear();
    for (const c of cars) {
      const f = frame(c.picture)!;
      this.quads.add(f, c.x, c.y, c.clip);
      if (c.sky) continue;
      const clip = {
        x0: Math.max(c.x + f.x, c.clip?.x0 ?? -Infinity),
        y0: c.y + f.y,
        x1: Math.min(c.x + f.x + f.w, c.clip?.x1 ?? Infinity),
        y1: c.y + f.y + f.h,
      };
      if (clip.x0 >= clip.x1) continue;
      map.coverVehicle(this.quads, world, c.u, c.v, c.h, clip);
    }
    this.live.set(this.quads);
    // Once more when the last one has gone, so that no picture of it stays behind.
    const changed = any || this.drewAny;
    this.drewAny = any;
    return changed;
  }

  private drawPlane(world: World, mapView: MapRenderer['view'], view: ViewRect, plane: Vehicle, cars: Sprite[], animate: boolean): void {
    const p = this.planeAt(world, plane);
    if (!p) return;
    const { width, height } = world.map;
    const [tx, ty] = [Math.floor(p.x), Math.floor(p.y)];
    const ground = tx < 0 || ty < 0 || tx >= width || ty >= height ? 0 : world.level[ty * width + tx]!;
    const { u, v } = mapView.pointToView(p.x, p.y);
    const { du, dv } = mapView.stepToView(p.dx, p.dy);
    const x = (u - v) * (TILE_W / 2);
    const below = (u + v) * (TILE_H / 2);
    const y = below - p.h * HEIGHT_STEP;
    this.positions.set(plane.id, { x, y: y - 4 });
    if (x < view.x - 40 || x > view.x + view.width + 40 || y < view.y - 40 || below > view.y + view.height + 90) return;
    const heading = headingOf(du, dv);
    const sky = p.h > ground + 0.6;
    cars.push({ picture: `${plane.model}.${heading}.s`, u: u - 0.4, v: v - 0.4, h: ground, x, y: below - ground * HEIGHT_STEP });
    const spin = spinOf(plane, animate ? world.tick + this.part : 0);
    cars.push({ picture: `${plane.model}.${heading}${p.tilt > 0 ? '.u' : p.tilt < 0 ? '.d' : ''}${spin < 0 ? '' : `.p${spin}`}`, u, v, h: p.h, x, y, ...(sky ? { sky } : {}) });
    if (plane.brokenTicks > 0) this.drawWarning(x, y - 4);
  }

  private drawShip(world: World, mapView: MapRenderer['view'], view: ViewRect, ship: Vehicle, cars: Sprite[], animate: boolean): void {
    const p = follow(world, ship, this.afloat.get(ship.id));
    this.afloat.set(ship.id, p);
    const since = this.remember(ship, world.tick);
    const t = since < 0 || !animate ? 1 : (world.tick - since) / LOADING_TICKS;
    const filled = since < 0 ? Number(ship.load > 0) : loadingLook(t, this.memory.get(ship.id)!, ship, ship.capacity, 1).filled;
    const { u, v } = mapView.pointToView(p.x, p.y);
    const { du, dv } = mapView.stepToView(p.dx, p.dy);
    const h = world.map.heights[ship.tile]! - 0.5;
    const x = (u - v) * (TILE_W / 2);
    const y = (u + v) * (TILE_H / 2) - h * HEIGHT_STEP;
    this.positions.set(ship.id, { x, y: y - 5 });
    if (x < view.x - 40 || x > view.x + view.width + 40 || y < view.y - 30 || y > view.y + view.height + 30) return;
    const moving = ship.state === 'driving' && ship.brokenTicks === 0 && !ship.held;
    const heading = headingOf(du, dv);
    if (moving && animate) cars.push({ picture: `wake.${Math.floor(world.tick / 6 + ship.id) % WAKES}.${heading}`, u: u - 0.3, v: v - 0.3, h, x, y });
    cars.push({ picture: `${carPicture(ship, 0, filled)}.${heading}`, u, v, h, x, y });
    if (ship.brokenTicks > 0) this.drawWarning(x, y - 4);
    if (!moving) return;
    // The funnel is amidships on the ferry and aft on the others.
    const ferry = ship.cargo === 'passengers';
    const aft = ferry ? -0.1 : -0.36;
    this.funnels.push({ x: x + (du - dv) * aft * (TILE_W / 2), y: y + (du + dv) * aft * (TILE_H / 2) - (ferry ? 10 : 8) });
  }

  /** Where the camera looks to follow a vehicle, also while it is in a tunnel or depot. */
  spot(world: World, map: MapRenderer, vehicle: Vehicle): { x: number; y: number } {
    if (vehicle.flight) {
      const at = this.planeAt(world, vehicle) ?? { x: (vehicle.tile % world.map.width) + 0.5, y: Math.floor(vehicle.tile / world.map.width) + 0.5, h: world.level[vehicle.tile] ?? 0 };
      const { u, v } = map.view.pointToView(at.x, at.y);
      return { x: (u - v) * (TILE_W / 2), y: (u + v) * (TILE_H / 2) - at.h * HEIGHT_STEP - 4 };
    }
    if (isShip(vehicle)) {
      const at = this.afloat.get(vehicle.id) ?? follow(world, vehicle, undefined);
      const c = map.view.pointToView(at.x, at.y);
      return { x: (c.u - c.v) * (TILE_W / 2), y: (c.u + c.v) * (TILE_H / 2) - world.map.heights[vehicle.tile]! * HEIGHT_STEP - 4 };
    }
    const { track, road } = waysOf(world);
    const p = middleOf(vehicle, vehicle.model === 'train' ? track : road);
    const { u, v } = map.view.pointToView(p.x, p.y);
    return { x: (u - v) * (TILE_W / 2), y: (u + v) * (TILE_H / 2) - p.h * HEIGHT_STEP - 4 };
  }

  /** Notes what is on board while driving; returns when loading began, or -1. */
  private remember(v: Vehicle, tick: number): number {
    let m = this.memory.get(v.id);
    if (!m) this.memory.set(v.id, (m = { load: v.load, loadTick: v.loadTick, loadFrom: v.loadFrom, since: -1, lane: v.passing ? -LANE_OFFSET : LANE_OFFSET, laneTick: tick, store: -1, bay: 1, out: false }));
    if (v.state === 'loading') {
      if (m.since < 0) m.since = tick;
    } else {
      m.load = v.load;
      m.loadTick = v.loadTick;
      m.loadFrom = v.loadFrom;
      m.since = -1;
    }
    return m.since;
  }

  /** The gates in use at each warehouse, as last drawn. */
  private takenBays(): Map<number, Set<Bay>> {
    const out = new Map<number, Set<Bay>>();
    for (const m of this.memory.values()) if (m.store >= 0) out.set(m.store, (out.get(m.store) ?? new Set<Bay>()).add(m.bay));
    return out;
  }

  /** The gate a truck uses: the one on its right, unless someone is there already. */
  private bayOf(v: Vehicle, store: ReturnType<typeof warehouseOf>, bays: Map<number, Set<Bay>>): Bay {
    const m = this.memory.get(v.id)!;
    if (store && m.store !== store.tile) {
      const taken = bays.get(store.tile) ?? new Set<Bay>();
      m.bay = taken.has(1) && !taken.has(-1) ? -1 : 1;
      bays.set(store.tile, taken.add(m.bay));
    }
    m.store = store?.tile ?? -1;
    return m.bay;
  }

  /** How far to the right of the centre line it is; it slides across to overtake. */
  private laneOf(v: Vehicle, tick: number, store: ReturnType<typeof warehouseOf>, bay: Bay): number {
    const m = this.memory.get(v.id)!;
    let goal = v.passing ? -LANE_OFFSET : LANE_OFFSET;
    // Straight in through its gate, and out again through the same one.
    if (store) {
      if (store.phase !== 'out') goal = bay * BAY_OFFSET;
      else if (v.progress < 0.6) goal = -bay * BAY_OFFSET;
      const out = store.phase === 'out';
      if (out && !m.out) m.lane = goal;
      m.out = out;
    } else m.out = false;
    const most = (Math.max(0, tick - m.laneTick) / LANE_CHANGE_TICKS) * 2 * LANE_OFFSET;
    m.lane += Math.max(-most, Math.min(most, goal - m.lane));
    m.laneTick = tick;
    return m.lane;
  }

  /** A few pieces of cargo or people on their way between a wagon and the platform. */
  private carry(cars: Sprite[], v: Vehicle, car: number, out: boolean, tick: number, at: { x: number; y: number; u: number; v: number; h: number; du: number; dv: number }): void {
    const cargo = v.mail && car > 0 && car <= v.mail.wagons ? 'mail' : v.cargo;
    const people = cargo === 'passengers';
    if (!people && !(ITEMS as readonly string[]).includes(cargo)) return;
    const alongU = Math.abs(at.du) > Math.abs(at.dv);
    for (let k = 0; k < 3; k++) {
      const t = (tick / (people ? 26 : 16) + k / 3) % 1;
      // 0 = in the wagon, 1 = on the platform, which is always on the far side.
      const away = out ? t : 1 - t;
      const across = -0.06 - away * 0.26;
      const along = (k - 1) * 0.12;
      const [du, dv] = alongU ? [along, across] : [across, along];
      const lift = people ? 1.5 : 3.5 - away * 2 + Math.sin(away * Math.PI) * 5;
      cars.push({
        picture: people ? `person.${(v.id + k * 2) % 6}` : `item.${cargo}`,
        x: at.x + (du - dv) * (TILE_W / 2),
        y: at.y + (du + dv) * (TILE_H / 2) - lift,
        // Sorted just in front of the wagon when it jumps, behind it when it walks.
        u: at.u + (people ? du : 0.01),
        v: at.v + (people ? dv : 0.01),
        h: at.h,
      });
    }
  }

  clear(): void {
    this.stores.clear();
    this.memory.clear();
    this.afloat.clear();
    this.aloft.clear();
    this.obstacles.length = 0;
    this.funnels.length = 0;
    this.positions.clear();
    this.signs.clear();
    this.quads.clear();
    this.live.set(this.quads);
  }

  /** A red sign above a broken-down vehicle. */
  private drawWarning(x: number, y: number): void {
    this.signs.poly([x, y - 22, x + 6, y - 12, x - 6, y - 12]).fill(0xff3b30);
    this.signs.rect(x - 0.75, y - 19.5, 1.5, 4).fill(0xffffff);
    this.signs.rect(x - 0.75, y - 14.5, 1.5, 1.5).fill(0xffffff);
  }

  /** The visible vehicle closest to a world point within `radius`, or -1. */
  hitTest(wx: number, wy: number, radius: number): number {
    let best = -1;
    let bestD = radius;
    for (const [id, p] of this.positions) {
      const d = Math.hypot(p.x - wx, p.y - wy);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }
}
