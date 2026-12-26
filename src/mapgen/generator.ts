/**
 * Procedural map generator (GDD section 3).
 *
 * Pipeline: heights -> sea -> lakes (filled depressions) -> rivers -> terrain
 * -> towns -> industries -> farmland -> validation. If validation fails the map
 * is regenerated from a derived seed ("<seed>#<attempt>").
 */
import { farFromSupply } from './supply.ts';
import cfg from '../data/mapgen.json' with { type: 'json' };
import { layFields } from './farmland.ts';
import { fbm, createNoise2D } from './noise.ts';
import { generateTownNames } from './names.ts';
import { Rng } from './rng.ts';
import {
  MAP_DIMENSIONS,
  completeSettings,
  Occupant,
  Terrain,
  WaterKind,
  type GameMap,
  type Industry,
  type IndustryType,
  type MapSettings,
  type Town,
} from './types.ts';
import { DIR4, dist, isPassable, labelLandmasses, largestLabel } from './util.ts';
import { validateMap } from './validate.ts';

export class MapGenerationError extends Error {}

export function generateMap(seed: string, partial: Partial<MapSettings> = {}): GameMap {
  const settings = completeSettings(partial);
  const maxAttempts = cfg.maxAttempts;
  let lastErrors: string[] = [];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const usedSeed = attempt === 0 ? seed : `${seed}#${attempt}`;
    // Later attempts get a little less sea, which makes valid maps more likely.
    const seaRelax = 1 - Math.min(attempt / maxAttempts, 1) * 0.5;
    const map = buildMap(seed, usedSeed, settings, seaRelax);
    lastErrors = validateMap(map);
    if (lastErrors.length === 0) {
      map.attempts = attempt + 1;
      return map;
    }
  }
  throw new MapGenerationError(
    `Could not generate a valid map for seed "${seed}": ${lastErrors.join(', ')}`,
  );
}

function buildMap(seed: string, usedSeed: string, settings: MapSettings, seaRelax: number): GameMap {
  const width = MAP_DIMENSIONS[settings.size];
  const height = width;
  const n = width * height;
  const rng = new Rng(usedSeed);
  const { mix } = settings;
  const maxHeight = mix.mountains > 0 ? cfg.mountainMaxHeight : cfg.lowlandMaxHeight;

  const map: GameMap = {
    seed,
    usedSeed,
    attempts: 1,
    settings: { ...settings, mix: { ...settings.mix } },
    width,
    height,
    maxHeight,
    heights: new Uint8Array(n),
    terrain: new Uint8Array(n),
    water: new Uint8Array(n),
    occupant: new Uint8Array(n),
    occupantId: new Int16Array(n).fill(-1),
    towns: [],
    industries: [],
  };

  const elevationNoise = createNoise2D(rng);
  const forestNoise = createNoise2D(rng);
  const roughNoise = createNoise2D(rng);
  const moistureNoise = createNoise2D(rng);

  const mountains = generateHeights(map, rng, elevationNoise, seaRelax);
  fillDepressionsAndMakeLakes(map, rng);
  classifyTerrain(map, mountains, forestNoise, roughNoise, moistureNoise);
  connectIslands(map);

  const { labels, sizes } = labelLandmasses(width, height, map.water);
  const mainLand = largestLabel(sizes);
  placeTowns(map, rng, labels, mainLand);
  placeIndustries(map, rng, labels, mainLand);
  addFarmland(map);
  return map;
}

// ---------------------------------------------------------------------------
// Heights and sea

/**
 * Heights from noise. The lowest `water` % becomes sea (if it touches the map
 * edge), the highest `mountains` % becomes mountains. Returns the mountain mask.
 */
