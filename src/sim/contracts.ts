/**
 * Contracts (GDD 6.5): a town or industry asks for an amount of cargo within a
 * number of months. The player decides whether to accept. On time it pays a
 * bonus on top of the normal pay; too late costs a fine.
 *
 * Contracts are always about new business: something the company has not
 * brought to that place for a year. The size follows the company's level.
 */
import data from '../data/company.json' with { type: 'json' };
import economy from '../data/economy.json' with { type: 'json' };
import { TUTORIAL_SEED } from '../mapgen/tutorialMap.ts';
import { TOWN_ACCEPTS, cargoInfo, type CargoId } from './cargo.ts';
import { industryInfo, isClosed } from './economy.ts';
import { placeName, placeTile, type Around, type Place } from './subsidies.ts';
import { handles } from './stations.ts';
import type { Stop } from './types.ts';
import type { World } from './world.ts';

export const CONTRACTS = data.contracts;
const DAYS_PER_MONTH = 30;

export interface Contract {
  id: number;
  cargo: CargoId;
  to: Place;
  amount: number;
  delivered: number;
  months: number;
  bonus: number;
  penalty: number;
  /** The offer ends on this day if it is not accepted. */
  offerEndsDay: number;
  /** Set when accepted: the last day to deliver. 0 = still an offer. */
  dueDay: number;
}

export const isActive = (c: Contract): boolean => c.dueDay > 0;
export const activeContracts = (world: World): Contract[] => world.contracts.filter(isActive);
export const monthsLeft = (world: World, day: number): number => Math.max(0, Math.ceil((day - world.day) / DAYS_PER_MONTH));

const amountOf = (cargo: CargoId, n: number): string => `${Math.round(n).toLocaleString('en-US')} ${cargoInfo(cargo).unit}`;

/** "240 t of coal to Ashby Power Station"; people are not counted in tons "of" something. */
export function contractText(world: World, c: Contract): string {
  const what = c.cargo === 'passengers' ? amountOf(c.cargo, c.amount) : `${amountOf(c.cargo, c.amount)} of ${cargoInfo(c.cargo).name.toLowerCase()}`;
  return `${what} to ${placeName(world, c.to)}`;
}

const keyOf = (cargo: CargoId, p: Place): string => `${cargo}|${p.kind}${p.id}`;
const covers = (stop: Around, p: Place): boolean => (p.kind === 'town' ? stop.towns : stop.industries).includes(p.id);

function takes(world: World, p: Place, cargo: CargoId): boolean {
  if (p.kind === 'town') return TOWN_ACCEPTS.includes(cargo);
  return !isClosed(world, p.id) && industryInfo(world.map.industries[p.id]!.type).accepts.includes(cargo);
}

/**
 * Whether a delivery from one place to another brings something to a town or
 * industry. Goods may come from anywhere, also from a factory next door, but
 * people and mail only count when they come from another town.
 */
function brings(cargo: CargoId, from: Around | undefined, stop: Around, p: Place): boolean {
  if (!covers(stop, p)) return false;
  if ((cargo !== 'passengers' && cargo !== 'mail') || !from || !covers(from, p)) return true;
  return from.towns.some((id) => id !== p.id && !stop.towns.includes(id));
}

/** The player's stops where a contract's cargo can be handed over. */
export const stopsFor = (world: World, c: Contract): Stop[] => [...world.stops.values()].filter((s) => !s.owner && covers(s, c.to) && handles(s, c.cargo));

/** Counts a delivery: remembers who is supplied with what, and fills contracts. */
export function countDelivery(world: World, cargo: CargoId, amount: number, from: Around | undefined, stop: Stop): void {
  if (world.actor > 0) return; // only the player has contracts
  const shuttle = from !== undefined && from.towns.some((id) => stop.towns.includes(id)) && (cargo === 'passengers' || cargo === 'mail');
  if (!shuttle) world.company.carried[cargo] = (world.company.carried[cargo] ?? 0) + amount;
  const places: Place[] = [
    ...stop.towns.map((id): Place => ({ kind: 'town', id })),
    ...stop.industries.map((id): Place => ({ kind: 'industry', id })),
  ];
  for (const p of places) {
    if (!takes(world, p, cargo) || !brings(cargo, from, stop, p)) continue;
    world.company.supplied.set(keyOf(cargo, p), world.day);
  }
  // One load counts for one contract.
  const c = world.contracts.find((x) => isActive(x) && x.cargo === cargo && brings(cargo, from, stop, x.to));
  if (!c) return;
  c.delivered += amount;
  if (c.delivered < c.amount) return;
  world.contracts.splice(world.contracts.indexOf(c), 1);
  world.finance.earn(c.bonus, 'contracts');
  world.company.contractsDone++;
  world.addNews(`Contract done: ${contractText(world, c)} – bonus $${c.bonus.toLocaleString('en-US')}`, 'good', stop.tile);
}

