/** The yellow borders that show how far stops and stations reach. */
import { Graphics } from 'pixi.js';
import { TILE_H, TILE_W, tileTop } from './iso.ts';
import { REACH, REACH_EDGE } from './palette.ts';
import type { MapView } from './view.ts';

export interface Reach {
  area: ReadonlySet<number>;
  /** Buildings in reach, lit up on the map. */
  tiles: readonly number[];
  /** The stop being built or looked at, rather than one of the others. */
  strong: boolean;
}

/** Steps to the neighbour behind each edge, clockwise from the upper right, with the edge's first corner. */
const EDGES = [
  { du: 0, dv: -1, a: [0, 0], b: [1, 0] },
  { du: 1, dv: 0, a: [1, 0], b: [1, 1] },
  { du: 0, dv: 1, a: [1, 1], b: [0, 1] },
  { du: -1, dv: 0, a: [0, 1], b: [0, 0] },
] as const;

/**
 * The outline of a set of tiles as closed lines of world points [x, y, x, y, …].
 * The line lies on the ground and goes straight up or down where the ground does.
 */
export function borderLines(area: ReadonlySet<number>, view: MapView, heightOf: (tile: number) => number): number[][] {
  interface Edge {
    from: string;
    to: string;
    points: [number, number, number, number];
  }
  const edges: Edge[] = [];
  const starts = new Map<string, Edge[]>();
  for (const i of area) {
    const x = i % view.width;
    const { u, v } = view.toView(x, (i - x) / view.width);
    const h = heightOf(i);
    for (const { du, dv, a, b } of EDGES) {
      const [nu, nv] = [u + du, v + dv];
      if (nu >= 0 && nv >= 0 && nu < view.viewWidth && nv < view.viewHeight) {
        const n = view.fromView(nu, nv);
        if (area.has(n.y * view.width + n.x)) continue;
      }
      const p = tileTop(u + a[0], v + a[1], h);
      const q = tileTop(u + b[0], v + b[1], h);
      const edge: Edge = { from: `${u + a[0]},${v + a[1]}`, to: `${u + b[0]},${v + b[1]}`, points: [p.px, p.py, q.px, q.py] };
      edges.push(edge);
      starts.set(edge.from, [...(starts.get(edge.from) ?? []), edge]);
    }
  }
  const lines: number[][] = [];
  const used = new Set<Edge>();
  for (const first of edges) {
    if (used.has(first)) continue;
    const line: number[] = [];
    for (let e: Edge | undefined = first; e; e = starts.get(e.to)?.find((n) => !used.has(n))) {
      used.add(e);
      const [x, y, x2, y2] = e.points;
      if (line[line.length - 2] !== x || line[line.length - 1] !== y) line.push(x, y);
      line.push(x2, y2);
    }
    // The line is closed when drawn, so the last point is not repeated.
    if (line[0] === line[line.length - 2] && line[1] === line[line.length - 1]) line.length -= 2;
    lines.push(line);
  }
  return lines;
}

export class ReachLayer {
  readonly gfx = new Graphics();
  private key = '';

  /** Draws again only when `key` is new; returns whether it did. */
  update(key: string, zoom: number, view: MapView, heightOf: (tile: number) => number, find: () => Reach[]): boolean {
    // The border keeps about the same width on the screen.
    const size = Math.min(3, Math.max(1, Math.round(4 / zoom) / 4));
    const now = key && `${key}|${size}`;
    if (now === this.key) return false;
    this.key = now;
    this.gfx.clear();
    if (!key) return true;
    // The one that matters comes last, on top.
    for (const r of find().sort((a, b) => Number(a.strong) - Number(b.strong))) {
      for (const i of r.tiles) {
        const x = i % view.width;
        const { u, v } = view.toView(x, (i - x) / view.width);
        const { px, py } = tileTop(u, v, heightOf(i));
        this.gfx.poly([px, py, px + TILE_W / 2, py + TILE_H / 2, px, py + TILE_H, px - TILE_W / 2, py + TILE_H / 2]).fill({ color: REACH, alpha: 0.45 });
      }
      const width = (r.strong ? 2.5 : 1.5) * size;
      for (const line of borderLines(r.area, view, heightOf)) {
        this.gfx.poly(line).stroke({ width: width + 1.5 * size, color: REACH_EDGE, alpha: r.strong ? 0.6 : 0.35, join: 'round' });
        this.gfx.poly(line).stroke({ width, color: REACH, alpha: r.strong ? 1 : 0.75, join: 'round' });
      }
    }
    return true;
  }
}
