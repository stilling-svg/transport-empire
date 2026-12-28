/**
 * A very simple computer player used by tests: it builds one truck line from
 * a coal mine to a power station and runs it.
 */
import { Occupant, WaterKind, type IndustryType } from '../src/mapgen/types.ts';
import type { CargoId } from '../src/sim/cargo.ts';
import { isClosed } from '../src/sim/economy.ts';
import { dirBetween } from '../src/sim/constants.ts';
import { isStraightRoad } from '../src/sim/roads.ts';
import { findBuildPath } from '../src/sim/roadPlanner.ts';
import type { World } from '../src/sim/world.ts';

export interface BotLine {
  sourceStop: number;
  targetStop: number;
  trucks: number[];
  roadLength: number;
}

/** Free tiles 2–3 tiles from an industry, nearest to `toward` first. */
function tilesNear(world: World, ix: number, iy: number, toward: { x: number; y: number }): number[] {
  const { map } = world;
  const out: Array<{ i: number; d: number }> = [];
  for (let y = iy - 3; y <= iy + 4; y++) {
    for (let x = ix - 3; x <= ix + 4; x++) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const i = y * map.width + x;
      if (map.water[i] !== WaterKind.None || map.occupant[i] !== Occupant.None || world.roads[i] !== 0) continue;
      out.push({ i, d: Math.hypot(x - toward.x, y - toward.y) });
    }
  }
  return out.sort((a, b) => a.d - b.d).map((o) => o.i);
}

/** Index of a straight road tile on the path (searching from `from` towards `to`) inside the industry's catchment. */
function stopTile(world: World, path: number[], from: number, to: number, industryId: number): number {
  const step = to > from ? 1 : -1;
  for (let k = from; k !== to; k += step) {
    if (k <= 0 || k >= path.length - 1) continue;
    const i = path[k]!;
    if (!isStraightRoad(world.roads[i]!) || world.stopAt[i]! >= 0) continue;
    const ind = world.map.industries[industryId]!;
    const x = i % world.map.width;
    const y = (i - x) / world.map.width;
    const dx = Math.max(ind.x - x, 0, x - (ind.x + 1));
    const dy = Math.max(ind.y - y, 0, y - (ind.y + 1));
    if (Math.max(dx, dy) <= 3) return i;
  }
  return -1;
}

export function buildCoalLine(world: World, trucks = 2): BotLine | null {
  const { map } = world;
  const mines = map.industries.filter((i) => i.type === 'coal_mine');
  const plants = map.industries.filter((i) => i.type === 'power_station');
  const pairs = mines
    .flatMap((m) => plants.map((p) => ({ m, p, d: Math.hypot(m.x - p.x, m.y - p.y) })))
    .filter((q) => q.d >= 15 && q.d <= 40)
    // Longer routes pay more; aim for about 25 tiles.
    .sort((a, b) => Math.abs(a.d - 25) - Math.abs(b.d - 25));

  for (const { m, p } of pairs) {
    for (const start of tilesNear(world, m.x, m.y, p).slice(0, 4)) {
      for (const end of tilesNear(world, p.x, p.y, m).slice(0, 4)) {
        const path = findBuildPath(world, start, end);
        if (!path || path.length < 6) continue;
        if (!world.buildRoad(path).ok) continue;
        const a = stopTile(world, path, 1, path.length - 1, m.id);
        const b = stopTile(world, path, path.length - 2, 0, p.id);
        if (a < 0 || b < 0 || a === b) continue;
        const w = map.width;
        if (Math.abs((a % w) - (b % w)) + Math.abs(Math.floor(a / w) - Math.floor(b / w)) < 12) continue;
        if (!world.placeStop(a, 'truck').ok || !world.placeStop(b, 'truck').ok) continue;
        const sourceStop = world.stopAt[a]!;
        const targetStop = world.stopAt[b]!;
        // A depot beside the road near the mine.
        let depotId = -1;
        for (const i of path) {
          const x = i % map.width;
          const y = (i - x) / map.width;
          for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
            const n = (y + dy) * map.width + (x + dx);
            if (x + dx < 0 || y + dy < 0 || x + dx >= map.width || y + dy >= map.height) continue;
            if (dirBetween(map.width, i, n) === 0) continue;
            if (world.placeDepot(n).ok) {
              depotId = world.depotAt[n]!;
              break;
            }
          }
          if (depotId >= 0) break;
        }
        if (depotId < 0) continue;
        const ids: number[] = [];
        for (let k = 0; k < trucks; k++) {
          const t = world.buyVehicle(depotId, 'truck', 'coal');
          if (!t) break;
          world.setRoute(t.id, [
            { stopId: sourceStop, fullLoad: true },
            { stopId: targetStop, fullLoad: false },
          ]);
          ids.push(t.id);
        }
        return { sourceStop, targetStop, trucks: ids, roadLength: path.length };
      }
    }
  }
  return null;
}

