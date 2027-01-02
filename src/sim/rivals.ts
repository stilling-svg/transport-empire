/**
 * Rival companies (GDD 7¾). They play by the player's rules: the same prices,
 * the same loan and the same actions of World, called through `World.as`. They
 * run lines of trucks and buses; everybody drives on everybody's roads.
 *
 * Once a month each rival looks after its lines (buys, replaces, repairs, gives
 * up) and, if its character and its money allow it, opens a new one.
 */
import costs from '../data/costs.json' with { type: 'json' };
import data from '../data/rivals.json' with { type: 'json' };
import economy from '../data/economy.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { dateOf, monthIndex } from './calendar.ts';
import { TOWN_ACCEPTS, cargoInfo, deliveryPayment, type CargoId } from './cargo.ts';
import { DIRS, dirBetween } from './constants.ts';
import { industryInfo, isClosed } from './economy.ts';
import { industryName } from './events.ts';
import { Finance, ledgerTotal } from './finance.ts';
import { deckOf } from './flyover.ts';
import { replacements } from './fleet.ts';
import { findBuildPath } from './roadPlanner.ts';
import { isStraightRoad } from './roads.ts';
import type { Stop, Vehicle } from './types.ts';
import { MODELS, tilesPerDay, type RoadModelId } from './vehicles.ts';
import { planWarehouse } from './warehouses.ts';
import type { World } from './world.ts';

export type Personality = keyof typeof data.personalities;
export const PERSONALITIES = Object.keys(data.personalities) as Personality[];

/** A town or an industry. */
interface Place {
  town: boolean;
  id: number;
}

/** A route with its own two stops and depot. */
export interface RivalLine {
  cargo: CargoId;
  from: Place;
  to: Place;
  stops: [number, number];
  depot: number;
  /** Month it opened. */
  since: number;
}

export interface Rival {
  /** 1 and up; also its colour. */
  id: number;
  name: string;
  personality: Personality;
  finance: Finance;
  lines: RivalLine[];
  /** Month of the next new line. */
  nextLine: number;
  brokeMonths: number;
  /** Bankrupt: its vehicles are sold and nobody looks after its roads. */
  closed: boolean;
  /** Routes that could not be built, so that it does not try again. */
  failed: string[];
}

export const describeRival = (r: Rival): string => data.personalities[r.personality].about;

/** The computer companies of a new game. */
export function foundRivals(world: World, count: number): void {
  const rng = world.rivalRng;
  const names = rng.shuffle([...data.companies]);
  const characters = rng.shuffle([...PERSONALITIES]);
  for (let k = 0; k < count; k++) {
    world.rivals.push({
      id: k + 1,
      name: names[k]!,
      personality: characters[k % characters.length]!,
      finance: new Finance(world.rules),
      lines: [],
      nextLine: data.firstMonth + k * 2,
      brokeMonths: 0,
      closed: false,
      failed: [],
    });
  }
}

/** Each rival makes its plans on its own day of the month. */
export function dailyRivals(world: World): void {
  if (world.rivals.length === 0) return;
  const date = dateOf(world.day).date;
  for (const r of world.rivals) if (!r.closed && date === 4 + r.id * 6) world.as(r.id, () => monthlyPlan(world, r));
}

/** Month end: the same bills as the player, and bankruptcy by the same rule. */
export function rivalAccounts(world: World, newYear: boolean): void {
  for (const r of world.rivals) {
    const f = r.finance;
    if (!r.closed) {
      for (const v of world.vehicles) {
        if (v.owner !== r.id) continue;
        const cost = Math.round((world.runningCostOf(v) * world.modifiers.running) / 12);
        f.spend('running', cost);
        v.profitThisYear -= cost;
      }
      f.spend('maintenance', Math.round((world.infrastructureValue(r.id) * economy.maintenanceRate) / 12));
      f.chargeInterest();
      r.brokeMonths = f.money < 0 && f.loan >= f.maxLoan ? r.brokeMonths + 1 : 0;
      if (r.brokeMonths >= data.bankruptMonths) world.as(r.id, () => closeDown(world, r));
    }
    f.rollMonth(newYear, dateOf(world.day - 1).year);
  }
}

function closeDown(world: World, r: Rival): void {
  for (const line of [...r.lines]) closeLine(world, r, line);
  r.closed = true;
  world.addNews(`${r.name} has gone bankrupt. Its roads are free for anyone to use or remove`, 'info');
}

