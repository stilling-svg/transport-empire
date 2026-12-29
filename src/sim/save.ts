/**
 * Saving and loading a game as versioned JSON (GDD 9).
 *
 * Everything the simulation needs is written out: the map as it is now (towns
 * grow, industries open and close), all player building, vehicles, money,
 * statistics and the state of every random generator, so a loaded game goes on
 * exactly as it would have. Typed arrays are stored as base64 text.
 *
 * Older saves are upgraded step by step by MIGRATIONS. Fields a save does not
 * have keep the values a new game starts with, so adding state later is safe.
 */
import { layFields } from '../mapgen/farmland.ts';
import { Rng } from '../mapgen/rng.ts';
import type { GameMap } from '../mapgen/types.ts';
import { DIRS } from './constants.ts';
import { newIndustryStats } from './economy.ts';
import { isElectric, joinedTrack } from './electric.ts';
import { isLoco } from './fleet.ts';
import { Finance } from './finance.ts';
import { separateTracks } from './parallel.ts';
import { newTownStats } from './towns.ts';
import type { Stop, StopKind } from './types.ts';
import { World } from './world.ts';

/** Bump when the save format changes in a way that needs a migration. */
export const SAVE_VERSION = 11;
const GAME_ID = 'transport-empire';

/** Short facts shown in the load list without reading the whole save. */
export interface SaveSummary {
  savedAt: number;
  day: number;
  money: number;
  totalProfit: number;
  /** Name of the biggest town, as a recognisable label for the map. */
  label: string;
  size: string;
  difficulty: string;
  tutorial?: boolean;
  /** Title of the scenario or daily challenge, and whether it is still going on. */
  challenge?: string;
  running?: boolean;
}

export interface SaveFile {
  game: typeof GAME_ID;
  version: number;
  summary: SaveSummary;
  map: Record<string, unknown>;
  world: Record<string, unknown>;
}

/** Upgrades a save from version n to n + 1. */
const MIGRATIONS: Record<number, (save: SaveFile) => SaveFile> = {
  // Version 2 keeps trees away from farms; loadGame clears them once the map is decoded.
  1: (save) => save,
  // Version 3 lets a station have several kinds of stop; loadGame fills in `kinds`.
  2: (save) => save,
  // Version 4 adds tunnels: roads and rails got a second, empty half.
  3: (save) => save,
  // Version 5 lets bridges stand above the water; loadGame fills in `level`.
  4: (save) => save,
  // Version 6 raises depots to their road or track; loadGame does it.
  5: (save) => save,
  // Version 7 keeps diagonal tracks side by side apart; loadGame does it.
  6: (save) => save,
  // Version 8 needs wires for electric locomotives; loadGame hangs them where such trains run.
  7: (save) => save,
  // Version 9 adds ships; older games start without any.
  8: (save) => save,
  // Version 10 adds rivals; older games go on without any.
  9: (save) => save,
  // Version 11 adds airports and planes.
  10: (save) => save,
};

/** World fields that are not saved: derived from other state or only for this session. */
const SKIP = new Set(['map', 'rules', 'dirty', 'undoStack', 'labelsDirty', 'builds', 'waterChanges', 'actor', 'own', 'speedDay', 'speedNow', 'festivalMultiplier']);

// ---------------------------------------------------------------------------
// Encoding of values that JSON cannot hold directly

type TypedArray = Uint8Array | Int8Array | Uint16Array | Int16Array | Int32Array | Uint32Array | Float32Array | Float64Array;
const TYPED: Record<string, new (buf: ArrayBuffer) => TypedArray> = {
  Uint8Array,
  Int8Array,
  Uint16Array,
  Int16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
};

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function encode(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (ArrayBuffer.isView(value)) {
    const ta = value as TypedArray;
    const bytes = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength);
    return { $typed: ta.constructor.name, data: toBase64(bytes) };
  }
  if (value instanceof Rng) return { $rng: value.getState() };
  if (value instanceof Map) return { $map: [...value.entries()].map(([k, v]) => [encode(k), encode(v)]) };
  if (value instanceof Set) return { $set: [...value].map(encode) };
  if (Array.isArray(value)) return value.map(encode);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = encode(v);
  return out;
}

function decode(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(decode);
  const o = value as Record<string, unknown>;
  if (typeof o.$typed === 'string') {
    const bytes = fromBase64(o.data as string);
    const Ctor = TYPED[o.$typed];
    if (!Ctor) throw new Error(`Unknown array type in save: ${o.$typed}`);
    return new Ctor(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  }
  if (Array.isArray(o.$rng)) return { $rng: o.$rng };
  if (Array.isArray(o.$map)) return new Map((o.$map as Array<[unknown, unknown]>).map(([k, v]) => [decode(k), decode(v)]));
  if (Array.isArray(o.$set)) return new Set((o.$set as unknown[]).map(decode));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) out[k] = decode(v);
  return out;
}

