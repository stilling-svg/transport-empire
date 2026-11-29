import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { DEADLINE_YEAR } from '../src/sim/rules.ts';
import { World } from '../src/sim/world.ts';
import { ExpandingBot } from './bot.ts';

/** Plays a whole game with the expanding bot; returns the final world. */
async function playGame(seed: string): Promise<World> {
  const w = new World(generateMap(seed, { size: 'medium', difficulty: 'normal' }));
  const bot = new ExpandingBot(w);
  let month = -1;
  while (w.year < DEADLINE_YEAR && w.status === 'playing') {
    for (let t = 0; t < TICKS_PER_DAY; t++) w.step();
    const m = Math.floor(w.day / 30);
    if (m !== month) {
      month = m;
      bot.monthly();
      if (m % 12 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  }
  return w;
}

describe('goal balance (GDD 7)', () => {
  it('a simple expanding bot reaches the Normal goal on most of 50 maps', async () => {
    let won = 0;
    let bankrupt = 0;
    for (let s = 1; s <= 50; s++) {
      const w = await playGame(`goal-${s}`);
      if (w.status === 'won') won++;
      if (w.status === 'bankrupt') bankrupt++;
    }
    console.log(`Normal goal reached on ${won} of 50 maps`);
    expect(won).toBeGreaterThanOrEqual(35);
    expect(bankrupt).toBe(0);
  });
});
