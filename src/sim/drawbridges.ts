/**
 * Bridges that open for ships (GDD 5.4). A ship on its way calls the bridge.
 * It stops the traffic, waits until the span is empty, lifts it, and closes
 * again behind the ship. Cars and trains wait in front of the span meanwhile.
 * After closing it stays down for a while, so ships never block a road for good.
 */
import data from '../data/ships.json' with { type: 'json' };
import { TICKS_PER_DAY } from './constants.ts';
import { isShip } from './shipModels.ts';
import type { ModelId } from './types.ts';
import { spanAt } from './water.ts';
import type { World } from './world.ts';

const B = data.bridge;
const LIFT_TICKS = B.liftDays * TICKS_PER_DAY;

export interface Drawbridge {
  /** The tiles that open together (two bridges side by side open as one). */
  tiles: number[];
  /** `stop`: traffic is held back until the span is empty. */
  phase: 'stop' | 'lift' | 'open' | 'lower' | 'rest';
  /** 0 = closed, 1 = fully open. */
  lift: number;
  /** Ticks in this phase. */
  ticks: number;
  /** A ship asked for it during this tick. */
  called: boolean;
}

const bridgeAt = (world: World, i: number): Drawbridge | undefined => {
  if (world.drawbridges.size === 0) return undefined;
  const span = spanAt(world, i);
  return span && world.drawbridges.get(span[0]!);
};

/** How far towards the span a car or train may come (from the middle of the tile before it) and still stop: its front stays off the lifted part. */
export const holdLine = (v: { model: ModelId }): number => (v.model === 'train' ? 0.12 : 0.24);

/** Whether cars and trains have to wait before going onto a tile. */
export function spanClosed(world: World, i: number): boolean {
  const b = bridgeAt(world, i);
  return b !== undefined && b.phase !== 'rest';
}

/** How far the span on a tile is open, 0 to 1. */
export const liftAt = (world: World, i: number): number => bridgeAt(world, i)?.lift ?? 0;

/** A ship is close to a bridge. Returns whether it may go through now. */
export function callBridge(world: World, i: number): boolean {
  const span = spanAt(world, i);
  if (!span) return true;
  let b = world.drawbridges.get(span[0]!);
  if (!b) world.drawbridges.set(span[0]!, (b = { tiles: [...span], phase: 'stop', lift: 0, ticks: 0, called: true }));
  b.called = true;
  return b.phase === 'open' && b.ticks <= B.maxOpenDays * TICKS_PER_DAY;
}

/** Whether a car, train or ship is on the span or cannot stop before it any more. */
function inUse(world: World, tiles: readonly number[], ships: boolean): boolean {
  return world.vehicles.some((v) => {
    if (isShip(v) !== ships || v.state === 'idle' || v.state === 'servicing') return false;
    if (tiles.includes(v.tile) || v.trail.some((t) => tiles.includes(t))) return true;
    const next = v.path[v.pathIndex + 1];
    return v.state === 'driving' && next !== undefined && tiles.includes(next) && v.progress > (ships ? 0 : holdLine(v));
  });
}

export function updateDrawbridges(world: World): void {
  for (const [key, b] of world.drawbridges) {
    const span = spanAt(world, key);
    if (!span || span.length !== b.tiles.length || span[0] !== b.tiles[0]) {
      // The bridge was taken away or built differently.
      for (const t of b.tiles) world.dirty.add(t);
      world.drawbridges.delete(key);
      continue;
    }
    const go = (phase: Drawbridge['phase']): void => {
      b.phase = phase;
      // It looks different from now on.
      if (phase === 'lift' || phase === 'rest') for (const t of b.tiles) world.dirty.add(t);
      b.ticks = 0;
    };
    b.ticks++;
    if (b.phase === 'stop') {
      if (!b.called) go('rest');
      else if (!inUse(world, b.tiles, false)) go('lift');
    } else if (b.phase === 'lift') {
      b.lift = Math.min(1, b.lift + 1 / LIFT_TICKS);
      if (b.lift === 1) go('open');
    } else if (b.phase === 'open') {
      const late = b.ticks > B.maxOpenDays * TICKS_PER_DAY;
      if ((!b.called || late) && !inUse(world, b.tiles, true)) go('lower');
    } else if (b.phase === 'lower') {
      b.lift = Math.max(0, b.lift - 1 / LIFT_TICKS);
      if (b.lift === 0) go('rest');
    } else if (b.ticks > B.restDays * TICKS_PER_DAY) {
      if (b.called) go('stop');
      else world.drawbridges.delete(key);
    }
    b.called = false;
  }
}