/** What a company is worth: money, vehicles and what it built, minus the loan. */
export function companyValue(world: World, company: number): number {
  const f = company === 0 ? world.finance : world.rivals[company - 1]!.finance;
  let value = f.money - f.loan;
  if (company > 0 && world.rivals[company - 1]!.closed) return 0;
  for (const v of world.vehicles) if ((v.owner ?? 0) === company) value += v.price * economy.sellValueFraction;
  return Math.round(value + world.infrastructureValue(company));
}

export interface Standing {
  company: number;
  name: string;
  value: number;
  /** Last year's profit (this year's so far in the first year). */
  profit: number;
  vehicles: number;
  closed: boolean;
}

/** All companies, the most valuable first. */
export function ranking(world: World): Standing[] {
  const first = world.finance.years.length === 0;
  const row = (company: number, name: string, f: Finance, closed: boolean): Standing => ({
    company,
    name,
    value: companyValue(world, company),
    profit: ledgerTotal(first ? f.thisYear : f.lastYear),
    vehicles: world.vehicles.filter((v) => (v.owner ?? 0) === company).length,
    closed,
  });
  return [row(0, 'You', world.finance, false), ...world.rivals.map((r) => row(r.id, r.name, r.finance, r.closed))].sort(
    (a, b) => Number(a.closed) - Number(b.closed) || b.value - a.value || a.company - b.company,
  );
}

// ---------------------------------------------------------------------------
// The monthly plan

/** Small maps have room for smaller companies. */
const mostVehicles = (world: World): number => data.maxVehicles[world.map.settings?.size ?? 'medium'];

/** Vehicles on a line. */
export function crew(world: World, line: RivalLine): Vehicle[] {
  return world.vehicles.filter((v) => v.depotId === line.depot);
}

function monthlyPlan(world: World, r: Rival): void {
  const now = monthIndex(world.day);
  const f = world.finance;
  for (const line of [...r.lines]) lookAfter(world, r, line, now);
  const fleet = world.vehicles.filter((v) => v.owner === r.id).length;
  if (now >= r.nextLine && fleet + 2 <= mostVehicles(world)) {
    const nature = data.personalities[r.personality];
    const opened = openLine(world, r, now);
    const pause = opened ? nature.monthsBetweenLines : 3;
    r.nextLine = now + Math.max(1, Math.round(pause * world.rivalRng.range(0.7, 1.3)));
  }
  while (f.money < data.reserve / 3 && f.borrow());
  while (f.loan > 0 && f.money > data.reserve * 5 && f.repay());
}

function lookAfter(world: World, r: Rival, line: RivalLine, now: number): void {
  const f = world.finance;
  const [a, b] = line.stops.map((id) => world.stops.get(id));
  const dead = [line.from, line.to].some((p) => !p.town && isClosed(world, p.id));
  if (!a || !b || !world.depots.has(line.depot) || dead) return closeLine(world, r, line);
  const vehicles = crew(world, line);

  // A road has gone: build a new one, or give up.
  if (vehicles.some((v) => v.state === 'lost')) {
    const path = findBuildPath(world, a.tile, b.tile, SEARCH, 'road', true);
    const plan = path && world.planRoad(path);
    if (!path || !plan?.ok || !raise(world, r, plan.cost) || !world.buildRoad(path).ok) return closeLine(world, r, line);
    for (const v of vehicles) world.setRoute(v.id, v.orders, v.orderIndex);
    return;
  }

  // Not worth it: over a year old and still losing money.
  const profit = vehicles.reduce((sum, v) => sum + v.profitThisYear + v.profitLastYear, 0);
  if (now - line.since >= data.giveUpAfterMonths && profit < 0) return closeLine(world, r, line);

  const old = vehicles.find((v) => world.day - v.builtDay > data.replaceAfterYears * 365 && v.replaceWith === undefined);
  if (old) {
    const options = replacements(world, old) as RoadModelId[];
    const best = options.reduce((x, y) => (MODELS[y].fromYear >= MODELS[x].fromYear ? y : x), options[0]!);
    if (best && f.money > MODELS[best].price + data.reserve) world.replaceVehicle(old.id, best);
  }

  // More vehicles where cargo piles up (for people: at both ends).
  const model = modelFor(world, line.cargo);
  const waiting = line.from.town && line.to.town ? Math.min(waitingAt(a, line.cargo), waitingAt(b, line.cargo)) : waitingAt(a, line.cargo);
  const fleet = world.vehicles.filter((v) => v.owner === r.id).length;
  if (vehicles.length < data.maxPerLine && fleet < mostVehicles(world) && now > line.since + 2 && waiting > data.loadsWaitingForMore * MODELS[model].capacity && f.money > MODELS[model].price + data.reserve) {
    hire(world, line, model);
  }
}