export interface RailwayOptions {
  source: IndustryType;
  target: IndustryType | 'town';
  cargo: CargoId;
  /** Industries already served by the bot (skipped as sources). */
  used?: Set<number>;
  /** Only this source or target. */
  sourceId?: number;
  targetId?: number;
}

/** Builds a coal railway: track, two 3-tile stations, a train depot and one train. */
export function buildCoalRailway(
  world: World,
  wagons = 4,
  opts: RailwayOptions = { source: 'coal_mine', target: 'power_station', cargo: 'coal' },
): BotLine | null {
  const { map } = world;
  const w = map.width;
  const used = opts.used ?? new Set<number>();
  const mines = map.industries.filter((i) => i.type === opts.source && (opts.sourceId === undefined || i.id === opts.sourceId) && !used.has(i.id) && !isClosed(world, i.id));
  const plants = opts.target === 'town' ? map.towns : map.industries.filter((i) => i.type === opts.target && !isClosed(world, i.id));
  const pairs = mines
    .flatMap((m) => plants.filter((p) => opts.targetId === undefined || p.id === opts.targetId).map((p) => ({ m, p, d: Math.hypot(m.x - p.x, m.y - p.y) })))
    .filter((q) => q.d >= 15 && q.d <= 40)
    .sort((a, b) => Math.abs(a.d - 28) - Math.abs(b.d - 28));

  const near = (ind: { x: number; y: number }, i: number): boolean => {
    const x = i % w;
    const y = (i - x) / w;
    const dx = Math.max(ind.x - x, 0, x - (ind.x + 1));
    const dy = Math.max(ind.y - y, 0, y - (ind.y + 1));
    return Math.max(dx, dy) <= 4;
  };
  /** Start index of 3 straight path tiles near the industry, searching from one end. */
  const platformAt = (path: number[], ind: { x: number; y: number }, fromEnd: boolean): number => {
    const idx = path.map((_, k) => k).filter((k) => k >= 1 && k + 3 < path.length);
    if (fromEnd) idx.reverse();
    for (const k of idx) {
      const a = path[k]!;
      const b = path[k + 1]!;
      const c = path[k + 2]!;
      const d = path[k + 3]!;
      const prev = path[k - 1]!;
      if (b - a !== c - b || c - b !== a - prev || d - c !== c - b) continue; // straight, incl. neighbours
      if (near(ind, a) || near(ind, b) || near(ind, c)) return k;
    }
    return -1;
  };

  for (const { m, p } of pairs) {
    for (const start of tilesNear(world, m.x, m.y, p).slice(0, 3)) {
      for (const end of tilesNear(world, p.x, p.y, m).slice(0, 3)) {
        const path = findBuildPath(world, start, end, 300_000, 'rail');
        if (!path || path.length < 12) continue;
        if (!world.planRail(path).ok) continue;
        const a = platformAt(path, m, false);
        const b = platformAt(path, p, true);
        if (a < 0 || b < 0 || Math.abs(a - b) < 6) continue;
        if (!world.buildRail(path).ok) return null;
        if (!world.placeStation(path.slice(a, a + 3)).ok) return null;
        if (!world.placeStation(path.slice(b, b + 3)).ok) return null;
        const sourceStop = world.stopAt[path[a]!]!;
        const targetStop = world.stopAt[path[b]!]!;
        let depotId = -1;
        for (const i of path) {
          if (world.stopAt[i]! >= 0) continue;
          const x = i % w;
          const y = (i - x) / w;
          for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
            if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= map.height) continue;
            const n = (y + dy) * w + x + dx;
            if (world.placeDepot(n, 'rail').ok) {
              depotId = world.depotAt[n]!;
              break;
            }
          }
          if (depotId >= 0) break;
        }
        if (depotId < 0) return null;
        const t = world.buyTrain(depotId, opts.cargo, wagons);
        if (!t) return null;
        const res = world.setRoute(t.id, [
          { stopId: sourceStop, fullLoad: true },
          { stopId: targetStop, fullLoad: false },
        ]);
        if (!res.ok) return null;
        used.add(m.id);
        return { sourceStop, targetStop, trucks: [t.id], roadLength: path.length };
      }
    }
  }
  return null;
}

