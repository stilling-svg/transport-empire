/** Draws road vehicles at their interpolated positions every frame. */
import { Container, Graphics } from 'pixi.js';
import { dirBetween, dirInfo } from '../sim/constants.ts';
import { cargoInfo } from '../sim/cargo.ts';
import type { Vehicle } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { HEIGHT_STEP, TILE_H, TILE_W, drawBlock } from './iso.ts';
import type { ViewRect } from './mapRenderer.ts';
import type { MapView } from './view.ts';
import { BUS_BODY, BUS_ROOF, LOCO_COLOR, VAN_BODY, shadeFor } from './palette.ts';
import { inDepot } from '../sim/trains.ts';

/** How far to the right of the centre line buses drive, in tiles. */
const LANE_OFFSET = 0.17;

export class VehicleRenderer {
  readonly layer = new Container();
  private sprites = new Map<number, Graphics>();
  private warnings = new Map<number, Graphics>();
  /** Last drawn world positions, for tapping vehicles. */
  private positions = new Map<number, { x: number; y: number }>();

  /** Positions all vehicles. Returns true if any vehicle is on screen. */
  update(world: World, mapView: MapView, view: ViewRect): boolean {
    const alive = new Set<number>();
    let anyVisible = false;
    // Vehicles loading at the same stop are drawn side by side.
    const slot = new Map<number, number>();
    const loaders = new Map<number, number>();
    for (const v of world.vehicles) {
      if (v.loadingAt < 0) continue;
      const n = loaders.get(v.loadingAt) ?? 0;
      slot.set(v.id, n);
      loaders.set(v.loadingAt, n + 1);
    }
    for (const bus of world.vehicles) {
      alive.add(bus.id);
      let g = this.sprites.get(bus.id);
      if (!g) {
        g = new Graphics();
        if (bus.model !== 'train') drawVehicle(g, bus);
        this.layer.addChild(g);
        this.sprites.set(bus.id, g);
      }
      const p = bus.model === 'train' ? drawTrain(g, world, mapView, bus) : busPosition(world, mapView, bus);
      const s = slot.get(bus.id) ?? 0;
      if (s > 0) {
        p.x += 7 * s;
        p.y -= 3.5 * s;
      }
      g.position.set(p.x, p.y);
      g.zIndex = p.depth;
      this.positions.set(bus.id, { x: p.x, y: p.y - 4 });
      // A red warning sign above broken-down vehicles.
      let warn = this.warnings.get(bus.id);
      if (bus.brokenTicks > 0) {
        if (!warn) {
          warn = new Graphics();
          warn.poly([0, -22, 6, -12, -6, -12]).fill(0xff3b30);
          warn.rect(-0.75, -19.5, 1.5, 4).fill(0xffffff);
          warn.rect(-0.75, -14.5, 1.5, 1.5).fill(0xffffff);
          this.layer.addChild(warn);
          this.warnings.set(bus.id, warn);
        }
        warn.position.set(p.x, p.y);
        warn.zIndex = p.depth + 0.01;
        warn.visible = true;
      } else if (warn) warn.visible = false;
      const visible =
        bus.state !== 'idle' &&
        bus.state !== 'servicing' &&
        !(bus.model === 'train' && inDepot(world, bus)) &&
        p.x >= view.x - 20 &&
        p.x <= view.x + view.width + 20 &&
        p.y >= view.y - 20 &&
        p.y <= view.y + view.height + 20;
      g.visible = visible;
      if (visible) anyVisible = true;
    }
    for (const [id, g] of this.sprites) {
      if (!alive.has(id)) {
        g.destroy();
        this.sprites.delete(id);
        this.warnings.get(id)?.destroy();
        this.warnings.delete(id);
        this.positions.delete(id);
      }
    }
    this.layer.sortableChildren = true;
    return anyVisible;
  }

  clear(): void {
    for (const g of this.sprites.values()) g.destroy();
    for (const g of this.warnings.values()) g.destroy();
    this.sprites.clear();
    this.warnings.clear();
    this.positions.clear();
  }

  /** The visible vehicle closest to a world point within `radius`, or -1. */
  hitTest(world: World, wx: number, wy: number, radius: number): number {
    let best = -1;
    let bestD = radius;
    for (const v of world.vehicles) {
      if (v.state === 'idle' || v.state === 'servicing') continue;
      if (v.model === 'train' && inDepot(world, v)) continue;
      const p = this.positions.get(v.id);
      if (!p) continue;
      const d = Math.hypot(p.x - wx, p.y - wy);
      if (d < bestD) {
        bestD = d;
        best = v.id;
      }
    }
    return best;
  }
}