const waitingAt = (s: Stop, cargo: CargoId): number => s.waiting[cargo] ?? 0;

/** The newest vehicle on sale for a cargo. */
function modelFor(world: World, cargo: CargoId): RoadModelId {
  const all = (Object.keys(MODELS) as RoadModelId[]).filter((m) => MODELS[m].cargo.includes(cargo) && MODELS[m].stop === cargoInfo(cargo).stop && world.isAvailable(m));
  return all.reduce((x, y) => (MODELS[y].fromYear > MODELS[x].fromYear ? y : x));
}

function hire(world: World, line: RivalLine, model: RoadModelId): boolean {
  const v = world.buyVehicle(line.depot, model, line.cargo);
  if (!v) return false;
  return world.setRoute(v.id, [
    { stopId: line.stops[0], fullLoad: !line.from.town },
    { stopId: line.stops[1], fullLoad: false },
  ]).ok;
}

/** Sells a line's vehicles and takes away its stops and depot; the road stays. */
function closeLine(world: World, r: Rival, line: RivalLine): void {
  for (const v of crew(world, line)) world.sellVehicle(v.id);
  for (const id of line.stops) world.withdraw(id);
  world.withdrawDepot(line.depot);
  r.lines = r.lines.filter((l) => l !== line);
  r.failed.push(keyOf(line.cargo, line.from, line.to));
}

/** Gets the money for something, with as much loan as the company dares to have. */
function raise(world: World, r: Rival, cost: number): boolean {
  const f = world.finance;
  const most = f.maxLoan * data.personalities[r.personality].loanShare;
  const need = cost + data.reserve;
  if (f.money + Math.max(0, most - f.loan) < need) return false;
  while (f.money < need && f.loan + f.loanStep <= most && f.borrow());
  return f.money >= need;
}

// ---------------------------------------------------------------------------
// New lines

interface Idea {
  cargo: CargoId;
  from: Place;
  to: Place;
  value: number;
}

const SEARCH = 60_000;
const keyOf = (cargo: CargoId, a: Place, b: Place): string => `${cargo}:${a.town ? 't' : 'i'}${a.id}>${b.town ? 't' : 'i'}${b.id}`;

function spot(world: World, p: Place): { x: number; y: number } {
  return p.town ? world.map.towns[p.id]! : world.map.industries[p.id]!;
}

/** The other companies that fetch this cargo at a place. */
function others(world: World, r: Rival, cargo: CargoId, p: Place): Set<number> {
  const out = new Set<number>();
  for (const v of world.vehicles) {
    if (v.cargo !== cargo || (v.owner ?? 0) === r.id) continue;
    if (v.orders.some((o) => world.stops.get(o.stopId)?.[p.town ? 'towns' : 'industries'].includes(p.id))) out.add(v.owner ?? 0);
  }
  return out;
}

/** Everything the company could carry, the most promising first. */
function ideas(world: World, r: Rival): Idea[] {
  const { towns, industries } = world.map;
  const nature = data.personalities[r.personality];
  const out: Idea[] = [];
  const own = new Set(r.lines.map((l) => keyOf(l.cargo, l.from, l.to)));
  const failed = new Set(r.failed);
  const add = (cargo: CargoId, from: Place, to: Place, monthly: number): void => {
    const key = keyOf(cargo, from, to);
    if (own.has(key) || failed.has(key)) return;
    const p = spot(world, from);
    const q = spot(world, to);
    const distance = Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
    if (distance < data.minDistance || distance > data.maxDistance) return;
    const rivals = others(world, r, cargo, from);
    const mine = r.lines.filter((l) => l.cargo === cargo && [l.from, ...(from.town ? [l.to] : [])].some((x) => x.town === from.town && x.id === from.id)).length;
    const amount = monthly / (1 + rivals.size) / (1 + mine);
    const model = MODELS[modelFor(world, cargo)];
    // A road is a bit longer than the distance, and vehicles rarely run at full speed.
    const days = (distance * 1.25) / tilesPerDay(modelFor(world, cargo));
    const trips = 365 / (2 * days + 6);
    const loads = (amount * 12) / model.capacity;
    const count = Math.max(1, Math.min(data.maxPerLine, Math.floor(loads / trips)));
    const carried = Math.min(loads, count * trips) * model.capacity * (from.town ? 0.7 : 1);
    let value = deliveryPayment(cargo, carried, distance, days) * world.rules.payment - count * model.runningCost;
    if (value <= 0) return;
    if (from.town) value *= nature.buses;
    if (rivals.has(0)) value *= nature.yours;
    if ([...rivals].some((x) => x > 0)) value *= nature.contested;
    out.push({ cargo, from, to, value: value * world.rivalRng.range(0.8, 1.2) });
  };
  industries.forEach((ind, id) => {
    if (isClosed(world, id)) return;
    const info = industryInfo(ind.type);
    const stats = world.industryStats[id]!;
    const monthly = info.accepts.length > 0 ? stats.producedLastMonth : stats.production;
    if (monthly < 15) return;
    for (const cargo of info.produces) {
      const from = { town: false, id };
      industries.forEach((other, k) => {
        if (!isClosed(world, k) && industryInfo(other.type).accepts.includes(cargo)) add(cargo, from, { town: false, id: k }, monthly);
      });
      if (TOWN_ACCEPTS.includes(cargo)) towns.forEach((_, k) => add(cargo, from, { town: true, id: k }, monthly));
    }
  });
  towns.forEach((a, id) =>
    towns.forEach((b, k) => {
      if (k > id) add('passengers', { town: true, id }, { town: true, id: k }, 2 * Math.min(a.population, b.population) * economy.townPassengersPerPopulation);
    }),
  );
  return out.sort((x, y) => y.value - x.value);
}