const CHAINS: RailwayOptions[] = [
  { source: 'coal_mine', target: 'power_station', cargo: 'coal' },
  { source: 'farm', target: 'food_factory', cargo: 'grain' },
  { source: 'forest', target: 'sawmill', cargo: 'wood' },
];

/**
 * A computer player that keeps expanding, like a sensible human would: it
 * builds a freight railway whenever it can afford one, lengthens trains when
 * cargo piles up and pays back its loan when rich. Used to balance the goals.
 */
export class ExpandingBot {
  readonly lines: BotLine[] = [];
  private readonly used = new Set<number>();
  private lastBuildMonth = -99;
  private failures = 0;
  private month = 0;

  private readonly world: World;
  private readonly chains: readonly RailwayOptions[];

  constructor(world: World, chains: readonly RailwayOptions[] = CHAINS) {
    this.world = world;
    this.chains = chains;
  }

  /** Call once a month. */
  monthly(): void {
    const w = this.world;
    const f = w.finance;
    this.month++;
    // Longer trains where cargo waits (3-tile platforms take 5 wagons).
    for (const line of this.lines) {
      const t = w.vehicles.find((v) => v.id === line.trucks[0]);
      const stop = w.stops.get(line.sourceStop);
      if (!t || !stop) continue;
      const waiting = stop.waiting[t.cargo] ?? 0;
      if (waiting > t.capacity && t.pendingWagons < 5 && f.money > 40000) w.changeWagons(t.id, t.pendingWagons + 1);
    }
    // A new line when there is money (borrowing if needed), at most twice a year.
    const spare = f.money + (f.maxLoan - f.loan);
    if (this.failures < 6 && this.month - this.lastBuildMonth >= 6 && spare > 160000) {
      while (f.money < 150000 && f.borrow());
      const before = w.vehicles.length;
      let line: BotLine | null = null;
      for (let k = 0; k < this.chains.length && !line; k++) {
        const chain = this.chains[(this.lines.length + k) % this.chains.length]!;
        line = buildCoalRailway(w, 3, { ...chain, used: this.used });
      }
      if (line) {
        this.lines.push(line);
        this.lastBuildMonth = this.month;
      } else {
        this.failures++;
        this.lastBuildMonth = this.month - 3;
        if (w.vehicles.length === before) while (f.money > f.loanStep * 2 && f.repay());
      }
    }
    // Pay back the loan when well off.
    while (f.loan > 0 && f.money > 250000 && f.repay());
  }
}

interface BusLine {
  a: number;
  b: number;
  stopA: number;
  stopB: number;
  depot: number;
  buses: number;
}

/**
 * A computer player that only runs buses between towns: a new line at most
 * every six months, and more buses where people wait at both ends. Used to
 * check that buses pay, without making the game too easy.
 */
export class BusBot {
  readonly lines: BusLine[] = [];
  private readonly tried = new Set<string>();
  private lastBuildMonth = -99;
  private month = 0;

  private readonly world: World;

  /** 'bus' for passengers or 'van' for mail. */
  private readonly model: 'bus' | 'van';

  constructor(world: World, model: 'bus' | 'van' = 'bus') {
    this.world = world;
    this.model = model;
  }

