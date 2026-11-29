import { describe, expect, it } from 'vitest';
import { completeSettings } from '../src/mapgen/types.ts';
import { decodeMix, encodeMix, readSettings, writeSettings } from '../src/ui/settingsUrl.ts';

describe('settings in the link', () => {
  it('round-trips a custom terrain mix', () => {
    const mix = { water: 30, mountains: 12, forest: 5, jungle: 0, desert: 40 };
    expect(decodeMix(encodeMix(mix))).toEqual(mix);
  });

  it('round-trips presets and custom maps', () => {
    for (const s of [
      completeSettings({ size: 'large', towns: 'many', preset: 'desert' }),
      completeSettings({ size: 'small', towns: 'few', mix: { water: 10, mountains: 20, forest: 30, jungle: 5, desert: 5 } }),
    ]) {
      const p = new URLSearchParams();
      writeSettings(p, 'abc', s);
      expect(readSettings(p)).toEqual({ seed: 'abc', settings: s });
    }
  });

  it('falls back to defaults for old or broken links', () => {
    const r = readSettings(new URLSearchParams('seed=old&size=medium'));
    expect(r?.settings.preset).toBe('temperate');
    expect(readSettings(new URLSearchParams('size=large'))).toBe(null);
  });
});
