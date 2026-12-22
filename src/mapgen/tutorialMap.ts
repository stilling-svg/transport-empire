/**
 * The hand-made map for the tutorial: two towns side by side, a coal mine below
 * one and a power station below the other, on gentle land with a few woods.
 * Always the same, so the tutorial's directions always fit.
 */
import { DEFAULT_SETTINGS, Occupant, Terrain, type GameMap, type IndustryType } from './types.ts';

export const TUTORIAL_SEED = 'tutorial';
const W = 40;
const H = 36;

export function tutorialMap(): GameMap {
  const n = W * H;
  const map: GameMap = {
    seed: TUTORIAL_SEED,
    usedSeed: TUTORIAL_SEED,
    attempts: 1,
    settings: { ...DEFAULT_SETTINGS, size: 'small', difficulty: 'easy' },
    width: W,
    height: H,
    maxHeight: 5,
    heights: new Uint8Array(n).fill(2),
    terrain: new Uint8Array(n).fill(Terrain.Grass),
    water: new Uint8Array(n),
    occupant: new Uint8Array(n),
    occupantId: new Int16Array(n).fill(-1),
    towns: [],
    industries: [],
  };
  // A low ridge along the far edge and some woods, for a bit of life.
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < 3; y++) map.heights[y * W + x] = 4 - y;
  }
  const woods: Array<[number, number, number]> = [
    [19, 4, 2],
    [4, 18, 2],
    [35, 20, 2],
    [18, 31, 2],
  ];
  for (const [cx, cy, r] of woods) {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (Math.abs(x - cx) + Math.abs(y - cy) <= r + 1) map.terrain[y * W + x] = Terrain.Forest;
      }
    }
  }
  addTown(map, 'Ashby', 9, 10, 900);
  addTown(map, 'Brookfield', 30, 10, 800);
  addIndustry(map, 'coal_mine', 8, 25);
  addIndustry(map, 'power_station', 29, 25);
  return map;
}

function addTown(map: GameMap, name: string, x: number, y: number, population: number): void {
  const id = map.towns.length;
  map.towns.push({ id, name, x, y, population });
  const r = population >= 600 ? 2 : 1;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const i = (y + dy) * map.width + x + dx;
      map.occupant[i] = Occupant.Town;
      map.occupantId[i] = id;
      map.terrain[i] = Terrain.Grass;
    }
  }
}

function addIndustry(map: GameMap, type: IndustryType, x: number, y: number): void {
  const id = map.industries.length;
  map.industries.push({ id, type, x, y });
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const i = (y + dy) * map.width + x + dx;
      map.occupant[i] = Occupant.Industry;
      map.occupantId[i] = id;
      map.terrain[i] = Terrain.Grass;
    }
  }
}
