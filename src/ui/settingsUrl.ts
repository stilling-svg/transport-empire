/** Map settings in the page address, so a shared link shows the same map. */
import {
  DIFFICULTIES,
  MAP_DIMENSIONS,
  MIX_KEYS,
  PRESETS,
  completeSettings,
  type Difficulty,
  type MapSettings,
  type MapSize,
  type PresetId,
  type TerrainMix,
  type TownAmount,
} from '../mapgen/types.ts';

const MIX_LETTER: Record<keyof TerrainMix, string> = {
  water: 'w',
  mountains: 'm',
  forest: 'f',
  jungle: 'j',
  desert: 'd',
};

/** "w22m8f20j0d0" */
export function encodeMix(mix: TerrainMix): string {
  return MIX_KEYS.map((k) => `${MIX_LETTER[k]}${mix[k]}`).join('');
}

export function decodeMix(text: string): TerrainMix | null {
  const mix: Partial<TerrainMix> = {};
  for (const k of MIX_KEYS) {
    const m = new RegExp(`${MIX_LETTER[k]}(\\d{1,3})`).exec(text);
    if (!m) return null;
    mix[k] = Number(m[1]);
  }
  return mix as TerrainMix;
}

export function writeSettings(params: URLSearchParams, seed: string, s: MapSettings): void {
  params.set('seed', seed);
  params.set('size', s.size);
  params.set('towns', s.towns);
  params.set('map', s.preset);
  if (s.preset === 'custom') params.set('mix', encodeMix(s.mix));
  else params.delete('mix');
  params.set('level', s.difficulty);
  if (s.rivals === undefined) params.delete('rivals');
  else params.set('rivals', String(s.rivals));
}

/** Settings from an address, or null when it has no seed (then the setup screen is shown). */
export function readSettings(params: URLSearchParams): { seed: string; settings: MapSettings } | null {
  const seed = params.get('seed');
  if (!seed) return null;
  const size = params.get('size');
  const towns = params.get('towns');
  const map = params.get('map');
  const mix = decodeMix(params.get('mix') ?? '');
  const level = params.get('level');
  const rivals = params.get('rivals');
  const preset: PresetId | undefined =
    map && (map in PRESETS || map === 'custom') ? (map as PresetId) : undefined;
  return {
    seed,
    settings: completeSettings({
      size: size && size in MAP_DIMENSIONS ? (size as MapSize) : undefined,
      towns: towns === 'few' || towns === 'normal' || towns === 'many' ? (towns as TownAmount) : undefined,
      preset: preset === 'custom' && !mix ? 'temperate' : preset,
      mix: preset === 'custom' && mix ? mix : undefined,
      difficulty: level && (DIFFICULTIES as readonly string[]).includes(level) ? (level as Difficulty) : undefined,
      rivals: rivals !== null && /^\d$/.test(rivals) ? Number(rivals) : undefined,
    }),
  };
}
