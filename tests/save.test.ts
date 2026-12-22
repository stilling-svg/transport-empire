import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { SAVE_VERSION, loadGame, saveGame, saveGameToString, type SaveFile } from '../src/sim/save.ts';
import { World } from '../src/sim/world.ts';
import { ExpandingBot, buildCoalLine, buildCoalRailway } from './bot.ts';
import fixture from './fixtures/save-v1.json' with { type: 'json' };

const breather = () => new Promise((r) => setTimeout(r, 0));

/** Runs a world for some days, with a bot building now and then. */
async function run(w: World, days: number, bot?: ExpandingBot): Promise<void> {
  let month = Math.floor(w.day / 30);
  for (let d = 0; d < days; d++) {
    for (let t = 0; t < TICKS_PER_DAY; t++) w.step();
    const m = Math.floor(w.day / 30);
    if (m !== month) {
      month = m;
      bot?.monthly();
      if (m % 6 === 0) await breather();
    }
  }
}

/** The saved state without the time stamp, for comparing two worlds. */
function state(w: World): string {
  const s = saveGame(w);
  s.summary.savedAt = 0;
  return JSON.stringify(s);
}

describe('saving and loading', () => {
  it('gives back exactly the same game, which then goes on exactly the same', async () => {
    const a = new World(generateMap('save-1', { size: 'medium', difficulty: 'hard' }));
    a.finance.money = 1e6;
    buildCoalLine(a, 3);
    buildCoalRailway(a, 3);
    await run(a, 400);
    const text = saveGameToString(a);
    const b = loadGame(text);
    expect(state(b)).toBe(state(a));
    expect(b.rules.name).toBe('Hard');
    expect(b.vehicles.length).toBeGreaterThan(0);
    // Both go on for two more years and must stay identical.
    await run(a, 730);
    await run(b, 730);
    expect(state(b)).toBe(state(a));
    expect(b.finance.totalProfit).toBe(a.finance.totalProfit);
  });

  it('keeps grown towns, new streets, subsidies and news', async () => {
    const a = new World(generateMap('save-2', { size: 'small' }));
    const bot = new ExpandingBot(a);
    await run(a, 365 * 4, bot);
    const b = loadGame(saveGame(a));
    expect(b.map.towns.map((t) => t.population)).toEqual(a.map.towns.map((t) => t.population));
    expect([...b.roads]).toEqual([...a.roads]);
    expect([...b.map.occupant]).toEqual([...a.map.occupant]);
    expect(b.news.length).toBe(a.news.length);
    expect(b.subsidies).toEqual(a.subsidies);
    expect(b.canUndo).toBe(false);
  });

  it('refuses saves from other games or newer versions', () => {
    const save = saveGame(new World(generateMap('save-3', { size: 'small' })));
    expect(() => loadGame({ ...save, game: 'other' } as unknown as SaveFile)).toThrow();
    expect(() => loadGame({ ...save, version: SAVE_VERSION + 1 })).toThrow();
  });

  it('loads a save that lacks newer fields, using new-game values for them', () => {
    const w = new World(generateMap('save-4', { size: 'small' }));
    const save = saveGame(w);
    delete save.world.subsidies;
    delete save.world.townStats;
    const b = loadGame(save);
    expect(b.subsidies).toEqual([]);
    expect(b.townStats.length).toBe(b.map.towns.length);
  });

  it('still loads the save written by version 1 of the format', async () => {
    // tests/fixtures/save-v1.json was written when the format was introduced.
    // Future versions must keep loading it (add a migration if needed).
    const w = loadGame(fixture as unknown as SaveFile);
    expect(w.vehicles.length).toBeGreaterThan(0);
    await run(w, 365);
    expect(w.day).toBeGreaterThan(365);
  });
});
