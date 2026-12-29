/** Shared map types. Plain data only, so maps can be saved as JSON later. */

export const Terrain = {
  Grass: 0,
  Rough: 1,
  Farmland: 2,
  Forest: 3,
  Rock: 4,
  Water: 5,
  Desert: 6,
  Jungle: 7,
} as const;
export type Terrain = (typeof Terrain)[keyof typeof Terrain];

/** What kind of water a tile holds (only meaningful when terrain is Water). */
export const WaterKind = {
  None: 0,
  Sea: 1,
  Lake: 2,
  River: 3,
} as const;
export type WaterKind = (typeof WaterKind)[keyof typeof WaterKind];

export type MapSize = 'small' | 'medium' | 'large';
export type TownAmount = 'few' | 'normal' | 'many';

/** Share of the whole map (in %) for each terrain type. Grassland is the rest. */
export interface TerrainMix {
  water: number;
  mountains: number;
  forest: number;
  jungle: number;
  desert: number;
}

export const MIX_KEYS = ['water', 'mountains', 'forest', 'jungle', 'desert'] as const;
export type MixKey = (typeof MIX_KEYS)[number];

export type PresetId = 'temperate' | 'desert' | 'jungle' | 'mountains' | 'islands' | 'custom';

export const PRESETS: Record<Exclude<PresetId, 'custom'>, TerrainMix> = {
  temperate: { water: 22, mountains: 8, forest: 20, jungle: 0, desert: 0 },
  desert: { water: 8, mountains: 10, forest: 2, jungle: 0, desert: 55 },
  jungle: { water: 18, mountains: 6, forest: 10, jungle: 45, desert: 0 },
  mountains: { water: 15, mountains: 40, forest: 20, jungle: 0, desert: 0 },
  islands: { water: 55, mountains: 5, forest: 15, jungle: 5, desert: 0 },
};

/** Limits that keep every map playable. */
export const MIX_LIMITS = { waterMax: 60, totalMax: 85 } as const;

export function grassShare(mix: TerrainMix): number {
  return 100 - MIX_KEYS.reduce((s, k) => s + mix[k], 0);
}

/**
 * Brings a mix within the limits. If `changed` is given, that value is kept
 * (as far as allowed) and the others shrink proportionally to make room.
 */
export function normalizeMix(input: TerrainMix, changed?: MixKey): TerrainMix {
  const mix: TerrainMix = { ...input };
  for (const k of MIX_KEYS) mix[k] = Math.max(0, Math.round(Number.isFinite(mix[k]) ? mix[k] : 0));
  mix.water = Math.min(mix.water, MIX_LIMITS.waterMax);
  for (const k of MIX_KEYS) mix[k] = Math.min(mix[k], MIX_LIMITS.totalMax);
  let total = MIX_KEYS.reduce((s, k) => s + mix[k], 0);
  if (total <= MIX_LIMITS.totalMax) return mix;
  const others = MIX_KEYS.filter((k) => k !== changed);
  const fixed = changed ? mix[changed] : 0;
  const room = MIX_LIMITS.totalMax - fixed;
  const othersTotal = others.reduce((s, k) => s + mix[k], 0);
  for (const k of others) mix[k] = Math.floor((mix[k] * room) / othersTotal);
  total = MIX_KEYS.reduce((s, k) => s + mix[k], 0);
  // Rounding can leave us 1–2 % over; take it from the largest other value.
  while (total > MIX_LIMITS.totalMax) {
    const k = others.reduce((a, b) => (mix[a] >= mix[b] ? a : b));
    mix[k]--;
    total--;
  }
  return mix;
}

/** Game difficulty (GDD 6.3 and 7); the map generator ignores it. */
export type Difficulty = 'easy' | 'normal' | 'hard' | 'sandbox';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard', 'sandbox'];

export interface MapSettings {
  size: MapSize;
  towns: TownAmount;
  /** Which ready-made map type the mix came from ('custom' when edited). */
  preset: PresetId;
  mix: TerrainMix;
  difficulty: Difficulty;
  /** How many computer companies there are (none when missing). The map is the same with and without them. */
  rivals?: number;
}
export const MAX_RIVALS = 3;

export const DEFAULT_SETTINGS: MapSettings = {
  size: 'medium',
  towns: 'normal',
  preset: 'temperate',
  mix: { ...PRESETS.temperate },
  difficulty: 'normal',
};

/** Fills in missing settings; a preset without a mix uses the preset's mix. */
export function completeSettings(partial: Partial<MapSettings> = {}): MapSettings {
  const preset = partial.preset ?? (partial.mix ? 'custom' : 'temperate');
  const mix = partial.mix ?? (preset === 'custom' ? PRESETS.temperate : PRESETS[preset]);
  return {
    size: partial.size ?? DEFAULT_SETTINGS.size,
    towns: partial.towns ?? DEFAULT_SETTINGS.towns,
    preset,
    mix: normalizeMix(mix),
    difficulty: partial.difficulty ?? DEFAULT_SETTINGS.difficulty,
    ...(partial.rivals === undefined ? {} : { rivals: Math.max(0, Math.min(MAX_RIVALS, Math.round(partial.rivals))) }),
  };
}

export const MAP_DIMENSIONS: Record<MapSize, number> = {
  small: 64,
  medium: 128,
  large: 256,
};

export type IndustryType =
  | 'coal_mine'
  | 'power_station'
  | 'farm'
  | 'food_factory'
  | 'forest'
  | 'sawmill'
  | 'oil_field'
  | 'refinery'
  | 'iron_mine'
  | 'steel_mill'
  | 'car_factory'
  | 'oil_rig';

export interface Town {
  id: number;
  name: string;
  /** Centre tile. */
  x: number;
  y: number;
  population: number;
}

export interface Industry {
  id: number;
  type: IndustryType;
  /** Top-left tile of the 2x2 footprint. */
  x: number;
  y: number;
}

/** Occupancy layer values. */
export const Occupant = {
  None: 0,
  Town: 1,
  Industry: 2,
  /** The player's headquarters (see sim/company.ts). */
  Headquarters: 3,
  /** An airport of the player's (see sim/airports.ts); the id is that of its hangar. */
  Airport: 4,
} as const;
export type Occupant = (typeof Occupant)[keyof typeof Occupant];

export interface GameMap {
  /** The seed the player asked for. */
  seed: string;
  /** The seed actually used (differs if earlier attempts failed validation). */
  usedSeed: string;
  attempts: number;
  settings: MapSettings;
  width: number;
  height: number;
  maxHeight: number;
  /** Tile height, 0 = sea level. Index = y * width + x. */
  heights: Uint8Array;
  terrain: Uint8Array;
  water: Uint8Array;
  occupant: Uint8Array;
  /** Id of the town or industry occupying the tile, -1 if none. */
  occupantId: Int16Array;
  towns: Town[];
  industries: Industry[];
}
