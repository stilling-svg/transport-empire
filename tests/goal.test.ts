import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { DEADLINE_YEAR } from '../src/sim/rules.ts';
import { World } from '../src/sim/world.ts';
import { BusBot, ExpandingBot } from './bot.ts';

/** Plays a whole Normal game with a computer player; returns the final world. */
async function playGame(seed: string, player: (w: World) => { monthly(): void }): Promise<World> {
  const w = new World(generateMap(seed, { size: 'medium', difficulty: 'normal' }));
  const bot = player(w);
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
      const w = await playGame(`goal-${s}`, (x) => new ExpandingBot(x));
      if (w.status === 'won') won++;
      if (w.status === 'bankrupt') bankrupt++;
    }
    console.log(`Normal goal reached on ${won} of 50 maps`);
    expect(won).toBeGreaterThanOrEqual(35);
    expect(bankrupt).toBe(0);
  });
  it('buses alone pay their way, but do not win Normal in the first years', async () => {
    const wonIn: number[] = [];
    const perBus: number[] = [];
    for (let s = 1; s <= 10; s++) {
      const w = await playGame(`goal-${s}`, (x) => new BusBot(x));
      expect(w.status).not.toBe('bankrupt');
      if (w.status === 'won') wonIn.push(w.year);
      perBus.push(...w.vehicles.map((v) => v.profitLastYear));
    }
    perBus.sort((a, b) => a - b);
    const typical = perBus[Math.floor(perBus.length / 2)]!;
    console.log(`Bus player won in ${wonIn.join(', ')}; a typical bus earns ${typical} a year`);
    expect(wonIn.length).toBeGreaterThanOrEqual(7);
    expect(Math.min(...wonIn)).toBeGreaterThanOrEqual(1942);
    // A bus costs $12,000, so it is paid back within about three years.
    expect(typical).toBeGreaterThan(4000);
  });
});
