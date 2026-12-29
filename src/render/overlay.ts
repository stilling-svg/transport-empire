/** Build previews and highlights drawn on top of the map. */
import { Graphics } from 'pixi.js';
import type { RoadPlan } from '../sim/roads.ts';
import { tilesOf } from '../sim/stations.ts';
import type { Vehicle } from '../sim/types.ts';
import { stopKindFor } from '../sim/vehicles.ts';
import { canTilt } from './slopes.ts';
import { isShip } from '../sim/shipModels.ts';
import { shipGoal } from './shipView.ts';
import type { World } from '../sim/world.ts';
import { HEIGHT_STEP, TILE_H, TILE_W, tileTop } from './iso.ts';
import { HIGHLIGHT, PREVIEW_BAD, PREVIEW_OK } from './palette.ts';
import { pointOnChain } from './vehiclePath.ts';
import { MapView } from './view.ts';

export class Overlay {
  readonly gfx = new Graphics();
  /** Set by the game whenever the map or its rotation changes. */
  view = new MapView(1, 1);

  clear(): void {
    this.gfx.clear();
  }

  /** Green/red diamonds over the tiles of a planned road. */
  showPlan(world: World, plan: RoadPlan): void {
    this.gfx.clear();
    for (const t of plan.tiles) this.diamond(world, t.index, t.ok && plan.ok ? PREVIEW_OK : PREVIEW_BAD, 0.45, t.level);
    // Road behind the new piece that is raised with it.
    for (const [i, level] of plan.raised) if (!plan.tiles.some((t) => t.index === i)) this.diamond(world, i, PREVIEW_OK, 0.45, level);
  }

  /** Highlights a set of tiles, e.g. the tiles about to be demolished. */
  showTiles(world: World, tiles: Iterable<number>, color: number, alpha = 0.45): void {
    this.gfx.clear();
    for (const i of tiles) this.diamond(world, i, color, alpha);
  }

  /** Outlines tiles without clearing first (used for route stops). */
  outline(world: World, tiles: Iterable<number>, color = HIGHLIGHT, width = 2.5): void {
    for (const i of tiles) {
      const { px, py } = this.top(world, i);
      this.gfx
        .poly([px, py, px + TILE_W / 2, py + TILE_H / 2, px, py + TILE_H, px - TILE_W / 2, py + TILE_H / 2])
        .stroke({ width, color });
    }
  }

  /**
   * A vehicle's route: all its stops outlined (the next one brighter) and a
   * line along the road it will take to the next stop.
   */
  showRoute(world: World, v: Vehicle): void {
    this.gfx.clear();
    const stops = v.orders.map((o) => world.stops.get(o.stopId)).filter((s) => s !== undefined);
    const next = v.orders[v.orderIndex]?.stopId;
    for (const s of stops) for (const t of tilesOf(s, stopKindFor(v.model))) this.diamond(world, t, s.id === next && !v.goingToDepot ? HIGHLIGHT : 0x8fd3ff, 0.45);
    if (v.flight) {
      const f = v.flight;
      if (f.phase !== 'air' && f.phase !== 'hold') return;
      // The straight course on the ground below.
      [[f.x, f.y], [f.toX, f.toY]].forEach(([px, py], k) => {
        const { u, v: w } = this.view.pointToView(px!, py!);
        const [x, y] = [(u - w) * (TILE_W / 2), (u + w) * (TILE_H / 2)];
        if (k === 0) this.gfx.moveTo(x, y);
        else this.gfx.lineTo(x, y);
      });
      this.gfx.stroke({ width: 2, color: HIGHLIGHT, alpha: 0.5, cap: 'round' });
      return;
    }
    if (isShip(v)) {
      const { width } = world.map;
      const course = v.path.slice(v.pathIndex).map((i, k) => (k === 0 ? shipGoal(world, v) : { x: (i % width) + 0.5, y: Math.floor(i / width) + 0.5 }));
      if (course.length < 2) return;
      course.forEach((p, k) => {
        const { u, v: w } = this.view.pointToView(p.x, p.y);
        const [x, y] = [(u - w) * (TILE_W / 2), (u + w) * (TILE_H / 2) - (world.map.heights[v.tile]! - 0.5) * HEIGHT_STEP];
        if (k === 0) this.gfx.moveTo(x, y);
        else this.gfx.lineTo(x, y);
      });
      this.gfx.stroke({ width: 2, color: HIGHLIGHT, alpha: 0.65, cap: 'round', join: 'round' });
      return;
    }
    // The line starts just ahead of the vehicle and bends like the road or track.
    const rest = v.path.slice(v.pathIndex).reverse();
    const start = rest.length - 1 - v.progress - 0.45;
    if (start <= 0) return;
    const way = { layer: v.model === 'train' ? world.rails : world.roads, width: world.map.width, heights: world.level, tunnelHeight: world.tunnelHeight, flat: (i: number) => !canTilt(world, i) };
    for (let d = start; ; d -= 0.125) {
      const at = pointOnChain(rest, Math.max(0, d), way);
      const { u, v: w } = this.view.pointToView(at.x, at.y);
      const x = (u - w) * (TILE_W / 2);
      const y = (u + w) * (TILE_H / 2) - at.h * HEIGHT_STEP;
      if (d === start) this.gfx.moveTo(x, y);
      else this.gfx.lineTo(x, y);
      if (d <= 0) break;
    }
    this.gfx.stroke({ width: 2, color: HIGHLIGHT, alpha: 0.65, cap: 'round', join: 'round' });
  }

  private diamond(world: World, i: number, color: number, alpha: number, h = world.heightOf(i)): void {
    const { px, py } = this.top(world, i, h);
    this.gfx
      .poly([px, py, px + TILE_W / 2, py + TILE_H / 2, px, py + TILE_H, px - TILE_W / 2, py + TILE_H / 2])
      .fill({ color, alpha });
  }

  private top(world: World, i: number, h = world.heightOf(i)): { px: number; py: number } {
    const { width } = world.map;
    const x = i % width;
    const y = (i - x) / width;
    const { u, v } = this.view.toView(x, y);
    return tileTop(u, v, h);
  }
}
