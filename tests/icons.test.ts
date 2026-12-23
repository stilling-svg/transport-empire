import { describe, expect, it } from 'vitest';
import { ICONS, ICON_NAMES, drawIcon } from '../src/art/icons.ts';
import { EMOJI } from '../src/ui/icons.ts';

interface Files {
  readFileSync: (path: string, encoding: string) => string;
  readdirSync: (path: string) => string[];
}
// The project has no Node types, so the module name is hidden from the type checker.
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as Files;

describe('menu icons', () => {
  it('all draw something and are used', () => {
    for (const name of ICON_NAMES) expect(drawIcon(name).filter((_, k) => k % 4 === 3).some((a) => a > 0), name).toBe(true);
    for (const name of Object.values(EMOJI)) expect(ICONS[name], name).toBeDefined();
    expect(new Set(Object.values(EMOJI)).size).toBe(ICON_NAMES.length);
  });

  it('cover every emoji in the texts of the game', () => {
    const files = [...readdirSync('src/ui').map((f) => `src/ui/${f}`), ...readdirSync('src/sim').map((f) => `src/sim/${f}`), 'src/game.ts', 'src/main.ts'].filter((f) => f.endsWith('.ts'));
    const missing = new Set<string>();
    for (const f of files) for (const [c] of readFileSync(f, 'utf8').matchAll(/[\p{Extended_Pictographic}⟲⟳↶✕＋☰⬜]/gu)) if (!EMOJI[c]) missing.add(`${f} ${c}`);
    expect([...missing]).toEqual([]);
  });
});
