/**
 * Scenarios and the daily challenge (GDD 7½): a fixed map, one task, a number of
 * years and three medals. The daily challenge follows from the date alone, so
 * everybody gets the same one.
 */
import data from '../data/challenges.json' with { type: 'json' };
import { generateMap } from '../mapgen/generator.ts';
import { Rng } from '../mapgen/rng.ts';
import { completeSettings, type MapSettings, type PresetId } from '../mapgen/types.ts';
import { dateOf } from './calendar.ts';
import { cargoInfo, type CargoId } from './cargo.ts';
import { World } from './world.ts';

/** What is counted: money, tons of one cargo, all freight, towns served, or the growth in % of the town that grew most. */
export type ChallengeGoal = 'profit' | 'cargo' | 'freight' | 'towns' | 'growth';

/** 0 = none, 1 = bronze, 2 = silver, 3 = gold. */
export type Medal = 0 | 1 | 2 | 3;

/** The part of a challenge that belongs to the running game and is saved with it. */
export interface Challenge {
  id: string;
  title: string;
  text: string;
  tip: string;
  goal: ChallengeGoal;
  cargo?: CargoId;
  /** What bronze, silver and gold take. */
  medals: [number, number, number];
  years: number;
  /** The day of a daily challenge, "2026-12-28". */
  date?: string;
  /** How many people lived in each town at the start. */
  population: number[];
  /** Set when time is up or gold is won: the result that counts. */
  result?: { score: number; medal: Medal };
}

export interface ChallengePlan {
  challenge: Omit<Challenge, 'population'>;
  seed: string;
  settings: MapSettings;
}

const START_YEAR = 1930;

export const SCENARIOS: readonly ChallengePlan[] = data.scenarios.map((s) => ({
  challenge: { id: s.id, title: s.title, text: s.text, tip: s.tip, goal: s.goal as ChallengeGoal, ...('cargo' in s ? { cargo: s.cargo as CargoId } : {}), medals: s.medals as [number, number, number], years: s.years },
  seed: s.seed,
  settings: completeSettings(s.settings as Partial<MapSettings>),
}));

/** The challenge of a day ("2026-12-28"). */
export function dailyChallenge(date: string): ChallengePlan {
  const d = data.daily;
  // Task and landscape go round in turn from day to day; the map is new each time.
  const day = Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  const goal = d.goals[((day % d.goals.length) + d.goals.length) % d.goals.length]!;
  const preset = d.presets[new Rng(`daily-land-${date}`).int(0, d.presets.length - 1)] as PresetId;
  return {
    challenge: {
      id: `daily-${date}`,
      title: 'Daily challenge',
      text: goal.text,
      tip: `Today’s land: ${preset}. Everybody plays the same map today.`,
      goal: goal.goal as ChallengeGoal,
      ...('cargo' in goal ? { cargo: goal.cargo as CargoId } : {}),
      medals: goal.medals as [number, number, number],
      years: d.years,
      date,
    },
    seed: `daily-${date}`,
    settings: completeSettings({ ...(d.settings as Partial<MapSettings>), preset }),
  };
}

/** A date as the player's own calendar has it, "2026-12-28". */
export function dayName(d: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function startChallenge(plan: ChallengePlan): World {
  const world = new World(generateMap(plan.seed, plan.settings));
  world.challenge = { ...plan.challenge, medals: [...plan.challenge.medals], population: world.map.towns.map((t) => t.population) };
  return world;
}

/** The count so far. */
export function scoreOf(world: World, c: Challenge): number {
  switch (c.goal) {
    case 'profit':
      return Math.round(world.finance.totalProfit);
    case 'cargo':
      return Math.floor(world.company.carried[c.cargo!] ?? 0);
    case 'freight':
      return Math.floor(Object.entries(world.company.carried).reduce((sum, [cargo, n]) => (cargo === 'passengers' || cargo === 'mail' ? sum : sum + n!), 0));
    case 'towns':
      return world.company.towns.length;
    case 'growth':
      return Math.floor(Math.max(0, ...world.map.towns.map((t, id) => (t.population / (c.population[id] ?? t.population) - 1) * 100)));
  }
}

export const medalFor = (c: Pick<Challenge, 'medals'>, score: number): Medal => c.medals.filter((m) => score >= m).length as Medal;

/** A count with its unit: "$120,000", "4,000 t of coal", "45 % growth". */
export function scoreText(c: Pick<Challenge, 'goal' | 'cargo'>, score: number): string {
  const n = Math.abs(score).toLocaleString('en-US');
  switch (c.goal) {
    case 'profit':
      return `${score < 0 ? '-' : ''}$${n}`;
    case 'cargo':
      return c.cargo === 'passengers' ? `${n} passengers` : `${n} ${cargoInfo(c.cargo!).unit} of ${cargoInfo(c.cargo!).name.toLowerCase()}`;
    case 'freight':
      return `${n} t of freight`;
    case 'towns':
      return `${n} town${score === 1 ? '' : 's'}`;
    case 'growth':
      return `${n} % growth`;
  }
}

/** The first year after the challenge. */
export const endYear = (c: Pick<Challenge, 'years'>): number => START_YEAR + c.years;

/**
 * Month end: is it over? A scenario ends as soon as gold is won; a daily
 * challenge always runs its full time, as the exact result counts.
 */
export function checkChallenge(world: World): 'won' | 'timeUp' | null {
  const c = world.challenge;
  if (!c || c.result) return null;
  const score = scoreOf(world, c);
  const medal = medalFor(c, score);
  const over = dateOf(world.day).year >= endYear(c);
  if (!over && (c.date !== undefined || medal < 3)) return null;
  c.result = { score, medal };
  world.status = medal > 0 ? 'won' : 'timeUp';
  return world.status;
}