/** Copies a decoded saved value into the live value `target`, keeping its type. */
function restoreInto(target: unknown, saved: unknown): unknown {
  if (target instanceof Rng) {
    target.setState((saved as { $rng: number[] }).$rng);
    return target;
  }
  if (ArrayBuffer.isView(target) && ArrayBuffer.isView(saved)) {
    const t = target as TypedArray;
    const s = saved as TypedArray;
    // An array that has grown since keeps its new part as in a new game.
    if (s.length <= t.length) {
      t.set(s as never);
      return t;
    }
    return s;
  }
  if (target instanceof Map && saved instanceof Map) {
    target.clear();
    for (const [k, v] of saved) target.set(k, v);
    return target;
  }
  if (Array.isArray(target) && Array.isArray(saved)) {
    target.length = 0;
    target.push(...saved);
    return target;
  }
  if (target !== null && typeof target === 'object' && saved !== null && typeof saved === 'object' && !Array.isArray(saved)) {
    for (const [k, v] of Object.entries(saved)) {
      const t = target as Record<string, unknown>;
      t[k] = restoreInto(t[k], v);
    }
    return target;
  }
  return saved;
}

// ---------------------------------------------------------------------------

export function summarize(world: World, tutorial = false): SaveSummary {
  const biggest = [...world.map.towns].sort((a, b) => b.population - a.population)[0];
  return {
    savedAt: Date.now(),
    day: world.day,
    money: world.finance.money,
    totalProfit: world.finance.totalProfit,
    label: biggest ? biggest.name : world.map.seed,
    size: world.map.settings?.size ?? 'small',
    difficulty: world.map.settings?.difficulty ?? 'normal',
    ...(tutorial ? { tutorial } : {}),
    ...(world.challenge ? { challenge: world.challenge.title, running: world.status === 'playing' } : {}),
  };
}

/** The whole game as a JSON-ready object. */
export function saveGame(world: World, tutorial = false): SaveFile {
  const map = encode(world.map) as Record<string, unknown>;
  const state: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(world)) {
    if (SKIP.has(k) || typeof v === 'function') continue;
    state[k] = encode(v);
  }
  return { game: GAME_ID, version: SAVE_VERSION, summary: summarize(world, tutorial), map, world: state };
}

export function saveGameToString(world: World, tutorial = false): string {
  return JSON.stringify(saveGame(world, tutorial));
}

/** Rebuilds a world from a save; throws if the save is not ours or is newer than this game. */
export function loadGame(input: SaveFile | string): World {
  let save = (typeof input === 'string' ? JSON.parse(input) : structuredClone(input)) as SaveFile;
  if (save.game !== GAME_ID) throw new Error('This is not a Transport Empire save');
  if (save.version > SAVE_VERSION) throw new Error('This save comes from a newer version of the game');
  const from = save.version;
  while (save.version < SAVE_VERSION) {
    const migrate = MIGRATIONS[save.version];
    if (!migrate) throw new Error(`Cannot upgrade a save from version ${save.version}`);
    save = migrate(save);
    save.version++;
  }
  const map = decode(save.map) as GameMap;
  const saved = decode(save.world) as Record<string, unknown>;
  // A fresh world on the saved map, then the saved state on top. The world
  // constructor lays town streets, so the map arrays are restored afterwards.
  const mapCopy = decode(save.map) as GameMap;
  const world = new World(map);
  restoreInto(world.map, mapCopy);
  const w = world as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(saved)) {
    if (SKIP.has(k)) continue;
    if (w[k] instanceof Finance || (w[k] !== null && typeof w[k] === 'object')) w[k] = restoreInto(w[k], v);
    else w[k] = v;
  }
  if (from < 2) {
    const built = (i: number): boolean => world.roads[i] !== 0 || world.rails[i] !== 0 || world.stopAt[i]! >= 0 || world.depotAt[i]! >= 0;
    for (const ind of world.map.industries) {
      if (ind.type === 'farm' && !world.industryStats[ind.id]?.closed) layFields(world.map, ind, built);
    }
  }
  if (from < 5) world.level.set(world.map.heights);
  if (from < 3) {
    for (const stop of world.stops.values()) {
      const old = stop as Stop & { kind?: StopKind };
      stop.kinds = stop.tiles.map(() => old.kind ?? 'bus');
      delete old.kind;
    }
  }
  if (from < 6) {
    for (const { tile, kind } of world.depots.values()) {
      const way = DIRS.find((d) => (kind === 'rail' ? world.rails : world.roads)[tile]! & d.bit);
      if (way) world.level[tile] = Math.max(world.level[tile]!, world.level[tile + way.dx + way.dy * world.map.width]!);
    }
  }
  if (from < 7) separateTracks(world, Array.from({ length: world.size }, (_, i) => i));
  if (from < 8) {
    for (const v of world.vehicles) {
      const depot = world.depots.get(v.depotId);
      if (v.model !== 'train' || !(isElectric(v.loco) || (v.replaceWith && isLoco(v.replaceWith) && isElectric(v.replaceWith)))) continue;
      for (const at of [depot?.tile, v.tile]) if (at !== undefined) for (const t of joinedTrack(world, at)) world.wires[t] = 1;
    }
  }
  world.rivals.forEach((r) => {
    r.finance = restoreInto(new Finance(world.rules), r.finance) as Finance;
  });
  // What towns and industries keep count of has grown over time.
  for (const [k, s] of world.townStats.entries()) world.townStats[k] = { ...newTownStats(), ...s };
  for (const [k, s] of world.industryStats.entries()) world.industryStats[k] = { ...newIndustryStats(s.production), ...s };
  world.labelsDirty = true;
  return world;
}
