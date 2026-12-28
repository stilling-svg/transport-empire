/**
 * Private cars and people in the towns. They are decoration only: the
 * simulation does not know about them, and they always give way.
 */
import { PEOPLE, TOWN_CARS } from '../art/kinds.ts';
import { DIRS, RoadOwner } from '../sim/constants.ts';
import { tileLength } from '../sim/diagonal.ts';
import { canTilt } from './slopes.ts';
import type { World } from '../sim/world.ts';
import { harboursOf } from './coast.ts';
import { pointOnChain, tiltAt, type Place, type Way } from './vehiclePath.ts';

export interface Walker {
  picture: string;
  car: boolean;
  /** Strolls along the harbour front instead of the streets. */
  quay: boolean;
  /** Tiles it comes from, is on, goes to next and after that. */
  prev: number;
  cur: number;
  next: number;
  after: number;
  /** 0..1 from the middle of `cur` to the middle of `next`. */
  progress: number;
  /** Tiles per second. */
  speed: number;
  /** Distance to the right of the middle of the street. */
  side: number;
  /** Seconds it has been held up. */
  held: number;
  place: Place;
  /** Which picture shows it on a ramp. */
  tilt: '' | '.u' | '.d';
}

/** Where a real vehicle is, so cars can keep out of its way. */
export interface Obstacle {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

const CAR_LANE = 0.11;
const PAVEMENT = 0.33;
/** After this long behind something, a car simply drives on. */
const PATIENCE = 2.5;

/** How many cars and people a town of this size shows. Cars it got from a factory more than double the traffic in the end. */
export function crowd(population: number, delivered = 0): { cars: number; people: number } {
  const own = Math.max(1, Math.min(12, Math.round(population / 220)));
  return {
    cars: delivered > 0 ? own + Math.min(own + 4, 2 + Math.floor(delivered / 60)) : own,
    people: Math.max(3, Math.min(32, Math.round(population / 60))),
  };
}

export class TownLife {
  walkers: Walker[] = [];
  private streets = new Set<number>();
  private promenade = new Set<number>();
  private readonly noRoads: Uint8Array;
  private seed: number;
  private sinceScan = Infinity;
  private readonly world: World;
  private readonly townId: number;

  constructor(world: World, townId: number) {
    this.world = world;
    this.townId = townId;
    this.seed = (townId + 1) * 7919;
    this.noRoads = new Uint8Array(world.roads.length);
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 2 ** 32;
  }

  /** The town's own streets, without level crossings and bridges. */
  private scan(): void {
    const { world } = this;
    const { map, roads, roadOwner, rails } = world;
    const town = map.towns[this.townId]!;
    const start = town.y * map.width + town.x;
    this.streets = new Set();
    const queue = roads[start] !== 0 ? [start] : [];
    while (queue.length > 0 && this.streets.size < 400) {
      const i = queue.pop()!;
      if (this.streets.has(i) || roadOwner[i] !== RoadOwner.Town || rails[i] !== 0 || map.water[i] !== 0) continue;
      this.streets.add(i);
      for (const d of DIRS) if (roads[i]! & d.bit) queue.push(i + d.dx + d.dy * map.width);
    }
    const want = crowd(town.population, world.townStats[this.townId]?.carsTotal ?? 0);
    this.promenade = new Set();
    for (const [i, q] of harboursOf(world).quays) if (q.town === this.townId && q.prop === 'promenade') this.promenade.add(i);
    this.walkers = this.walkers.filter((w) => {
      const on = w.quay ? this.promenade : this.streets;
      return on.has(w.cur) && on.has(w.next) && on.has(w.after);
    });
    const front = [...this.promenade];
    for (let k = this.walkers.filter((w) => w.quay).length; k < Math.min(12, front.length); k++) {
      this.add(front[Math.floor(this.random() * front.length)]!, false, true);
    }
    const tiles = [...this.streets];
    if (tiles.length < 2) return;
    for (const [car, n] of [[true, Math.min(want.cars, Math.floor(tiles.length / 3))], [false, Math.min(want.people, tiles.length * 2)]] as const) {
      const have = this.walkers.filter((w) => !w.quay && w.car === car);
      for (const extra of have.slice(n)) this.walkers.splice(this.walkers.indexOf(extra), 1);
      for (let k = have.length; k < n; k++) this.add(tiles[Math.floor(this.random() * tiles.length)]!, car);
    }
  }

