/** Draws road vehicles and trains at their interpolated positions every frame. */
import { Container, Graphics } from 'pixi.js';
import { HEADINGS } from '../art/kinds.ts';
import type { Vehicle } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { frame } from './atlas.ts';
import { HEIGHT_STEP, TILE_H, TILE_W } from './iso.ts';
import type { MapRenderer, ViewRect } from './mapRenderer.ts';
import { LiveMesh, QuadList } from './quads.ts';
import { chainOf, pointOnChain } from './vehiclePath.ts';

/** How far to the right of the centre line road vehicles drive, in tiles. */
const LANE_OFFSET = 0.11;
/** Distance between two cars of a train, in tiles (two cars per tile). */
const CAR_SPACING = 0.5;

interface Car {
  picture: string;
  u: number;
  v: number;
  h: number;
  x: number;
  y: number;
}

/** Picture of car `k` of a vehicle (0 = the vehicle or locomotive itself). */
function carPicture(v: Vehicle, k: number): string {
  if (v.model === 'truck') return `truck.${v.load > 0 ? v.cargo : 'none'}`;
  if (v.model !== 'train') return v.model;
  if (k === 0) return v.loco;
  if (v.cargo === 'coal' || v.cargo === 'grain' || v.cargo === 'wood') return `open.${v.load > 0 ? v.cargo : 'none'}`;
  return `wagon.${v.cargo}`;
}

export class VehicleRenderer {
  readonly layer = new Container();
  private readonly live = new LiveMesh();
  private readonly quads = new QuadList();
  private readonly signs = new Graphics();
  /** Last drawn world positions, for tapping vehicles. */
  private positions = new Map<number, { x: number; y: number }>();

  constructor() {
    this.layer.addChild(this.live.mesh, this.signs);
  }

  /** Draws all vehicles. Returns true if any vehicle is on screen. */
  update(world: World, map: MapRenderer, view: ViewRect): boolean {
    const mapView = map.view;
    const { width, heights } = world.map;
    const cars: Car[] = [];
    this.positions.clear();
    this.signs.clear();
    // Vehicles loading at the same stop are drawn side by side.
    const loaders = new Map<number, number>();
    for (const vehicle of world.vehicles) {
      let slot = 0;
      if (vehicle.loadingAt >= 0) {
        slot = loaders.get(vehicle.loadingAt) ?? 0;
        loaders.set(vehicle.loadingAt, slot + 1);
      }
      if (vehicle.state === 'idle' || vehicle.state === 'servicing') continue;
      const train = vehicle.model === 'train';
      const { chain, nose } = chainOf(vehicle);
      const lane = train ? 0 : LANE_OFFSET;
      for (let k = 0; k <= (train ? vehicle.wagons : 0); k++) {
        const p = pointOnChain(chain, nose + k * CAR_SPACING, width, heights);
        // Inside the depot building.
        if (world.depotAt[Math.floor(p.y) * width + Math.floor(p.x)]! >= 0) continue;
        const { u, v } = mapView.pointToView(p.x - p.dy * lane, p.y + p.dx * lane);
        const { du, dv } = mapView.stepToView(p.dx, p.dy);
        const heading = (Math.round((Math.atan2(dv, du) / (Math.PI * 2)) * HEADINGS) + HEADINGS) % HEADINGS;
        const x = (u - v) * (TILE_W / 2) + 7 * slot;
        const y = (u + v) * (TILE_H / 2) - p.h * HEIGHT_STEP - 3.5 * slot;
        if (k === 0) this.positions.set(vehicle.id, { x, y: y - 4 });
        if (x < view.x - 20 || x > view.x + view.width + 20 || y < view.y - 20 || y > view.y + view.height + 20) continue;
        if (k === 0 && vehicle.brokenTicks > 0) this.drawWarning(x, y);
        cars.push({ picture: `${carPicture(vehicle, k)}.${heading}`, u, v, h: p.h, x, y });
      }
    }
    cars.sort((a, b) => a.u + a.v - b.u - b.v);
    this.quads.clear();
    for (const c of cars) {
      const f = frame(c.picture)!;
      this.quads.add(f, c.x, c.y);
      const clip = { x0: c.x + f.x, y0: c.y + f.y, x1: c.x + f.x + f.w, y1: c.y + f.y + f.h };
      map.coverVehicle(this.quads, world, c.u, c.v, c.h, clip);
    }
    this.live.set(this.quads);
    return cars.length > 0;
  }

  clear(): void {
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
