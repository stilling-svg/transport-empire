/**
 * Random events (GDD 12): breakdowns, living industries and short events.
 *
 * Rules that keep randomness fair:
 * - bad things are announced before they happen where possible,
 * - the player can do something about them (service, good service, spread risk),
 * - nothing bad happens during the first year (grace period).
 * All randomness comes from the world's seeded event RNG.
 */
import { layFields } from '../mapgen/farmland.ts';
import { farFromSupply } from '../mapgen/supply.ts';
import mapRules from '../data/mapgen.json' with { type: 'json' };
import events from '../data/events.json' with { type: 'json' };
import { Occupant, Terrain, WaterKind, type IndustryType } from '../mapgen/types.ts';
import { TICKS_PER_DAY } from './constants.ts';
import { industryInfo, newIndustryStats } from './economy.ts';
import { deckOf } from './flyover.ts';
import { closeRig, maybeOpenRig } from './rigs.ts';
import { stopCatchment } from './stations.ts';
import type { NewsKind, Vehicle } from './types.ts';
import type { World } from './world.ts';

const R = events.reliability;
const I = events.industry;
const E = events.shortEvents;

export const DEPOT_CAPACITY = events.depotCapacity;
export const SERVICE_INTERVAL_DAYS = R.serviceIntervalDays;

export function inGracePeriod(world: World): boolean {
  return world.day < events.graceDays;
}

export function vehicleAgeYears(world: World, v: Vehicle): number {
  return (world.day - v.builtDay) / 365;
}

function news(world: World, text: string, kind: NewsKind, tile?: number, quiet = false): void {
  world.addNews(text, kind, tile, quiet);
}

/** "Coldholt Coal Mine": the type plus the nearest town, so news is unambiguous. */
export function industryName(world: World, id: number): string {
  const ind = world.map.industries[id]!;
  let best: { name: string; d: number } | null = null;
  for (const t of world.map.towns) {
    const d = Math.hypot(t.x - ind.x, t.y - ind.y);
    if (!best || d < best.d) best = { name: t.name, d };
  }
  const type = industryInfo(ind.type).name;
  return best ? `${best.name} ${type}` : type;
}

function industryTile(world: World, id: number): number {
  const ind = world.map.industries[id]!;
  return ind.y * world.map.width + ind.x;
}

// ---------------------------------------------------------------------------
// Daily: reliability and breakdowns

export function dailyVehicleEvents(world: World): void {
  const grace = inGracePeriod(world);
  for (const v of world.vehicles) {
    if (v.state === 'idle' || v.state === 'servicing') continue;
    const old = vehicleAgeYears(world, v) > R.lifespanYears;
    const decay = R.dailyDecay * (old ? R.oldAgeDecayMultiplier : 1);
    v.reliability = Math.max(R.floor, v.reliability - decay);
    if (grace || v.state !== 'driving' || v.brokenTicks > 0 || v.passing) continue;
    const risk = (1 - v.reliability) ** 2 * R.breakdownChanceAtZero;
    if (world.eventRng.next() < risk) {
      if (v.flight) {
        // Put right on the ground before the next start.
        v.flight.repair ??= world.eventRng.int(R.breakdownDaysMin, R.breakdownDaysMax) * TICKS_PER_DAY;
        v.breakdowns++;
        continue;
      }
      v.brokenTicks = world.eventRng.int(R.breakdownDaysMin, R.breakdownDaysMax) * TICKS_PER_DAY;
      v.breakdowns++;
      // The red warning sign on the vehicle is enough; no headline.
      if (!v.owner) news(world, `${v.name} has broken down`, 'bad', v.tile, true);
    }
  }
}

/** True when the vehicle should visit its depot before the next stop. */
export function needsService(world: World, v: Vehicle): boolean {
  if (!world.depots.has(v.depotId)) return false;
  return v.serviceRequested || world.day - v.lastServiceDay >= R.serviceIntervalDays;
}

/** Reliability after a service: old vehicles never get quite back to new. */
export function servicedReliability(world: World, v: Vehicle): number {
  return vehicleAgeYears(world, v) > R.lifespanYears ? R.oldAgeServicedReliability : 1;
}

export const SERVICE_TICKS = R.serviceDays * TICKS_PER_DAY;

// ---------------------------------------------------------------------------
// Monthly: industries and short events

export function monthlyEvents(world: World): void {
  const grace = inGracePeriod(world);
  industryMonth(world, grace);
  maybeOpenIndustry(world);
  maybeOpenRig(world);
  tickModifiers(world);
  if (world.eventRng.next() < E.chancePerMonth) shortEvent(world, grace);
}

