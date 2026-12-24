/**
 * Seasons and weather (GDD 13). Both follow from the seed and the date alone,
 * so nothing is saved and the same game always gets the same weather. It has a
 * small effect: snowfall and storms slow road vehicles, and farms follow the year.
 */
import data from '../data/weather.json' with { type: 'json' };
import type { GameMap } from '../mapgen/types.ts';
import { dateOf } from './calendar.ts';

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow';

export interface Weather {
  kind: WeatherKind;
  /** From 0 (just starting or ending) to 1, for fading the picture. */
  strength: number;
}

export function seasonOf(day: number): Season {
  const { month } = dateOf(day);
  return month < 2 || month === 11 ? 'winter' : month < 5 ? 'spring' : month < 8 ? 'summer' : 'autumn';
}

/** Desert and jungle maps have no snow. */
export function isWarm(map: GameMap): boolean {
  const mix = map.settings?.mix;
  return mix !== undefined && mix.desert + mix.jungle >= data.warmShare;
}

const isDry = (map: GameMap): boolean => (map.settings?.mix.desert ?? 0) >= data.warmShare;

/** A number from 0 to 1 that only depends on its arguments. */
function chance(seed: string, spell: number, what: number): number {
  let h = 2166136261 ^ Math.imul(spell + 1, 0x9e3779b1) ^ Math.imul(what + 1, 0x85ebca6b);
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x297a2d39);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The weather at a moment. Every 30 days has at most one spell of rain or snow. */
export function weatherAt(map: GameMap, day: number): Weather {
  const every = data.spellEveryDays;
  const spell = Math.floor(day / every);
  const roll = (what: number): number => chance(map.seed, spell, what);
  const [short, long] = data.spellDays as [number, number];
  const length = short + roll(1) * (long - short);
  const from = spell * every + roll(2) * (every - length);
  // The season in which it starts decides what falls.
  const season = seasonOf(from);
  const wet = roll(3) < data.wetChance[season] * (isDry(map) ? data.desertWetFactor : 1);
  const into = day - from;
  if (!wet || into < 0 || into >= length) return { kind: roll(4) < 0.35 ? 'cloudy' : 'clear', strength: 1 };
  const strength = Math.min(1, into / 2, (length - into) / 2);
  if (season === 'winter' && !isWarm(map)) return { kind: from < 60 ? 'rain' : 'snow', strength };
  return { kind: roll(5) < data.stormChance[season] ? 'storm' : 'rain', strength };
}

/** How fast road vehicles drive in this weather. The first year is calm. */
export function roadSpeedFactor(map: GameMap, day: number): number {
  if (day < data.calmDays) return 1;
  const { kind } = weatherAt(map, Math.floor(day));
  return kind === 'snow' || kind === 'storm' ? data.roadSpeed[kind] : 1;
}

/** What farms make at this time of year, 1 on average. The first year has no lean months. */
export function farmFactor(day: number): number {
  const f = data.farmByMonth[dateOf(day).month]!;
  return day < data.calmDays ? Math.max(1, f) : f;
}
