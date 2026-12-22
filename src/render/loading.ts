/**
 * How a vehicle looks while it loads and unloads. The simulation moves the
 * cargo in one go on arrival; here the wagons are emptied and filled one by
 * one while the vehicle stands at the stop.
 */

/** What was on board before the vehicle arrived. */
export interface Before {
  load: number;
  loadTick: number;
  loadFrom: number;
}

export interface LoadingLook {
  /** Wagons (from the front) that look loaded. */
  filled: number;
  /** The wagon being worked on (0-based), or -1. */
  busy: number;
  /** Cargo is on its way out of the wagon instead of into it. */
  out: boolean;
}

/** Wagons that look loaded with this much on board. */
export function filledWagons(load: number, capacity: number, wagons: number): number {
  return load <= 0 || capacity <= 0 ? 0 : Math.min(wagons, Math.ceil((load / capacity) * wagons - 1e-6));
}

/** The look at `t`, from 0 (arrived) to 1 (done). Road vehicles count as one wagon. */
export function loadingLook(t: number, before: Before, now: Before, capacity: number, wagons: number): LoadingLook {
  const a = filledWagons(before.load, capacity, wagons);
  const b = filledWagons(now.load, capacity, wagons);
  if (t >= 1) return { filled: b, busy: -1, out: false };
  const kept = now.load > 0 && now.loadTick === before.loadTick && now.loadFrom === before.loadFrom;
  const start = kept ? a : 0;
  // First everything off, then the new cargo on.
  const unload = kept || a === 0 ? 0 : b === 0 ? 1 : 0.5;
  if (t < unload) {
    const done = Math.floor((t / unload) * a);
    return { filled: a - done, busy: a - done - 1, out: true };
  }
  if (b <= start) return { filled: b, busy: -1, out: false };
  const done = Math.floor(((t - unload) / (1 - unload)) * (b - start));
  return { filled: start + done, busy: start + done, out: false };
}