function industryMonth(world: World, grace: boolean): void {
  const rng = world.eventRng;
  world.map.industries.forEach((ind, id) => {
    const s = world.industryStats[id]!;
    if (s.closed) return;
    const info = industryInfo(ind.type);
    const base = info.productionPerMonth;

    // Strikes: a warning month, then the strike itself.
    if (s.strikeMonths > 0) {
      if (s.strikeWarned) {
        s.strikeWarned = false;
        news(world, `Workers at ${industryName(world, id)} have gone on strike`, 'bad', industryTile(world, id));
      } else if (--s.strikeMonths === 0) {
        news(world, `The strike at ${industryName(world, id)} is over`, 'good', industryTile(world, id), true);
      }
      return; // a strike month says nothing about the service
    }
    if (s.boostMonths > 0 && --s.boostMonths === 0) {
      s.boost = 1;
      news(world, `${industryName(world, id)}: the extra production has ended`, 'info', industryTile(world, id), true);
    }

    // Served: something was picked up here, or delivered here (factories, power stations).
    const served = s.transportedLastMonth > 0 || s.receivedLastMonth > 0;
    s.unservedMonths = served ? 0 : s.unservedMonths + 1;
    const ratio = s.producedLastMonth > 0 ? s.transportedLastMonth / s.producedLastMonth : 0;

    // Production changes (sources only).
    if (base > 0 && s.producedLastMonth > 0) {
      if (ratio >= I.growTransported && rng.next() < I.growChance && s.production < base * I.maxFactor) {
        s.production = Math.min(base * I.maxFactor, Math.round(s.production * I.growFactor));
        news(world, `${industryName(world, id)} increases production to ${s.production} a month`, 'good', industryTile(world, id));
      } else if (
        !grace &&
        served &&
        ratio < I.shrinkTransported &&
        rng.next() < I.shrinkChance &&
        s.production > base * I.minFactor
      ) {
        // Only industries the player serves badly shrink; untouched ones are left alone.
        s.production = Math.max(Math.round(base * I.minFactor), Math.round(s.production * I.shrinkFactor));
        news(world, `${industryName(world, id)} cuts production to ${s.production} a month`, 'bad', industryTile(world, id));
      }
    }

    // Closing: announced, and called off if the player starts serving it.
    if (s.closingIn > 0) {
      if (served) {
        s.closingIn = 0;
        news(world, `${industryName(world, id)} will stay open after all`, 'good', industryTile(world, id));
      } else if (--s.closingIn === 0) {
        closeIndustry(world, id);
      }
      return;
    }
    if (
      !grace &&
      s.unservedMonths >= I.closeAfterUnservedMonths &&
      !isLastOfKind(world, ind.type) &&
      world.day - world.lastClosureWarningDay >= I.minDaysBetweenClosures &&
      rng.next() < I.closeChancePerMonth
    ) {
      s.closingIn = I.closeWarningMonths;
      world.lastClosureWarningDay = world.day;
      news(
        world,
        `${industryName(world, id)} announces it will close in ${I.closeWarningMonths} months unless it gets customers`,
        'bad',
        industryTile(world, id),
      );
    }
  });
}

/** Never close the last open industry of a type, so every cargo chain stays possible. */
function isLastOfKind(world: World, type: IndustryType): boolean {
  return world.map.industries.filter((ind, id) => ind.type === type && !world.industryStats[id]!.closed).length <= 1;
}

function closeIndustry(world: World, id: number): void {
  const { map } = world;
  const ind = map.industries[id]!;
  const s = world.industryStats[id]!;
  s.closed = true;
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const i = (ind.y + dy) * map.width + ind.x + dx;
      map.occupant[i] = Occupant.None;
      map.occupantId[i] = -1;
      if (map.water[i] === WaterKind.None) map.terrain[i] = Terrain.Rough;
      world.dirty.add(i);
    }
  }
  if (ind.type === 'oil_rig') closeRig(world, id);
  world.labelsDirty = true;
  news(world, `${industryName(world, id)} has closed down`, 'bad', ind.y * map.width + ind.x);
}

/** How far from what it needs a new industry of the oil and steel chains opens, in tiles. */
const REACH = mapRules.chainMaxDistance;

const OPENING: readonly IndustryType[] = ['coal_mine', 'power_station', 'farm', 'food_factory', 'forest', 'sawmill', 'refinery', 'oil_field', 'steel_mill', 'iron_mine', 'car_factory'];

