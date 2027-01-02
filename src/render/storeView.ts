/**
 * Life at the warehouses: trucks drive in through a gate, the light goes on and
 * a forklift and a worker carry the goods. Only looks; it reads the simulation.
 */
import { GATE_FRAMES, ITEMS, PEOPLE } from '../art/kinds.ts';
import type { CargoId } from '../sim/cargo.ts';
import type { Vehicle } from '../sim/types.ts';
import { isWarehouse } from '../sim/warehouses.ts';
import type { World } from '../sim/world.ts';
import { HEIGHT_STEP, TILE_H, TILE_W, tileTop } from './iso.ts';
import type { Sprite } from './life.ts';
import type { ViewRect } from './mapRenderer.ts';
import { hallEnds, warehouseFacing } from './tilePictures.ts';
import type { MapView } from './view.ts';

/** Which gate a truck uses: 1 = the one on its right as it drives in, -1 = the other. */
export type Bay = 1 | -1;
/** How far the middle of a gate is from that of the tile. */
export const BAY_OFFSET = 0.168;
/** Where the wall with the gates is, in tiles from the back. */
const WALL = 25 / 32;
/** How long a shutter takes to open, and a round trip with a load, in ticks. */
const SHUTTER_TICKS = 6;
const TRIP_TICKS = 34;
/** In front of the building, but not of what stands before it. */
const BEFORE = 1.001;

/** The warehouse a truck is driving into, standing in or driving out of. */
export function warehouseOf(world: World, v: Vehicle): { tile: number; phase: 'in' | 'inside' | 'out' } | null {
  if (v.state === 'driving') {
    if (v.goingToDepot === false && v.pathIndex === v.path.length - 2 && isWarehouse(world, v.path[v.pathIndex + 1]!)) return { tile: v.path[v.pathIndex + 1]!, phase: 'in' };
    return isWarehouse(world, v.tile) ? { tile: v.tile, phase: 'out' } : null;
  }
  return isWarehouse(world, v.tile) ? { tile: v.tile, phase: 'inside' } : null;
}

/** A truck at a warehouse, as gathered while the vehicles are drawn. */
export interface Docked {
  bay: Bay;
  inside: boolean;
  /** Goods on the move just now. */
  busy?: { id: number; cargo: CargoId; out: boolean };
}

/** A place on a warehouse tile in the view: `a` along the front and `b` from the back wall to the yard, in 32nds. */
export function onTile(facing: number, a: number, b: number): [u: number, v: number] {
  const [p, q] = [a / 32, b / 32];
  return facing === 0 ? [p, q] : facing === 1 ? [1 - q, p] : facing === 2 ? [1 - p, 1 - q] : [q, 1 - p];
}

/**
 * Cuts a truck in a gateway in two, as the wall is in front of the one half and
 * behind the other: the part outside is sorted before the building.
 */
export function inGateway(facing: number, u: number, v: number, sprite: Sprite): Sprite[] {
  const [cu, cv] = [sprite.u - u, sprite.v - v];
  if ((facing !== 0 && facing !== 3) || cu < 0 || cv < 0 || cu >= 1 || cv >= 1) return [sprite];
  const depth = facing === 0 ? cv : cu;
  if (depth < WALL - 0.27) return [sprite];
  if (facing === 0) {
    const x = (cu + u - v - WALL) * (TILE_W / 2);
    return [{ ...sprite, clip: { ...OPEN, x0: x } }, { ...sprite, v: v + BEFORE, clip: { ...OPEN, x1: x } }];
  }
  const x = (u + WALL - cv - v) * (TILE_W / 2);
  return [{ ...sprite, clip: { ...OPEN, x1: x } }, { ...sprite, u: u + BEFORE, clip: { ...OPEN, x0: x } }];
}
const OPEN = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };

export class StoreView {
  /** How far each shutter is up (0 to 1), and when that was. */
  private readonly shutters = new Map<number, { open: number; tick: number }>();

  clear(): void {
    this.shutters.clear();
  }