  private add(cur: number, car: boolean, quay = false): void {
    const next = this.choose(cur, -1, quay);
    if (next < 0) return;
    const w: Walker = {
      picture: car ? `town_car.${Math.floor(this.random() * TOWN_CARS)}` : `person.${Math.floor(this.random() * PEOPLE)}`,
      car,
      quay,
      prev: next,
      cur,
      next,
      after: this.choose(next, cur, quay),
      progress: this.random(),
      speed: car ? 1 + this.random() * 0.3 : 0.16 + this.random() * 0.1,
      side: quay ? this.random() * 0.24 - 0.12 : car ? CAR_LANE : this.random() < 0.5 ? PAVEMENT : -PAVEMENT,
      held: 0,
      place: { x: 0, y: 0, h: 0, dx: 1, dy: 0, tile: cur },
      tilt: '',
    };
    // Coming from the opposite side if possible, so it does not start by turning round.
    w.prev = this.choose(cur, next, quay);
    this.walkers.push(w);
  }

  /** A street tile to go to from `cur`, going back to `from` only at a dead end. */
  private choose(cur: number, from: number, quay: boolean): number {
    const { roads, map } = this.world;
    const options: number[] = [];
    for (const d of DIRS) {
      const n = cur + d.dx + d.dy * map.width;
      if (n !== from && (quay ? this.promenade.has(n) : (roads[cur]! & d.bit) !== 0 && this.streets.has(n))) options.push(n);
    }
    return options.length > 0 ? options[Math.floor(this.random() * options.length)]! : from;
  }

  update(dt: number, obstacles: readonly Obstacle[]): void {
    this.sinceScan += dt;
    if (this.sinceScan > 3) {
      this.sinceScan = 0;
      this.scan();
    }
    const { world } = this;
    const { width } = world.map;
    const heights = world.level;
    const street: Way = { layer: world.roads, width, heights, flat: (i) => !canTilt(world, i) };
    const front: Way = { layer: this.noRoads, width, heights };
    // A street may have been demolished since the last look.
    this.walkers = this.walkers.filter((w) => w.quay || (world.roads[w.cur] !== 0 && world.roads[w.next] !== 0));
    for (const w of this.walkers) {
      let speed = w.speed;
      const way = w.quay ? front : street;
      if (w.car) {
        const ahead = this.blocked(w, obstacles);
        w.held = ahead ? w.held + dt : Math.max(0, w.held - dt * 2);
        if (ahead && w.held < PATIENCE) speed = 0;
      }
      w.progress += (speed * dt) / tileLength(way.layer, width, w.progress < 0.5 ? w.cur : w.next);
      while (w.progress >= 1) {
        w.progress -= 1;
        w.prev = w.cur;
        w.cur = w.next;
        w.next = w.after;
        w.after = this.choose(w.next, w.cur, w.quay);
      }
      const chain = [w.after, w.next, w.cur, w.prev];
      w.place = pointOnChain(chain, 2 - w.progress, way);
      if (w.car) w.tilt = tiltAt(chain, 2 - w.progress, way, w.place);
    }
  }

  /** Something close in front, in the same lane (also someone overtaking towards it). */
  private blocked(w: Walker, obstacles: readonly Obstacle[]): boolean {
    const { x, y, dx, dy } = w.place;
    const inFront = (o: Obstacle): boolean => {
      const [ex, ey] = [o.x - x, o.y - y];
      const along = ex * dx + ey * dy;
      return along > 0.02 && along < 0.55 && Math.abs(ex * dy - ey * dx) < 0.15;
    };
    return obstacles.some(inFront) || this.walkers.some((o) => o.car && o !== w && inFront(o.place));
  }
}
