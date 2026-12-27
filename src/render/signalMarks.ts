/** Arrows on the ground that show which trains the placed signals are for, while the signal tool is in hand. */
import { Graphics } from 'pixi.js';
import { DIRS } from '../sim/constants.ts';
import { HEIGHT_STEP, TILE_H, TILE_W } from './iso.ts';
import { REACH, REACH_EDGE } from './palette.ts';
import type { MapView } from './view.ts';

export interface Mark {
  tile: number;
  /** The directions of the trains it is for. */
  ways: number;
  height: number;
  /** About to be placed. */
  fresh: boolean;
}

export class SignalMarks {
  readonly gfx = new Graphics();
  private key = '';

  /** Draws again only when `key` is new; returns whether it did. */
  update(key: string, view: MapView, find: () => Mark[]): boolean {
    if (key === this.key) return false;
    this.key = key;
    this.gfx.clear();
    if (!key) return true;
    for (const m of find()) {
      const [cx, cy] = [(m.tile % view.width) + 0.5, Math.floor(m.tile / view.width) + 0.5];
      for (const d of DIRS) {
        if ((m.ways & d.bit) === 0) continue;
        const point = (ahead: number, aside: number): [number, number] => {
          const { u, v } = view.pointToView(cx + d.dx * ahead - d.dy * aside, cy + d.dy * ahead + d.dx * aside);
          return [(u - v) * (TILE_W / 2), (u + v) * (TILE_H / 2) - m.height * HEIGHT_STEP];
        };
        // A shaft and a wide head; two of them back to back for both ways.
        const shape = [[0.72, 0], [0.3, 0.36], [0.3, 0.13], [0.02, 0.13], [0.02, -0.13], [0.3, -0.13], [0.3, -0.36]] as const;
        this.gfx.poly(shape.flatMap(([a, b]) => point(a, b))).fill({ color: m.fresh ? 0xffffff : REACH }).stroke({ width: 1, color: REACH_EDGE, join: 'round' });
      }
    }
    return true;
  }
}