function openLine(world: World, r: Rival, now: number): boolean {
  for (const idea of ideas(world, r).slice(0, 2)) {
    const result = build(world, r, idea, now);
    if (result === 'poor') return false; // saves up for it
    if (result === 'built') return true;
    r.failed.push(keyOf(idea.cargo, idea.from, idea.to));
  }
  return false;
}

/** Whether a stop on tile i would reach a place. */
function reaches(world: World, i: number, p: Place): boolean {
  const { width, height, occupant, occupantId } = world.map;
  const x0 = i % width;
  const y0 = (i - x0) / width;
  const R = economy.catchmentRadius;
  const kind = p.town ? Occupant.Town : Occupant.Industry;
  for (let y = Math.max(0, y0 - R); y <= Math.min(height - 1, y0 + R); y++) {
    for (let x = Math.max(0, x0 - R); x <= Math.min(width - 1, x0 + R); x++) {
      const k = y * width + x;
      if (occupant[k] === kind && occupantId[k] === p.id) return true;
    }
  }
  return false;
}

/** Where a road to a place can end: streets in the middle of a town, free land beside an industry. The best first. */
function ends(world: World, p: Place, toward: { x: number; y: number }): number[] {
  const { map, roads } = world;
  const at = spot(world, p);
  const R = p.town ? 4 : 3;
  const out: Array<{ i: number; d: number }> = [];
  for (let y = Math.max(1, at.y - R); y <= Math.min(map.height - 2, at.y + R + 1); y++) {
    for (let x = Math.max(1, at.x - R); x <= Math.min(map.width - 2, at.x + R + 1); x++) {
      const i = y * map.width + x;
      if (map.water[i] !== WaterKind.None || world.rails[i] !== 0 || world.depotAt[i]! >= 0) continue;
      if (p.town) {
        // Somewhere of its own rather than beside another company's stop.
        const taken = [i, i + 1, i - 1, i + map.width, i - map.width].some((n) => world.stopAt[n]! >= 0);
        if (roads[i] !== 0 && world.mayStopOn(i)) out.push({ i, d: Math.hypot(x - at.x, y - at.y) + (isStraightRoad(roads[i]!) ? 0 : 2) + (taken ? 3 : 0) });
      } else if (map.occupant[i] === Occupant.None && roads[i] === 0) {
        out.push({ i, d: Math.hypot(x - toward.x, y - toward.y) });
      }
    }
  }
  return out.sort((a, b) => a.d - b.d || a.i - b.i).map((o) => o.i);
}

/** A tile of the path, looking from one end, where a stop can stand once the road is there; -1 if there is none. */
function stopOn(world: World, path: readonly number[], p: Place, fromEnd: boolean): number {
  const n = path.length;
  for (let j = 0; j < n; j++) {
    const k = fromEnd ? n - 1 - j : j;
    const i = path[k]!;
    if (world.map.water[i] !== WaterKind.None || world.rails[i] !== 0 || world.stopAt[i]! >= 0 || world.portal[i] !== 0 || deckOf(world, i) !== 0) continue;
    if (world.roads[i] !== 0 && !world.mayStopOn(i)) continue;
    let bits = world.roads[i]!;
    for (const m of [path[k - 1], path[k + 1]]) if (m !== undefined) bits |= dirBetween(world.map.width, i, m);
    if (!isStraightRoad(bits) && (bits & (bits - 1)) !== 0) continue;
    if (reaches(world, i, p)) return i;
  }
  return -1;
}