export function acceptContract(world: World, id: number): string | null {
  const c = world.contracts.find((x) => x.id === id && !isActive(x));
  if (!c) return 'This offer has ended';
  if (activeContracts(world).length >= CONTRACTS.maxActive) return `You can have ${CONTRACTS.maxActive} contracts at a time`;
  c.dueDay = world.day + c.months * DAYS_PER_MONTH;
  return null;
}

/** Everything that could be asked for now: cargo and place, with somewhere to get it within reach. */
function wishes(world: World): Array<[CargoId, Place]> {
  const { towns, industries } = world.map;
  const out: Array<[CargoId, Place]> = [];
  const near = (a: { x: number; y: number }, b: { x: number; y: number }): boolean => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= CONTRACTS.maxDistance;
  const sources = (cargo: CargoId, at: { x: number; y: number }): boolean =>
    industries.some((ind) => {
      const info = industryInfo(ind.type);
      if (ind.type === 'oil_rig' || isClosed(world, ind.id) || !info.produces.includes(cargo) || !near(ind, at)) return false;
      // Goods from a factory: only when one is running, or for a company that can start one.
      return info.accepts.length === 0 || world.industryStats[ind.id]!.receivedLastMonth > 0 || world.company.level >= CONTRACTS.processedFromLevel;
    });
  const fresh = (cargo: CargoId, p: Place): boolean => {
    const last = world.company.supplied.get(keyOf(cargo, p));
    if (last !== undefined && world.day - last < CONTRACTS.newBusinessMonths * DAYS_PER_MONTH) return false;
    return !world.contracts.some((c) => c.cargo === cargo && c.to.kind === p.kind && c.to.id === p.id);
  };
  for (const t of towns) {
    const p: Place = { kind: 'town', id: t.id };
    for (const cargo of TOWN_ACCEPTS) {
      const possible = cargo === 'passengers' || cargo === 'mail' ? towns.some((o) => o.id !== t.id && near(o, t)) : sources(cargo, t);
      if (possible && fresh(cargo, p)) out.push([cargo, p]);
    }
  }
  for (const ind of industries) {
    if (isClosed(world, ind.id)) continue;
    const p: Place = { kind: 'industry', id: ind.id };
    for (const cargo of industryInfo(ind.type).accepts) if (sources(cargo, ind) && fresh(cargo, p)) out.push([cargo, p]);
  }
  return out;
}

/** Month end: contracts and offers that ran out, warnings, and perhaps a new offer. */
export function monthlyContracts(world: World, month: number): void {
  const { day, contracts } = world;
  for (const c of [...contracts]) {
    const gone = c.to.kind === 'industry' && isClosed(world, c.to.id);
    const late = day >= (isActive(c) ? c.dueDay : c.offerEndsDay);
    if (!gone && !late) {
      if (isActive(c) && monthsLeft(world, c.dueDay) === CONTRACTS.warnMonths) {
        world.addNews(`${CONTRACTS.warnMonths} months left: ${amountOf(c.cargo, c.amount - c.delivered)} still to go for ${placeName(world, c.to)}`, 'info', placeTile(world, c.to));
      }
      continue;
    }
    contracts.splice(contracts.indexOf(c), 1);
    if (!isActive(c)) continue;
    if (gone) {
      world.addNews(`Contract cancelled: ${placeName(world, c.to)} has closed`, 'info', placeTile(world, c.to));
      continue;
    }
    world.finance.spend('fines', c.penalty);
    world.company.contractsFailed++;
    world.addNews(`Contract missed: ${contractText(world, c)} – fine $${c.penalty.toLocaleString('en-US')}`, 'bad', placeTile(world, c.to));
  }

  if (world.map.usedSeed === TUTORIAL_SEED || month < CONTRACTS.firstMonth) return;
  if (contracts.length - activeContracts(world).length >= CONTRACTS.maxOffers) return;
  // The first one always comes; the draw is made anyway, so the rest does not shift.
  const lucky = world.contractRng.chance(CONTRACTS.offerChancePerMonth);
  if (!lucky && world.nextContractId > 0) return;
  const list = wishes(world);
  if (list.length === 0) return;
  const [cargo, to] = list[world.contractRng.int(0, list.length - 1)]!;
  const size = CONTRACTS.sizes[world.company.level - 1]!;
  const amount = world.contractRng.int(size.min / 10, size.max / 10) * 10;
  const pay = cargoInfo(cargo).baseRate * amount * CONTRACTS.payDistance * economy.paymentScale * size.bonusFactor * world.rules.payment;
  const bonus = Math.max(500, Math.round(pay / 500) * 500);
  const c: Contract = {
    id: world.nextContractId++,
    cargo,
    to,
    amount,
    delivered: 0,
    months: size.months,
    bonus,
    penalty: Math.round(bonus * CONTRACTS.penaltyShare),
    offerEndsDay: day + CONTRACTS.offerMonths * DAYS_PER_MONTH,
    dueDay: 0,
  };
  contracts.push(c);
  world.addNews(`Contract offered: ${contractText(world, c)} within ${c.months} months – bonus $${c.bonus.toLocaleString('en-US')}`, 'info', placeTile(world, to));
}
