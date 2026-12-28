/**
 * Overtaking on roads. A vehicle held up by a slower or broken-down one drives
 * past it in the opposite lane, if the road ahead is clear for long enough.
 *
 * Before pulling out it works out how long the whole manoeuvre takes. The road
 * must be free of bends, junctions, stops, crossings, bridges and tunnels until
 * it is back in its own lane, and nobody coming the other way may get there in
 * that time. The stretch is then reserved: later traffic waits before it.
 */
import rules from '../data/overtaking.json' with { type: 'json' };
import { TICKS_PER_DAY } from './constants.ts';
import { tileLength } from './diagonal.ts';
import type { Vehicle } from './types.ts';
import { isRoadVehicle } from './shipModels.ts';
import { UPHILL, VEHICLE_GAP, climbs, tilesPerDay, type Occupancy, type RoadModelId } from './vehicles.ts';
import type { World } from './world.ts';

const speedOf = (v: Vehicle): number => (v.brokenTicks > 0 ? 0 : tilesPerDay(v.model as RoadModelId));
const onRoad = (v: Vehicle): boolean => isRoadVehicle(v) && v.state === 'driving' && v.path[v.pathIndex + 1] !== undefined;

/** Tile `k` of a path is open road where a vehicle may be in the wrong lane. */
function open(world: World, path: readonly number[], k: number): boolean {
  const i = path[k]!;
  if (i >= world.size || (path[k - 1] ?? 0) >= world.size || (path[k + 1] ?? 0) >= world.size) return false;
  if (world.rails[i] !== 0 || world.stopAt[i]! >= 0 || world.depotAt[i]! >= 0 || world.map.water[i] !== 0) return false;
  const bits = world.roads[i]!;
  return bits === 5 || bits === 10 || (bits !== 0 && [3, 6, 9, 12].includes(bits) && tileLength(world.roads, world.map.width, i) < 1);
}

/** Distances along a path (in tiles) from tile `from`, for `from`..`to`. */
class Ruler {
  readonly at: number[] = [0];
  private readonly lengths: number[];
  private readonly path: readonly number[];
  readonly from: number;
  readonly to: number;

  constructor(world: World, path: readonly number[], from: number, to: number) {
    this.path = path;
    this.from = Math.max(0, from);
    this.to = Math.min(path.length - 1, to);
    this.lengths = path.slice(this.from, this.to + 1).map((i) => tileLength(world.roads, world.map.width, i));
    for (let k = 1; k < this.lengths.length; k++) this.at.push(this.at[k - 1]! + (this.lengths[k - 1]! + this.lengths[k]!) / 2);
  }

  /** Where a vehicle that is `progress` past tile `k` of the path is. */
  place(k: number, progress: number): number {
    const [a, b] = [this.lengths[k - this.from]!, this.lengths[k - this.from + 1]!];
    return this.at[k - this.from]! + (progress < 0.5 ? progress * a : a / 2 + (progress - 0.5) * b);
  }

  /** Where another vehicle going the same way is, or null if it is not on this stretch. */
  find(o: Vehicle): number | null {
    const next = o.path[o.pathIndex + 1];
    for (let k = this.from; k < this.to; k++) {
      if (this.path[k] === o.tile && this.path[k + 1] === next) return this.place(k, o.progress);
    }
    return null;
  }
}

/** Key of the lane from tile `a` to its neighbour `b`, as in the occupancy. */
const lane = (world: World, a: number, b: number): number => a * 16 + world.dirBetween(a, b);

/** Keeps the lane that a passing vehicle borrows free of traffic coming the other way. */
export function reserve(world: World, occ: Occupancy, v: Vehicle): void {
  if (!v.passing) return;
  for (let k = v.pathIndex; k < v.passing.until; k++) occ.reserved.add(lane(world, v.path[k + 1]!, v.path[k]!));
}