function maybeOpenIndustry(world: World): void {
  const month = Math.floor(world.day / 30.44);
  if (month < I.newIndustryFirstMonth) return;
  const count = new Map<IndustryType, number>(OPENING.map((t) => [t, 0]));
  let open = 0;
  world.map.industries.forEach((ind, id) => {
    if (world.industryStats[id]!.closed) return;
    open++;
    count.set(ind.type, (count.get(ind.type) ?? 0) + 1);
  });
  // Rare types first. One that is missing altogether (in a game from before it existed) comes soon.
  const types = [...OPENING].sort((a, b) => count.get(a)! - count.get(b)!);
  const missing = count.get(types[0]!) === 0;
  const extra = missing || open < world.initialIndustryCount ? I.newIndustryExtraWhenFewer : 0;
  if (world.eventRng.next() >= I.newIndustryChancePerMonth + extra) return;
  const type = missing || world.eventRng.chance(0.6) ? types[0]! : world.eventRng.pick(types);
  // Oil and steel go where they can be used, close to the rest of their chain.
  const near = (x: number, y: number, places: Array<{ x: number; y: number }>): boolean => places.length === 0 || places.some((p) => Math.hypot(p.x - x, p.y - y) <= REACH);
  const others = (t: IndustryType): Array<{ x: number; y: number }> => world.map.industries.filter((x, id) => x.type === t && !world.industryStats[id]!.closed);
  const suits =
    type === 'oil_field' ? (x: number, y: number) => near(x, y, others('refinery'))
    : type === 'refinery' ? (x: number, y: number) => near(x, y, others('oil_field')) && near(x, y, world.map.towns)
    : type === 'steel_mill' ? (x: number, y: number) => near(x, y, others('coal_mine')) && near(x, y, others('iron_mine')) && near(x, y, others('car_factory'))
    : type === 'iron_mine' ? (x: number, y: number) => near(x, y, others('steel_mill'))
    : type === 'car_factory' ? (x: number, y: number) => near(x, y, others('steel_mill')) && near(x, y, world.map.towns)
    : undefined;
  const spot = findIndustrySpot(world, type, suits);
  if (spot < 0) return;
  addIndustry(world, type, spot);
}

/** A free, flat 2x2 spot away from towns and roads, preferably (or `always`) one that `suits`, or -1. */
export function findIndustrySpot(world: World, type: IndustryType, suits?: (x: number, y: number) => boolean, always = false): number {
  const { map } = world;
  const { width, height } = map;
  const standing = map.industries.filter((_, id) => !world.industryStats[id]!.closed);
  for (let attempt = 0; attempt < 400; attempt++) {
    const x = world.eventRng.int(2, width - 4);
    const y = world.eventRng.int(2, height - 4);
    if (suits && (always || attempt < 350) && !suits(x, y)) continue;
    if (!farFromSupply(type, x, y, standing)) continue;
    let ok = true;
    let lo = 99;
    let hi = 0;
    for (let dy = -1; dy <= 2 && ok; dy++) {
      for (let dx = -1; dx <= 2; dx++) {
        const i = (y + dy) * width + x + dx;
        if (map.occupant[i] !== Occupant.None || world.roads[i] !== 0 || world.rails[i] !== 0 || world.power[i] !== 0 || deckOf(world, i) !== 0) {
          ok = false;
          break;
        }
        const inner = dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1;
        if (inner) {
          if (map.water[i] !== WaterKind.None || map.terrain[i] === Terrain.Rock) {
            ok = false;
            break;
          }
          lo = Math.min(lo, map.heights[i]!);
          hi = Math.max(hi, map.heights[i]!);
        }
      }
    }
    if (!ok || hi - lo > 1) continue;
    if (map.towns.some((t) => Math.hypot(t.x - x, t.y - y) < 5)) continue;
    return y * width + x;
  }
  return -1;
}

export function addIndustry(world: World, type: IndustryType, tile: number): number {
  const { map } = world;
  const x = tile % map.width;
  const y = (tile - x) / map.width;
  const id = map.industries.length;
  map.industries.push({ id, type, x, y });
  world.industryStats.push(newIndustryStats(industryInfo(type).productionPerMonth));
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const i = (y + dy) * map.width + x + dx;
      map.occupant[i] = Occupant.Industry;
      map.occupantId[i] = id;
      if (map.water[i] === WaterKind.None) map.terrain[i] = Terrain.Grass;
      world.dirty.add(i);
    }
  }
  if (type === 'farm') {
    const built = (i: number): boolean => world.roads[i] !== 0 || world.rails[i] !== 0 || world.stopAt[i]! >= 0 || world.depotAt[i]! >= 0 || deckOf(world, i) !== 0;
    for (const i of layFields(map, map.industries[id]!, built)) world.dirty.add(i);
  }
  // Stops nearby now see the new industry.
  for (const stop of world.stops.values()) {
    const c = stopCatchment(map, stop);
    stop.industries = c.industries;
    stop.towns = c.towns;
  }
  world.labelsDirty = true;
  news(world, `A new ${industryName(world, id)} has opened`, 'good', tile);
  return id;
}