function generateHeights(
  map: GameMap,
  rng: Rng,
  noise: ReturnType<typeof createNoise2D>,
  seaRelax: number,
): Uint8Array {
  const { width, height, maxHeight } = map;
  const { mix } = map.settings;
  const n = width * height;
  const raw = new Float32Array(n);
  // Feature size scales a little with the map so small maps still get variety.
  const scale = 1 / Math.min(72, Math.max(36, width * 0.35));
  const offX = rng.range(0, 1000);
  const offY = rng.range(0, 1000);
  const border = Math.max(4, Math.floor(width * 0.12));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = fbm(noise, x * scale + offX, y * scale + offY, 5);
      // Gentle push down towards the edges so the sea tends to surround the land.
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
      if (edge < border) {
        const t = 1 - edge / border;
        v -= 0.35 * t * t;
      }
      raw[y * width + x] = v;
    }
  }

  // Rank every tile by elevation; shares then become exact quantiles.
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => raw[a]! - raw[b]! || a - b);
  const seaCount = Math.min(n - 1, Math.floor((n * mix.water * seaRelax) / 100));
  const landCount = n - seaCount;
  const mountainCount = Math.min(Math.floor(landCount * 0.9), Math.floor((n * mix.mountains) / 100));
  const lowCount = landCount - mountainCount;
  const lowMax = cfg.lowlandMaxHeight;
  const mountains = new Uint8Array(n);
  const below = new Uint8Array(n);

  for (let r = 0; r < n; r++) {
    const i = order[r]!;
    if (r < seaCount) {
      below[i] = 1;
      map.heights[i] = 0;
    } else if (r < seaCount + lowCount) {
      const t = (r - seaCount) / Math.max(1, lowCount);
      map.heights[i] = Math.min(lowMax, 1 + Math.floor(Math.pow(t, 1.3) * lowMax));
    } else {
      const t = (r - seaCount - lowCount) / Math.max(1, mountainCount);
      mountains[i] = 1;
      map.heights[i] = Math.min(maxHeight, lowMax + 1 + Math.floor(Math.pow(t, 0.8) * (maxHeight - lowMax)));
    }
  }

  // Low tiles connected to the map border become sea. Inland low tiles stay
  // land at height 0 and become lakes in the next step.
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i - x) / width;
    const onBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    if (onBorder && below[i]) {
      map.water[i] = WaterKind.Sea;
      stack.push(i);
    }
  }
  while (stack.length > 0) {
    const i = stack.pop()!;
    const x = i % width;
    const y = (i - x) / width;
    for (const [dx, dy] of DIR4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (below[j] && map.water[j] === WaterKind.None) {
        map.water[j] = WaterKind.Sea;
        stack.push(j);
      }
    }
  }
  return mountains;
}

// ---------------------------------------------------------------------------
// Lakes and rivers (priority flood)

function fillDepressionsAndMakeLakes(map: GameMap, rng: Rng): void {
  const { width, height, maxHeight } = map;
  const n = width * height;
  const filled = new Uint8Array(n);
  const visited = new Uint8Array(n);
  /** Next tile downstream towards the sea or map edge, -1 at an outlet. */
  const downstream = new Int32Array(n).fill(-1);

  // Bucket queue: heights are small integers, so one FIFO per level.
  const buckets: number[][] = Array.from({ length: maxHeight + 1 }, () => []);
  const heads = new Int32Array(maxHeight + 1);

  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i - x) / width;
    const onBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    if (map.water[i] === WaterKind.Sea || onBorder) {
      visited[i] = 1;
      filled[i] = map.heights[i]!;
      buckets[filled[i]!]!.push(i);
    }
  }

  let level = 0;
  while (level <= maxHeight) {
    const bucket = buckets[level]!;
    if (heads[level]! >= bucket.length) {
      level++;
      continue;
    }
    const i = bucket[heads[level]!++]!;
    const x = i % width;
    const y = (i - x) / width;
    for (const [dx, dy] of DIR4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (visited[j]) continue;
      visited[j] = 1;
      const f = Math.max(map.heights[j]!, filled[i]!);
      filled[j] = f;
      downstream[j] = i;
      buckets[f]!.push(j);
      if (f < level) level = f; // cannot happen (f >= level), kept for safety
    }
  }

  // Depressions: tiles whose filled level is above the ground.
  const seen = new Uint8Array(n);
  for (let start = 0; start < n; start++) {
    if (seen[start] || map.water[start] !== WaterKind.None || filled[start]! <= map.heights[start]!) {
      continue;
    }
    const component: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const i = stack.pop()!;
      component.push(i);
      const x = i % width;
      const y = (i - x) / width;
      for (const [dx, dy] of DIR4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (seen[j] || map.water[j] !== WaterKind.None || filled[j]! <= map.heights[j]!) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    const isLake = component.length >= cfg.minLakeSize;
    for (const i of component) {
      map.heights[i] = filled[i]!;
      if (isLake) map.water[i] = WaterKind.Lake;
    }
  }
  // Any remaining height-0 land (tiny pits) is raised to 1.
  for (let i = 0; i < n; i++) {
    if (map.water[i] === WaterKind.None && map.heights[i] === 0) map.heights[i] = 1;
  }

  carveRivers(map, rng, downstream);
}

