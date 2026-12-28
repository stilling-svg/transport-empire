/**
 * Ships (GDD 5.4): they find their own way over open water, wait outside a
 * harbour while another ship lies there, and have bridges opened for them.
 * Ships pass each other; only those that wait for the same thing queue up.
 */
import costs from '../data/costs.json' with { type: 'json' };
import data from '../data/ships.json' with { type: 'json' };
import vehicleData from '../data/vehicles.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS, TICKS_PER_DAY, dirInfo } from './constants.ts';
import { callBridge } from './drawbridges.ts';
import { isShip } from './shipModels.ts';
import { tilesOf } from './stations.ts';
import type { ShipId, Stop, Vehicle } from './types.ts';
import { MODELS, arrive, enterDepot, planToTarget, targetStop } from './vehicles.ts';
import { berthOf, beside, canSail, isDeep, isOpenWater, quayAt, seaPath, spanAt, wouldDivide } from './water.ts';
import type { World } from './world.ts';

/** The ship that lies at a berth or is on its last way in, if any. */
export function shipAt(world: World, berth: number, except?: Vehicle): Vehicle | undefined {
  return world.vehicles.find((o) => {
    if (o === except || !isShip(o)) return false;
    if (o.loadingAt >= 0) return o.tile === berth;
    const last = o.path.length - 1;
    return o.state === 'driving' && !o.goingToDepot && o.path[last] === berth && o.pathIndex === last - 1 && o.progress > 0;
  });
}

/** The way to the harbour of a station: the nearest free one, or the one with the fewest ships on their way. */
export function pathToHarbour(world: World, v: Vehicle, stop: Stop): number[] | null {
  let best: number[] | null = null;
  let bestScore = Infinity;
  const docks = tilesOf(stop, 'dock');
  for (const dock of docks) {
    const berth = berthOf(world, dock);
    const path = seaPath(world, v.tile, berth);
    if (!path) continue;
    const taken = docks.length < 2 ? 0 : world.vehicles.filter((o) => o !== v && isShip(o) && (o.loadingAt >= 0 ? o.tile === berth : o.state === 'driving' && !o.goingToDepot && o.path[o.path.length - 1] === berth)).length;
    const score = path.length + taken * 50;
    if (score < bestScore) [best, bestScore] = [path, score];
  }
  return best;
}

/** Whether a ship lies in its shipyard. */
export const inShipyard = (world: World, v: Vehicle): boolean => {
  const yard = world.depots.get(v.depotId);
  return yard?.kind === 'ship' && berthOf(world, yard.tile) === v.tile;
};

/** One tick of a ship under way. */
export function sail(world: World, v: Vehicle): void {
  if (v.brokenTicks > 0) {
    v.brokenTicks--;
    return;
  }
  delete v.held;
  const next = v.path[v.pathIndex + 1];
  if (next === undefined || !canSail(world, v.tile, next)) {
    planToTarget(world, v);
    return;
  }
  const last = v.path.length - 1;
  // Call the bridges ahead in good time.
  for (let k = 1; k <= data.bridge.callDistance; k++) {
    const t = v.path[v.pathIndex + k];
    if (t !== undefined && spanAt(world, t) && !spanAt(world, v.tile)) callBridge(world, t);
  }
  if (v.progress === 0) {
    const bridge = spanAt(world, next) && !spanAt(world, v.tile) && !callBridge(world, next);
    const full = !v.goingToDepot && v.pathIndex === last - 1 && shipAt(world, next, v) !== undefined;
    // Someone waits right ahead for the same.
    const after = v.path[v.pathIndex + 2];
    const queue = after !== undefined && world.vehicles.some((o) => o !== v && o.held === true && isShip(o) && o.tile === next && o.state === 'driving' && o.path[o.pathIndex + 1] === after);
    if (bridge || full || queue) {
      v.held = true;
      return;
    }
  }
  const { width } = world.map;
  const straight = Math.abs(v.tile - next) === 1 || Math.abs(v.tile - next) === width;
  const speed = MODELS[v.model as ShipId].speedKmh * vehicleData.kmhToTilesPerDay;
  v.progress += speed / TICKS_PER_DAY / (straight ? 1 : Math.SQRT2);
  if (v.progress < 1) return;
  v.pathIndex++;
  v.tile = next;
  // The little that is left of the step is dropped, so that it can stop at every tile.
  v.progress = 0;
  if (v.pathIndex < last) return;
  if (v.goingToDepot) {
    if (inShipyard(world, v)) enterDepot(v);
    else planToTarget(world, v);
    return;
  }
  const stop = targetStop(world, v);
  if (stop && stop.id === world.stopAt[quayAt(world, v.tile)] && !shipAt(world, v.tile, v)) arrive(world, v);
  else planToTarget(world, v);
}

