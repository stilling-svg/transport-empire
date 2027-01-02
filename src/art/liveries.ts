/** The colours of the rival companies. */
import type { Ramp } from './raster.ts';

/** The rivals' colours, in place of the player's: blue, violet and yellow (see build-atlas.ts). */
export const RIVALS: Ramp[] = [
  [0x142a5c, 0x1c3d82, 0x2553a8, 0x336fcf, 0x4d8ce6, 0x7badf2, 0xb0d0fa],
  [0x33164f, 0x4a2071, 0x642f94, 0x8045b6, 0x9c62cf, 0xb98ae2, 0xd8b8f2],
  [0x5c4208, 0x82600c, 0xab8312, 0xd4a81c, 0xf0c832, 0xfadd66, 0xfff0a6],
];
/** Pictures that also exist in the rivals' colours, as `name@1` and up. */
export const LIVERIED = /^(bus|wayfarer|sunliner|coach|truck|drover|mammoth|road_depot|bus_stop|loading_bay|store|store_in)\./;
