/**
 * Everything that moves without mattering to the game: smoke, town traffic,
 * people, crossing gates, waiting cargo and amounts at deliveries. It only
 * reads the simulation. Time stands still while the game is paused.
 */
import { Container, Text } from 'pixi.js';
import { FLAMES, FLARE, GATE_FRAMES, GLOW_FRAMES, ITEMS, LEAF_FRAMES, PEOPLE, PUFFS, PUMP_FRAMES, SHOVEL_FRAMES, WATER_FRAMES } from '../art/kinds.ts';
import vehicleData from '../data/vehicles.json' with { type: 'json' };
import { cargoInfo, type CargoId } from '../sim/cargo.ts';
import { TICKS_PER_DAY } from '../sim/constants.ts';
import { workingIndustries } from '../sim/economy.ts';
import { isWide, kindAt } from '../sim/stations.ts';
import { crossingClosed } from '../sim/trains.ts';
import type { World } from '../sim/world.ts';
import { frame } from './atlas.ts';
import { HEIGHT_STEP, TILE_H, TILE_W, tileHash, tileTop } from './iso.ts';
import type { Clip, MapRenderer, ViewRect } from './mapRenderer.ts';
import { LiveMesh, QuadList } from './quads.ts';
import { pitsOf } from './pits.ts';
import { isGreen, type Signal } from './signals.ts';
import { onTile } from './storeView.ts';
import { warehouseFacing } from './tilePictures.ts';
import { TownLife, type Obstacle } from './townLife.ts';

/** A picture drawn among the vehicles: `u`, `v`, `h` decide what hides it. */
export interface Sprite {
  /** On a railway bridge, or just coming onto it. */
  high?: boolean;
  picture: string;
  x: number;
  y: number;
  u: number;
  v: number;
  h: number;
  /** The part of the screen it shows in, at a tunnel mouth. */
  clip?: Clip;
  /** In the air, above everything on the map. */
  sky?: boolean;
}

interface Puff {
  x: number;
  y: number;
  age: number;
}

interface Amount {
  tile: number;
  sum: number;
  text: Text;
  x: number;
  y: number;
  age: number;
}

/** Below this zoom people and cars are too small to see. */
const CLOSE = 0.7;
const PUFF_LIFE = 1.6;
const AMOUNT_LIFE = 1.8;
const MAX_AMOUNTS = 12;
/** An amount that has risen for less than this has not left its place, in seconds. */
const AMOUNT_JOIN = 0.8;
const WATER_STEPS_PER_SECOND = 4;
/** Game time from arrival until the cargo is off and the payment shows. */
const PAY_TICKS = (vehicleData.loadingDays * TICKS_PER_DAY) / 2;
/** Depth of the floor of a coal pit in pixels. */
const PIT_FLOOR = 7.5;
const KEY = 'transport-empire-animations';

