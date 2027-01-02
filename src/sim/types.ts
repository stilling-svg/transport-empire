/** Plain data types for things the player builds and runs. */
import type { CargoId, StopKind } from './cargo.ts';

export type { CargoId, StopKind };

/** People from one town who are bound for one station. */
export interface Travellers {
  /** Stop they want to get to. */
  to: number;
  /** Town they come from (-1 = unknown). */
  home: number;
  n: number;
}

/** Travellers on board: where they get off, and where and when they got on. */
export interface Riders extends Travellers {
  off: number;
  from: number;
  tick: number;
}

export interface Stop {
  id: number;
  /** First tile, for finding the stop on the map. */
  tile: number;
  /** All tiles of the stop: stops side by side are one station. */
  tiles: number[];
  /** What each of the tiles is: bus stop, loading bay, platform or harbour. */
  kinds: StopKind[];
  name: string;
  /** Cargo waiting to be picked up. */
  waiting: Partial<Record<CargoId, number>>;
  /** Industries (ids) and towns (ids) inside the catchment area. */
  industries: number[];
  towns: number[];
  /** Passengers who wait here, by where they want to go (see travel.ts). */
  bound?: Travellers[];
  /** Those of the tiles that are warehouses beside the road (see warehouses.ts). */
  sheds?: number[];
  /** The landing of an oil platform, with the platform's id: it comes and goes with it. */
  rig?: number;
  /** The rival it belongs to (missing = the player). */
  owner?: number;
}

export interface Depot {
  id: number;
  tile: number;
  kind: 'road' | 'rail' | 'ship' | 'air';
  owner?: number;
}

export type ModelId = 'bus' | 'wayfarer' | 'sunliner' | 'coach' | 'van' | 'dispatch' | 'express' | 'truck' | 'drover' | 'mammoth' | 'train' | ShipId | PlaneId;
export type ShipId = 'ferry' | 'gannet' | 'freighter' | 'albatross' | 'tanker' | 'puffin';
export type PlaneId = 'lapwing' | 'cormorant' | 'kittiwake';
/** Locomotive models (GDD 5.2). */
export type LocoId = 'kestrel' | 'heron' | 'falcon' | 'swift';

export interface Order {
  stopId: number;
  /** Wait at this stop until the vehicle is full. */
  fullLoad: boolean;
}

export type VehicleState = 'idle' | 'driving' | 'loading' | 'lost' | 'servicing';

/** Counts for finding out why a vehicle earns too little. */
export interface VehicleLog {
  days: number;
  /** Days spent waiting for a full load, waiting for a way, and broken down. */
  full: number;
  blocked: number;
  broken: number;
  /** Departures, how many of them empty, and the sum of how full the others were. */
  legs: number;
  empty: number;
  filled: number;
  /** Deliveries, and the sums of the share of the full price and of the distance. */
  deliveries: number;
  pace: number;
  distance: number;
}

/** Room for one cargo, and what is in it: where it was loaded (tile) and when (tick). */
export interface Hold {
  cargo: CargoId;
  capacity: number;
  load: number;
  loadFrom: number;
  loadTick: number;
}

/** Mail that goes along with the passengers: mail vans on a train or the mail room of a plane. */
export interface MailRoom extends Hold {
  /** Mail vans; they are counted in the train's `wagons` too. 0 for planes. */
  wagons: number;
}

/** An airport; `id` is that of its hangar in `depots`. (x, y) is the tile at the start of the runway. */
export interface Airport {
  id: number;
  x: number;
  y: number;
  /** Quarter turns (see airports.ts). */
  turn: number;
}

/** What a plane is doing between and at airports (see planes.ts). */
export interface Flight {
  phase: 'hangar' | 'stand' | 'wait' | 'takeoff' | 'air' | 'hold' | 'landing' | 'cross';
  /** The airport it is at, or on its way to when it is in the air. */
  airport: number;
  /** The airport it wants to go to. */
  to?: number;
  /** Its place in front of the terminal, or -1. */
  stand: number;
  /** The stand it rolls away from (-1: the hangar), while it does. */
  from?: number;
  /** Ticks left of the phase; while circling the ticks waited, and below zero while waiting for the runway. */
  ticks: number;
  /** Which way it uses the runway (1 or -1). */
  way: number;
  /** In the air: where it is, where it goes, and how far of the way it has come. */
  x: number;
  y: number;
  toX: number;
  toY: number;
  gone: number;
  far: number;
  /** Height of the flight in steps. */
  height: number;
  /** A fault found in the air: ticks of repair before the next start. */
  repair?: number;
}