  /** Call once a month. */
  monthly(): void {
    const w = this.world;
    const f = w.finance;
    this.month++;
    const cargo = this.model === 'bus' ? 'passengers' : 'mail';
    for (const line of this.lines) {
      const waiting = Math.min(...[line.stopA, line.stopB].map((s) => w.stops.get(s)?.waiting[cargo] ?? 0));
      if (waiting > 45 && line.buses < 12 && f.money > 25000 && this.month % 2 === 1) this.buyBus(line);
    }
    if (this.month - this.lastBuildMonth >= 6) {
      while (f.money < 90000 && f.loan < 150000 && f.borrow());
      if (this.build()) this.lastBuildMonth = this.month;
    }
    while (f.loan > 0 && f.money > 130000 && f.repay());
  }

  /** Town streets, nearest to the centre first. */
  private streets(town: { x: number; y: number }): number[] {
    const { map, roads } = this.world;
    const out: Array<{ i: number; d: number }> = [];
    for (let y = Math.max(1, town.y - 3); y <= Math.min(map.height - 2, town.y + 3); y++) {
      for (let x = Math.max(1, town.x - 3); x <= Math.min(map.width - 2, town.x + 3); x++) {
        const i = y * map.width + x;
        if (roads[i]) out.push({ i, d: Math.hypot(x - town.x, y - town.y) });
      }
    }
    return out.sort((p, q) => p.d - q.d).map((p) => p.i);
  }

  private placeBusStop(streets: number[], town: number): number {
    const w = this.world;
    for (const i of streets) {
      if (!isStraightRoad(w.roads[i]!) || w.stopAt[i]! >= 0 || !w.placeStop(i, 'bus').ok) continue;
      const id = w.stopAt[i]!;
      if (w.stops.get(id)!.towns.includes(town)) return id;
    }
    return -1;
  }

  private build(): boolean {
    const w = this.world;
    const W = w.map.width;
    const pairs = w.map.towns
      .flatMap((a) => w.map.towns.filter((b) => a.id < b.id).map((b) => ({ a, b, d: Math.abs(a.x - b.x) + Math.abs(a.y - b.y) })))
      .filter((p) => p.d >= 15 && p.d <= 50 && !this.tried.has(`${p.a.id}-${p.b.id}`))
      .map((p) => {
        const shared = this.lines.filter((l) => [l.a, l.b].some((t) => t === p.a.id || t === p.b.id)).length;
        return { ...p, value: (Math.min(p.a.population, p.b.population) * Math.min(p.d, 30)) / (1 + shared) };
      })
      .sort((p, q) => q.value - p.value);
    for (const { a, b } of pairs.slice(0, 3)) {
      const from = this.streets(a);
      const to = this.streets(b);
      const path = from.length && to.length ? findBuildPath(w, from[0]!, to[0]!) : null;
      const plan = path && w.planRoad(path);
      if (plan && w.finance.money < plan.cost + 50000) return false;
      this.tried.add(`${a.id}-${b.id}`);
      if (!path || !plan?.ok || !w.buildRoad(path).ok) continue;
      const stopA = this.placeBusStop(from, a.id);
      const stopB = this.placeBusStop(to, b.id);
      const site = path.flatMap((i) => [i + 1, i - 1, i + W, i - W]).find((i) => !w.map.occupant[i] && w.placeDepot(i).ok);
      if (stopA < 0 || stopB < 0 || site === undefined) continue;
      const line: BusLine = { a: a.id, b: b.id, stopA, stopB, depot: w.depotAt[site]!, buses: 0 };
      this.buyBus(line);
      this.buyBus(line);
      this.lines.push(line);
      return true;
    }
    return false;
  }

  private buyBus(line: BusLine): void {
    const bus = this.world.buyVehicle(line.depot, this.model, this.model === 'bus' ? 'passengers' : 'mail');
    if (!bus) return;
    this.world.setRoute(bus.id, [
      { stopId: line.stopA, fullLoad: false },
      { stopId: line.stopB, fullLoad: false },
    ]);
    line.buses++;
  }
}