function carveRivers(map: GameMap, rng: Rng, downstream: Int32Array): void {
  const { width, maxHeight } = map;
  // More water means more rivers; a dry desert map gets few.
  const wet = Math.min(1.5, Math.max(0.3, (map.settings.mix.water + map.settings.mix.jungle / 2) / 22));
  const count = Math.round(cfg.rivers[map.settings.size] * wet);
  const minSourceHeight = Math.max(2, Math.ceil(maxHeight * 0.45));
  const candidates: number[] = [];
  for (let i = 0; i < map.heights.length; i++) {
    if (map.water[i] === WaterKind.None && map.heights[i]! >= minSourceHeight) candidates.push(i);
  }
  rng.shuffle(candidates);

  const sources: Array<{ x: number; y: number }> = [];
  let made = 0;
  for (const start of candidates) {
    if (made >= count) break;
    const sx = start % width;
    const sy = (start - sx) / width;
    if (sources.some((s) => dist(s, { x: sx, y: sy }) < 12)) continue;

    const path: number[] = [];
    let i = start;
    while (i !== -1 && map.water[i] === WaterKind.None && path.length < 4 * width) {
      path.push(i);
      i = downstream[i]!;
    }
    if (path.length < cfg.minRiverLength) continue;
    for (const p of path) map.water[p] = WaterKind.River;
    sources.push({ x: sx, y: sy });
    made++;
  }
}

// ---------------------------------------------------------------------------
// Terrain

/**
 * Terrain on dry land. Mountains become rock; the rest is split by "moisture":
 * the driest `desert` % of the map becomes desert, the wettest `jungle` %
 * jungle, then `forest` % forest in clusters; the remainder is grass.
 */
function classifyTerrain(
  map: GameMap,
  mountains: Uint8Array,
  forestNoise: ReturnType<typeof createNoise2D>,
  roughNoise: ReturnType<typeof createNoise2D>,
  moistureNoise: ReturnType<typeof createNoise2D>,
): void {
  const { width, height } = map;
  const { mix } = map.settings;
  const n = width * height;
  const moistScale = Math.max(24, width * 0.3);
  const lowland: number[] = [];
  const moisture = new Float32Array(n);
  const forestiness = new Float32Array(n);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (map.water[i] !== WaterKind.None) {
        map.terrain[i] = Terrain.Water;
        continue;
      }
      if (mountains[i]) {
        map.terrain[i] = Terrain.Rock;
        continue;
      }
      map.terrain[i] = Terrain.Grass;
      moisture[i] = fbm(moistureNoise, x / moistScale, y / moistScale, 3) + 0.15 * fbm(roughNoise, x / 9, y / 9, 2);
      forestiness[i] = fbm(forestNoise, x / 18, y / 18, 3);
      lowland.push(i);
    }
  }

  // Quotas are shares of the whole map; shrink them if there is not enough land.
  let desert = Math.round((n * mix.desert) / 100);
  let jungle = Math.round((n * mix.jungle) / 100);
  let forest = Math.round((n * mix.forest) / 100);
  const wanted = desert + jungle + forest;
  if (wanted > lowland.length) {
    const f = lowland.length / wanted;
    desert = Math.floor(desert * f);
    jungle = Math.floor(jungle * f);
    forest = Math.floor(forest * f);
  }

  const byMoisture = lowland.slice().sort((a, b) => moisture[a]! - moisture[b]! || a - b);
  for (let k = 0; k < desert; k++) map.terrain[byMoisture[k]!] = Terrain.Desert;
  for (let k = 0; k < jungle; k++) map.terrain[byMoisture[byMoisture.length - 1 - k]!] = Terrain.Jungle;
  const middle = byMoisture
    .slice(desert, byMoisture.length - jungle)
    .sort((a, b) => forestiness[b]! - forestiness[a]! || a - b);
  for (let k = 0; k < forest && k < middle.length; k++) map.terrain[middle[k]!] = Terrain.Forest;

  // Steep spots become rock and some grass becomes rough land.
  for (const i of lowland) {
    if (map.terrain[i] !== Terrain.Grass) continue;
    const x = i % width;
    const y = (i - x) / width;
    let slope = 0;
    for (const [dx, dy] of DIR4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (map.water[j] !== WaterKind.None || mountains[j]) continue;
      slope = Math.max(slope, Math.abs(map.heights[i]! - map.heights[j]!));
    }
    if (slope >= 2) map.terrain[i] = Terrain.Rock;
    else if (fbm(roughNoise, x / 7, y / 7, 2) > 0.4) map.terrain[i] = Terrain.Rough;
  }
}

