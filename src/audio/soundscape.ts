/** What is heard from the map: only things on the screen, and more the closer the player looks. */
import { Terrain } from '../mapgen/types.ts';
import { twinOf } from '../sim/diagonal.ts';
import { seasonOf, weatherAt } from '../sim/weather.ts';
import { isShip } from '../sim/shipModels.ts';
import { rideOf } from '../sim/planes.ts';
import type { Vehicle } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { AudioPlayer } from './player.ts';

export interface Ear {
  /** Size of the screen in pixels. */
  width: number;
  height: number;
  zoom: number;
  /** Where a tile is on the screen. */
  place: (tile: number) => { x: number; y: number };
  /** The tile in the middle of the screen, or -1. */
  middle: () => number;
}

/** Loudness by zoom: nothing far out, everything close up. */
export const closeness = (zoom: number): number => Math.max(0, Math.min(1, (zoom - 0.35) / 1.3));

/** How loud something on the screen is (0 when it is outside), and from which side it comes. */
export function hear(ear: Ear, tile: number): { gain: number; pan: number } {
  const { x, y } = ear.place(tile);
  if (x < 0 || y < 0 || x > ear.width || y > ear.height) return { gain: 0, pan: 0 };
  const dx = (x / ear.width) * 2 - 1;
  const dy = (y / ear.height) * 2 - 1;
  return { gain: closeness(ear.zoom) * (1 - 0.5 * Math.min(1, Math.hypot(dx, dy))), pan: dx * 0.7 };
}

/** Where a plane is in the sounds it makes: before its start, starting, in the air until the wheels touch, or down. */
function planeMove(v: Vehicle): 'below' | 'starting' | 'above' | 'down' {
  const f = v.flight!;
  if (f.phase === 'air' || f.phase === 'hold') return 'above';
  if (f.phase !== 'takeoff' && f.phase !== 'landing') return f.phase === 'cross' ? 'down' : 'below';
  const r = rideOf(v);
  const past = r.ticks - f.ticks >= r.mark;
  return f.phase === 'takeoff' ? (past ? 'starting' : 'below') : past ? 'down' : 'above';
}

export class Soundscape {
  private readonly audio: AudioPlayer;
  private world: World | null = null;
  /** Vehicles that stood at a stop when we last looked. */
  private loading = new Set<number>();
  /** Planes on their way down, and those that have not begun to roll for their start. */
  private above: ReadonlySet<number> = new Set();
  private below: ReadonlySet<number> = new Set();
  private sinceLook = 0;
  private nextBird = 5;

  constructor(audio: AudioPlayer) {
    this.audio = audio;
  }

  /** `dt` in real seconds; `weather` is false when the player has turned the weather off. */
  update(world: World, ear: Ear, speed: number, dt: number, weather: boolean): void {
    if (world !== this.world) {
      this.world = world;
      this.loading.clear();
      for (const v of world.vehicles) if (v.state === 'loading') this.loading.add(v.id);
    }
    // Listening ten times a second is plenty.
    this.sinceLook += dt;
    if (this.sinceLook < 0.1) return;
    const passed = this.sinceLook;
    this.sinceLook = 0;
    if (speed === 0) {
      for (const name of ['rain', 'town', 'chuff'] as const) this.audio.loop(name, 0);
      return;
    }
    this.vehicles(world, ear, speed);
    this.surroundings(world, ear, passed, weather);
  }

  private vehicles(world: World, ear: Ear, speed: number): void {
    let steam = 0;
    const loading = new Set<number>();
    const above = new Set<number>();
    const below = new Set<number>();
    for (const v of world.vehicles) {
      if (v.state === 'loading') {
        loading.add(v.id);
        continue;
      }
      if (v.state !== 'driving' || v.brokenTicks > 0 || (v.tile >= world.size && !twinOf(world.rails, v.tile - world.size))) continue;
      if (v.flight) {
        const move = planeMove(v);
        if (move === 'above') above.add(v.id);
        else if (move === 'below') below.add(v.id);
        const start = move === 'starting' && this.below.has(v.id);
        const down = move === 'down' && this.above.has(v.id);
        const field = world.depots.get(v.flight.airport);
        if ((!start && !down) || !field) continue;
        const { gain, pan } = hear(ear, field.tile);
        if (gain === 0) continue;
        if (start) this.audio.play(v.model === 'kittiwake' ? 'jet' : 'propellers', { gain, pan, rate: v.model === 'cormorant' ? 0.85 : 1 });
        else {
          // Bigger planes have bigger wheels.
          const rate = v.model === 'lapwing' ? 1.15 : v.model === 'cormorant' ? 1 : 0.88;
          this.audio.play('touchdown', { gain, pan, rate });
          this.audio.play('brakes', { gain, pan, rate, delay: 0.25 });
        }
        continue;
      }
      const train = v.model === 'train';
      const left = this.loading.has(v.id);
      if (!left && !(train && v.loco === 'kestrel')) continue;
      const { gain, pan } = hear(ear, world.surface(v.tile));
      if (gain === 0) continue;
      if (train && v.loco === 'kestrel') steam = Math.max(steam, gain * gain);
      if (left && isShip(v)) this.audio.play('shiphorn', { gain, pan, rate: v.cargo === 'passengers' ? 1.2 : 0.95 + (v.id % 4) * 0.03 });
      else if (left && train) this.audio.play(v.loco === 'kestrel' ? 'whistle' : 'airhorn', { gain, pan, rate: 0.95 + (v.id % 5) * 0.025 });
      // A bus now and then; every one of them would be too much.
      else if (left && Math.random() < 0.2) this.audio.play('horn', { gain, pan, rate: 0.9 + (v.id % 6) * 0.04 });
    }
    this.loading = loading;
    this.above = above;
    this.below = below;
    this.audio.loop('chuff', steam, Math.min(1.6, Math.sqrt(speed)));
  }

  private surroundings(world: World, ear: Ear, dt: number, weather: boolean): void {
    const now = weatherAt(world.map, world.day);
    const wet = weather && (now.kind === 'rain' || now.kind === 'storm');
    this.audio.loop('rain', wet ? now.strength * (now.kind === 'storm' ? 1 : 0.65) * (0.5 + 0.5 * closeness(ear.zoom)) : 0);

    let town = 0;
    if (ear.zoom > 0.7) {
      for (const t of world.map.towns) {
        const { gain } = hear(ear, t.y * world.map.width + t.x);
        town = Math.max(town, gain * Math.min(1, t.population / 1500));
      }
    }
    this.audio.loop('town', town);

    this.nextBird -= dt;
    if (this.nextBird <= 0) {
      this.nextBird = 5 + Math.random() * 12;
      const season = seasonOf(world.day);
      if (!wet && now.kind !== 'snow' && season !== 'winter' && treesNear(world, ear.middle())) {
        this.audio.play('bird', { gain: closeness(ear.zoom) * (season === 'autumn' ? 0.5 : 1), pan: Math.random() - 0.5, rate: 0.85 + Math.random() * 0.3 });
      }
    }
  }
}

/** Whether there is wood within a few tiles. */
export function treesNear(world: World, tile: number): boolean {
  const { width, height, terrain } = world.map;
  if (tile < 0) return false;
  const [cx, cy] = [tile % width, Math.floor(tile / width)];
  for (let y = Math.max(0, cy - 4); y <= Math.min(height - 1, cy + 4); y++) {
    for (let x = Math.max(0, cx - 4); x <= Math.min(width - 1, cx + 4); x++) {
      const t = terrain[y * width + x];
      if (t === Terrain.Forest || t === Terrain.Jungle) return true;
    }
  }
  return false;
}