/** True if the vehicle has to wait at the end of this tile for someone overtaking towards it. */
export function mustGiveWay(world: World, occ: Occupancy, v: Vehicle): boolean {
  if (occ.reserved.size === 0) return false;
  const [a, b, c] = [v.tile, v.path[v.pathIndex + 1]!, v.path[v.pathIndex + 2]];
  return c !== undefined && occ.reserved.has(lane(world, b, c)) && !occ.reserved.has(lane(world, a, b));
}

/** Pulls out to pass what is in front, if there is room and time for it. */
export function tryOvertake(world: World, occ: Occupancy, v: Vehicle): boolean {
  const { path, pathIndex: i } = v;
  let end = i;
  while (end - i < rules.maxTiles && end < path.length && open(world, path, end)) end++;
  end--;
  if (end <= i) return false;
  const ruler = new Ruler(world, path, i, end + 1);
  const me = ruler.place(i, v.progress);
  // With a climb on the way it reckons with the slower speed all along.
  let hill = false;
  for (let k = i; k < end; k++) hill ||= climbs(world, path[k]!, path[k + 1]!);
  const speed = speedOf(v) * (hill ? UPHILL : 1);
  const others = world.vehicles.filter((o) => o !== v && onRoad(o));
  const ahead: Array<{ o: Vehicle; at: number }> = [];
  for (const o of others) {
    const at = ruler.find(o);
    if (at === null) continue;
    if (o.passing) return false; // one at a time
    if (at > me || (at === me && o.id < v.id)) ahead.push({ o, at });
  }
  ahead.sort((a, b) => a.at - b.at);
  for (let k = 0; k < ahead.length; k++) {
    const { o, at } = ahead[k]!;
    const gain = speed - speedOf(o);
    if (gain <= 0) continue;
    const days = (at - me + VEHICLE_GAP + rules.margin) / gain;
    const back = me + speed * days;
    if (back > ruler.at[end - i]!) return false; // passing even more of them takes longer still
    const next = ahead[k + 1];
    if (next && next.at + speedOf(next.o) * days < back + VEHICLE_GAP) continue;
    let until = i + 1;
    while (until < end && ruler.at[until - i]! < back + VEHICLE_GAP) until++;
    const borrowed = new Set<number>();
    for (let t = i; t < until; t++) borrowed.add(lane(world, path[t + 1]!, path[t]!));
    if (others.some((x) => arrives(world, x, days, borrowed))) return false;
    v.passing = { id: o.id, until, ticks: 0 };
    reserve(world, occ, v);
    return true;
  }
  return false;
}

/** Whether a vehicle can be in one of the lanes within so many days. */
function arrives(world: World, o: Vehicle, days: number, lanes: ReadonlySet<number>): boolean {
  // Counted from its normal speed, as a broken-down one may start again.
  const reach = tilesPerDay(o.model as RoadModelId) * days + VEHICLE_GAP * 2;
  let far = -o.progress;
  for (let k = o.pathIndex; k + 1 < o.path.length && far < reach; k++) {
    if (lanes.has(lane(world, o.path[k]!, o.path[k + 1]!))) return true;
    far += tileLength(world.roads, world.map.width, o.path[k + 1]!);
  }
  return false;
}

/** While overtaking: back into its own lane as soon as there is room. */
export function returnToLane(world: World, v: Vehicle): void {
  const p = v.passing!;
  if (++p.ticks > rules.giveUpDays * TICKS_PER_DAY || v.pathIndex >= p.until) {
    delete v.passing;
    return;
  }
  const ruler = new Ruler(world, v.path, v.pathIndex - 2, p.until + 1);
  const me = ruler.place(v.pathIndex, v.progress);
  for (const o of world.vehicles) {
    if (o === v || !onRoad(o) || o.passing) continue;
    const at = ruler.find(o);
    if (at !== null && (Math.abs(at - me) < VEHICLE_GAP || (o.id === p.id && at > me))) return;
  }
  delete v.passing;
}
