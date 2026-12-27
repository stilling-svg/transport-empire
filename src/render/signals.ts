/**
 * Signals at passing tracks (GDD 5.3). They only show what the trains do: every
 * track has one at each end, for the trains that leave there. It is green when
 * the switch is free or set for that train, red when another train has it or
 * when the train on the track has to wait. The signals the player places are
 * here too; those the trains obey (see sim/signals.ts).
 */
import { twinOf } from '../sim/diagonal.ts';
import { sidings, type Siding } from '../sim/passing.ts';
import type { World } from '../sim/world.ts';
import { section, signalGreen } from '../sim/signals.ts';
import { DIRS } from '../sim/constants.ts';
import { sidesUp } from './slopes.ts';

export interface Signal {
  /** The last tile of the track and the switch behind it. */
  tile: number;
  out: number;
  /** All tiles of the track; for a signal the player placed, the section ahead of it. */
  track: readonly number[];
  /** Where it stands, in tiles, and how high. */
  x: number;
  y: number;
  h: number;
  /** The way its arm points: away from the track. */
  dx: number;
  dy: number;
  /** Placed by the player, for trains going this way. */
  placed?: number;
}

/** How far from the middle of its tile a signal stands. */
const OFF = 0.36;

export function signalsOf(world: World): Signal[] {
  const { width } = world.map;
  const out: Signal[] = [];
  const add = ({ junction, tracks }: Siding): void => {
    for (const track of tracks) {
      const tile = track[0];
      if (tile === undefined || junction >= world.size) continue;
      const place = world.surface(tile);
      // The player's own signal takes the place of this one.
      if (place === tile && (world.signals[tile]! & world.dirBetween(tile, junction)) !== 0) continue;
      if ((place !== tile && !twinOf(world.rails, place)) || world.portal[place] !== 0) continue;
      const step = junction - place;
      const [ex, ey] = step === 1 ? [1, 0] : step === -1 ? [-1, 0] : step === width ? [0, 1] : [0, -1];
      // On the right of the train; on a crossing with a road a bit further back, clear of the gates.
      const [rx, ry] = [-ey, ex];
      const at = world.roads[place] !== 0 && track[1] !== undefined && track[1] < world.size ? track[1] : place;
      out.push({
        tile,
        out: junction,
        track,
        x: (at % width) + 0.5 + (ex + rx) * OFF,
        y: Math.floor(at / width) + 0.5 + (ey + ry) * OFF,
        h: world.level[at]! + (sidesUp(world.rails, world.level, width, at) ? 0.5 : 0),
        dx: rx,
        dy: ry,
      });
    }
  };
  for (const s of sidings(world)) add(s);
  for (let i = 0; i < world.size; i++) {
    for (const d of DIRS) {
      if ((world.signals[i]! & d.bit) === 0) continue;
      const track = section(world, i, d.bit);
      const [rx, ry] = [-d.dy, d.dx];
      out.push({
        tile: i,
        out: track[0] ?? -1,
        track,
        x: (i % width) + 0.5 + (d.dx + rx) * OFF,
        y: Math.floor(i / width) + 0.5 + (d.dy + ry) * OFF,
        h: world.level[i]! + (sidesUp(world.rails, world.level, width, i) ? 0.5 : 0),
        dx: rx,
        dy: ry,
        placed: d.bit,
      });
    }
  }
  return out;
}

/** Whether a train on this track may go. */
export function isGreen(world: World, s: Signal): boolean {
  if (s.placed !== undefined) return signalGreen(world, s.tile, s.placed, s.track);
  const id = world.railReserved[s.out]!;
  if (id >= 0) {
    const v = world.vehicles.find((x) => x.id === id);
    if (!v) return true;
    const k = v.path.indexOf(s.out, v.pathIndex + 1);
    return k > 0 && v.path[k - 1] === s.tile;
  }
  // The switch is free: red only for a train that waits here to go this way.
  return !world.vehicles.some((v) => {
    if (v.model !== 'train' || !v.holding || v.path.length < 2) return false;
    const front = s.track.indexOf(v.path[v.path.length - 1]!);
    if (front < 0) return false;
    const before = s.track.indexOf(v.path[v.path.length - 2]!);
    return before > front || (before < 0 && v.path[v.path.length - 2] !== s.out);
  });
}
