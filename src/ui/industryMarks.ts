/** What the industry layer of the map shows, and where. No drawing here (see render/industryLayer.ts). */
import type { IndustryType } from '../mapgen/types.ts';

export interface Mark {
  /** Emoji of the icon. */
  icon: string;
  /** Short name for the filter buttons. */
  name: string;
  /** Industries of one chain share a colour: round marks supply raw goods, square ones take them. The steel mill also takes coal. */
  colour: number;
  round: boolean;
}

export const MARKS: Record<IndustryType, Mark> = {
  coal_mine: { icon: '⛏', name: 'Mine', colour: 0xc8372f, round: true },
  power_station: { icon: '⚡', name: 'Power', colour: 0xc8372f, round: false },
  farm: { icon: '🌾', name: 'Farm', colour: 0xe0a92e, round: true },
  food_factory: { icon: '🍞', name: 'Food', colour: 0xe0a92e, round: false },
  forest: { icon: '🌲', name: 'Forest', colour: 0x4f9a46, round: true },
  sawmill: { icon: '🪚', name: 'Sawmill', colour: 0x4f9a46, round: false },
  oil_field: { icon: '🛢', name: 'Oil', colour: 0x2f3138, round: true },
  refinery: { icon: '⛽', name: 'Refinery', colour: 0x2f3138, round: false },
  iron_mine: { icon: '🪨', name: 'Iron', colour: 0x4a86bd, round: true },
  steel_mill: { icon: '🔩', name: 'Steel', colour: 0x4a86bd, round: false },
  car_factory: { icon: '🚘', name: 'Cars', colour: 0x4a86bd, round: false },
  oil_rig: { icon: '🏗', name: 'Platform', colour: 0x2f3138, round: true },
};
export const MARK_TYPES = Object.keys(MARKS) as IndustryType[];

export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a mark goes on the screen. One outside the visible map is left out, or
 * put at the edge in its direction when `atEdge` is set.
 */
export function markSpot(x: number, y: number, area: Area, atEdge: boolean): { x: number; y: number; edge: boolean } | null {
  if (x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) return { x, y, edge: false };
  if (!atEdge) return null;
  const [cx, cy] = [(area.left + area.right) / 2, (area.top + area.bottom) / 2];
  const [dx, dy] = [x - cx, y - cy];
  const part = Math.min(dx === 0 ? Infinity : (area.right - area.left) / 2 / Math.abs(dx), dy === 0 ? Infinity : (area.bottom - area.top) / 2 / Math.abs(dy));
  return { x: cx + dx * part, y: cy + dy * part, edge: true };
}

/** Size of the marks: small on the whole map, so they do not cover each other, and larger close up. */
export const markScale = (zoom: number): number => (zoom < 0.5 ? 1 : zoom < 1.2 ? 1.5 : 2);

/** Pushes marks that cover each other apart until they are `room` pixels from one another, or nearly so. */
export function spread(marks: Array<{ x: number; y: number }>, room: number, area: Area): void {
  for (let round = 0; round < 8; round++) {
    let moved = false;
    for (let a = 0; a < marks.length; a++) {
      for (let b = a + 1; b < marks.length; b++) {
        const [p, q] = [marks[a]!, marks[b]!];
        let [dx, dy] = [q.x - p.x, q.y - p.y];
        let far = Math.hypot(dx, dy);
        if (far >= room - 0.5) continue;
        // Two at the very same spot go sideways.
        if (far < 0.01) [dx, dy, far] = [1, 0, 1];
        const push = (room - Math.min(far, room)) / 2 / far;
        p.x -= dx * push;
        p.y -= dy * push;
        q.x += dx * push;
        q.y += dy * push;
        moved = true;
      }
    }
    for (const m of marks) {
      m.x = Math.max(area.left, Math.min(area.right, m.x));
      m.y = Math.max(area.top, Math.min(area.bottom, m.y));
    }
    if (!moved) return;
  }
}

/** The mark nearest to a tap, or -1 when none is within reach of the finger. */
export function markAt(marks: Iterable<readonly [number, { x: number; y: number }]>, x: number, y: number, reach: number): number {
  let best = -1;
  let near = reach;
  for (const [id, m] of marks) {
    const d = Math.hypot(m.x - x, m.y - y);
    if (d <= near) [best, near] = [id, d];
  }
  return best;
}