export interface Vehicle {
  id: number;
  name: string;
  model: ModelId;
  cargo: CargoId;
  capacity: number;
  depotId: number;
  orders: Order[];
  /** Index into `orders` of the stop the vehicle is heading for (or loading at). */
  orderIndex: number;
  state: VehicleState;
  /** Current tile index. */
  tile: number;
  /** Planned tiles from the current tile to the target stop. */
  path: number[];
  pathIndex: number;
  /** 0..1 progress from path[pathIndex] towards path[pathIndex + 1]. */
  progress: number;
  /** Ticks left of loading or before retrying a lost route. */
  waitTicks: number;
  /** Stop the vehicle is loading at, or -1. */
  loadingAt: number;
  arrivals: number;
  lastStopId: number;
  /** Cargo on board, where it was loaded (tile) and when (tick). */
  load: number;
  loadFrom: number;
  loadTick: number;
  /** Passengers on board, by where they go (missing in games from before they had a destination). */
  riders?: Riders[];
  price: number;
  profitThisYear: number;
  profitLastYear: number;
  /** Day the vehicle was bought. */
  builtDay: number;
  /** 0..1 – the lower, the more likely a breakdown. */
  reliability: number;
  lastServiceDay: number;
  /** Ticks left standing still after a breakdown (0 = running). */
  brokenTicks: number;
  breakdowns: number;
  /** On the way to its depot for service. */
  goingToDepot: boolean;
  serviceRequested: boolean;
  /** Trains: number of wagons behind the locomotive. 0 for road vehicles. */
  wagons: number;
  /** Trains: the locomotive (road vehicles: 'kestrel', unused). */
  loco: LocoId;
  /** Trains: wagon count to switch to at the next depot visit (= wagons when nothing is pending). */
  pendingWagons: number;
  /**
   * Road vehicles: overtaking in the opposite lane. `id` is the last vehicle to
   * pass, `until` the place in the path where it must be back in its lane.
   */
  passing?: { id: number; until: number; ticks: number };
  /** Model or locomotive it is replaced with at the next depot visit (missing when nothing is ordered). */
  replaceWith?: Exclude<ModelId, 'train'> | LocoId;
  /** How its days went this year and last year (see advice.ts). */
  log?: VehicleLog;
  lastLog?: VehicleLog;
  /** Trains: cargo to switch to at the next depot visit (missing when nothing is pending). */
  pendingCargo?: CargoId;
  /** Trains: all wagons are of the steel type that is sold later, or will be after the next depot visit. */
  steel?: boolean;
  pendingSteel?: boolean;
  /** Trains: the path ends on a passing track, where the train waits for the rest of the line. */
  holding?: boolean;
  /** Mail beside the passengers (missing without). */
  mail?: MailRoom;
  /** Trains: number of mail vans to have after the next depot visit (missing when nothing is pending). */
  pendingMail?: number;
  /** Trains: tiles behind the head, nearest first (the rest of the train). */
  trail: number[];
  /** Trains: the tile the last car just left (-1 or missing after turning around). Only used for drawing. */
  behind?: number;
  /** Trains: ticks spent waiting for a free path; warns once when stuck. */
  stuckTicks: number;
  /** Trains: ticks spent in front of a level crossing with a road vehicle on it. */
  crossingTicks?: number;
  stuckNotified: boolean;
  /** Planes: where it is and what it does. */
  flight?: Flight;
  /** Ships: waits for a berth, a bridge or the ship ahead. */
  held?: boolean;
  /** The rival it belongs to (missing = the player). */
  owner?: number;
}

/** Runtime numbers for an industry. */
export interface IndustryStats {
  /** Input waiting to be processed, or the coal store of a power station. */
  stock: number;
  /** Stock of the second input, for industries that need two (iron ore at a steel mill). */
  secondStock: number;
  /** Fractional production carried over between days. */
  carry: number;
  producedThisMonth: number;
  transportedThisMonth: number;
  producedLastMonth: number;
  transportedLastMonth: number;
  /** Cargo delivered to the industry (factories and power stations). */
  receivedThisMonth: number;
  receivedLastMonth: number;
  /** Coal burnt for the towns (power stations). */
  powerThisMonth: number;
  powerLastMonth: number;
  /** Current monthly production (sources only); changes over time. */
  production: number;
  /** Months in a row with nothing transported. */
  unservedMonths: number;
  /** Months until closing (0 = not closing). */
  closingIn: number;
  closed: boolean;
  /** Temporary production multiplier and months left (booms). */
  boost: number;
  boostMonths: number;
  /** Strike: months left with no production (and a warning month before). */
  strikeMonths: number;
  strikeWarned: boolean;
}

export type NewsKind = 'good' | 'bad' | 'info';

export interface NewsItem {
  day: number;
  text: string;
  kind: NewsKind;
  /** Tile to jump to when the player taps the news, if any. */
  tile?: number;
  /** Small news: kept in the archive but not shown as a headline. */
  quiet?: boolean;
}

/** Temporary world-wide effects from economic events. */
export interface Modifiers {
  payment: number;
  paymentMonths: number;
  running: number;
  runningMonths: number;
  /** Town id -> [passenger multiplier, months left]. */
  festivals: Map<number, number>;
}
