/** A* path finding over the road network. */
import { DIRS } from './constants.ts';
import { DIAGONAL_LENGTH, tileLength } from './diagonal.ts';
import { above, linkedTile } from './tunnels.ts';

/** Binary min-heap keyed by priority. */
export class MinHeap {
  private items: number[] = [];
  private prio: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, priority: number): void {
    this.items.push(item);
    this.prio.push(priority);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.prio[p]! <= this.prio[i]!) break;
      this.swap(i, p);
      i = p;
    }
  }

  pop(): number {
    const top = this.items[0]!;
    const lastItem = this.items.pop()!;
    const lastPrio = this.prio.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.prio[0] = lastPrio;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.items.length && this.prio[l]! < this.prio[m]!) m = l;
        if (r < this.items.length && this.prio[r]! < this.prio[m]!) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b]!, this.items[a]!];
    [this.prio[a], this.prio[b]] = [this.prio[b]!, this.prio[a]!];
  }
}

/**
 * Finds the shortest road path from `start` to `goal` (tile indices).
 * Two tiles are connected when both have road bits pointing at each other;
 * tunnel entrances also lead to the layer below the ground (see tunnels.ts).
 * Returns the tiles from start to goal inclusive, or null if unreachable.
 */
export function findRoadPath(
  roads: Uint8Array,
  width: number,
  height: number,
  start: number,
  goal: number,
): number[] | null {
  if (start === goal) return [start];
  if (roads[start] === 0 || roads[goal] === 0) return null;
  const size = width * height;
  const gx = goal % width;
  const gy = Math.floor(above(size, goal) / width);
  const cameFrom = new Map<number, number>();
  const cost = new Map<number, number>([[start, 0]]);
  const open = new MinHeap();
  open.push(start, 0);

  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goal) {
      const path = [cur];
      let c = cur;
      while (cameFrom.has(c)) {
        c = cameFrom.get(c)!;
        path.push(c);
      }
      return path.reverse();
    }
    const g = cost.get(cur)!;
    for (const d of DIRS) {
      const n = linkedTile(roads, width, size, cur, d);
      if (n < 0) continue;
      const nx = n % width;
      const ny = Math.floor(above(size, n) / width);
      const ng = g + tileLength(roads, width, n);
      const known = cost.get(n);
      if (known !== undefined && known <= ng) continue;
      cost.set(n, ng);
      cameFrom.set(n, cur);
      open.push(n, ng + (Math.abs(nx - gx) + Math.abs(ny - gy)) * DIAGONAL_LENGTH);
    }
  }
  return null;
}

/** Memory for one search after the other: trains look for their way so often that new maps each time are too slow. */
const scratch = { cost: new Float64Array(0), cameFrom: new Int32Array(0), seen: new Int32Array(0), run: 0 };

function startRun(tiles: number): number {
  if (scratch.seen.length < tiles || scratch.run > 2e9) {
    scratch.cost = new Float64Array(tiles);
    scratch.cameFrom = new Int32Array(tiles);
    scratch.seen = new Int32Array(tiles);
    scratch.run = 0;
  }
  return ++scratch.run;
}

/**
 * A* to the nearest of several goal tiles over a connection bitmask (roads or
 * rails). `avoidFirst` is a tile the first step may not go to (the train's own
 * second car); `blocked` tiles cannot be entered at all; `extra` makes entering a
 * tile in a direction longer than it is.
 */
export function findPathToAny(
  bits: Uint8Array,
  width: number,
  height: number,
  start: number,
  goals: ReadonlySet<number>,
  avoidFirst = -1,
  blocked: (tile: number) => boolean = () => false,
  extra: (tile: number, dir: number) => number = () => 0,
): number[] | null {
  if (goals.size === 0) return null;
  if (goals.has(start)) return [start];
  if (bits[start] === 0) return null;
  const size = width * height;
  const goalXY = [...goals].map((g) => [g % width, Math.floor(g / width)] as const);
  const h = (x: number, y: number): number => {
    let best = Infinity;
    for (const [gx, gy] of goalXY) best = Math.min(best, Math.abs(x - gx) + Math.abs(y - gy));
    return best * DIAGONAL_LENGTH;
  };
  const run = startRun(bits.length);
  const { cost, cameFrom, seen } = scratch;
  cost[start] = 0;
  cameFrom[start] = -1;
  seen[start] = run;
  const open = new MinHeap();
  open.push(start, 0);
  while (open.size > 0) {
    const cur = open.pop();
    if (goals.has(cur)) {
      const path: number[] = [];
      for (let c = cur; c >= 0; c = cameFrom[c]!) path.push(c);
      return path.reverse();
    }
    const g = cost[cur]!;
    for (const d of DIRS) {
      const n = linkedTile(bits, width, size, cur, d);
      if (n < 0) continue;
      const nx = n % width;
      const ny = Math.floor(above(size, n) / width);
      if (cur === start && n === avoidFirst) continue;
      if (blocked(n)) continue;
      const ng = g + tileLength(bits, width, n) + extra(n, d.bit);
      if (seen[n] === run && cost[n]! <= ng) continue;
      seen[n] = run;
      cost[n] = ng;
      cameFrom[n] = cur;
      open.push(n, ng + h(nx, ny));
    }
  }
  return null;
}
