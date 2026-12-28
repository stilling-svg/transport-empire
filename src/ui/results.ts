/** The best results of scenarios and daily challenges, kept in this browser. */
import type { Medal } from '../sim/challenges.ts';

export interface Best {
  score: number;
  medal: Medal;
}

const KEY = 'te-results';

export function results(): Record<string, Best> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Best>;
  } catch {
    return {};
  }
}

export const bestOf = (id: string): Best | null => results()[id] ?? null;

/** Notes a result; returns whether it beats the best one so far. */
export function noteResult(id: string, now: Best): boolean {
  const all = results();
  const old = all[id];
  if (old && old.score >= now.score) return false;
  all[id] = now;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Private browsing: the result lasts as long as the panel that shows it.
  }
  return true;
}

export const MEDAL_ICON: Record<Medal, string> = { 0: '⬜', 1: '🥉', 2: '🥈', 3: '🥇' };
export const MEDAL_NAME: Record<Medal, string> = { 0: 'No medal', 1: 'Bronze', 2: 'Silver', 3: 'Gold' };