/**
 * Joins islands to the main land with narrow land bridges, so maps with lots
 * of water stay playable (GDD 3.3: 70 % of the land must be connected).
 */
function connectIslands(map: GameMap): void {
  const { width, height } = map;
  for (let round = 0; round < 30; round++) {
    const { labels, sizes } = labelLandmasses(width, height, map.water);
    const main = largestLabel(sizes);
    if (main < 0) return;
    // Biggest island not yet connected.
    let island = -1;
    for (let l = 0; l < sizes.length; l++) {
      if (l !== main && sizes[l]! >= cfg.minIslandToConnect && (island < 0 || sizes[l]! > sizes[island]!)) island = l;
    }
    if (island < 0) return;

    // Breadth-first search from the island across open water to the main land.
    const prev = new Int32Array(width * height).fill(-2);
    const queue: number[] = [];
    for (let i = 0; i < labels.length; i++) {
      if (labels[i] === island) {
        prev[i] = -1;
        queue.push(i);
      }
    }
    let reached = -1;
    for (let q = 0; q < queue.length && reached < 0; q++) {
      const i = queue[q]!;
      const x = i % width;
      const y = (i - x) / width;
      for (const [dx, dy] of DIR4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 1 || ny < 1 || nx >= width - 1 || ny >= height - 1) continue;
        const j = ny * width + nx;
        if (prev[j] !== -2) continue;
        prev[j] = i;
        if (labels[j] === main) {
          reached = j;
          break;
        }
        if (isPassable(map.water[j]!)) continue; // other islands: not through them
        queue.push(j);
      }
    }
    if (reached < 0) return;

    // Turn the water on the way into a strip of land, sloping gently.
    const path: number[] = [];
    for (let i = prev[reached]!; i >= 0 && labels[i] !== island; i = prev[i]!) path.push(i);
    const h0 = map.heights[reached]!;
    let start = reached;
    for (let i = prev[reached]!; i >= 0; i = prev[i]!) start = i;
    const h1 = map.heights[start]!;
    path.forEach((i, k) => {
      const t = (k + 1) / (path.length + 1);
      map.water[i] = WaterKind.None;
      map.terrain[i] = Terrain.Grass;
      map.heights[i] = Math.max(1, Math.round(h0 + (h1 - h0) * t));
    });
  }
}

// ---------------------------------------------------------------------------
// Towns

