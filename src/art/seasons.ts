/**
 * The colours of the seasons. The art is drawn in summer colours; the game
 * recolours it by looking every pixel up in a table (see render/seasons.ts).
 */
import * as C from './colors.ts';
import type { Ramp } from './raster.ts';

export type Look = 'spring' | 'summer' | 'autumn' | 'winter';

const LOOKS: Record<Look, ReadonlyArray<readonly [from: Ramp, to: Ramp]>> = {
  summer: [],
  spring: [
    [C.MEADOW, [0x20452c, 0x2d5e31, 0x3f7c36, 0x559a3e, 0x70b246, 0x90c656, 0xb4d873]],
    [C.FOLIAGE, [0x254429, 0x35602f, 0x4b8037, 0x659c40, 0x84b74c, 0xa6cd60, 0xc9e187]],
    [C.BLOSSOM, [0x5a3440, 0x85505c, 0xb0707c, 0xcf919a, 0xe6b1b6, 0xf3cdcf, 0xfce6e4]],
    [C.CROP, [0x33331f, 0x47492a, 0x5e6832, 0x74863a, 0x8ba146, 0xa8b95c, 0xc8d180]],
  ],
  autumn: [
    [C.MEADOW, [0x2c3a28, 0x3f4e2c, 0x566731, 0x6f7f3a, 0x899847, 0xa6b158, 0xc5c87c]],
    [C.FOLIAGE, [0x3f221d, 0x66331f, 0x914a22, 0xb96728, 0xd68834, 0xeaa94a, 0xf6cb70]],
    [C.BLOSSOM, [0x3b1a1c, 0x62241f, 0x8c3222, 0xb34728, 0xcf6335, 0xe38549, 0xf2ab6d]],
    [C.FIR, [0x172722, 0x20372a, 0x2b4a30, 0x3a5f37, 0x4f753e, 0x6b8a48, 0x8da25a]],
    [C.CROP, [0x33261f, 0x4b382b, 0x654c38, 0x806247, 0x9a7a59, 0xb39470, 0xccb08d]],
  ],
  winter: [
    [C.MEADOW, [0x5f7393, 0x8398b4, 0xa9bccf, 0xc6d4e0, 0xdbe5ec, 0xe8eff3, 0xf6fafb]],
    [C.HEATHER, [0x5f6a80, 0x7f8d9f, 0xa2adb8, 0xbfc9cf, 0xd5dde0, 0xe4eaec, 0xf4f7f7]],
    [C.FOLIAGE, [0x2b2627, 0x43393a, 0x5d5150, 0x7b706d, 0xa39d9e, 0xcfd3d8, 0xeef3f5]],
    [C.BLOSSOM, [0x2b2224, 0x443537, 0x5f4d4c, 0x7d6b67, 0xa69a98, 0xd0d1d5, 0xeef3f5]],
    [C.FIR, [0x14262a, 0x1c3536, 0x2a4b49, 0x47696a, 0x8aa3aa, 0xc9d8df, 0xf2f7f9]],
    [C.CROP, [0x5b5350, 0x7b7472, 0x9f9b9b, 0xbfc1c4, 0xd6dce0, 0xe6ecef, 0xf6fafb]],
    [C.OPEN_WATER, [0x1a3148, 0x23435f, 0x2f5674, 0x3f6a88, 0x55819b, 0x7a9fb3, 0xb5cfda]],
    [C.ROOF_TILES, [0x3d1a22, 0x5b2527, 0x7c332b, 0xb7a4a6, 0xdfe6ec, 0xedf2f5, 0xfbfdfd]],
    [C.ROOF_SLATE, [0x20252f, 0x2d3542, 0x3e4857, 0x8f9fae, 0xd2dce4, 0xe6edf1, 0xf8fbfb]],
    [C.ROOF_COPPER, [0x1d3a3b, 0x28504c, 0x4c7a75, 0x9fb9bd, 0xd6e1e6, 0xe8eff2, 0xf8fbfb]],
    [C.SHORE, [0x6b5a50, 0x8c7c6c, 0xab9c8b, 0xc6bcae, 0xd9d5cd, 0xe7e6e2, 0xf5f6f5]],
  ],
};

/** Side of the colour table: 64 steps of red, green and blue as 8 by 8 squares. */
export const TABLE = 512;

export function tableIndex(colour: number): number {
  const [r, g, b] = [(colour >> 18) & 63, (colour >> 10) & 63, (colour >> 2) & 63];
  return ((b >> 3) * 64 + g) * TABLE + (b & 7) * 64 + r;
}

/** RGBA table with the new colour for every summer colour that changes; the rest is see-through. */
export function colourTable(look: Look): Uint8Array {
  const out = new Uint8Array(TABLE * TABLE * 4);
  for (const [from, to] of LOOKS[look]) {
    from.forEach((c, k) => {
      const n = to[k]!;
      out.set([n >> 16, (n >> 8) & 255, n & 255, 255], tableIndex(c) * 4);
    });
  }
  return out;
}

/** All summer colours that change at some time of the year. */
export const SEASONAL: readonly Ramp[] = LOOKS.winter.map(([from]) => from);

/** Which looks to show on a date, and how far it is from the first to the second. */
export function looksAt(day: number, dayOfYear: number, warm: boolean): { from: Look; to: Look; mix: number } {
  const year: Array<[number, Look]> = warm
    ? [[151, 'summer'], [334, 'spring']]
    : [[59, 'spring'], [151, 'summer'], [243, 'autumn'], [334, 'winter']];
  // The game starts in January: its first weeks look like early spring.
  let from: Look = day < 365 || warm ? 'spring' : 'winter';
  for (const [at, look] of year) {
    const t = (dayOfYear - at + FADE) / (2 * FADE);
    if (t <= 0) break;
    if (t < 1) return { from, to: look, mix: from === look ? 0 : t };
    from = look;
  }
  return { from, to: from, mix: 0 };
}
/** Days before and after the turn of a season in which the colours change. */
const FADE = 12;
