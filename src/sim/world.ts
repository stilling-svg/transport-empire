/**
 * The game world: the generated map plus everything the player builds and
 * runs, the money, and the fixed-step simulation. Pure TypeScript – no DOM.
 */
import costs from '../data/costs.json' with { type: 'json' };
import economy from '../data/economy.json' with { type: 'json' };
import events from '../data/events.json' with { type: 'json' };
import { isWarehouse, planWarehouse } from './warehouses.ts';
import { Rng } from '../mapgen/rng.ts';
import { Occupant, Terrain, WaterKind, type GameMap } from '../mapgen/types.ts';
import { dateOf, monthIndex } from './calendar.ts';
import type { CargoId, StopKind } from './cargo.ts';
import { DIRS, RoadOwner, TICKS_PER_DAY, dirBetween, dirInfo, ownerOf } from './constants.ts';
import { industryInfo, newIndustryStats, produceDaily } from './economy.ts';
import { DEPOT_CAPACITY, dailyVehicleEvents, monthlyEvents } from './events.ts';
import { Finance } from './finance.ts';
import { WIRE_PRICE, isElectric, planWires, routeWired, tidyWires, type WirePlan } from './electric.ts';
import { footprint, headquartersProblem, monthlyCompany, newCompany, setHeadquarters, type Company } from './company.ts';
import { updateDrawbridges, type Drawbridge } from './drawbridges.ts';
import { isPlaneModel, isRoadVehicle, isShip, isShipModel } from './shipModels.ts';
import { FIRST_FLIGHT, PLANES, airportAt, airportTiles, hangarTile, occupyAirport, planAirport, planeUsing, terminalTiles } from './airports.ts';
import { newFlight } from './planes.ts';
import { SHIPYARD_PRICE, inShipyard, planQuay, shipAt, type QuayPlan } from './ships.ts';
import { berthOf } from './water.ts';
import { dailyRivals, foundRivals, rivalAccounts, type Rival } from './rivals.ts';
import type { Challenge } from './challenges.ts';
import { acceptContract, monthlyContracts, type Contract } from './contracts.ts';
import { monthlySubsidies, type Subsidy } from './subsidies.ts';
import { MIN_REPUTATION_FOR_STATIONS, monthlyTowns, newTownStats, treesFelled, type TownStats } from './towns.ts';
import { checkGame, difficultyRules, type DifficultyRules, type GameEvent, type GameStatus } from './rules.ts';
import { bridgeAt } from './bridges.ts';
import { POWER, TRANSFORMER, cutPower, hasTransformer, planPower, transformerProblem, powerDaily, powerMonthly, type PowerPlan } from './power.ts';
import { planRail, planStation, type StationPlan } from './rails.ts';
import { buildTownRoads, isStraightRoad, planRoad, type RoadPlan } from './roads.ts';
import {
  LOCOS,
  LOCO_IDS,
  MAX_WAGONS,
  STEEL_FROM,
  nextSteel,
  wagonName,
  applyWagonChange,
  inDepot,
  planTrain,
  releaseAhead,
  releaseAll,
  mailVans,
  mostMailVans,
  nextMailVans,
  setMailVans,
  trainCapacity,
  trainLength,
  trainPrice,
  trainRunningCost,
  updateTrain,
  wagonChangeCost,
} from './trains.ts';
import { MAX_STATION_TILES, fitting, hasKind, joinable, mergeStops, priceOf, stopCatchment, tilesOf, touching } from './stations.ts';
import { planSiding, type SidingPlan } from './passing.ts';
import { roadSpeedFactor } from './weather.ts';
import { allSides, twinOf } from './diagonal.ts';
import { deckAt, deckOf, ontoDeck, planFlyover, type FlyoverPlan } from './flyover.ts';
import { dailyLogs, rollLogs } from './advice.ts';
import { COPY_GAP_TICKS, applyReplacement, copyPrice, isLoco, onSameRoute, replacementCost, replacements, roomForCopies, type Replacement } from './fleet.ts';
import { SIGNAL_PRICE, nextSetting, signalProblem } from './signals.ts';
import { recordStroke } from './strokes.ts';
import { cutSide, onItsWay, separateTracks } from './parallel.ts';
import { above, planTunnel, tunnelAt, type TunnelKind, type TunnelPlan } from './tunnels.ts';
import type { Airport, Depot, IndustryStats, LocoId, Modifiers, ModelId, NewsItem, NewsKind, Order, Stop, Vehicle } from './types.ts';
import {
  MODELS,
  buildOccupancy,
  planToTarget,
  sendForService,
  stopKindFor,
  updateVehicle,
  type RoadModelId,
} from './vehicles.ts';

export type { Depot, NewsItem, Order, Stop, Vehicle };

export interface ActionResult {
  ok: boolean;
  cost: number;
  reason?: string;
}

interface Snapshot {
  quays: Array<[number, number]>;
  airports: Airport[];
  wires: Uint8Array;
  signals: Uint8Array;
  strokes: Uint16Array;
  roads: Uint8Array;
  power: Uint8Array;
  rails: Uint8Array;
  level: Uint8Array;
  portal: Uint8Array;
  tunnelHeight: Uint8Array;
  roadOwner: Uint8Array;
  terrain: Uint8Array;
  stopAt: Int32Array;
  depotAt: Int32Array;
  stops: Stop[];
  depots: Depot[];
  /** Routes, which change when stations become one. */
  orders: Array<[vehicle: number, orders: Order[]]>;
  headquarters: number;
  /** What the action cost, refunded by undo. */
  cost: number;
}

export const MAX_UNDO = 10;
const NOT_ENOUGH_MONEY = 'Not enough money';

export class World {
  readonly map: GameMap;
  /** Number of tiles on the map; a tile's number plus this is the tile below it, in a tunnel. */
  readonly size: number;
  /** Road connection bits per tile, first on the ground and then below it (see tunnels.ts). */
  readonly roads: Uint8Array;
  readonly roadOwner: Uint8Array;
  /** Railway connection bits per tile (same layout as roads). */
  readonly rails: Uint8Array;
  /** Power line connection bits per tile (see power.ts). */
  readonly power: Uint8Array;
  /** How the track on each tile was drawn; see strokes.ts. */
  readonly strokes: Uint16Array;
  /** Tons of coal turned into power for towns this month, not yet paid for. */
  powerSold = 0;
  /** Direction bit leading underground at tunnel entrances, else 0. */
  readonly portal: Uint8Array;
  /** Signals the player placed: the directions of the trains they are for (see signals.ts). */
  readonly signals: Uint8Array;
  /** Height of the way on each tile: the ground, or the deck of a bridge. */
  readonly level: Uint8Array;
  /** How high the tunnel below a tile lies. */
  readonly tunnelHeight: Uint8Array;
  /** Id of the train that has reserved a track tile, or -1. */
  readonly railReserved: Int32Array;
  /** Track with overhead wires, laid out like `rails` (see electric.ts). */
  readonly wires: Uint8Array;
  /** Harbours, shipyards and platforms in the water, with the side where ships lie (see water.ts). */
  readonly quays = new Map<number, number>();
  /** Airports by the id of their hangar. */
  readonly airports = new Map<number, Airport>();
  /** Bridges that are opening or were open for a ship just now, by the first tile of the span. */
  readonly drawbridges = new Map<number, Drawbridge>();
  /** Goes up when an oil platform opens or closes. */
  waterChanges = 0;
  readonly stopAt: Int32Array;
  readonly depotAt: Int32Array;
  readonly stops = new Map<number, Stop>();
  readonly depots = new Map<number, Depot>();
  readonly vehicles: Vehicle[] = [];
  /** The money of the company that acts right now: the player's, except inside `as`. */
  finance: Finance;
  /** The company that acts right now: 0 is the player, 1 and up are rivals. */
  actor = 0;
  private own: Finance;
  readonly rivals: Rival[] = [];
  /** Decides what rivals do; separate, so everything else stays the same with and without them. */
  readonly rivalRng: Rng;
  /** Money terms, payment and goal for the chosen difficulty. */
  readonly rules: DifficultyRules;
  status: GameStatus = 'playing';
  /** Months in a row with no money and no more loans (bankruptcy, GDD 7). */
  brokeMonths = 0;
  /** Results the UI has not shown yet (oldest first). */
  readonly gameEvents: GameEvent[] = [];
  /** Recent payments, for showing on the map; not part of the game's state. */
  readonly deliveries: Array<{ tile: number; amount: number; tick: number }> = [];
  readonly industryStats: IndustryStats[];
  readonly townCarry: Array<{ passengers: number; mail: number }>;
  readonly townStats: TownStats[];
  /** Seeded randomness for town growth (separate, so events replay the same). */
  readonly townRng: Rng;
  readonly subsidies: Subsidy[] = [];
  nextSubsidyId = 0;
  readonly subsidyRng: Rng;
  /** Where people want to travel. */
  readonly travelRng: Rng;
  /** Offers and accepted contracts, oldest first. */
  readonly contracts: Contract[] = [];
  nextContractId = 0;
  readonly contractRng: Rng;
  readonly company: Company = newCompany();
  /** The scenario or daily challenge being played, or null in an ordinary game. */
  challenge: Challenge | null = null;
  /** Total amount delivered per cargo since the start (statistics and tests). */
  readonly delivered: Partial<Record<CargoId, number>> = {};
  /** Seeded source of all random events, so a seed replays the same way. */
  readonly eventRng: Rng;
  readonly modifiers: Modifiers = { payment: 1, paymentMonths: 0, running: 1, runningMonths: 0, festivals: new Map() };
  readonly festivalMultiplier: number = events.shortEvents.festivalMultiplier;
  /** Newest last. `newsCount` grows forever so the UI can spot new items. */
  readonly news: NewsItem[] = [];
  newsCount = 0;
  /** Set when industries open or close, so labels are rebuilt. */
  labelsDirty = false;
  /** Goes up with everything the player builds, removes or undoes. */
  builds = 0;
  /** Day of the last closure warning, so closures are spread out. */
  lastClosureWarningDay = -1e9;
  readonly initialIndustryCount: number;
  tick = 0;
  /** Tiles whose look changed since the renderer last looked. */
  readonly dirty = new Set<number>();
  private currentMonth = 0;
  private undoStack: Snapshot[] = [];
  private nextStopId = 0;
  private nextDepotId = 0;
  private nextVehicleId = 0;