// ---------------------------------------------------------------------------
// Harbours and shipyards

export type QuayPlan = { ok: true; tile: number; dir: number } | { ok: false; reason: string };

/**
 * Where a harbour or shipyard goes when the player taps a tile: in the water
 * right beside the land. A tap on the shore takes the water next to it.
 */
export function planQuay(world: World, tapped: number): QuayPlan {
  if (tapped < 0 || tapped >= world.size) return { ok: false, reason: 'Outside the map' };
  const own = quayOn(world, tapped);
  if (own.ok || world.map.water[tapped] !== WaterKind.None) return own;
  let best: QuayPlan = { ok: false, reason: 'Tap the coast of the sea or a lake' };
  for (const d of DIRS) {
    const n = beside(world, tapped, d.dx, d.dy);
    if (n < 0 || world.map.water[n] === WaterKind.None) continue;
    const plan = quayOn(world, n);
    if (plan.ok) return plan;
    best = plan;
  }
  return best;
}

function quayOn(world: World, i: number): QuayPlan {
  const { map } = world;
  const no = (reason: string): QuayPlan => ({ ok: false, reason });
  if (map.water[i] === WaterKind.River) return no('Ships only sail on the sea and on lakes');
  if (!isDeep(world, i)) return no('Tap the coast of the sea or a lake');
  if (world.quays.has(i)) return no('There is already a harbour or shipyard here');
  if (map.occupant[i] !== Occupant.None || world.power[i] !== 0) return no('Something is in the way');
  if (world.roads[i] !== 0 || world.rails[i] !== 0) return no('A bridge is in the way');
  if (quayAt(world, i) >= 0) return no('Ships need this water to reach the harbour');
  if (world.vehicles.some((v) => isShip(v) && v.state !== 'idle' && v.state !== 'servicing' && (v.tile === i || v.path[v.pathIndex + 1] === i))) return no('A ship is in the way');
  const land = DIRS.filter((d) => {
    const n = beside(world, i, d.dx, d.dy);
    return n >= 0 && map.water[n] === WaterKind.None;
  });
  if (land.length === 0) return no('Harbours stand right beside the land');
  const low = land.filter((d) => map.heights[beside(world, i, d.dx, d.dy)]! - map.heights[i]! <= data.maxBankHeight);
  if (low.length === 0) return no('The coast is too steep here');
  // Straight out from the land if possible.
  const ways = [...low.map((d) => d.opposite), ...DIRS.map((d) => d.bit)];
  const dir = ways.find((bit) => {
    const n = beside(world, i, dirInfo(bit).dx, dirInfo(bit).dy);
    return n >= 0 && isOpenWater(world, n) && map.heights[n] === map.heights[i] && quayAt(world, n) < 0;
  });
  if (dir === undefined) return no('There is no room for ships in front of it');
  if (wouldDivide(world, i)) return no('It would block the way for ships');
  return { ok: true, tile: i, dir };
}

export const HARBOUR_PRICE = costs.harbour;
export const SHIPYARD_PRICE = costs.shipyard;