function readSetting(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export class Life {
  /** Smoke and amounts, above everything on the map. */
  readonly layer = new Container();
  private readonly smoke = new LiveMesh();
  private readonly quads = new QuadList();
  private readonly amounts: Amount[] = [];
  private readonly spare: Text[] = [];
  private puffs: Puff[] = [];
  private towns = new Map<number, TownLife>();
  private gates = new Map<number, number>();
  /** How far up the arm of each signal is (0 = stop, 1 = go). */
  private arms = new WeakMap<Signal, number>();
  private world: World | null = null;
  private time = 0;
  private sincePuff = 0;
  /** Industries on a route in use: only their chimneys smoke. */
  private working = new Set<number>();
  private sinceLook = Infinity;
  private on = readSetting();
  /** Called when a payment shows on the map, with its tile. */
  onPaid: ((tile: number) => void) | null = null;

  constructor() {
    this.layer.addChild(this.smoke.mesh);
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(on: boolean) {
    this.on = on;
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off');
    } catch {
      // Private browsing: the choice lasts until the page is closed.
    }
    this.reset();
  }

  private reset(): void {
    this.sinceLook = Infinity;
    this.towns.clear();
    this.puffs = [];
    this.gates.clear();
    for (const a of this.amounts.splice(0)) this.retire(a);
    this.quads.clear();
    this.smoke.set(this.quads);
  }

  /** Forgets positions on screen after the map has been turned. */
  turned(): void {
    this.puffs = [];
    for (const a of this.amounts.splice(0)) this.retire(a);
  }

  /** The picture of the moving water to show. */
  get waterFrame(): number {
    return this.on ? Math.floor(this.time * WATER_STEPS_PER_SECOND) % WATER_FRAMES : 0;
  }

  /**
   * Moves everything `dt` seconds on (0 while paused) and returns the pictures
   * to draw among the vehicles. `obstacles` are the vehicles as last drawn.
   */
  update(world: World, map: MapRenderer, view: ViewRect, zoom: number, dt: number, obstacles: readonly Obstacle[]): Sprite[] {
    if (world !== this.world) {
      this.world = world;
      this.reset();
      world.deliveries.length = 0;
    }
    const out: Sprite[] = [];
    this.time += dt;
    this.sinceLook += dt;
    if (this.sinceLook > 1) {
      this.sinceLook = 0;
      this.working = workingIndustries(world);
    }
    this.addGates(world, map, view, dt, out);
    this.addLeaves(world, map, view, out);
    this.addSignals(world, map, view, dt, out);
    this.addShovels(world, map, view, out);
    if (this.on) this.addIndustries(world, map, view, out);
    if (!this.on) {
      this.payments(world, map, view, zoom, dt);
      return out;
    }
    if (zoom >= CLOSE) {
      this.addTowns(world, map, view, dt, obstacles, out);
      this.addWaiting(world, map, view, out);
    }
    this.payments(world, map, view, zoom, dt);
    return out;
  }

  /** Draws the smoke; `funnels` are the chimneys of the steam engines on screen. */
  drawSmoke(map: MapRenderer, view: ViewRect, zoom: number, dt: number, funnels: ReadonlyArray<{ x: number; y: number }>): void {
    this.quads.clear();
    if (this.on) {
      this.sincePuff += dt;
      if (this.sincePuff > 0.14) {
        this.sincePuff = 0;
        if (zoom >= 0.5) for (const f of funnels) this.puffs.push({ ...f, age: 0 });
      }
      for (const p of this.puffs) p.age += dt;
      this.puffs = this.puffs.filter((p) => p.age < PUFF_LIFE);
      for (const p of this.puffs) this.puff(p.x, p.y, p.age / PUFF_LIFE, 0.7);
      for (const c of map.chimneys()) {
        if (c.industry >= 0 && !this.working.has(c.industry)) continue;
        if (c.size < 0.7 ? zoom < CLOSE : zoom < 0.4) continue;
        if (c.x < view.x - 30 || c.x > view.x + view.width || c.y < view.y || c.y > view.y + view.height + 40) continue;
        const n = c.size < 0.7 ? 3 : 6;
        for (let k = 0; k < n; k++) this.puff(c.x, c.y, (this.time / 3.4 + k / n + (c.x % 7) / 7 + 1) % 1, c.size);
      }
    }
    this.smoke.set(this.quads);
  }

  private puff(x: number, y: number, age: number, size: number): void {
    const f = frame(`puff.${Math.min(PUFFS - 1, Math.floor(age * PUFFS))}`)!;
    this.quads.add(f, x + (age * 9 + age * age * 6) * size, y - age * 17 * size, undefined, 0.45 + size * 0.55);
  }

  private onScreen(view: ViewRect, x: number, y: number, margin = 24): boolean {
    return x > view.x - margin && x < view.x + view.width + margin && y > view.y - margin && y < view.y + view.height + margin;
  }

  /** Gates close while a train is near; without animations they jump. */
  private addGates(world: World, map: MapRenderer, view: ViewRect, dt: number, out: Sprite[]): void {
    const { width } = world.map;
    const heights = world.level;
    for (const tile of map.crossings()) {
      const { u, v } = map.view.toView(tile % width, Math.floor(tile / width));
      const h = heights[tile]!;
      const { px, py } = tileTop(u, v, h);
      if (!this.onScreen(view, px, py, 40)) continue;
      const want = crossingClosed(world, tile) ? 0 : 1;
      const now = this.gates.get(tile) ?? want;
      const open = this.on && dt > 0 ? now + Math.max(-dt * 2, Math.min(dt * 2, want - now)) : this.on ? now : want;
      this.gates.set(tile, open);
      const turn = map.view.maskToView(world.rails[tile]!) & 10 ? 0 : 1;
      const k = Math.round(open * (GATE_FRAMES - 1));
      // The first gate's post is in the back corner, the other one's in front.
      for (const side of [0, 1] as const) {
        const [a, b] = side === 0 ? [0.2, 0.2] : [0.8, 0.8];
        // Turned a quarter, the two posts stay in the same corners but lie across the other way.
        const [gu, gv] = turn === 0 ? [a, b] : [a, 1 - b];
        out.push({ picture: `gate.${turn}.${side}.${k}`, x: px, y: py, u: u + gu, v: v + gv, h });
      }
    }
  }

  /** The two halves of the bridges that are open for ships. */
  private addLeaves(world: World, map: MapRenderer, view: ViewRect, out: Sprite[]): void {
    const { width } = world.map;
    for (const b of world.drawbridges.values()) {
      if (b.lift <= 0) continue;
      for (const tile of b.tiles) {
        const { u, v } = map.view.toView(tile % width, Math.floor(tile / width));
        const h = world.level[tile]!;
        const { px, py } = tileTop(u, v, h);
        if (!this.onScreen(view, px, py, 50)) continue;
        const rail = world.rails[tile] !== 0;
        const turn = map.view.maskToView((rail ? world.rails : world.roads)[tile]!) & 10 ? 0 : 1;
        for (const side of [0, 1] as const) {
          const along = side === 0 ? 0.04 : 0.96;
          const [lu, lv] = turn === 0 ? [along, 0.5] : [0.5, 1 - along];
          out.push({ picture: `leaf.${rail ? 'rail' : 'road'}.${turn}.${side}.${Math.round(b.lift * (LEAF_FRAMES - 1))}`, x: px, y: py, u: u + lu, v: v + lv, h });
        }
      }
    }
  }

  /** The signals; the arms of those at passing tracks move like the gates. */
  private addSignals(world: World, map: MapRenderer, view: ViewRect, dt: number, out: Sprite[]): void {
    for (const s of map.signals()) {
      const { u, v } = map.view.pointToView(s.x, s.y);
      const x = (u - v) * (TILE_W / 2);
      const y = (u + v) * (TILE_H / 2) - s.h * HEIGHT_STEP;
      if (!this.onScreen(view, x, y)) continue;
      const want = isGreen(world, s) ? 1 : 0;
      if (s.placed !== undefined) {
        out.push({ picture: `light.${want}`, x, y, u, v, h: s.h });
        continue;
      }
      const now = this.arms.get(s) ?? want;
      const arm = this.on && dt > 0 ? now + Math.max(-dt * 3, Math.min(dt * 3, want - now)) : this.on ? now : want;
      this.arms.set(s, arm);
      const { du, dv } = map.view.stepToView(s.dx, s.dy);
      const turn = du === 1 ? 0 : dv === 1 ? 1 : du === -1 ? 2 : 3;
      out.push({ picture: `signal.${turn}.${Math.round(arm * (GATE_FRAMES - 1))}`, x, y, u, v, h: s.h });
    }
  }

  /** The steam shovels in the pits; they dig while the mine is on a route in use. */
  private addShovels(world: World, map: MapRenderer, view: ViewRect, out: Sprite[]): void {
    const seen = new Set<number>();
    for (const pit of pitsOf(world).values()) {
      if (seen.has(pit.industry)) continue;
      seen.add(pit.industry);
      const c = map.view.pointToView(pit.x + 1, pit.y + 1);
      const h = world.map.heights[pit.y * world.map.width + pit.x]!;
      // It stands just off the middle, turned like the picture of the pit.
      let [p, q] = [-1 / 32, 2 / 32];
      for (let k = 0; k < map.view.rotation; k++) [p, q] = [-q, p];
      const [u, v] = [c.u + p, c.v + q];
      const x = (u - v) * (TILE_W / 2);
      const y = (u + v) * (TILE_H / 2) - h * HEIGHT_STEP + PIT_FLOOR;
      if (!this.onScreen(view, x, y)) continue;
      let swing = 0;
      if (this.on && this.working.has(pit.industry)) {
        // Dig, swing round, tip the coal, swing back.
        const t = (this.time / 5 + (tileHash(pit.x, pit.y) % 100) / 100) % 1;
        swing = Math.max(0, Math.min(1, t < 0.55 ? (t - 0.2) / 0.25 : (0.95 - t) / 0.25));
      }
      const ore = world.map.industries[pit.industry]!.type === 'iron_mine' ? 'ore_' : '';
      out.push({ picture: `${ore}shovel.${map.view.rotation}.${Math.round(swing * (SHOVEL_FRAMES - 1))}`, x, y, u, v, h });
    }
  }

  /** Nodding pumps on the oil fields, the flames of the refineries and glowing steel at the mills, while they are on a route in use. */
  private addIndustries(world: World, map: MapRenderer, view: ViewRect, out: Sprite[]): void {
    const { width, heights } = world.map;
    for (const ind of world.map.industries) {
      if ((ind.type !== 'oil_field' && ind.type !== 'refinery' && ind.type !== 'steel_mill') || !this.working.has(ind.id)) continue;
      const c = map.view.pointToView(ind.x + 1, ind.y + 1);
      const first = ind.y * width + ind.x;
      const h = Math.max(heights[first]!, heights[first + 1]!, heights[first + width]!, heights[first + width + 1]!);
      const x = (c.u - c.v) * (TILE_W / 2);
      const y = (c.u + c.v - 2) * (TILE_H / 2) - h * HEIGHT_STEP;
      if (!this.onScreen(view, x, y, 70)) continue;
      // Just inside the back corner, so that everything around it is drawn in the right order.
      const [u, v] = [c.u - 0.9, c.v - 0.9];
      const start = (tileHash(ind.x, ind.y) % 100) / 100;
      if (ind.type === 'oil_field') {
        const k = Math.floor((this.time / 2.6 + start) * PUMP_FRAMES) % PUMP_FRAMES;
        // The picture at rest is part of the map.
        if (k > 0) out.push({ picture: `oil_field.${map.view.rotation}.${k}`, x, y, u, v, h });
        continue;
      }
      if (ind.type === 'steel_mill') {
        const k = 1 + (Math.floor(this.time / 0.7 + start * 3) % (GLOW_FRAMES - 1));
        out.push({ picture: `steel_mill.${map.view.rotation}.${k}`, x, y, u, v, h });
        continue;
      }
      let [p, q] = [FLARE[0] - 32, FLARE[1] - 32];
      for (let k = 0; k < map.view.rotation; k++) [p, q] = [-q, p];
      out.push({ picture: `flame.${Math.floor((this.time + start) * 7) % FLAMES}`, x: x + (p - q) / 2, y: y + (p + q + 64) / 4 - FLARE[2] / 2, u, v, h });
    }
  }

  private addTowns(world: World, map: MapRenderer, view: ViewRect, dt: number, obstacles: readonly Obstacle[], out: Sprite[]): void {
    const { map: land } = world;
    for (const town of land.towns) {
      const c = map.view.pointToView(town.x + 0.5, town.y + 0.5);
      const x = (c.u - c.v) * (TILE_W / 2);
      const y = (c.u + c.v) * (TILE_H / 2);
      if (!this.onScreen(view, x, y, 260)) continue;
      let life = this.towns.get(town.id);
      if (!life) this.towns.set(town.id, (life = new TownLife(world, town.id)));
      const near = obstacles.filter((o) => Math.abs(o.x - town.x) < 20 && Math.abs(o.y - town.y) < 20);
      life.update(dt, near);
      for (const w of life.walkers) {
        const p = w.place;
        const at = map.view.pointToView(p.x - p.dy * w.side, p.y + p.dx * w.side);
        const sx = (at.u - at.v) * (TILE_W / 2);
        const sy = (at.u + at.v) * (TILE_H / 2) - p.h * HEIGHT_STEP;
        if (!this.onScreen(view, sx, sy)) continue;
        const { du, dv } = map.view.stepToView(p.dx, p.dy);
        // People bob a little as they walk.
        const step = w.car ? 0 : Math.abs(Math.sin(w.progress * 40)) * 0.6;
        out.push({ picture: w.car ? `${w.picture}.${headingOf(du, dv)}${w.tilt}` : w.picture, x: sx, y: sy - step, u: at.u, v: at.v, h: p.h });
      }
    }
  }

  /** People and goods waiting at the stops: the more, the longer the row. */
  private addWaiting(world: World, map: MapRenderer, view: ViewRect, out: Sprite[]): void {
    const { width } = world.map;
    const heights = world.level;
    for (const stop of world.stops.values()) {
      let slot = 0;
      for (const [cargo, amount] of Object.entries(stop.waiting)) {
        // Goods stand at the loading bays and people at the bus stops, and both on platforms.
        const tiles = stop.tiles.filter((_, k) => isWide(stop.kinds[k]!) || stop.kinds[k] === cargoInfo(cargo as CargoId).stop);
        if (tiles.length === 0) continue;
        const n = Math.min(tiles.length * 2 + 2, Math.ceil((amount ?? 0) / 12));
        for (let k = 0; k < n && slot < tiles.length * 5; k++, slot++) {
          const tile = tiles[slot % tiles.length]!;
          const { u, v } = map.view.toView(tile % width, Math.floor(tile / width));
          const h0 = heights[tile]!;
          if (stop.sheds?.includes(tile)) {
            // In the yard between the gates, or behind the building if that is what shows.
            const facing = warehouseFacing(world, map.view, tile);
            const n0 = Math.floor(slot / tiles.length);
            const gates = facing === 0 || facing === 3;
            const [du, dv] = gates ? onTile(facing, [16, 5.6, 31, 1.2, 15.4][n0]!, [28.6, 30.6, 31, 31.2, 31][n0]!) : onTile(facing, 4 + n0 * 6, 1.4);
            const x = (u + du - v - dv) * (TILE_W / 2);
            const y = (u + du + v + dv) * (TILE_H / 2) - h0 * HEIGHT_STEP;
            if (!this.onScreen(view, x, y) || !(ITEMS as readonly string[]).includes(cargo)) continue;
            const onU = facing === 1 || facing === 3;
            out.push({ picture: `item.${cargo}`, x, y, u: onU ? u + 1.05 : u + du, v: onU ? v + dv : v + 1.05, h: h0 });
            continue;
          }
          const quay = kindAt(stop, tile) === 'dock' ? map.view.maskToView(world.quays.get(tile) ?? 4) : 0;
          if (quay && stop.rig !== undefined) continue;
          const alongU = (map.view.maskToView((kindAt(stop, tile) === 'rail' ? world.rails : world.roads)[tile]!) & 10) !== 0;
          const along = 0.12 + ((Math.floor(slot / tiles.length) * 0.19 + (tileHash(tile, slot) % 10) / 100) % 0.8);
          const edge = 0.19;
          const [pu, pv] = quay ? onQuay(u, v, quay, along) : alongU ? [u + along, v + edge] : [u + edge, v + 1 - along];
          const h = heights[tile]!;
          const x = (pu - pv) * (TILE_W / 2);
          const y = (pu + pv) * (TILE_H / 2) - h * HEIGHT_STEP - (quay ? QUAY_TOP : kindAt(stop, tile) === 'bus' ? 0.7 : 1.7);
          if (!this.onScreen(view, x, y)) continue;
          const picture = cargo === 'passengers' ? `person.${tileHash(slot, tile) % PEOPLE}` : (ITEMS as readonly string[]).includes(cargo) ? `item.${cargo}` : '';
          // Just in front of the platform's own roof and house.
          if (picture) out.push({ picture, x, y, u: quay || alongU ? pu : u + 0.26, v: quay ? pv : alongU ? v + 0.26 : pv, h });
        }
      }
    }
  }

  private payments(world: World, map: MapRenderer, view: ViewRect, zoom: number, dt: number): void {
    const { width } = world.map;
    const heights = world.level;
    while (world.deliveries.length > 0 && world.tick - world.deliveries[0]!.tick >= PAY_TICKS) {
      const d = world.deliveries.shift()!;
      const { u, v } = map.view.toView(d.tile % width, Math.floor(d.tile / width));
      const { px, py } = tileTop(u, v, heights[d.tile]!);
      if (zoom < 0.35 || !this.onScreen(view, px, py, 0)) continue;
      this.onPaid?.(d.tile);
      if (!this.on) continue;
      // One amount instead of two on top of each other.
      const near = this.amounts.find((a) => a.tile === d.tile && a.age < AMOUNT_JOIN);
      if (near) {
        near.sum += d.amount;
        near.text.text = `+$${near.sum.toLocaleString('en-US')}`;
        continue;
      }
      const text = this.spare.pop() ?? newText();
      text.text = `+$${d.amount.toLocaleString('en-US')}`;
      text.visible = true;
      this.layer.addChild(text);
      if (this.amounts.length >= MAX_AMOUNTS) this.retire(this.amounts.shift()!);
      this.amounts.push({ text, tile: d.tile, sum: d.amount, x: px, y: py - 10, age: 0 });
    }
    for (const a of this.amounts) {
      a.age += dt;
      a.text.scale.set(1 / zoom);
      a.text.position.set(a.x, a.y - (a.age * 26) / zoom);
      a.text.alpha = Math.min(1, (AMOUNT_LIFE - a.age) * 2);
    }
    while (this.amounts.length > 0 && this.amounts[0]!.age >= AMOUNT_LIFE) this.retire(this.amounts.shift()!);
  }

  private retire(a: Amount): void {
    a.text.visible = false;
    a.text.removeFromParent();
    this.spare.push(a.text);
  }
}

/** How high the top of a quay is above the level of its tile, in map pixels: water lies half a step lower. */
const QUAY_TOP = 3.5 - HEIGHT_STEP / 2;
/** A place along the edge of a quay that faces the view direction `side`. */
function onQuay(u: number, v: number, side: number, along: number): [number, number] {
  const near = 0.66;
  if (side === 4) return [u + along, v + near];
  if (side === 2) return [u + near, v + along];
  if (side === 1) return [u + along, v + 1 - near];
  return [u + 1 - near, v + along];
}

/** Which of the eight pictures shows something moving this way in the view. */
export function headingOf(du: number, dv: number): number {
  return (Math.round((Math.atan2(dv, du) / (Math.PI * 2)) * 8) + 8) % 8;
}

function newText(): Text {
  const text = new Text({
    text: '',
    style: {
      fontFamily: 'Empire, system-ui, sans-serif',
      fontSize: 20,
      fill: 0x9dff8a,
      stroke: { color: 0x12301a, width: 3, join: 'round' },
    },
  });
  text.anchor.set(0.5, 1);
  return text;
}
