/**
 * Subsidies (GDD 6.4): now and then a town or industry offers a bonus for a
 * route. The first company to deliver that cargo from A to B gets paid extra
 * on that route for two years.
 */
import data from '../data/towns.json' with { type: 'json' };
import { TOWN_ACCEPTS, type CargoId } from './cargo.ts';
import { industryInfo, isClosed } from './economy.ts';
import { industryName } from './events.ts';
import type { Stop } from './types.ts';
import type { World } from './world.ts';

const S = data.subsidies;
const DAYS_PER_MONTH = 30;

export interface Place {
  kind: 'town' | 'industry';
  id: number;
}

export interface Subsidy {
  id: number;
  cargo: CargoId;
  from: Place;
  to: Place;
  /** The offer ends on this day if nobody takes it. */
  offerEndsDay: number;
  /** Set when won: the bonus is paid until this day. */
  awardedUntilDay: number;
  /** The rival that won it (missing = the player). */
  owner?: number;
  multiplier: number;
}

export function placeName(world: World, p: Place): string {
  return p.kind === 'town' ? world.map.towns[p.id]!.name : industryName(world, p.id);
}

/** Map tile of a town centre or an industry. */
export function placeTile(world: World, p: Place): number {
  const { width } = world.map;
  if (p.kind === 'town') {
    const t = world.map.towns[p.id]!;
    return t.y * width + t.x;
  }
  const ind = world.map.industries[p.id]!;
  return ind.y * width + ind.x;
}

function placeXY(world: World, p: Place): { x: number; y: number } {
  return p.kind === 'town' ? world.map.towns[p.id]! : world.map.industries[p.id]!;
}

export function isAwarded(s: Subsidy): boolean {
  return s.awardedUntilDay > 0;
}

/** All routes that could be offered right now: [cargo, from, to]. */
function candidates(world: World): Array<[CargoId, Place, Place]> {
  const out: Array<[CargoId, Place, Place]> = [];
  const { towns, industries } = world.map;
  const far = (a: Place, b: Place): boolean => {
    const p = placeXY(world, a);
    const q = placeXY(world, b);
    const d = Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
    return d >= S.minDistance && d <= S.maxDistance;
  };
  const townPlaces: Place[] = towns.map((t) => ({ kind: 'town', id: t.id }));
  const open = industries.filter((ind) => !isClosed(world, ind.id));
  for (const a of townPlaces) {
    for (const b of townPlaces) {
      if (a.id === b.id || !far(a, b)) continue;
      out.push(['passengers', a, b], ['mail', a, b]);
    }
  }
  for (const src of open) {
    if (src.type === 'oil_rig') continue; // only ships get there
    for (const cargo of industryInfo(src.type).produces as CargoId[]) {
      const from: Place = { kind: 'industry', id: src.id };
      for (const dst of open) {
        if (dst.id === src.id || !industryInfo(dst.type).accepts.includes(cargo)) continue;
        const to: Place = { kind: 'industry', id: dst.id };
        if (far(from, to)) out.push([cargo, from, to]);
      }
      if (TOWN_ACCEPTS.includes(cargo)) {
        for (const t of townPlaces) if (far(from, t)) out.push([cargo, from, t]);
      }
    }
  }
  return out;
}

const same = (a: Place, b: Place): boolean => a.kind === b.kind && a.id === b.id;

/** Month end: maybe a new offer; offers and awards that ran out are removed. */
export function monthlySubsidies(world: World): void {
  const day = world.day;
  for (const s of [...world.subsidies]) {
    const ended = isAwarded(s) ? day >= s.awardedUntilDay : day >= s.offerEndsDay;
    if (!ended) continue;
    world.subsidies.splice(world.subsidies.indexOf(s), 1);
    const what = `${cargoLabel(s.cargo)} from ${placeName(world, s.from)} to ${placeName(world, s.to)}`;
    world.addNews(isAwarded(s) ? `Subsidy ended: ${what}` : `Subsidy offer expired: ${what}`, 'info', placeTile(world, s.to), true);
  }
  const offers = world.subsidies.filter((s) => !isAwarded(s)).length;
  if (offers >= S.maxOffers || !world.subsidyRng.chance(S.offerChancePerMonth)) return;
  const list = candidates(world).filter(
    ([cargo, from, to]) => !world.subsidies.some((s) => s.cargo === cargo && same(s.from, from) && same(s.to, to)),
  );
  if (list.length === 0) return;
  const [cargo, from, to] = list[world.subsidyRng.int(0, list.length - 1)]!;
  const s: Subsidy = {
    id: world.nextSubsidyId++,
    cargo,
    from,
    to,
    offerEndsDay: day + S.offerMonths * DAYS_PER_MONTH,
    awardedUntilDay: 0,
    multiplier: world.rules.subsidyMultiplier,
  };
  world.subsidies.push(s);
  world.addNews(
    `Subsidy offered: ${cargoLabel(cargo)} from ${placeName(world, from)} to ${placeName(world, to)} – ×${s.multiplier} pay for 2 years`,
    'info',
    placeTile(world, from),
  );
}

function cargoLabel(c: CargoId): string {
  return c[0]!.toUpperCase() + c.slice(1);
}

/** What a stop reaches, or where travellers come from. */
export type Around = Pick<Stop, 'towns' | 'industries'>;

function covers(stop: Around, p: Place): boolean {
  return p.kind === 'town' ? stop.towns.includes(p.id) : stop.industries.includes(p.id);
}

/**
 * The pay multiplier for a delivery at `stop` of something from `from`. Wins an open offer when
 * this is the first delivery on its route.
 */
export function subsidyMultiplier(world: World, cargo: CargoId, from: Around | undefined, stop: Stop): number {
  if (world.subsidies.length === 0) return 1;
  if (!from) return 1;
  for (const s of world.subsidies) {
    if (s.cargo !== cargo || !covers(from, s.from) || !covers(stop, s.to)) continue;
    if (isAwarded(s) && (s.owner ?? 0) !== world.actor) return 1;
    if (!isAwarded(s)) {
      if (world.actor > 0) s.owner = world.actor;
      s.awardedUntilDay = world.day + S.awardMonths * DAYS_PER_MONTH;
      world.addNews(
        `${world.actor > 0 ? `${world.actorName} won a subsidy:` : 'Subsidy won!'} ${cargoLabel(s.cargo)} from ${placeName(world, s.from)} to ${placeName(world, s.to)} pays ×${s.multiplier} for 2 years`,
        world.actor > 0 ? 'info' : 'good',
        stop.tile,
      );
    }
    return s.multiplier;
  }
  return 1;
}
