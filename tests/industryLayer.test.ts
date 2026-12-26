import { describe, expect, it } from 'vitest';
import { ICONS } from '../src/art/icons.ts';
import industries from '../src/data/industries.json' with { type: 'json' };
import { EMOJI } from '../src/ui/icons.ts';
import { MARKS, markAt, markSpot, spread } from '../src/ui/industryMarks.ts';

describe('industry map', () => {
  it('has a different mark for every industry, and one colour for a chain', () => {
    const info = industries as Record<string, { produces: string[]; accepts: string[] }>;
    expect(Object.keys(MARKS).sort()).toEqual(Object.keys(info).sort());
    expect(new Set(Object.values(MARKS).map((m) => m.icon)).size).toBe(Object.keys(MARKS).length);
    for (const m of Object.values(MARKS)) expect(ICONS[EMOJI[m.icon]!]).toBeDefined();
    const marks = MARKS as Record<string, (typeof MARKS)['farm']>;
    for (const [a, from] of Object.entries(info)) {
      for (const [b, to] of Object.entries(info)) {
        if (!from.produces.some((c) => to.accepts.includes(c))) continue;
        // Raw goods come from round marks. Coal also goes to the steel mill, which belongs to the chain of iron.
        expect([marks[a]!.round, marks[b]!.round]).toEqual([from.accepts.length === 0, false]);
        if (a === 'coal_mine' && b === 'steel_mill') continue;
        expect(marks[a]!.colour).toBe(marks[b]!.colour);
      }
    }
  });

  it('puts industries off the screen at its edge, in the right direction', () => {
    const area = { left: 0, right: 200, top: 100, bottom: 300 };
    expect(markSpot(50, 150, area, true)).toEqual({ x: 50, y: 150, edge: false });
    expect(markSpot(500, 200, area, false)).toBeNull();
    expect(markSpot(500, 200, area, true)).toEqual({ x: 200, y: 200, edge: true });
    expect(markSpot(100, -900, area, true)).toEqual({ x: 100, y: 100, edge: true });
    const corner = markSpot(1000, 1100, area, true)!;
    expect([corner.x, corner.y]).toEqual([200, 300]);
  });

  it('moves marks apart that would cover each other', () => {
    const area = { left: 0, right: 300, top: 0, bottom: 300 };
    const marks = [{ x: 100, y: 100 }, { x: 100, y: 100 }, { x: 108, y: 104 }, { x: 299, y: 299 }, { x: 299, y: 290 }, { x: 200, y: 20 }];
    spread(marks, 24, area);
    marks.forEach((a, i) => marks.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(20)));
    for (const m of marks) expect(m.x >= 0 && m.x <= 300 && m.y >= 0 && m.y <= 300).toBe(true);
    expect(marks[5]).toEqual({ x: 200, y: 20 });
  });

  it('finds the nearest mark within reach of a finger', () => {
    const marks = [[4, { x: 10, y: 10 }], [7, { x: 30, y: 10 }]] as const;
    expect(markAt(marks, 24, 12, 20)).toBe(7);
    expect(markAt(marks, 12, 12, 20)).toBe(4);
    expect(markAt(marks, 90, 90, 20)).toBe(-1);
  });
});