  constructor(map: GameMap) {
    this.map = map;
    this.rules = difficultyRules(map.settings?.difficulty ?? 'normal');
    this.finance = new Finance(this.rules);
    this.own = this.finance;
    const n = map.width * map.height;
    this.size = n;
    this.roads = new Uint8Array(n * 2);
    this.portal = new Uint8Array(n);
    this.signals = new Uint8Array(n);
    this.power = new Uint8Array(n);
    this.strokes = new Uint16Array(n);
    this.level = map.heights.slice();
    this.tunnelHeight = new Uint8Array(n);
    this.roadOwner = new Uint8Array(n);
    this.rails = new Uint8Array(n * 2);
    this.wires = new Uint8Array(n * 2);
    this.railReserved = new Int32Array(n * 2).fill(-1);
    this.stopAt = new Int32Array(n).fill(-1);
    this.depotAt = new Int32Array(n).fill(-1);
    this.industryStats = map.industries.map((ind) => newIndustryStats(industryInfo(ind.type).productionPerMonth));
    this.initialIndustryCount = map.industries.length;
    this.eventRng = new Rng(`${map.usedSeed}#events`);
    this.townCarry = map.towns.map(() => ({ passengers: 0, mail: 0 }));
    this.townStats = map.towns.map(() => newTownStats());
    this.townRng = new Rng(`${map.usedSeed}#towns`);
    this.subsidyRng = new Rng(`${map.usedSeed}#subsidies`);
    this.travelRng = new Rng(`${map.usedSeed}#travel`);
    this.contractRng = new Rng(`${map.usedSeed}#contracts`);
    this.rivalRng = new Rng(`${map.usedSeed}#rivals`);
    buildTownRoads(this);
    foundRivals(this, map.settings?.rivals ?? 0);
  }

  /** Days since 1 January 1930. */
  get day(): number {
    return this.tick / TICKS_PER_DAY;
  }

