/** Which industries supply each other, and how far apart they must be (GDD 3.1). */
import cfg from '../data/mapgen.json' with { type: 'json' };
import industries from '../data/industries.json' with { type: 'json' };
import type { IndustryType } from './types.ts';

interface Info {
  produces: string[];
  accepts: string[];
}
const info = industries as unknown as Record<IndustryType, Info>;

/** Whether `a` digs up or grows something that `b` takes. */
const feeds = (a: IndustryType, b: IndustryType): boolean => info[a].accepts.length === 0 && info[a].produces.some((c) => info[b].accepts.includes(c));

/**
 * Whether an industry of this type may stand at (x, y): raw goods must have
 * some way to go, so a mine, field, farm or forest keeps its distance from
 * every industry it could supply, and the other way round.
 */
export function farFromSupply(type: IndustryType, x: number, y: number, others: ReadonlyArray<{ type: IndustryType; x: number; y: number }>): boolean {
  // Industries are two tiles wide.
  const min = cfg.chainMinGap + 2;
  return others.every((o) => Math.hypot(o.x - x, o.y - y) >= min || !(feeds(type, o.type) || feeds(o.type, type)));
}