  /** The pictures at all warehouses on screen; `docked` has the trucks at each tile. */
  add(out: Sprite[], world: World, mapView: MapView, view: ViewRect, docked: ReadonlyMap<number, readonly Docked[]>, animate: boolean): void {
    const { width } = world.map;
    const { tick } = world;
    for (const stop of world.stops.values()) {
      for (const tile of stop.sheds ?? []) {
        const { u, v } = mapView.toView(tile % width, Math.floor(tile / width));
        const h = world.level[tile]!;
        const { px, py } = tileTop(u, v, h);
        if (px < view.x - 60 || px > view.x + view.width + 60 || py < view.y - 60 || py > view.y + view.height + 60) continue;
        const facing = warehouseFacing(world, mapView, tile);
        const trucks = docked.get(tile) ?? [];
        const lit = trucks.some((t) => t.inside);
        if (facing === 1 || facing === 2) {
          // From behind only the light in the windows shows.
          if (lit) out.push({ picture: `store_glow.${hallEnds(world, tile)}.${facing}`, x: px, y: py, u: u + (facing === 1 ? BEFORE : 0.5), v: v + (facing === 1 ? 0.5 : BEFORE), h });
          continue;
        }
        if (lit) out.push({ picture: `store_lit.${facing}`, x: px, y: py, u: u + 0.02, v: v + 0.02, h });
        for (const side of [0, 1] as const) {
          const k = Math.round(this.shutter(tile * 2 + side, trucks.some((t) => t.bay === (side ? 1 : -1)) ? 1 : 0, tick, animate) * (GATE_FRAMES - 1));
          const [du, dv] = onTile(facing, side ? 21 : 11, 27);
          out.push({ picture: `shutter.${facing}.${side}.${k}`, x: px, y: py, u: u + du, v: v + dv, h });
        }
        if (animate) for (const t of trucks) if (t.busy) work(out, facing, u, v, h, t.bay, t.busy, tick);
      }
    }
  }

  private shutter(key: number, want: number, tick: number, animate: boolean): number {
    const s = this.shutters.get(key);
    if (!s || !animate) {
      this.shutters.set(key, { open: want, tick });
      return want;
    }
    const most = Math.max(0, tick - s.tick) / SHUTTER_TICKS;
    s.open += Math.max(-most, Math.min(most, want - s.open));
    s.tick = tick;
    return s.open;
  }
}

/** A forklift going to the stack on the far side of the yard and back, and a worker at the near one. */
function work(out: Sprite[], facing: number, u: number, v: number, h: number, bay: Bay, busy: NonNullable<Docked['busy']>, tick: number): void {
  const put = (picture: string, a: number, b: number, lift: number, nudge = 0): void => {
    const [du, dv] = onTile(facing, a, b);
    // Sorted in front of the building, and among each other by where they are.
    const deep = (b + nudge) / 320;
    out.push({
      picture,
      x: (u + du - v - dv) * (TILE_W / 2),
      y: (u + du + v + dv) * (TILE_H / 2) - h * HEIGHT_STEP - lift,
      u: u + (facing === 0 ? du : BEFORE + deep),
      v: v + (facing === 0 ? BEFORE + deep : dv),
      h,
    });
  };
  const item = (ITEMS as readonly string[]).includes(busy.cargo) ? `item.${busy.cargo}` : '';
  /** There and back: how far from the truck, and whether with a load. */
  const trip = (ticks: number, shift: number): { far: number; full: boolean } => {
    const t = (tick / ticks + shift) % 1;
    const far = Math.min(1, Math.max(0, t < 0.5 ? t * 2.4 - 0.1 : (1 - t) * 2.4 - 0.1));
    return { far, full: t < 0.5 === busy.out };
  };
  const gate = 16 + bay * 5;
  const fork = trip(TRIP_TICKS, busy.id * 0.37);
  const row = bay === 1 ? 29.6 : 27.6;
  const a = gate - bay * fork.far * 11;
  // It backs out again, so its forks always point at the stack.
  const heading = facing === 0 ? (bay === 1 ? 2 : 0) : bay === 1 ? 1 : 3;
  put(`forklift.${heading}`, a, row, 0);
  if (fork.full && item) put(item, a - bay * 3.6, row, 1.4, 0.1);
  const man = trip(TRIP_TICKS * 0.8, busy.id * 0.61 + 0.3);
  const [ma, mb] = [gate + bay * (1 + man.far * 5), 25.8 + man.far * 2.4];
  put(`person.${busy.id % PEOPLE}`, ma, mb, 0);
  if (man.full && item) put(item, ma, mb, 3.2, 0.1);
}
