/** The fields around a farm. No forest or jungle grows there, nor right next to them. */
import cfg from '../data/mapgen.json' with { type: 'json' };
import { Occupant, Terrain, WaterKind, type GameMap, type Industry } from './types.ts';

/**
 * Lays fields around a farm and keeps a strip of open grass between them and
 * the nearest trees. `skip` leaves out tiles the player has built on. Returns
 * the tiles that changed.
 */
export function layFields(map: GameMap, farm: Industry, skip: (tile: number) => boolean = () => false): number[] {
  const { width, height } = map;
  const r = cfg.farmlandRadius;
  const changed: number[] = [];
  for (let y = farm.y - r - 1; y <= farm.y + r + 2; y++) {
    for (let x = farm.x - r - 1; x <= farm.x + r + 2; x++) {
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const j = y * width + x;
      if (map.occupant[j] !== Occupant.None || map.water[j] !== WaterKind.None || skip(j)) continue;
      const t = map.terrain[j];
      const trees = t === Terrain.Forest || t === Terrain.Jungle;
      const field = x >= farm.x - r && x <= farm.x + 1 + r && y >= farm.y - r && y <= farm.y + 1 + r;
      if (!trees && !(field && (t === Terrain.Grass || t === Terrain.Rough))) continue;
      map.terrain[j] = field ? Terrain.Farmland : Terrain.Grass;
      changed.push(j);
    }
  }
  return changed;
}
