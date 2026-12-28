/**
 * Difficulty, goal, victory and bankruptcy (GDD 6.3 and 7).
 */
import rules from '../data/rules.json' with { type: 'json' };
import type { Difficulty } from '../mapgen/types.ts';
import { dateOf } from './calendar.ts';
import { checkChallenge } from './challenges.ts';
import type { World } from './world.ts';

export interface DifficultyRules {
  name: string;
  startMoney: number;
  maxLoan: number;
  interestRate: number;
  /** Multiplies every delivery payment. */
  payment: number;
  subsidyMultiplier: number;
  /** Total profit to reach by the deadline; 0 = no goal (sandbox). */
  goal: number;
}

export const DEADLINE_YEAR: number = rules.deadlineYear;
export const BANKRUPTCY_WARN_MONTHS: readonly number[] = rules.bankruptcy.warnMonths;
export const BANKRUPTCY_LOSE_MONTHS: number = rules.bankruptcy.loseMonths;

export function difficultyRules(d: Difficulty): DifficultyRules {
  return (rules.difficulties as Record<Difficulty, DifficultyRules>)[d];
}

/**
 * Where the game stands: playing towards the goal, goal reached, time up
 * without reaching it, bankrupt, or playing on without a goal.
 */
export type GameStatus = 'playing' | 'won' | 'timeUp' | 'bankrupt' | 'free';

/** A result the player has to see once (the UI shows a dialog). */
export type GameEvent = 'won' | 'timeUp' | 'bankrupt';

/**
 * Month-end check of goal, deadline and bankruptcy. Returns a new event, if any.
 * Bankruptcy: money below zero while the loan is at its maximum. The player is
 * warned after 1 and 3 such months in a row and loses after 6.
 */
export function checkGame(world: World): GameEvent | null {
  const f = world.finance;
  if (world.status === 'bankrupt') return null;

  if (f.money < 0 && f.loan >= f.maxLoan) {
    world.brokeMonths++;
    if (world.brokeMonths >= BANKRUPTCY_LOSE_MONTHS) {
      world.status = 'bankrupt';
      world.addNews('Bankrupt! The banks have taken over the company', 'bad');
      return 'bankrupt';
    }
    if (BANKRUPTCY_WARN_MONTHS.includes(world.brokeMonths)) {
      const left = BANKRUPTCY_LOSE_MONTHS - world.brokeMonths;
      world.addNews(
        `Warning: no money and no more loans. Bankrupt in ${left} months unless money comes in`,
        'bad',
      );
    }
  } else {
    world.brokeMonths = 0;
  }

  if (world.status !== 'playing') return null;
  if (world.challenge) return checkChallenge(world);
  const goal = world.rules.goal;
  if (goal <= 0) {
    world.status = 'free';
    return null;
  }
  if (f.totalProfit >= goal) {
    world.status = 'won';
    world.addNews('Goal reached! The company is a success', 'good');
    return 'won';
  }
  if (dateOf(world.day).year >= DEADLINE_YEAR) {
    world.status = 'timeUp';
    world.addNews(`Time is up: the goal was not reached by ${DEADLINE_YEAR}`, 'bad');
    return 'timeUp';
  }
  return null;
}