/** Free tiles beside a path where a depot fits and touches no other road, the middle of the path last. */
function depotSites(world: World, path: readonly number[], avoid: ReadonlySet<number>): number[] {
  const { map, roads } = world;
  const on = new Set(path);
  const out: number[] = [];
  for (const i of path) {
    if (avoid.has(i) || map.water[i] !== WaterKind.None || world.rails[i] !== 0) continue;
    for (const d of DIRS) {
      const x = (i % map.width) + d.dx;
      const y = Math.floor(i / map.width) + d.dy;
      if (x < 1 || y < 1 || x >= map.width - 1 || y >= map.height - 1) continue;
      const n = y * map.width + x;
      if (on.has(n) || roads[n] !== 0 || world.rails[n] !== 0 || map.water[n] !== WaterKind.None || map.occupant[n] !== Occupant.None) continue;
      // Its way in must be this road and not a stop, or some other road nearby.
      const wrong = DIRS.some((e) => {
        const m = n + e.dx + e.dy * map.width;
        return m !== i && (roads[m] !== 0 || on.has(m));
      });
      if (!wrong) out.push(n);
    }
  }
  return out;
}

/** Builds one end of a line: a warehouse beside the road for freight if there is room, or else a stop on it. Returns its tile, or -1. */
function placeEnd(world: World, tile: number, kind: 'bus' | 'truck', p: Place): number {
  if (kind === 'truck') {
    const plan = planWarehouse(world, tile);
    if (!('reason' in plan) && reaches(world, plan.tile, p) && world.placeWarehouse(plan.tile).ok) return plan.tile;
  }
  return world.placeStop(tile, kind).ok ? tile : -1;
}

function build(world: World, r: Rival, idea: Idea, now: number): 'built' | 'poor' | 'failed' {
  const a = spot(world, idea.from);
  const b = spot(world, idea.to);
  const model = modelFor(world, idea.cargo);
  const kind = cargoInfo(idea.cargo).stop;
  const starts = ends(world, idea.from, b);
  const goals = ends(world, idea.to, a);
  for (let k = 0; k < 2; k++) {
    const start = starts[k * 2];
    const goal = goals[k * 2];
    if (start === undefined || goal === undefined) return 'failed';
    const path = findBuildPath(world, start, goal, SEARCH, 'road', true);
    if (!path || path.length < data.minDistance) continue;
    const plan = world.planRoad(path);
    if (!plan.ok) continue;
    const first = stopOn(world, path, idea.from, false);
    const last = stopOn(world, path, idea.to, true);
    if (first < 0 || last < 0 || first === last) continue;
    const sites = depotSites(world, path, new Set([first, last]));
    if (sites.length === 0) continue;
    const vehicles = 2;
    if (!raise(world, r, plan.cost + 2 * costs.busStop + costs.depot * 2 + vehicles * MODELS[model].price)) return 'poor';
    if (!world.buildRoad(path).ok) continue;
    const [from, to] = [placeEnd(world, first, kind, idea.from), placeEnd(world, last, kind, idea.to)];
    if (from < 0 || to < 0) return 'failed';
    const site = sites.find((i) => world.placeDepot(i).ok);
    const stops: [number, number] = [world.stopAt[from]!, world.stopAt[to]!];
    if (site === undefined) {
      for (const id of stops) world.withdraw(id);
      return 'failed';
    }
    const line: RivalLine = { cargo: idea.cargo, from: idea.from, to: idea.to, stops, depot: world.depotAt[site]!, since: now };
    r.lines.push(line);
    for (let j = 0; j < vehicles; j++) hire(world, line, model);
    announce(world, r, idea, first);
    return 'built';
  }
  return 'failed';
}

function announce(world: World, r: Rival, idea: Idea, tile: number): void {
  const name = (p: Place): string => (p.town ? world.map.towns[p.id]!.name : industryName(world, p.id));
  const what = idea.cargo === 'passengers' ? 'buses' : `${cargoInfo(idea.cargo).name.toLowerCase()} trucks`;
  // The first line, and those at a place the player serves, are worth a message; the ranking shows the rest.
  const theirs = [...world.stops.values()].some((s) => !s.owner && [idea.from, idea.to].some((p) => s[p.town ? 'towns' : 'industries'].includes(p.id)));
  world.addNews(`${r.name} now runs ${what} from ${name(idea.from)} to ${name(idea.to)}`, 'info', tile, r.lines.length > 1 && !theirs);
}