function placeTowns(map: GameMap, rng: Rng, labels: Int32Array, mainLand: number): void {
  const { width, height } = map;
  const wanted = cfg.towns[map.settings.size][map.settings.towns];
  const margin = 3;

  type Candidate = { x: number; y: number; score: number };
  const candidates: Candidate[] = [];
  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) {
      if (labels[y * width + x] !== mainLand) continue;
      // The 3x3 core must be dry, non-rock and nearly flat.
      let ok = true;
      let lo = 99;
      let hi = 0;
      for (let dy = -1; dy <= 1 && ok; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = (y + dy) * width + (x + dx);
          if (map.water[j] !== WaterKind.None || map.terrain[j] === Terrain.Rock) {
            ok = false;
            break;
          }
          lo = Math.min(lo, map.heights[j]!);
          hi = Math.max(hi, map.heights[j]!);
        }
      }
      if (!ok || hi - lo > 1) continue;
      let score = rng.next();
      if (nearWater(map, x, y, 6)) score += 0.5;
      const t = map.terrain[y * width + x];
      if (t === Terrain.Desert || t === Terrain.Jungle) score -= 0.6; // towns prefer green land
      if (hi === lo) score += 0.3;
      candidates.push({ x, y, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);

  const chosen: Candidate[] = [];
  for (const c of candidates) {
    if (chosen.length >= wanted) break;
    if (chosen.some((o) => dist(o, c) < cfg.minTownDistance)) continue;
    chosen.push(c);
  }

  const names = generateTownNames(rng, chosen.length);
  chosen.forEach((c, id) => {
    const population = rng.int(150, 1600);
    const town: Town = { id, name: names[id]!, x: c.x, y: c.y, population };
    map.towns.push(town);
    const radius = population >= 600 ? 2 : 1;
    const centreHeight = map.heights[c.y * width + c.x]!;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = c.x + dx;
        const y = c.y + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const j = y * width + x;
        const core = Math.abs(dx) <= 1 && Math.abs(dy) <= 1;
        if (!core) {
          if (map.water[j] !== WaterKind.None || map.terrain[j] === Terrain.Rock) continue;
          if (Math.abs(map.heights[j]! - centreHeight) > 1 || map.occupant[j] !== Occupant.None) continue;
        }
        map.occupant[j] = Occupant.Town;
        map.occupantId[j] = id;
        map.terrain[j] = Terrain.Grass;
      }
    }
  });
}

function nearWater(map: GameMap, x: number, y: number, r: number): boolean {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      if (map.water[ny * map.width + nx] !== WaterKind.None) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Industries

type Pt = { x: number; y: number };

function placeIndustries(map: GameMap, rng: Rng, labels: Int32Array, mainLand: number): void {
  const counts = cfg.industryCounts[map.settings.size];
  const reach = cfg.chainMaxDistance - 6; // keep a safety margin inside the 40-tile rule
  const towns: Pt[] = map.towns.map((t) => ({ x: t.x, y: t.y }));
  const of = (type: IndustryType): Pt[] =>
    map.industries.filter((i) => i.type === type).map((i) => ({ x: i.x + 0.5, y: i.y + 0.5 }));
  const withinOf = (p: Pt, targets: Pt[], lo: number, hi: number): boolean =>
    targets.some((t) => {
      const d = dist(p, t);
      return d >= lo && d <= hi;
    });

  const { width, height } = map;
  const tiles: number[] = [];
  for (let i = 0; i < width * height; i++) {
    const x = i % width;
    const y = (i - x) / width;
    if (x >= 1 && y >= 1 && x < width - 2 && y < height - 2 && labels[i] === mainLand) tiles.push(i);
  }

  const place = (
    type: IndustryType,
    count: number,
    required: (p: Pt) => boolean,
    preferred: (p: Pt, x: number, y: number) => boolean,
    /** Terrain this industry avoids unless there is no other way (pass 2). */
    avoid: (x: number, y: number) => boolean = () => false,
  ): void => {
    const order = rng.shuffle(tiles.slice());
    for (let k = 0; k < count; k++) {
      let spot = -1;
      const same = of(type);
      for (const pass of [0, 1, 2]) {
        for (const i of order) {
          const x = i % width;
          const y = (i - x) / width;
          const p = { x: x + 0.5, y: y + 0.5 };
          if (!canPlaceIndustry(map, labels, mainLand, x, y)) continue;
          if (same.some((o) => dist(o, p) < 12)) continue;
          if (!required(p) || !farFromSupply(type, x, y, map.industries)) continue;
          if (pass < 2 && avoid(x, y)) continue;
          if (pass === 0 && !preferred(p, x, y)) continue;
          spot = i;
          break;
        }
        if (spot !== -1) break;
      }
      if (spot === -1) return; // validation will reject the map if a chain is missing
      const x = spot % width;
      const y = (spot - x) / width;
      const ind: Industry = { id: map.industries.length, type, x, y };
      map.industries.push(ind);
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const j = (y + dy) * width + (x + dx);
          map.occupant[j] = Occupant.Industry;
          map.occupantId[j] = ind.id;
          map.terrain[j] = Terrain.Grass;
        }
      }
    }
  };

  const any = (): boolean => true;
  const nearTown = (p: Pt): boolean => withinOf(p, towns, 6, 22);
  const onTerrain = (x: number, y: number, kinds: number[]): boolean => {
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) if (kinds.includes(map.terrain[(y + dy) * width + x + dx]!)) return true;
    }
    return false;
  };
  const hills = Math.ceil(cfg.lowlandMaxHeight * 0.6);

  // Acceptors first, then the sources that feed them.
  place('power_station', counts.power_station, any, (_p, x, y) => nearWater(map, x, y, 5));
  place('food_factory', counts.food_factory, nearTown, any);
  place('sawmill', counts.sawmill, nearTown, any);
  place(
    'coal_mine',
    counts.coal_mine,
    (p) => withinOf(p, of('power_station'), 10, reach),
    (_p, x, y) => map.heights[y * width + x]! >= hills,
  );
  place(
    'farm',
    counts.farm,
    (p) => withinOf(p, of('food_factory'), 8, reach),
    (_p, x, y) => map.heights[y * width + x]! <= hills,
    // No farms in the desert or the jungle.
    (x, y) => onTerrain(x, y, [Terrain.Desert, Terrain.Jungle]),
  );
  place(
    'forest',
    counts.forest,
    (p) => withinOf(p, of('sawmill'), 8, reach),
    (_p, x, y) => forestDensity(map, x, y, 3) >= 8,
    (x, y) => onTerrain(x, y, [Terrain.Desert]),
  );
  // Oil comes last, so that it does not move anything on the maps of older seeds.
  place('refinery', counts.refinery, nearTown, (_p, x, y) => nearWater(map, x, y, 5));
  const { mix } = map.settings;
  place(
    'oil_field',
    counts.oil_field,
    (p) => withinOf(p, of('refinery'), 10, reach),
    // In the desert if there is one, or else on low, open land.
    (_p, x, y) => (mix.desert > 0 ? onTerrain(x, y, [Terrain.Desert]) : map.heights[y * width + x]! <= hills && !onTerrain(x, y, [Terrain.Forest, Terrain.Jungle])),
  );
  // Then steel, for the same reason.
  place('steel_mill', counts.steel_mill, (p) => withinOf(p, of('coal_mine'), 8, reach), (_p, x, y) => nearWater(map, x, y, 5));
  place(
    'iron_mine',
    counts.iron_mine,
    (p) => withinOf(p, of('steel_mill'), 10, reach),
    (_p, x, y) => map.heights[y * width + x]! >= hills,
  );
  place('car_factory', counts.car_factory, (p) => nearTown(p) && withinOf(p, of('steel_mill'), 8, reach), any);
}