/** Screen position of a bus: between two tile centres, shifted into the right-hand lane. */
function drawVehicle(g: Graphics, v: Vehicle): void {
  if (v.model === 'bus') drawBlock(g, 0, 0, 6, 3, 6, BUS_BODY, BUS_ROOF);
  else if (v.model === 'coach') drawBlock(g, 0, 0, 7.5, 3.5, 7, BUS_BODY, 0xffffff);
  else if (v.model === 'van') drawBlock(g, 0, 0, 5, 2.5, 5, VAN_BODY, shadeFor(VAN_BODY, 1.3));
  else {
    // Truck: grey cab plus a load box in the colour of its cargo.
    const cargo = Number(cargoInfo(v.cargo).color);
    drawBlock(g, -2, 1, 6, 3, 5, cargo, shadeFor(cargo, 1.3));
    drawBlock(g, 4, -2, 3, 1.5, 6, 0x7d8a96, 0xb7c3cc);
  }
}

export function busPosition(
  world: World,
  mapView: MapView,
  bus: Vehicle,
): { x: number; y: number; depth: number } {
  const { width } = world.map;
  const a = bus.path[bus.pathIndex] ?? bus.tile;
  const b = bus.state === 'driving' ? (bus.path[bus.pathIndex + 1] ?? a) : a;
  // When standing still, face the way the bus came from.
  const from = a !== b ? a : (bus.path[bus.pathIndex - 1] ?? a);
  const to = a !== b ? b : a;
  const ax = a % width;
  const ay = (a - ax) / width;
  const bx = b % width;
  const by = (b - bx) / width;
  const t = bus.state === 'driving' ? bus.progress : 0;
  let tx = ax + (bx - ax) * t + 0.5;
  let ty = ay + (by - ay) * t + 0.5;
  const h = world.map.heights[a]! + (world.map.heights[b]! - world.map.heights[a]!) * t;

  const d = from !== to ? dirBetween(width, from, to) : 0;
  if (d !== 0) {
    const info = dirInfo(d);
    // Right-hand side of the travel direction (y grows southwards).
    tx += -info.dy * LANE_OFFSET;
    ty += info.dx * LANE_OFFSET;
  }
  const { u, v } = mapView.pointToView(tx, ty);
  return {
    x: (u - v) * (TILE_W / 2),
    y: (u + v) * (TILE_H / 2) - h * HEIGHT_STEP,
    depth: u + v,
  };
}

/** Distance between two cars of a train, in tiles (two cars per tile). */
const CAR_SPACING = 0.5;

/**
 * Redraws a train as a locomotive plus wagons spaced along its head and trail
 * tiles. The graphics sit at the origin; returns the head's screen position.
 */
function drawTrain(g: Graphics, world: World, mapView: MapView, v: Vehicle): { x: number; y: number; depth: number } {
  const { width } = world.map;
  const a = v.path[v.pathIndex] ?? v.tile;
  const b = v.state === 'driving' ? (v.path[v.pathIndex + 1] ?? a) : a;
  const t = v.state === 'driving' ? v.progress : 0;
  // Chain of tile centres from the front of the train backwards.
  const chain: number[] = [b, a, ...v.trail];
  const toScreen = (tx: number, ty: number, h: number) => {
    const { u, v: vv } = mapView.pointToView(tx + 0.5, ty + 0.5);
    return { x: (u - vv) * (TILE_W / 2), y: (u + vv) * (TILE_H / 2) - h * HEIGHT_STEP, depth: u + vv };
  };
  const tileXYH = (i: number) => {
    const x = i % width;
    return { x, y: (i - x) / width, h: world.map.heights[i]! };
  };
  /** Point `dist` tiles behind the head along the chain. */
  const along = (dist: number) => {
    // First segment (b→a) has the head at fraction t from a towards b.
    let seg = 0;
    let remaining = dist + (1 - t);
    while (seg < chain.length - 2 && remaining > 1) {
      remaining -= 1;
      seg++;
    }
    const p = tileXYH(chain[seg]!);
    const q = tileXYH(chain[seg + 1] ?? chain[seg]!);
    const f = Math.min(1, remaining);
    return toScreen(p.x + (q.x - p.x) * f, p.y + (q.y - p.y) * f, p.h + (q.h - p.h) * f);
  };
  const cargo = Number(cargoInfo(v.cargo).color);
  const head = along(0);
  g.clear();
  // Draw from the back so nearer cars overlap correctly enough.
  const cars: Array<{ x: number; y: number; depth: number; loco: boolean }> = [];
  for (let k = 0; k <= v.wagons; k++) {
    const p = along(k * CAR_SPACING);
    cars.push({ ...p, loco: k === 0 });
  }
  cars.sort((c1, c2) => c1.depth - c2.depth);
  for (const c of cars) {
    const x = c.x - head.x;
    const y = c.y - head.y;
    if (c.loco) {
      drawBlock(g, x, y, 5, 2.5, 7, LOCO_COLOR, shadeFor(LOCO_COLOR, 1.4));
      drawBlock(g, x, y - 7, 1, 0.5, 3, 0x222222, 0x444444);
    } else {
      drawBlock(g, x, y, 4.5, 2.2, 5, cargo, shadeFor(cargo, 1.3));
    }
  }
  return head;
}