function tickModifiers(world: World): void {
  const m = world.modifiers;
  if (m.paymentMonths > 0 && --m.paymentMonths === 0) {
    m.payment = 1;
    news(world, 'The economy has recovered: payments are back to normal', 'good');
  }
  if (m.runningMonths > 0 && --m.runningMonths === 0) {
    m.running = 1;
    news(world, 'Fuel prices are back to normal', 'info');
  }
  for (const [town, months] of [...m.festivals]) {
    if (months <= 1) m.festivals.delete(town);
    else m.festivals.set(town, months - 1);
  }
}

const BOOMS: Partial<Record<IndustryType, string>> = { farm: 'A record harvest', coal_mine: 'A rich new coal seam', forest: 'A stand of fine timber', oil_field: 'A gushing new oil well', iron_mine: 'A rich new vein of iron ore', oil_rig: 'A gushing new oil well' };

type ShortEvent = keyof typeof E.weights;

function shortEvent(world: World, grace: boolean): void {
  const rng = world.eventRng;
  const bad: ShortEvent[] = ['strike', 'recession'];
  const options = (Object.keys(E.weights) as ShortEvent[]).filter((k) => !(grace && bad.includes(k)));
  const total = options.reduce((s, k) => s + E.weights[k], 0);
  let roll = rng.next() * total;
  let pick = options[0]!;
  for (const k of options) {
    roll -= E.weights[k];
    if (roll < 0) {
      pick = k;
      break;
    }
  }
  const { map } = world;
  const openIds = map.industries.map((_, id) => id).filter((id) => !world.industryStats[id]!.closed);

  switch (pick) {
    case 'boom': {
      const sources = openIds.filter((id) => industryInfo(map.industries[id]!.type).productionPerMonth > 0);
      if (sources.length === 0) return;
      // Usually somewhere the player is already working, so it matters.
      const served = sources.filter((id) => world.industryStats[id]!.transportedLastMonth > 0);
      const id = served.length > 0 && rng.chance(0.7) ? rng.pick(served) : rng.pick(sources);
      const s = world.industryStats[id]!;
      s.boost = E.boomMultiplier;
      s.boostMonths = rng.int(E.boomMonthsMin, E.boomMonthsMax);
      const what = BOOMS[map.industries[id]!.type] ?? 'A lucky find';
      news(world, `${what} at ${industryName(world, id)}: double production for ${s.boostMonths} months`, 'good', industryTile(world, id));
      return;
    }
    case 'strike': {
      // Strikes hit industries the player serves, so they matter; one month's warning.
      const served = openIds.filter((id) => world.industryStats[id]!.transportedLastMonth > 0 && world.industryStats[id]!.strikeMonths === 0);
      if (served.length === 0) return;
      const id = rng.pick(served);
      const s = world.industryStats[id]!;
      s.strikeMonths = E.strikeMonths;
      s.strikeWarned = true;
      news(world, `Workers at ${industryName(world, id)} threaten to strike next month`, 'bad', industryTile(world, id));
      return;
    }
    case 'festival': {
      if (map.towns.length === 0) return;
      const town = rng.pick(map.towns);
      world.modifiers.festivals.set(town.id, 1);
      news(world, `${town.name} holds a festival: twice as many passengers this month`, 'good', town.y * map.width + town.x);
      return;
    }
    case 'recession': {
      if (world.modifiers.paymentMonths > 0) return;
      world.modifiers.payment = E.recessionPaymentMultiplier;
      world.modifiers.paymentMonths = E.recessionMonths;
      news(world, `Recession: deliveries pay ${Math.round((1 - E.recessionPaymentMultiplier) * 100)} % less for ${E.recessionMonths} months`, 'bad');
      return;
    }
    case 'fuel': {
      if (world.modifiers.runningMonths > 0) return;
      const up = rng.chance(0.5);
      if (up && grace) return;
      world.modifiers.running = up ? 1 + E.fuelChange : 1 - E.fuelChange;
      world.modifiers.runningMonths = E.fuelMonths;
      news(
        world,
        `Fuel prices ${up ? 'rise' : 'fall'}: running costs ${up ? '+' : '-'}${Math.round(E.fuelChange * 100)} % for a year`,
        up ? 'bad' : 'good',
      );
      return;
    }
  }
}