function canPlaceIndustry(
  map: GameMap,
  labels: Int32Array,
  mainLand: number,
  x: number,
  y: number,
): boolean {
  const { width, height } = map;
  if (x < 1 || y < 1 || x + 2 >= width || y + 2 >= height) return false;
  let lo = 99;
  let hi = 0;
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const j = (y + dy) * width + (x + dx);
      if (labels[j] !== mainLand || map.water[j] !== WaterKind.None) return false;
      if (map.terrain[j] === Terrain.Rock) return false;
      lo = Math.min(lo, map.heights[j]!);
      hi = Math.max(hi, map.heights[j]!);
    }
  }
  if (hi - lo > 1) return false;
  // Keep a one-tile gap around other towns and industries.
  for (let dy = -1; dy <= 2; dy++) {
    for (let dx = -1; dx <= 2; dx++) {
      if (map.occupant[(y + dy) * width + (x + dx)] !== Occupant.None) return false;
    }
  }
  const centre = { x: x + 0.5, y: y + 0.5 };
  return !map.towns.some((t) => dist(t, centre) < 5);
}

function forestDensity(map: GameMap, x: number, y: number, r: number): number {
  let count = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const t = map.terrain[ny * map.width + nx];
      if (t === Terrain.Forest || t === Terrain.Jungle) count++;
    }
  }
  return count;
}

// ---------------------------------------------------------------------------
// Farmland

function addFarmland(map: GameMap): void {
  for (const farm of map.industries) if (farm.type === 'farm') layFields(map, farm);
}