  get money(): number {
    return this.finance.money;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  // -------------------------------------------------------------------------
  // Simulation

  step(): void {
    this.tick++;
    if (this.tick % TICKS_PER_DAY === 0) this.daily();
    if (this.drawbridges.size > 0) updateDrawbridges(this);
    const occ = buildOccupancy(this);
    for (const v of this.vehicles) {
      const owner = v.owner ?? 0;
      if (owner !== this.actor) this.act(owner);
      if (v.model === 'train') updateTrain(this, v);
      else updateVehicle(this, v, occ);
    }
    if (this.actor !== 0) this.act(0);
  }

  private act(company: number): void {
    this.actor = company;
    this.finance = company === 0 ? this.own : this.rivals[company - 1]!.finance;
  }

  /** The name of the rival that acts right now. */
  get actorName(): string {
    return this.rivals[this.actor - 1]?.name ?? '';
  }

  /**
   * Lets a rival use the same actions as the player, with its own money. What it
   * builds is written into the undo snapshots, so undo only takes back the player's work.
   */
  as<T>(company: number, work: () => T): T {
    const before = company > 0 && this.undoStack.length > 0 ? this.snapshot(0) : null;
    const was = this.actor;
    this.act(company);
    try {
      return work();
    } finally {
      this.act(was);
      if (before) this.keepInUndo(before);
    }
  }

  private keepInUndo(before: Snapshot): void {
    for (let i = 0; i < this.size; i++) {
      const [was, now] = [before.roads[i]!, this.roads[i]!];
      const [ownerWas, owner] = [before.roadOwner[i]!, this.roadOwner[i]!];
      const other = this.map.terrain[i] !== before.terrain[i] || this.level[i] !== before.level[i] || this.stopAt[i] !== before.stopAt[i] || this.depotAt[i] !== before.depotAt[i];
      if (was === now && ownerWas === owner && !other) continue;
      for (const s of this.undoStack) {
        s.roads[i] = (s.roads[i]! | (now & ~was)) & ~(was & ~now);
        if (s.roads[i] === 0) s.roadOwner[i] = RoadOwner.None;
        // Where the rival built onto a road of the player that undo takes away, its own part stays.
        else if (ownerWas !== owner || s.roadOwner[i] === RoadOwner.None) s.roadOwner[i] = owner === RoadOwner.Player ? ownerOf(1) : owner;
        if (this.map.terrain[i] !== before.terrain[i]) s.terrain[i] = this.map.terrain[i]!;
        if (this.level[i] !== before.level[i]) s.level[i] = this.level[i]!;
        if (this.stopAt[i] !== before.stopAt[i]) s.stopAt[i] = this.stopAt[i]!;
        if (this.depotAt[i] !== before.depotAt[i]) s.depotAt[i] = this.depotAt[i]!;
      }
    }
  }

  /** Share of their speed that road vehicles reach in the weather. */
  get roadSpeed(): number {
    const day = Math.floor(this.day);
    if (day !== this.speedDay) {
      this.speedDay = day;
      this.speedNow = roadSpeedFactor(this.map, day);
    }
    return this.speedNow;
  }
  private speedDay = -1;
  private speedNow = 1;

  private daily(): void {
    produceDaily(this);
    powerDaily(this);
    dailyVehicleEvents(this);
    dailyLogs(this);
    dailyRivals(this);
    const month = monthIndex(this.day);
    if (month !== this.currentMonth) {
      this.monthly(month % 12 === 0);
      this.currentMonth = month;
    }
  }

  /** Month end: running costs, upkeep and interest; statistics roll over. */
  private monthly(newYear: boolean): void {
    const f = this.finance;
    for (const v of this.vehicles) {
      if (v.owner) continue;
      const cost = Math.round((this.runningCostOf(v) * this.modifiers.running) / 12);
      f.spend('running', cost);
      v.profitThisYear -= cost;
    }
    f.spend('maintenance', Math.round((this.infrastructureValue() * economy.maintenanceRate) / 12));
    f.chargeInterest();
    powerMonthly(this);
    f.rollMonth(newYear, dateOf(this.day - 1).year);
    rivalAccounts(this, newYear);
    for (const s of this.industryStats) {
      s.producedLastMonth = s.producedThisMonth;
      s.transportedLastMonth = s.transportedThisMonth;
      s.receivedLastMonth = s.receivedThisMonth;
      s.producedThisMonth = 0;
      s.transportedThisMonth = 0;
      s.receivedThisMonth = 0;
    }
    if (newYear) {
      for (const v of this.vehicles) {
        v.profitLastYear = v.profitThisYear;
        v.profitThisYear = 0;
      }
      rollLogs(this);
    }
    monthlyEvents(this);
    if (newYear) this.announceNewVehicles();
    monthlyTowns(this);
    monthlySubsidies(this);
    monthlyCompany(this);
    monthlyContracts(this, monthIndex(this.day));
    const result = checkGame(this);
    if (result) this.gameEvents.push(result);
  }

  /**
   * A town built on tile i: redraw it, and write the change into the undo
   * snapshots so undoing a player action never removes town streets.
   */
  townChanged(i: number): void {
    this.dirty.add(i);
    for (const s of this.undoStack) {
      s.roads[i] = this.roads[i]!;
      s.roadOwner[i] = this.roadOwner[i]!;
      s.terrain[i] = this.map.terrain[i]!;
    }
  }

  /**
   * A town street now runs across track or a road here. The tile becomes the
   * town's, so the street stays when the track or road is removed or undone.
   */
  townCrossed(i: number, bits: number): void {
    this.roads[i] = this.roads[i]! | bits;
    this.roadOwner[i] = RoadOwner.Town;
    this.dirty.add(i);
    for (const s of this.undoStack) {
      s.roads[i] = s.roads[i]! | bits;
      s.roadOwner[i] = RoadOwner.Town;
    }
  }

  /** Clears trees on a tile for building; felling near a town costs reputation. */
  private clearForBuilding(i: number): void {
    const t = this.map.terrain[i];
    if (t === Terrain.Forest || t === Terrain.Jungle) treesFelled(this, i);
    this.map.terrain[i] = Terrain.Grass;
  }

  /** A town near these tiles that refuses new stations, or null. */
  private refusingTown(tiles: readonly number[], kind: StopKind): string | null {
    if (this.actor > 0) return null;
    const { towns } = stopCatchment(this.map, { tiles: [...tiles], kinds: tiles.map(() => kind) });
    for (const id of towns) {
      const rep = this.townStats[id]!.reputation;
      if (rep < MIN_REPUTATION_FOR_STATIONS) {
        return `${this.map.towns[id]!.name} refuses new stations (reputation ${Math.round(rep)})`;
      }
    }
    return null;
  }

  /** The game year (1930 at the start). */
  get year(): number {
    return dateOf(this.day).year;
  }

  /** Whether a road vehicle model or locomotive can be bought this year. */
  isAvailable(model: RoadModelId | LocoId): boolean {
    const info = model in LOCOS ? LOCOS[model as LocoId] : MODELS[model as RoadModelId];
    return this.year >= info.fromYear;
  }

  /** Wagons sold from now on are of steel. */
  get steelWagons(): boolean {
    return this.year >= STEEL_FROM;
  }

  /** New Year: news about vehicles that can be bought from now on. */
  private announceNewVehicles(): void {
    const year = this.year;
    for (const m of Object.keys(MODELS) as RoadModelId[]) {
      if (MODELS[m].fromYear === year) this.addNews(`New vehicle: ${MODELS[m].name} is now for sale ${isPlaneModel(m) ? 'at airports' : isShipModel(m) ? 'in shipyards' : 'in road depots'}`, 'good');
    }
    if (STEEL_FROM === year) this.addNews('New wagons: steel wagons carry more and cost less to run. Trains can change to them in their depot', 'good');
    for (const l of LOCO_IDS) {
      if (LOCOS[l].fromYear === year) this.addNews(`New locomotive: ${LOCOS[l].name} (${LOCOS[l].speedKmh} km/h) is now for sale`, 'good');
    }
  }

  /** After victory or time up: carry on without a goal (bankruptcy still applies). */
  playOn(): void {
    if (this.status === 'won' || this.status === 'timeUp') this.status = 'free';
  }

  addNews(text: string, kind: NewsKind, tile?: number, quiet = false): void {
    this.news.push({ day: Math.floor(this.day), text, kind, tile: tile === undefined ? tile : this.surface(tile), quiet });
    if (!quiet) this.newsCount++;
    if (this.news.length > events.maxNews) this.news.shift();
  }

  /** Yearly running cost of a vehicle. */
  runningCostOf(v: Vehicle): number {
    return v.model === 'train' ? trainRunningCost(v) : MODELS[v.model].runningCost;
  }

  /** The map tile that a vehicle's tile is on or below. */
  surface(i: number): number {
    return above(this.size, i);
  }

  heightOf(i: number): number {
    if (i < this.size) return this.level[i]!;
    return twinOf(this.rails, i - this.size) ? this.level[i - this.size]! : this.tunnelHeight[i - this.size]!;
  }

  /** Direction bit from a tile to the next, also into and out of tunnels. */
  dirBetween(a: number, b: number): number {
    return dirBetween(this.map.width, this.surface(a), this.surface(b));
  }

  /** What a company's roads, stops and depots would cost to build again; for the player also track, bridges and lines. */
  infrastructureValue(company = 0): number {
    let value = 0;
    if (company > 0) {
      for (let i = 0; i < this.size; i++) {
        if (this.roadOwner[i] === ownerOf(company) && this.depotAt[i]! < 0) value += this.map.water[i] !== WaterKind.None ? costs.bridgePerTile : costs.roadPerTile;
      }
      for (const s of this.stops.values()) if (s.owner === company) for (const k of s.kinds) value += priceOf(k);
      for (const d of this.depots.values()) if (d.owner === company) value += costs.depot;
      return value;
    }
    for (let i = 0; i < this.size; i++) {
      if (this.power[i] !== 0) value += POWER.linePerTile;
      if (this.signals[i] !== 0) value += SIGNAL_PRICE;
      value += (this.wires[i]! + this.wires[i + this.size]!) * WIRE_PRICE;
      if (hasTransformer(this, i)) value += POWER.transformer;
      if (twinOf(this.rails, i)) value += costs.railPerTile;
      else if (deckOf(this, i)) value += costs.flyoverPerTile;
      else if (this.roads[i + this.size] !== 0 || this.rails[i + this.size] !== 0) value += costs.tunnelPerTile;
      const bridge = this.map.water[i] !== WaterKind.None;
      if (this.roadOwner[i] === RoadOwner.Player && this.depotAt[i]! < 0) {
        value += bridge ? costs.bridgePerTile : costs.roadPerTile;
      }
      if (this.rails[i] !== 0 && this.depotAt[i]! < 0) value += bridge ? costs.bridgePerTile : costs.railPerTile;
    }
    for (const s of this.stops.values()) {
      if (s.rig === undefined && !s.owner) for (const k of s.kinds) value += priceOf(k);
    }
    for (const d of this.depots.values()) if (!d.owner) value += d.kind === 'air' ? PLANES.airport : d.kind === 'ship' ? SHIPYARD_PRICE : costs.depot;
    return value;
  }

  /** Number of road vehicles and ships loading on a stop tile. */
  loadersAt(tile: number): number {
    let n = 0;
    for (const v of this.vehicles) if (v.loadingAt >= 0 && v.tile === tile && v.model !== 'train') n++;
    return n;
  }

  // -------------------------------------------------------------------------
  // Money

  borrow(): ActionResult {
    return this.finance.borrow()
      ? { ok: true, cost: 0 }
      : { ok: false, cost: 0, reason: 'You cannot borrow more' };
  }

  repay(): ActionResult {
    return this.finance.repay()
      ? { ok: true, cost: 0 }
      : { ok: false, cost: 0, reason: this.finance.loan === 0 ? 'You have no loan' : NOT_ENOUGH_MONEY };
  }

  // -------------------------------------------------------------------------
  // Construction

  planRoad(path: readonly number[]): RoadPlan {
    return planRoad(this, path);
  }

  buildRoad(path: readonly number[]): ActionResult {
    const plan = this.planRoad(path);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    if (plan.links.length === 0 && plan.raised.length === 0) return { ok: false, cost: 0, reason: 'The road is already there' };
    if (!this.finance.canAfford(plan.cost)) return { ok: false, cost: plan.cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(plan.cost);
    for (const [i, bit] of plan.links) {
      this.roads[i] = this.roads[i]! | bit;
      if (this.roadOwner[i] === RoadOwner.None) this.roadOwner[i] = ownerOf(this.actor);
      this.dirty.add(i);
    }
    for (const t of plan.tiles) {
      // Building a road clears trees and fields.
      if (this.map.water[t.index] === WaterKind.None) this.clearForBuilding(t.index);
      this.level[t.index] = t.level;
      this.dirty.add(t.index);
    }
    this.raise(plan.raised);
    this.finance.spend('construction', plan.cost);
    return { ok: true, cost: plan.cost };
  }

  planRail(path: readonly number[]): RoadPlan {
    return planRail(this, path);
  }

  buildRail(path: readonly number[]): ActionResult {
    const plan = this.planRail(path);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    const [twins, joins] = [plan.twins ?? [], plan.joins ?? []];
    if (plan.links.length + twins.length + joins.length + plan.raised.length === 0) return { ok: false, cost: 0, reason: 'The track is already there' };
    if (joins.some((i) => onItsWay(this, i + this.size))) return { ok: false, cost: 0, reason: 'A train is using this track' };
    if (!this.finance.canAfford(plan.cost)) return { ok: false, cost: plan.cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(plan.cost);
    this.layTrack(plan);
    tidyWires(this);
    this.finance.spend('construction', plan.cost);
    return { ok: true, cost: plan.cost };
  }

  /** Lays the track of a plan that is allowed and paid for. */
  private layTrack(plan: RoadPlan): void {
    const path = plan.tiles.map((t) => t.index);
    const [twins, joins] = [plan.twins ?? [], plan.joins ?? []];
    recordStroke(this, path);
    for (const i of joins) {
      this.rails[i] = allSides(this.rails, i);
      this.rails[i + this.size] = 0;
    }
    for (const [i, sides] of twins) this.rails[i + this.size] = sides;
    for (const [i, bit] of plan.links) {
      this.rails[i] = this.rails[i]! | bit;
      this.dirty.add(i);
    }
    separateTracks(this, new Set(path.flatMap((i) => [i, ...this.around(i)])));
    for (const t of plan.tiles) {
      if (this.map.water[t.index] === WaterKind.None && this.roads[t.index] === 0) {
        this.clearForBuilding(t.index);
      }
      this.level[t.index] = t.level;
      this.dirty.add(t.index);
    }
    this.raise(plan.raised);
  }

  planFlyover(drag: readonly number[]): FlyoverPlan {
    return planFlyover(this, drag);
  }

  /** Builds a railway bridge with its ramps over track and roads. Track in line is lifted onto it. */
  buildFlyover(drag: readonly number[]): ActionResult {
    const plan = this.planFlyover(drag);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    if (!this.finance.canAfford(plan.cost)) return { ok: false, cost: plan.cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(plan.cost);
    for (const side of plan.sides) this.layTrack(side);
    const { dir, deck } = plan;
    const along = dir | dirInfo(dir).opposite;
    // Each ramp leads up to the deck.
    const tops = plan.sides.map((s) => s.tiles[s.tiles.length - 1]!.index);
    this.rails[tops[0]!] = this.rails[tops[0]!]! | dir;
    this.rails[tops[1]!] = this.rails[tops[1]!]! | dirInfo(dir).opposite;
    for (const i of deck) {
      if (this.roads[i] === 0) this.clearForBuilding(i);
      if ((this.rails[i]! & along) !== 0) {
        this.rails[i] = this.rails[i]! & ~along;
        this.strokes[i] = 0;
      }
      // Wires over the old track in this direction go up with it.
      if (this.wires[i] !== 0) this.wires[i + this.size] = 1;
      this.rails[i + this.size] = along;
      this.tunnelHeight[i] = plan.height;
      this.settle(i);
      this.dirty.add(i);
    }
    tidyWires(this);
    this.finance.spend('construction', plan.cost);
    return { ok: true, cost: plan.cost };
  }

  /** The tiles of a railway bridge with the ramps that were raised for it, or why it has to stay. */
  private bridgeParts(deck: readonly number[]): { tops: number[]; ramps: number[] } {
    const { width } = this.map;
    const along = deckOf(this, deck[0]!);
    const step = along === 10 ? 1 : width;
    const tops = [deck[0]! - step, deck[deck.length - 1]! + step];
    const ramps: number[] = [];
    for (const [k, way] of [-step, step].entries()) {
      for (let i = tops[k]!, n = 0; n < costs.flyoverClearance; i += way, n++) {
        const plain = i >= 0 && i < this.size && this.rails[i] !== 0 && (this.rails[i]! & ~along) === 0 && this.roads[i] === 0 && this.stopAt[i]! < 0;
        if (!plain || this.level[i]! <= this.map.heights[i]! || deckOf(this, i) !== 0) break;
        // The next bridge keeps its ramp.
        if (n > 0 && ontoDeck(this, i) !== 0) break;
        ramps.push(i);
      }
    }
    return { tops, ramps };
  }

  private removeFlyover(deck: readonly number[], parts: { tops: number[]; ramps: number[] }): void {
    const way = deck.length > 1 ? dirBetween(this.map.width, deck[0]!, deck[1]!) : deckOf(this, deck[0]!) === 10 ? 2 : 4;
    for (const i of deck) {
      this.rails[i + this.size] = 0;
      this.tunnelHeight[i] = 0;
      this.dirty.add(i);
    }
    for (const [k, bit] of [way, dirInfo(way).opposite].entries()) {
      const i = parts.tops[k]!;
      this.rails[i] = this.rails[i]! & ~bit;
      this.settle(i);
      this.dirty.add(i);
    }
    for (const i of parts.ramps) this.clearRailTile(i);
  }

  planSiding(drag: readonly number[]): SidingPlan {
    return planSiding(this, drag);
  }

  /** Builds a second track beside a straight one, with a switch at each end. */
  buildSiding(drag: readonly number[]): ActionResult {
    const plan = this.planSiding(drag);
    return plan.ok ? this.buildRail(plan.path) : { ok: false, cost: 0, reason: plan.reason };
  }

  planWires(drag: readonly number[]): WirePlan {
    return planWires(this, drag);
  }

  /** Hangs wires over the dragged track, or over all of it after a tap (see electric.ts). */
  buildWires(drag: readonly number[]): ActionResult {
    const plan = this.planWires(drag);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    if (!this.finance.canAfford(plan.cost)) return { ok: false, cost: plan.cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(plan.cost);
    for (const t of plan.tiles) {
      this.wires[t] = 1;
      this.dirty.add(this.surface(t));
    }
    this.finance.spend('construction', plan.cost);
    return { ok: true, cost: plan.cost };
  }

  /**
   * Places a signal for the trains going towards the nearest switch. Another tap
   * turns it round, a third makes it speak to trains from both sides, for free.
   */
  placeSignal(i: number): ActionResult {
    const reason = signalProblem(this, i);
    if (reason) return { ok: false, cost: 0, reason };
    const cost = this.signals[i] === 0 ? SIGNAL_PRICE : 0;
    if (cost > 0 && !this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(cost);
    this.signals[i] = nextSetting(this, i);
    this.dirty.add(i);
    this.finance.spend('construction', cost);
    return { ok: true, cost };
  }

  planPower(path: readonly number[]): PowerPlan {
    return planPower(this, path);
  }

  buildPower(path: readonly number[]): ActionResult {
    const plan = this.planPower(path);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    if (!this.finance.canAfford(plan.cost)) return { ok: false, cost: plan.cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(plan.cost);
    for (const [i, bit] of plan.links) {
      this.power[i] = this.power[i]! | bit;
      this.dirty.add(i);
    }
    this.finance.spend('construction', plan.cost);
    return { ok: true, cost: plan.cost };
  }

  /** A transformer station on a power line, so the line can supply more than one town. */
  placeTransformer(i: number): ActionResult {
    const reason = transformerProblem(this, i);
    if (reason) return { ok: false, cost: 0, reason };
    const cost = POWER.transformer;
    if (!this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(cost);
    this.power[i] = this.power[i]! | TRANSFORMER;
    this.dirty.add(i);
    this.finance.spend('construction', cost);
    return { ok: true, cost };
  }

  /** Builds the headquarters or moves it, for free (2x2 tiles from `corner`). */
  placeHeadquarters(corner: number): ActionResult {
    const reason = headquartersProblem(this, corner);
    if (reason) return { ok: false, cost: 0, reason };
    if (corner === this.company.headquarters) return { ok: false, cost: 0, reason: 'It already stands here' };
    this.saveUndo(0);
    setHeadquarters(this, corner);
    for (const i of footprint(this, corner)) this.clearForBuilding(i);
    return { ok: true, cost: 0 };
  }

  acceptContract(id: number): ActionResult {
    const reason = acceptContract(this, id);
    return reason ? { ok: false, cost: 0, reason } : { ok: true, cost: 0 };
  }

  /** The tile next to `i` in a direction, or -1 without one. */
  private stepFrom(i: number, bit: number): number {
    return bit === 0 ? -1 : i + dirInfo(bit).dx + dirInfo(bit).dy * this.map.width;
  }

  /** The tiles beside a tile. */
  private around(i: number): number[] {
    const { width } = this.map;
    return [i - width, i + width, ...(i % width > 0 ? [i - 1] : []), ...(i % width < width - 1 ? [i + 1] : [])].filter((n) => n >= 0 && n < this.size);
  }

  /** Raises the ground below roads and track; see earthworks.ts. */
  private raise(tiles: ReadonlyArray<readonly [tile: number, level: number]>): void {
    for (const [i, level] of tiles) this.setLevel(i, level);
  }

  private setLevel(i: number, level: number): void {
    if (this.level[i] === level) return;
    this.level[i] = level;
    this.dirty.add(i);
  }

  /** Back to the plain ground when nothing is built on a tile any more. */
  private settle(i: number): void {
    if (this.roads[i] === 0 && this.rails[i] === 0) this.setLevel(i, this.map.heights[i]!);
  }

  /** A tunnel from the foot of a hill in the direction of another tile. */
  planTunnel(kind: TunnelKind, start: number, towards: number): TunnelPlan {
    return planTunnel(this, kind, start, towards);
  }

  buildTunnel(kind: TunnelKind, start: number, towards: number): ActionResult {
    const plan = this.planTunnel(kind, start, towards);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    if (!this.finance.canAfford(plan.cost)) return { ok: false, cost: plan.cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(plan.cost);
    const layer = kind === 'road' ? this.roads : this.rails;
    const opposite = dirInfo(plan.dir).opposite;
    const h = this.map.heights[start]!;
    const last = plan.tiles.length - 1;
    plan.tiles.forEach((i, k) => {
      if (k > 0 && k < last) {
        layer[i + this.size] = plan.dir | opposite;
        this.tunnelHeight[i] = h;
        return;
      }
      this.portal[i] = k === 0 ? plan.dir : opposite;
      layer[i] = layer[i]! | this.portal[i]!;
      if (kind === 'road' && this.roadOwner[i] === RoadOwner.None) this.roadOwner[i] = RoadOwner.Player;
      this.clearForBuilding(i);
      this.dirty.add(i);
    });
    this.finance.spend('construction', plan.cost);
    return { ok: true, cost: plan.cost };
  }

  /** The tunnel behind an entrance, entrance to entrance (empty if there is none). */
  tunnelAt(entrance: number): number[] {
    return tunnelAt(this, entrance);
  }

  /** Fills in the tunnel behind an entrance. The entrances stay as the ends of a road or track. */
  private removeTunnel(entrance: number): void {
    const tiles = this.tunnelAt(entrance);
    const layer = this.rails[entrance]! & this.portal[entrance]! ? this.rails : this.roads;
    for (const i of tiles.slice(1, -1)) {
      layer[i + this.size] = 0;
      this.tunnelHeight[i] = 0;
    }
    for (const i of [tiles[0]!, tiles[tiles.length - 1]!]) {
      layer[i] = layer[i]! & ~this.portal[i]!;
      this.portal[i] = 0;
      if (layer[i] === 0 && layer === this.roads) this.roadOwner[i] = RoadOwner.None;
      this.dirty.add(i);
    }
  }

  /**
   * Turns 2–6 tiles of straight track into a platform. A platform right next
   * to (or in line with) an existing station joins that station.
   */
  planStation(drag: readonly number[]): StationPlan {
    const tiles = this.newPlatform(drag);
    if (tiles.length === 0 && drag.length > 0) return { ...planStation(this, drag), reason: 'Drag on past the end of the platform to make it longer' };
    const plan = planStation(this, tiles);
    const full = plan.ok ? this.stationFull(tiles) : null;
    return full ? { ...plan, ok: false, reason: full } : plan;
  }

  /** The tiles of a drag that would become new platform: it may begin or end on a platform that is made longer. */
  newPlatform(drag: readonly number[]): number[] {
    const has = (i: number): boolean => this.stopAt[i]! >= 0 && this.rails[i] !== 0;
    let [a, b] = [0, drag.length];
    while (a < b && has(drag[a]!)) a++;
    while (b > a && has(drag[b - 1]!)) b--;
    return drag.slice(a, b);
  }

  /** Tiles where one more platform tile can be added to a station, or why there are none. */
  extensions(stopId: number): { tiles: number[]; reason: string } {
    const stop = this.stops.get(stopId);
    const { width } = this.map;
    const tiles = new Set<number>();
    let reason = '';
    for (const t of stop ? tilesOf(stop, 'rail') : []) {
      const axis = this.rails[t]! & 10 ? 10 : 5;
      for (const d of DIRS) {
        const n = t + d.dx + d.dy * width;
        if (n < 0 || n >= this.size || dirBetween(width, t, n) === 0 || (this.stopAt[n]! >= 0 && this.rails[n] !== 0)) continue;
        const plan = this.planStation([n]);
        if (plan.ok) tiles.add(n);
        else if (axis & d.bit) reason ||= plan.reason ?? '';
      }
    }
    return { tiles: [...tiles], reason };
  }

  /** Names of the stations that new stop tiles here would become part of. */
  joins(tiles: readonly number[]): string[] {
    return fitting(touching(this, tiles), tiles.length).map((s) => s.name);
  }

  private stationFull(tiles: readonly number[]): string | null {
    const near = touching(this, tiles);
    if (near.length === 0 || fitting(near, tiles.length).length > 0) return null;
    return `${near[0]!.name} would get too big (at most ${MAX_STATION_TILES} tiles) – leave a gap to start a new station`;
  }

  /** Adds stop tiles, making one station of them and the stations they touch. */
  private addStop(tiles: readonly number[], kind: StopKind): ActionResult['reason'] {
    const near = fitting(touching(this, tiles), tiles.length);
    const hadRail = near.some((s) => hasKind(s, 'rail'));
    const kinds = tiles.map(() => kind);
    let stop: Stop;
    if (near.length > 0) {
      stop = near.length > 1 ? mergeStops(this, near) : near[0]!;
      stop.tiles = [...stop.tiles, ...tiles];
      stop.kinds = [...stop.kinds, ...kinds];
      Object.assign(stop, stopCatchment(this.map, stop));
      if ((kind === 'rail' && !hadRail) || (kind === 'air' && !stop.kinds.includes('rail'))) stop.name = this.stopName(tiles[0]!, kind, stop.industries, stop);
    } else {
      const reach = stopCatchment(this.map, { tiles: [...tiles], kinds });
      stop = { id: this.nextStopId++, tile: tiles[0]!, tiles: [...tiles], kinds, name: this.stopName(tiles[0]!, kind, reach.industries), waiting: {}, ...reach, ...this.mark() };
      this.stops.set(stop.id, stop);
    }
    for (const t of tiles) this.stopAt[t] = stop.id;
    // The whole station: its other platforms may get a roof or a new place for the house.
    for (const t of stop.tiles) this.dirty.add(t);
    return near.length > 0 ? `now part of ${stop.name}` : undefined;
  }

  /** Marks something new as a rival's when one acts. */
  private mark(): { owner?: number } {
    return this.actor > 0 ? { owner: this.actor } : {};
  }

  /** The name of the rival a tile belongs to, by its stop, depot or road, or null. */
  rivalAt(i: number): string | null {
    const id = this.stops.get(this.stopAt[i]!)?.owner ?? this.depots.get(this.depotAt[i]!)?.owner ?? this.roadOwner[i]! - RoadOwner.Player;
    return id > 0 ? (this.rivals[id - 1]?.name ?? null) : null;
  }

  /** Stops go on town streets, on the company's own roads and on those of a bankrupt company. */
  mayStopOn(i: number): boolean {
    const owner = this.roadOwner[i]!;
    return owner === RoadOwner.Town || owner === ownerOf(this.actor) || (owner > RoadOwner.Player && (this.rivals[owner - RoadOwner.Player - 1]?.closed ?? true));
  }

  /** A rival gives up a stop. */
  withdraw(stopId: number): void {
    const stop = this.stops.get(stopId);
    if (!stop || (stop.owner ?? 0) !== this.actor) return;
    this.builds++;
    for (const t of [...stop.tiles]) this.removeStop(t);
  }

  /** A rival gives up a depot (when no vehicle belongs to it any more). */
  withdrawDepot(depotId: number): void {
    const depot = this.depots.get(depotId);
    if (!depot || (depot.owner ?? 0) !== this.actor || this.vehiclesIn(depotId).length > 0) return;
    this.builds++;
    this.depots.delete(depotId);
    this.depotAt[depot.tile] = -1;
    this.clearRoadTile(depot.tile);
  }

  /** Other stations that could become one with this one. */
  joinable(stopId: number): Stop[] {
    const stop = this.stops.get(stopId);
    return stop ? joinable(this, stop) : [];
  }

  /** Makes one station of this one and those next to it. Free; routes follow along. */
  joinStations(stopId: number): ActionResult {
    const others = this.joinable(stopId);
    if (others.length === 0) return { ok: false, cost: 0, reason: 'There is no station next to this one that can join it' };
    this.saveUndo(0);
    const stop = mergeStops(this, [this.stops.get(stopId)!, ...others]);
    this.replanAfterMerge();
    return { ok: true, cost: 0, reason: stop.name };
  }

  /** Vehicles whose whole route became one station have nowhere to go. */
  private replanAfterMerge(): void {
    for (const v of this.vehicles) if (v.orders.length === 1 && v.model !== 'train' && v.state !== 'servicing') planToTarget(this, v);
  }

  placeStation(drag: readonly number[]): ActionResult {
    const plan = this.planStation(drag);
    const tiles = this.newPlatform(drag);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    const cost = plan.cost;
    const refused = this.refusingTown(tiles, 'rail');
    if (refused) return { ok: false, cost: 0, reason: refused };
    if (!this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(cost);
    // Lay any missing track first (a platform dragged past the end of a line).
    recordStroke(this, tiles.length > 1 ? tiles : []);
    for (const [i, bit] of plan.track!.links) {
      this.rails[i] = this.rails[i]! | bit;
      this.dirty.add(i);
    }
    for (const t of tiles) {
      if (this.map.water[t] === WaterKind.None) this.clearForBuilding(t);
    }
    for (const t of plan.track!.tiles) this.level[t.index] = t.level;
    this.raise(plan.track!.raised);
    const reason = this.addStop(tiles, 'rail');
    this.replanAfterMerge();
    this.finance.spend('construction', cost);
    return { ok: true, cost, reason };
  }

  /** True when the track on tiles a and b connects them. */
  private railsLinked(a: number, b: number): boolean {
    const d = dirBetween(this.map.width, a, b);
    return d !== 0 && (this.rails[a]! & d) !== 0;
  }

  /** Length in tiles of the longest straight platform of a station. */
  longestPlatform(stop: Stop): number {
    if (!hasKind(stop, 'rail')) return Infinity;
    const { width } = this.map;
    const platforms = tilesOf(stop, 'rail');
    const set = new Set(platforms);
    // A platform tile's track runs along one axis; the last tile of a line has
    // track on one side only.
    const axisOf = (i: number): number => {
      const bits = this.rails[i]!;
      return bits === 0 ? 0 : (bits & (DIRS[0]!.bit | DIRS[2]!.bit)) !== 0 ? 1 : 2;
    };
    let best = 0;
    for (const t of platforms) {
      const axis = axisOf(t);
      if (axis === 0) continue;
      const step = axis === 1 ? width : 1;
      const linked = (a: number, b: number): boolean => set.has(b) && axisOf(b) === axis && this.railsLinked(a, b);
      if (linked(t, t - step)) continue; // not the start
      let len = 1;
      while (linked(t + step * (len - 1), t + step * len)) len++;
      best = Math.max(best, len);
    }
    return best;
  }

  /** Removes the player's roads, stops and depots on the given tiles. */
  demolish(tiles: readonly number[]): ActionResult {
    const snapshot = this.snapshot(0);
    let removed = 0;
    let reason: string | undefined;
    const busy = new Set<number>();
    for (const v of this.vehicles) {
      if (v.flight || (isShip(v) && (v.state === 'servicing' || v.state === 'idle'))) continue;
      if (v.model === 'train') {
        if (v.state === 'servicing' || v.state === 'idle') busy.add(v.tile);
        continue;
      }
      busy.add(v.tile);
      const next = v.path[v.pathIndex + 1];
      if (v.state === 'driving' && next !== undefined) busy.add(next);
    }

    const own = (i: number): boolean => this.roadOwner[i] === RoadOwner.Player || this.rails[i] !== 0 || this.depotAt[i]! >= 0 || this.stopAt[i]! >= 0;
    const trainOn = (i: number): boolean => {
      const second = i + this.size;
      if (this.railReserved[i]! >= 0) return true;
      if (twinOf(this.rails, i) && (this.railReserved[second]! >= 0 || busy.has(second))) return true;
      // Of two tracks side by side on the next tile, the one that leads here goes as well.
      return DIRS.some((d) => {
        const n = i + d.dx + d.dy * this.map.width;
        if ((allSides(this.rails, i) & d.bit) === 0 || !twinOf(this.rails, n)) return false;
        const on = (this.rails[n]! & d.opposite) !== 0 ? n : n + this.size;
        return this.railReserved[on]! >= 0 || busy.has(on);
      });
    };
    const inUse = (i: number): boolean => busy.has(i) || trainOn(i);
    const wanted = new Set(tiles);
    /** Tiles where a bridge was taken away just now. */
    const gone = new Set<number>();
    for (const i of wanted) {
      if (i < 0 || i >= this.size) continue;
      // A tap takes the signal and leaves the track, also with trains on it.
      if (tiles.length === 1 && this.signals[i] !== 0) {
        this.signals[i] = 0;
        this.dirty.add(i);
        removed++;
        continue;
      }
      // A railway bridge goes as a whole with its ramps; what runs below it stays.
      const deck = deckAt(this, deckOf(this, i) ? i : this.stepFrom(i, ontoDeck(this, i)));
      if (deck.length > 0) {
        const parts = this.bridgeParts(deck);
        if ([...deck.map((t) => t + this.size), ...parts.ramps, ...parts.tops].some((t) => onItsWay(this, t))) {
          reason ??= 'A train is using this bridge';
          continue;
        }
        this.removeFlyover(deck, parts);
        for (const t of [...deck, ...parts.ramps]) gone.add(t);
        removed++;
        continue;
      }
      if (gone.has(i)) continue;
      // A power line over the player's road stays until the road is gone.
      if (this.power[i] !== 0 && !own(i)) {
        // A transformer station goes first and leaves the line.
        if (hasTransformer(this, i) && this.power[i] !== TRANSFORMER) {
          this.power[i] = this.power[i]! & ~TRANSFORMER;
          this.dirty.add(i);
        } else cutPower(this, i);
        removed++;
        continue;
      }
      if (this.actor === 0 && (this.stops.get(this.stopAt[i]!)?.owner || this.depots.get(this.depotAt[i]!)?.owner)) {
        reason ??= `This belongs to ${this.rivalAt(i)}`;
        continue;
      }
      const airport = airportAt(this, i);
      if (airport) {
        const why = this.demolishAirport(airport);
        if (why) reason ??= why;
        else removed++;
        continue;
      }
      if (this.quays.has(i)) {
        const why = this.demolishQuay(i);
        if (why) reason ??= why;
        else removed++;
        continue;
      }
      // A bridge goes as a whole.
      const span = bridgeAt(this, i);
      if (span.some(inUse)) {
        reason ??= 'A vehicle is on the bridge';
        continue;
      }
      for (const t of span) {
        wanted.add(t);
        this.level[t] = this.map.heights[t]!;
        this.dirty.add(t);
      }
      const hasStuff = this.roads[i] !== 0 || this.rails[i] !== 0 || this.depotAt[i]! >= 0;
      if (hasStuff && inUse(i)) {
        reason ??= trainOn(i) ? 'A train is using this track' : 'A vehicle is in the way';
        continue;
      }
      if (this.portal[i] !== 0) {
        const inside = this.tunnelAt(i).map((t) => t + this.size);
        if (inside.some((t) => busy.has(t) || this.railReserved[t]! >= 0)) {
          reason ??= 'A vehicle is in the tunnel';
          continue;
        }
        this.removeTunnel(i);
        removed++;
      }
      if (this.depotAt[i]! >= 0) {
        const id = this.depotAt[i]!;
        if (this.vehicles.some((v) => v.depotId === id)) {
          reason ??= 'Sell or move this depot’s vehicles first';
          continue;
        }
        const rail = this.depots.get(id)?.kind === 'rail';
        this.depots.delete(id);
        this.depotAt[i] = -1;
        if (rail) this.clearRailTile(i);
        else this.clearRoadTile(i);
        removed++;
        continue;
      }
      if (this.stopAt[i]! >= 0) {
        const wasStation = this.rails[i] !== 0;
        this.removeStop(i);
        removed++;
        if (wasStation) continue; // the track stays; demolish again to remove it
      }
      if (this.rails[i] !== 0) {
        this.clearRailTile(i);
        removed++;
        continue;
      }
      if (this.roadOwner[i] !== RoadOwner.Town && this.mayStopOn(i)) {
        this.clearRoadTile(i);
        removed++;
      } else if (this.roadOwner[i] === RoadOwner.Town && this.stopAt[i]! < 0) {
        reason ??= 'Town roads cannot be demolished';
      } else if (this.roadOwner[i]! > RoadOwner.Player) {
        reason ??= `This road belongs to ${this.rivalAt(i)}`;
      }
    }

    if (tiles.some((i) => this.map.occupant[i] === Occupant.Headquarters)) reason ??= 'Your headquarters can only be moved: ☰ → Company';
    if (removed === 0) return { ok: false, cost: 0, reason: reason ?? 'Nothing to demolish here' };
    this.pushUndo(snapshot);
    tidyWires(this);
    // Signals beside track that is no longer straight go as well.
    for (let i = 0; i < this.size; i++) if (this.signals[i] !== 0 && signalProblem(this, i)) this.signals[i] = 0;
    for (const v of this.vehicles) {
      // The end of the way is no longer a stop, or the station lost its last part for this vehicle.
      const lost = isRoadVehicle(v) && v.state === 'driving' && !v.goingToDepot && this.stopAt[v.path[v.path.length - 1]!]! < 0;
      if (lost || v.orders.some((o) => !this.stopFits(o.stopId, v.model))) {
        if (v.loadingAt >= 0 && !this.stops.has(v.loadingAt)) v.loadingAt = -1;
        planToTarget(this, v);
      }
    }
    return { ok: true, cost: 0, reason };
  }

  /** Builds a warehouse for trucks beside a road (see warehouses.ts); a tapped road gets it on its free side. */
  placeWarehouse(at: number): ActionResult {
    const plan = planWarehouse(this, at);
    if ('reason' in plan) return { ok: false, cost: 0, reason: plan.reason };
    const { tile, road, dir, up, cost } = plan;
    const refused = this.refusingTown([tile], 'truck') ?? this.stationFull([tile]);
    if (refused) return { ok: false, cost: 0, reason: refused };
    if (!this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(cost);
    this.roads[tile] = dir.bit;
    this.roads[road] = this.roads[road]! | dir.opposite;
    this.roadOwner[tile] = ownerOf(this.actor);
    this.clearForBuilding(tile);
    if (up > 0) this.setLevel(tile, this.level[road]!);
    const reason = this.addStop([tile], 'truck');
    const stop = this.stops.get(this.stopAt[tile]!)!;
    stop.sheds = [...(stop.sheds ?? []), tile];
    this.dirty.add(road);
    this.replanAfterMerge();
    this.finance.spend('construction', cost);
    return { ok: true, cost, reason };
  }

  placeStop(i: number, kind: StopKind = 'bus'): ActionResult {
    if (i < 0 || i >= this.size) return { ok: false, cost: 0, reason: 'Outside the map' };
    if (this.stopAt[i]! >= 0) return { ok: false, cost: 0, reason: 'There is already a stop here' };
    if (this.roads[i] === 0 || this.depotAt[i]! >= 0) {
      return { ok: false, cost: 0, reason: 'Stops must be placed on a road' };
    }
    if (this.rails[i] !== 0) return { ok: false, cost: 0, reason: 'Not on a level crossing' };
    // Everybody drives on all roads, but nobody stops on those of others.
    if (!this.mayStopOn(i)) return { ok: false, cost: 0, reason: `This road belongs to ${this.rivalAt(i) ?? 'another company'}` };
    if (deckOf(this, i) !== 0) return { ok: false, cost: 0, reason: 'Not below a bridge' };
    if (this.map.water[i] !== WaterKind.None) return { ok: false, cost: 0, reason: 'Not on a bridge' };
    if (this.portal[i] !== 0) return { ok: false, cost: 0, reason: 'Not in a tunnel entrance' };
    const bits = this.roads[i]!;
    const deadEnd = bits !== 0 && (bits & (bits - 1)) === 0;
    if (!isStraightRoad(bits) && !deadEnd) {
      return { ok: false, cost: 0, reason: 'Stops go on a straight piece of road or at the end of a road' };
    }
    const cost = priceOf(kind);
    const refused = this.refusingTown([i], kind) ?? this.stationFull([i]);
    if (refused) return { ok: false, cost: 0, reason: refused };
    if (!this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(cost);
    const reason = this.addStop([i], kind);
    this.replanAfterMerge();
    this.finance.spend('construction', cost);
    return { ok: true, cost, reason };
  }

  /** Where a harbour or shipyard would go after a tap here, or why not. */
  planQuay(tapped: number): QuayPlan {
    return planQuay(this, tapped);
  }

  /** Builds a harbour in the water at the coast. It joins the station it touches. */
  placeHarbour(tapped: number): ActionResult {
    const plan = this.planQuay(tapped);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    const refused = this.refusingTown([plan.tile], 'dock') ?? this.stationFull([plan.tile]);
    if (refused) return { ok: false, cost: 0, reason: refused };
    const cost = priceOf('dock');
    if (!this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(cost);
    this.quays.set(plan.tile, plan.dir);
    const reason = this.addStop([plan.tile], 'dock');
    this.replanAfterMerge();
    this.finance.spend('construction', cost);
    return { ok: true, cost, reason };
  }

  /** Builds a shipyard, where ships are bought and serviced. */
  placeShipyard(tapped: number): ActionResult {
    const plan = this.planQuay(tapped);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    const cost = SHIPYARD_PRICE;
    if (!this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(cost);
    this.quays.set(plan.tile, plan.dir);
    const id = this.nextDepotId++;
    this.depots.set(id, { id, tile: plan.tile, kind: 'ship' });
    this.depotAt[plan.tile] = id;
    this.dirty.add(plan.tile);
    this.finance.spend('construction', cost);
    return { ok: true, cost };
  }

  /** Builds an airport around a tapped tile. It joins the station it touches. */
  placeAirport(tapped: number): ActionResult {
    if (dateOf(this.day).year < FIRST_FLIGHT) return { ok: false, cost: 0, reason: `The first planes come in ${FIRST_FLIGHT}` };
    const plan = planAirport(this, tapped);
    if (!plan.ok) return { ok: false, cost: 0, reason: plan.reason };
    const stand = terminalTiles(this, plan.site);
    const refused = this.refusingTown(stand, 'air') ?? this.stationFull(stand);
    if (refused) return { ok: false, cost: 0, reason: refused };
    if (!this.finance.canAfford(plan.cost)) return { ok: false, cost: plan.cost, reason: NOT_ENOUGH_MONEY };
    this.saveUndo(plan.cost);
    const airport: Airport = { id: this.nextDepotId++, ...plan.site };
    for (const i of plan.tiles) {
      this.clearForBuilding(i);
      this.setLevel(i, plan.level);
    }
    this.airports.set(airport.id, airport);
    occupyAirport(this, airport, true);
    const hangar = hangarTile(this, airport);
    this.depots.set(airport.id, { id: airport.id, tile: hangar, kind: 'air' });
    this.depotAt[hangar] = airport.id;
    const reason = this.addStop(stand, 'air');
    this.replanAfterMerge();
    this.finance.spend('construction', plan.cost);
    return { ok: true, cost: plan.cost, reason };
  }

  /** Removes an airport; returns why it has to stay, if so. */
  private demolishAirport(airport: Airport): string | null {
    if (this.vehiclesIn(airport.id).length > 0) return 'Sell this airport’s planes first';
    if (planeUsing(this, airport.id)) return 'A plane is at this airport';
    for (const t of terminalTiles(this, airport)) this.removeStop(t);
    this.depotAt[hangarTile(this, airport)] = -1;
    this.depots.delete(airport.id);
    occupyAirport(this, airport, false);
    this.airports.delete(airport.id);
    for (const t of airportTiles(this, airport)) this.setLevel(t, this.map.heights[t]!);
    return null;
  }

  /** Removes a harbour or shipyard; returns why it has to stay, if so. */
  private demolishQuay(i: number): string | null {
    const stop = this.stops.get(this.stopAt[i]!);
    if (stop?.rig !== undefined) return 'The oil platform is not yours';
    const id = this.depotAt[i]!;
    if (id >= 0) {
      if (this.vehicles.some((v) => v.depotId === id)) return 'Sell or move this shipyard’s ships first';
      this.depots.delete(id);
      this.depotAt[i] = -1;
    } else {
      if (shipAt(this, berthOf(this, i))) return 'A ship is in the harbour';
      this.removeStop(i);
    }
    this.quays.delete(i);
    this.dirty.add(i);
    return null;
  }

  /** The number for a new stop. */
  takeStopId(): number {
    return this.nextStopId++;
  }

  /** A stop has gone without the player's doing: vehicles look for another way, and undo does not bring it back. */
  forgetStop(id: number): void {
    for (const v of this.vehicles) {
      if (v.loadingAt === id) v.loadingAt = -1;
      if (v.orders.some((o) => o.stopId === id)) planToTarget(this, v);
    }
  }

  placeDepot(i: number, kind: 'road' | 'rail' = 'road'): ActionResult {
    const { map } = this;
    const layer = kind === 'rail' ? this.rails : this.roads;
    const { width, height } = map;
    if (i < 0 || i >= this.size) return { ok: false, cost: 0, reason: 'Outside the map' };
    if (map.water[i] !== WaterKind.None) return { ok: false, cost: 0, reason: 'Cannot build on water' };
    if (map.occupant[i] !== Occupant.None || this.roads[i] !== 0 || this.rails[i] !== 0 || this.depotAt[i]! >= 0 || hasTransformer(this, i) || deckOf(this, i) !== 0) {
      return { ok: false, cost: 0, reason: 'Something is in the way' };
    }
    const x = i % width;
    const y = (i - x) / width;
    // The way in is where the ground needs the least raising.
    let best: { d: (typeof DIRS)[number]; n: number; up: number } | null = null;
    for (const d of DIRS) {
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const n = ny * width + nx;
      if (layer[n] === 0 || this.depotAt[n]! >= 0 || isWarehouse(this, n)) continue;
      if (map.water[n] !== WaterKind.None) continue;
      const up = this.level[n]! - map.heights[i]!;
      if (up > costs.maxRaise || -up > costs.maxRoadClimb) continue;
      // Track into a crossing, bridge or platform must stay straight.
      if (kind === 'rail' && (this.roads[n] !== 0 || this.stopAt[n]! >= 0 || this.signals[n] !== 0)) continue;
      if (kind === 'road' && this.rails[n] !== 0) continue;
      if (this.portal[n] !== 0 || deckOf(this, n) !== 0 || ontoDeck(this, n) !== 0) continue;
      if (!best || Math.abs(up) < Math.abs(best.up)) best = { d, n, up };
    }
    if (best) {
      const { d, n, up } = best;
      const price = (kind === 'rail' ? costs.trainDepot : costs.depot) + Math.max(0, up) * costs.raisePerStep;
      if (!this.finance.canAfford(price)) {
        return { ok: false, cost: price, reason: NOT_ENOUGH_MONEY };
      }
      this.saveUndo(price);
      layer[i] = d.bit;
      layer[n] = layer[n]! | d.opposite;
      if (kind === 'road') this.roadOwner[i] = ownerOf(this.actor);
      const id = this.nextDepotId++;
      this.depots.set(id, { id, tile: i, kind, ...this.mark() });
      this.depotAt[i] = id;
      this.clearForBuilding(i);
      // Level with the road or track it stands beside.
      if (up > 0) this.setLevel(i, this.level[n]!);
      this.dirty.add(i);
      this.dirty.add(n);
      this.finance.spend('construction', price);
      return { ok: true, cost: price };
    }
    if (kind === 'rail' && this.around(i).some((n) => this.signals[n] !== 0)) return { ok: false, cost: 0, reason: 'A signal is in the way – remove it first' };
    return { ok: false, cost: 0, reason: kind === 'rail' ? 'Train depots must be next to track' : 'Depots must be next to a road' };
  }

  // -------------------------------------------------------------------------
  // Vehicles

  /** Vehicles that belong to a depot. */
  vehiclesIn(depotId: number): Vehicle[] {
    return this.vehicles.filter((v) => v.depotId === depotId);
  }

  /** Why a vehicle cannot be bought here, or null if it can. */
  buyProblem(depotId: number, model: ModelId, price?: number): string | null {
    const depot = this.depots.get(depotId);
    if (!depot) return 'No such depot';
    if (isShipModel(model) !== (depot.kind === 'ship')) return isShipModel(model) ? 'Ships are bought in shipyards' : 'Only ships are bought in shipyards';
    if (isPlaneModel(model) !== (depot.kind === 'air')) return isPlaneModel(model) ? 'Planes are bought at airports' : 'Only planes are bought at airports';
    if ((model === 'train') !== (depot.kind === 'rail')) {
      return model === 'train' ? 'Trains are bought in train depots' : 'Road vehicles are bought in road depots';
    }
    if (this.vehiclesIn(depotId).length >= DEPOT_CAPACITY) {
      return `This depot is full (${DEPOT_CAPACITY} vehicles) – build another depot`;
    }
    const cost = price ?? (model === 'train' ? trainPrice('passengers', 1) : MODELS[model].price);
    if (!this.finance.canAfford(cost)) return NOT_ENOUGH_MONEY;
    return null;
  }

  /** "Train 4": the next number no vehicle has had since the highest one still in use. */
  freeName(kind: string): string {
    const used = this.vehicles.filter((v) => (v.owner ?? 0) === this.actor && v.name.startsWith(`${kind} `)).map((v) => Number(v.name.slice(kind.length + 1)) || 0);
    return `${kind} ${Math.max(0, ...used) + 1}`;
  }

  /** Buys a vehicle in a depot. Trucks need the cargo they will carry. */
  buyVehicle(depotId: number, model: RoadModelId = 'bus', cargo?: CargoId): Vehicle | null {
    const depot = this.depots.get(depotId);
    const info = MODELS[model];
    if (!depot || !this.isAvailable(model) || this.buyProblem(depotId, model)) return null;
    const at = depot.kind === 'ship' ? berthOf(this, depot.tile) : depot.tile;
    const carried = cargo && info.cargo.includes(cargo) ? cargo : info.cargo[0]!;
    const id = this.nextVehicleId++;
    const v: Vehicle = {
      id,
      name: this.freeName(info.name),
      model,
      loco: 'kestrel',
      cargo: carried,
      capacity: info.capacity,
      depotId,
      orders: [],
      orderIndex: 0,
      state: 'idle',
      tile: at,
      path: [at],
      pathIndex: 0,
      progress: 0,
      waitTicks: 0,
      loadingAt: -1,
      arrivals: 0,
      lastStopId: -1,
      load: 0,
      loadFrom: -1,
      loadTick: 0,
      price: info.price,
      ...(isPlaneModel(model) ? { flight: newFlight(depotId) } : {}),
      ...(info.mail ? { mail: { cargo: 'mail', wagons: 0, capacity: info.mail, load: 0, loadFrom: -1, loadTick: 0 } } : {}),
      ...this.mark(),
      profitThisYear: 0,
      profitLastYear: 0,
      builtDay: this.day,
      reliability: 1,
      lastServiceDay: this.day,
      brokenTicks: 0,
      breakdowns: 0,
      goingToDepot: false,
      serviceRequested: false,
      wagons: 0,
      pendingWagons: 0,
      trail: [],
      stuckTicks: 0,
      stuckNotified: false,
    };
    this.vehicles.push(v);
    this.finance.spend('purchases', info.price);
    return v;
  }

  /** Buys a train: a locomotive and `wagons` wagons for one cargo; for passengers some of them can be mail vans. */
  buyTrain(depotId: number, cargo: CargoId, wagons: number, loco: LocoId = 'kestrel', mailVansWanted = 0): Vehicle | null {
    const depot = this.depots.get(depotId);
    const n = Math.max(1, Math.min(MAX_WAGONS, Math.round(wagons)));
    const mail = cargo === 'passengers' ? Math.max(0, Math.min(mostMailVans(n), mailVansWanted)) : 0;
    const steel = this.steelWagons;
    const price = trainPrice(cargo, n, loco, mail, steel);
    if (!depot || !this.isAvailable(loco) || this.buyProblem(depotId, 'train', price)) return null;
    const id = this.nextVehicleId++;
    const v: Vehicle = {
      id,
      name: this.freeName('Train'),
      model: 'train',
      loco,
      cargo,
      capacity: trainCapacity(cargo, n - mail, steel),
      depotId,
      orders: [],
      orderIndex: 0,
      state: 'idle',
      tile: depot.tile,
      path: [depot.tile],
      pathIndex: 0,
      progress: 0,
      waitTicks: 0,
      loadingAt: -1,
      arrivals: 0,
      lastStopId: -1,
      load: 0,
      loadFrom: -1,
      loadTick: 0,
      price,
      profitThisYear: 0,
      profitLastYear: 0,
      builtDay: this.day,
      reliability: 1,
      lastServiceDay: this.day,
      brokenTicks: 0,
      breakdowns: 0,
      goingToDepot: false,
      serviceRequested: false,
      wagons: n,
      pendingWagons: n,
      trail: [],
      stuckTicks: 0,
      stuckNotified: false,
    };
    if (steel) v.steel = true;
    setMailVans(v, mail);
    this.vehicles.push(v);
    this.finance.spend('purchases', price);
    return v;
  }

  /**
   * Asks for a train to get `wagons` wagons, and other cargo or mail vans if given. A train
   * on its route drives to its depot and is changed there; a train standing in
   * its depot is changed at once. Asking for what it has now cancels a pending
   * change.
   */
  changeWagons(vehicleId: number, wagons: number, cargo?: CargoId, mailVansWanted?: number, steelWanted?: boolean): ActionResult {
    const v = this.vehicles.find((x) => x.id === vehicleId);
    if (!v || v.model !== 'train') return { ok: false, cost: 0, reason: 'Only trains have wagons' };
    const n = Math.round(wagons);
    const carry = cargo ?? v.pendingCargo ?? v.cargo;
    if (n < 1 || n > MAX_WAGONS) return { ok: false, cost: 0, reason: `A train has 1–${MAX_WAGONS} wagons` };
    const mail = carry === 'passengers' ? Math.max(0, Math.min(mostMailVans(n), mailVansWanted ?? nextMailVans(v))) : 0;
    const steel = steelWanted ?? nextSteel(v);
    const ask = (): void => {
      v.pendingWagons = n;
      if (carry === v.cargo) delete v.pendingCargo;
      else v.pendingCargo = carry;
      if (mail === mailVans(v)) delete v.pendingMail;
      else v.pendingMail = mail;
      if (steel === !!v.steel) delete v.pendingSteel;
      else v.pendingSteel = steel;
    };
    if (n === v.wagons && carry === v.cargo && mail === mailVans(v) && steel === !!v.steel) {
      ask();
      return { ok: true, cost: 0 };
    }
    const need = trainLength(n);
    for (const o of v.orders) {
      const stop = this.stops.get(o.stopId);
      if (stop && this.longestPlatform(stop) < need) {
        return { ok: false, cost: 0, reason: `${n} wagons need ${need}-tile platforms – ${stop.name} is too short` };
      }
    }
    const cost = wagonChangeCost(v, n, carry, mail, steel);
    if (cost > 0 && !this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    if (!this.depots.has(v.depotId)) return { ok: false, cost: 0, reason: 'This train has no depot' };
    ask();
    if (inDepot(this, v) && (v.state === 'idle' || v.state === 'servicing' || v.state === 'lost')) {
      if (v.state !== 'servicing') applyWagonChange(this, v);
      return { ok: true, cost };
    }
    sendForService(this, v);
    return { ok: true, cost };
  }

  /** A short description of a train: "Kestrel + 4 open wagons". */
  trainDescription(v: Vehicle): string {
    const steel = v.steel === true;
    return `${LOCOS[v.loco].name} + ${v.wagons - mailVans(v)} × ${wagonName(v.cargo, steel)}${v.mail ? ` + ${v.mail.wagons} × ${wagonName('mail', steel)}` : ''}`;
  }

  /** Buys a bus (shorthand used by tests). */
  buyBus(depotId: number): Vehicle | null {
    return this.buyVehicle(depotId, 'bus');
  }

  /** Sends a vehicle to its depot for service. */
  serviceVehicle(vehicleId: number): ActionResult {
    const v = this.vehicles.find((x) => x.id === vehicleId);
    if (!v) return { ok: false, cost: 0, reason: 'No such vehicle' };
    return sendForService(this, v)
      ? { ok: true, cost: 0 }
      : { ok: false, cost: 0, reason: 'This vehicle has no depot' };
  }

  /** How many copies of a vehicle can be bought now, by room in the depots and by money. */
  maxCopies(v: Vehicle): { room: number; affordable: number } {
    return { room: roomForCopies(this, v).length, affordable: Math.max(0, Math.floor(this.finance.money / copyPrice(this, v))) };
  }

  /** Buys more of the same: same kind, cargo, wagons and route. They leave the depot one after the other. */
  copyVehicle(vehicleId: number, count: number): ActionResult & { ids: number[] } {
    const no = (reason: string): ActionResult & { ids: number[] } => ({ ok: false, cost: 0, reason, ids: [] });
    const v = this.vehicles.find((x) => x.id === vehicleId);
    if (!v) return no('No such vehicle');
    if (!this.depots.has(v.depotId)) return no('This vehicle has no depot');
    const room = roomForCopies(this, v);
    if (count < 1 || room.length < count) return no(room.length === 0 ? 'The depot is full – build another one' : `There is only room for ${room.length} more in the depots`);
    const cost = copyPrice(this, v) * count;
    if (!this.finance.canAfford(cost)) return { ...no(NOT_ENOUGH_MONEY), cost };
    const ids: number[] = [];
    for (let k = 0; k < count; k++) {
      const copy = v.model === 'train' ? this.buyTrain(room[k]!, v.pendingCargo ?? v.cargo, v.pendingWagons, v.loco, nextMailVans(v)) : this.buyVehicle(room[k]!, v.model, v.cargo);
      if (!copy) break;
      ids.push(copy.id);
      if (v.orders.length < 2) continue;
      copy.orders = v.orders.map((o) => ({ ...o }));
      copy.state = 'servicing';
      copy.waitTicks = 1 + k * COPY_GAP_TICKS;
    }
    return { ok: true, cost, ids };
  }

  /** Orders a new vehicle in place of this one: it drives to its depot, is swapped and goes on with its route. */
  replaceVehicle(vehicleId: number, to: Replacement): ActionResult {
    const v = this.vehicles.find((x) => x.id === vehicleId);
    if (!v) return { ok: false, cost: 0, reason: 'No such vehicle' };
    if (!replacements(this, v).includes(to)) return { ok: false, cost: 0, reason: 'It cannot be replaced with that' };
    if (!this.depots.has(v.depotId)) return { ok: false, cost: 0, reason: 'This vehicle has no depot' };
    if (isLoco(to) && isElectric(to) && v.orders.length > 1 && !routeWired(this, v)) return { ok: false, cost: 0, reason: `${v.name} first needs wires over its whole route: ⚡ → Rail wires` };
    const cost = replacementCost(v, to);
    if (!this.finance.canAfford(cost)) return { ok: false, cost, reason: NOT_ENOUGH_MONEY };
    v.replaceWith = to;
    if (v.state === 'servicing') return { ok: true, cost };
    if (v.state === 'idle' && (inShipyard(this, v) || this.depotAt[v.tile] === v.depotId)) applyReplacement(this, v);
    else sendForService(this, v);
    return { ok: true, cost };
  }

  /** The vehicle stays as it is after all. */
  keepVehicle(vehicleId: number): void {
    const v = this.vehicles.find((x) => x.id === vehicleId);
    if (v) delete v.replaceWith;
  }

  /** Gives all vehicles that share this one's route new orders. Those that do not fit keep theirs; `reason` says why. */
  setSharedRoute(vehicleId: number, route: readonly Order[]): ActionResult {
    const v = this.vehicles.find((x) => x.id === vehicleId);
    if (!v) return { ok: false, cost: 0, reason: 'No such vehicle' };
    const problems = onSameRoute(this, v).map((o) => {
      const heading = o.orders[o.orderIndex]?.stopId;
      const res = this.setRoute(o.id, route, Math.max(0, route.findIndex((x) => x.stopId === heading)));
      return res.ok ? null : `${o.name}: ${res.reason}`;
    }).filter((p) => p !== null);
    return problems.length > 0 ? { ok: false, cost: 0, reason: problems[0]! } : { ok: true, cost: 0 };
  }

  /** Sells a vehicle for part of its price. */
  sellVehicle(vehicleId: number): ActionResult {
    const k = this.vehicles.findIndex((v) => v.id === vehicleId);
    if (k < 0) return { ok: false, cost: 0, reason: 'No such vehicle' };
    const v = this.vehicles[k]!;
    const value = Math.round(v.price * economy.sellValueFraction);
    if (v.model === 'train') releaseAll(this, v);
    this.vehicles.splice(k, 1);
    this.finance.spend('purchases', -value);
    return { ok: true, cost: -value };
  }

  /**
   * Gives a vehicle its orders and sends it on its way. Accepts stop ids
   * (no full load) or orders, and which of them comes first. Stops must be of the kind the vehicle uses.
   */
  setRoute(vehicleId: number, route: readonly (number | Order)[], start = 0): ActionResult {
    const v = this.vehicles.find((x) => x.id === vehicleId);
    if (!v) return { ok: false, cost: 0, reason: 'No such vehicle' };
    const kind = stopKindFor(v.model);
    const orders = route
      .map((r) => (typeof r === 'number' ? { stopId: r, fullLoad: false } : { ...r }))
      .filter((o) => hasKind(this.stops.get(o.stopId), kind) && (this.stops.get(o.stopId)!.owner ?? 0) === (v.owner ?? 0));
    if (orders.length < 2) return { ok: false, cost: 0, reason: 'Choose at least two stops' };
    if (v.model === 'train') {
      const len = trainLength(Math.max(v.wagons, v.pendingWagons));
      for (const o of orders) {
        const st = this.stops.get(o.stopId)!;
        if (this.longestPlatform(st) < len) {
          return { ok: false, cost: 0, reason: `The train (${len} tiles) is longer than the platforms at ${st.name}` };
        }
      }
    }
    v.orders = orders;
    v.orderIndex = start < orders.length ? start : 0;
    v.loadingAt = -1;
    if (v.state === 'servicing') return { ok: true, cost: 0 }; // continues after the service
    if (v.model === 'train') {
      if (v.state === 'driving') releaseAhead(this, v);
      planTrain(this, v);
      return { ok: true, cost: 0 };
    }
    if (v.brokenTicks === 0) v.goingToDepot = v.serviceRequested && v.goingToDepot;
    planToTarget(this, v);
    return { ok: true, cost: 0 };
  }

  /** Whether a stop is the right kind for a vehicle model. */
  stopFits(stopId: number, model: ModelId): boolean {
    return hasKind(this.stops.get(stopId), stopKindFor(model));
  }

  // -------------------------------------------------------------------------
  // Undo

  undo(): boolean {
    const s = this.undoStack.pop();
    if (!s) return false;
    this.builds++;
    const changed = (a: ArrayLike<number>, b: ArrayLike<number>): void => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) this.dirty.add(this.surface(i));
    };
    changed(this.roads, s.roads);
    changed(this.rails, s.rails);
    changed(this.power, s.power);
    changed(this.signals, s.signals);
    changed(this.wires, s.wires);
    changed(this.map.terrain, s.terrain);
    for (let i = 0; i < this.size; i++) if (this.level[i] !== s.level[i]) this.dirty.add(i);
    changed(this.stopAt, s.stopAt);
    changed(this.depotAt, s.depotAt);
    this.roads.set(s.roads);
    this.rails.set(s.rails);
    this.power.set(s.power);
    this.strokes.set(s.strokes);
    this.portal.set(s.portal);
    this.signals.set(s.signals);
    this.wires.set(s.wires);
    this.level.set(s.level);
    this.tunnelHeight.set(s.tunnelHeight);
    this.roadOwner.set(s.roadOwner);
    this.map.terrain.set(s.terrain);
    this.stopAt.set(s.stopAt);
    this.depotAt.set(s.depotAt);
    // Back to where the headquarters was, unless a town has built there since.
    if (this.company.headquarters !== s.headquarters && (s.headquarters < 0 || headquartersProblem(this, s.headquarters) === null)) setHeadquarters(this, s.headquarters);
    // Stops that still exist keep the cargo waiting there now.
    const current = new Map(this.stops);
    let split = false;
    for (const st of [...current.values(), ...s.stops]) for (const t of st.tiles) this.dirty.add(t);
    const foreign = (x: { rig?: number; owner?: number }): boolean => x.rig !== undefined || x.owner !== undefined;
    const rigs = [...this.stops.values()].filter(foreign);
    const depots = [...this.depots.values()].filter(foreign);
    this.stops.clear();
    for (const p of this.airports.values()) occupyAirport(this, p, false);
    this.airports.clear();
    this.quays.clear();
    for (const [i, bit] of s.quays) this.quays.set(i, bit);
    for (const st of s.stops) {
      const now = current.get(st.id);
      if (!now) split = true;
      this.stops.set(st.id, { ...st, tiles: [...st.tiles], kinds: [...st.kinds], waiting: now ? now.waiting : { ...st.waiting }, bound: (now ?? st).bound?.map((g) => ({ ...g })) });
    }
    // Oil platforms and rivals come and go by themselves.
    for (const st of [...this.stops.values()].filter((x) => foreign(x) && !rigs.some((r) => r.id === x.id))) {
      this.stops.delete(st.id);
      this.quays.delete(st.tile);
      this.stopAt[st.tile] = -1;
    }
    for (const st of rigs) {
      this.stops.set(st.id, st);
      if (st.rig !== undefined) this.quays.set(st.tile, 4);
      for (const t of st.tiles) this.stopAt[t] = st.id;
    }
    if (split) this.undoMerge(s, current);
    this.depots.clear();
    for (const d of s.depots) if (!foreign(d)) this.depots.set(d.id, { ...d });
    for (const d of depots) this.depots.set(d.id, d);
    for (const p of s.airports) this.restoreAirport({ ...p });
    if (s.cost > 0) this.finance.spend('construction', -s.cost);
    // Vehicles left without a road or track under them are sold; the rest re-plan.
    for (let k = this.vehicles.length - 1; k >= 0; k--) {
      const v = this.vehicles[k]!;
      if (v.model === 'train') {
        const onTrack = [v.tile, ...v.trail].every((t) => this.rails[t] !== 0);
        if (!onTrack) this.sellVehicle(v.id);
        else if (v.state === 'driving') {
          releaseAhead(this, v);
          v.state = 'lost';
          v.waitTicks = 1;
        }
        continue;
      }
      const gone = v.flight ? !this.airports.has(v.depotId) : isShip(v) ? v.state === 'idle' && !this.depots.has(v.depotId) : this.roads[v.tile] === 0;
      if (gone) this.as(v.owner ?? 0, () => this.sellVehicle(v.id));
      else if (v.state !== 'idle') {
        if (v.loadingAt >= 0 && !this.stops.has(v.loadingAt)) v.loadingAt = -1;
        if (v.state !== 'loading' || v.loadingAt < 0) planToTarget(this, v);
      }
    }
    return true;
  }

  /** Undo: an airport is there again, unless somebody has built on its land since. */
  private restoreAirport(p: Airport): void {
    const tiles = airportTiles(this, p);
    if (tiles.every((t) => this.map.occupant[t] === Occupant.None && this.roads[t] === 0 && this.rails[t] === 0)) {
      this.airports.set(p.id, p);
      occupyAirport(this, p, true);
      return;
    }
    for (const t of terminalTiles(this, p)) this.removeStop(t);
    this.depotAt[hangarTile(this, p)] = -1;
    this.depots.delete(p.id);
    for (const t of tiles) this.setLevel(t, this.map.heights[t]!);
  }

  /** Gives stations that were one again their own cargo, and routes their own stops. */
  private undoMerge(s: Snapshot, merged: ReadonlyMap<number, Stop>): void {
    const lost = new Set(s.stops.filter((st) => !merged.has(st.id)).map((st) => st.id));
    for (const st of s.stops) {
      const joined = [...lost].some((id) => merged.get(st.id)?.tiles.includes(this.stops.get(id)!.tile));
      if (joined) Object.assign(this.stops.get(st.id)!, { waiting: { ...st.waiting }, bound: st.bound?.map((g) => ({ ...g })) });
    }
    for (const [id, orders] of s.orders) {
      const v = this.vehicles.find((x) => x.id === id);
      if (!v || !orders.some((o) => lost.has(o.stopId))) continue;
      v.orders = orders.map((o) => ({ ...o }));
      v.orderIndex %= Math.max(1, v.orders.length);
      if (v.loadingAt >= 0) v.loadingAt = this.stopAt[v.tile]!;
    }
  }

  /** Makes the latest action part of the one before it, so one undo takes back both. */
  joinUndo(): void {
    if (this.undoStack.length < 2) return;
    const last = this.undoStack.pop()!;
    this.undoStack[this.undoStack.length - 1]!.cost += last.cost;
  }

  private snapshot(cost: number): Snapshot {
    return {
      quays: [...this.quays],
      airports: [...this.airports.values()].map((p) => ({ ...p })),
      roads: this.roads.slice(),
      rails: this.rails.slice(),
      power: this.power.slice(),
      strokes: this.strokes.slice(),
      portal: this.portal.slice(),
      signals: this.signals.slice(),
      wires: this.wires.slice(),
      level: this.level.slice(),
      tunnelHeight: this.tunnelHeight.slice(),
      roadOwner: this.roadOwner.slice(),
      terrain: this.map.terrain.slice(),
      stopAt: this.stopAt.slice(),
      depotAt: this.depotAt.slice(),
      stops: [...this.stops.values()].map((s) => ({ ...s, tiles: [...s.tiles], kinds: [...s.kinds], waiting: { ...s.waiting }, bound: s.bound?.map((g) => ({ ...g })) })),
      depots: [...this.depots.values()].map((d) => ({ ...d })),
      orders: this.vehicles.map((v) => [v.id, v.orders.map((o) => ({ ...o }))]),
      headquarters: this.company.headquarters,
      cost,
    };
  }

  private pushUndo(s: Snapshot): void {
    this.builds++;
    if (this.actor > 0) return;
    this.undoStack.push(s);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
  }

  private saveUndo(cost: number): void {
    if (this.actor > 0) this.builds++;
    else this.pushUndo(this.snapshot(cost));
  }

  // -------------------------------------------------------------------------
  // Helpers

  private removeStop(i: number): void {
    const id = this.stopAt[i]!;
    const stop = this.stops.get(id);
    const shed = isWarehouse(this, i);
    this.stopAt[i] = -1;
    this.dirty.add(i);
    // Its way in goes with it.
    if (shed) this.clearRoadTile(i);
    if (stop && stop.tiles.length > 1) {
      // Remove one tile; the station lives on.
      const k = stop.tiles.indexOf(i);
      stop.tiles = stop.tiles.filter((_, j) => j !== k);
      stop.kinds = stop.kinds.filter((_, j) => j !== k);
      if (stop.sheds) stop.sheds = stop.sheds.filter((t) => t !== i);
      stop.tile = stop.tiles[0]!;
      for (const t of stop.tiles) this.dirty.add(t);
      Object.assign(stop, stopCatchment(this.map, stop));
      return;
    }
    this.stops.delete(id);
    for (const v of this.vehicles) if (v.loadingAt === id) v.loadingAt = -1;
  }

  /** Removes all track links of a tile, including the matching bits on neighbours. */
  private clearRailTile(i: number): void {
    const { width, height } = this.map;
    const x = i % width;
    const y = (i - x) / width;
    const sides = allSides(this.rails, i);
    for (const d of DIRS) {
      if ((sides & d.bit) === 0) continue;
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const n = ny * width + nx;
      cutSide(this, n, d.opposite);
      if (this.rails[n] === 0 && this.stopAt[n]! >= 0 && this.roads[n] === 0) this.removeStop(n);
      this.settle(n);
      this.dirty.add(n);
    }
    this.strokes[i] = 0;
    this.signals[i] = 0;
    this.rails[i] = 0;
    if (twinOf(this.rails, i)) this.rails[i + this.size] = 0;
    this.settle(i);
    this.dirty.add(i);
  }

  /** Removes all road links of a tile, including the matching bits on neighbours. */
  private clearRoadTile(i: number): void {
    const { width, height } = this.map;
    const x = i % width;
    const y = (i - x) / width;
    for (const d of DIRS) {
      if ((this.roads[i]! & d.bit) === 0) continue;
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const n = ny * width + nx;
      this.roads[n] = this.roads[n]! & ~d.opposite;
      if (this.roads[n] === 0 && this.roadOwner[n]! >= RoadOwner.Player) this.roadOwner[n] = RoadOwner.None;
      if (this.roads[n] === 0 && this.stopAt[n]! >= 0) this.removeStop(n);
      this.settle(n);
      this.dirty.add(n);
    }
    this.roads[i] = 0;
    this.roadOwner[i] = RoadOwner.None;
    this.settle(i);
    this.dirty.add(i);
  }

  private stopName(i: number, kind: StopKind, industries: number[], self?: Stop): string {
    const { width } = this.map;
    const x = i % width;
    const y = (i - x) / width;
    let best: { name: string; d: number } | null = null;
    for (const t of this.map.towns) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (!best || d < best.d) best = { name: t.name, d };
    }
    const town = best && best.d <= 24 ? best.name : 'Countryside';
    let base = town;
    if (kind === 'air') base = `${town} Airport`;
    else if (kind === 'dock') base = `${town} Harbour`;
    else if (kind === 'rail') base = `${town} Station`;
    else if (kind === 'truck') {
      const ind = industries[0] !== undefined ? this.map.industries[industries[0]] : undefined;
      base = ind ? `${town} ${industryInfo(ind.type).name}` : `${town} Freight`;
    }
    const taken = [...this.stops.values()].filter(
      (s) => s !== self && (s.owner ?? 0) === this.actor && (s.name === base || s.name.startsWith(`${base} `)),
    ).length;
    return taken === 0 ? base : `${base} ${taken + 1}`;
  }
}
