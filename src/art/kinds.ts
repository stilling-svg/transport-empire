/** Names shared by the drawing tool and the game; keeps the models out of the web build. */
export type Kind = 'grass' | 'rough' | 'field' | 'rock' | 'snow' | 'desert' | 'jungle' | 'paving' | 'yard' | 'boards' | 'water';
/** The texture repeats after this many tiles in each direction. */
export const PERIOD: Record<Kind, number> = { grass: 8, rough: 4, field: 4, rock: 4, snow: 4, desert: 6, jungle: 4, paving: 2, yard: 4, boards: 2, water: 6 };
/**
 * Kinds of ground that run into each other, lowest first: each one spills over
 * the edge onto the ones before it, so there is no hard line between them.
 */
export const BLENDS = ['yard', 'field', 'rough', 'grass', 'jungle', 'desert', 'rock', 'snow'] as const satisfies readonly Kind[];
export type Soil = 'earth' | 'stone' | 'sand' | 'sea' | 'quay' | 'piles';
/** How many different pictures there are of each. */
export const HOUSES = { cottage: 10, town2: 6, town3: 6, town4: 3 } as const;
export const CLUMPS = { forest: 8, jungle: 6, desert: 5, rough: 4, crag: 6, peak: 5, sea_rocks: 5, beach_thing: 5 } as const;
/** Pictures of boats (0-1 small, 2-3 big), reeds and things on a quay. */
export const BOATS = 4;
export const REEDS = 2;
export const PROMENADES = 3;
/** Shore shapes: every mix of edges with the corners that do not touch one of them. */
export const SHORES: ReadonlyArray<readonly [edges: number, corners: number]> = Array.from({ length: 256 }, (_, k) => [k & 15, k >> 4] as const).filter(
  ([e, c]) => (e || c) && !(c & 1 && e & 3) && !(c & 2 && e & 6) && !(c & 4 && e & 12) && !(c & 8 && e & 9),
);
export const HEADINGS = 8;
/** Pictures of turning propellers, a third of a quarter turn apart. */
export const SPINS = 3;
/** Pictures in one round of moving water. */
export const WATER_FRAMES = 8;
/** Sizes of a puff of smoke, positions of a crossing gate, and kinds of people and town cars. */
export const PUFFS = 5;
export const GATE_FRAMES = 5;
/** Positions of the two halves of an opening bridge, and moments of the foam behind a ship. */
export const LEAF_FRAMES = 8;
export const WAKES = 3;
export const PEOPLE = 6;
/**
 * Lines that cross at the edge of a tile open to three sides, as [pairs of
 * sides joined by the two lines, the sides a turn between them would join].
 */
export const EDGE_CROSSINGS: ReadonlyArray<readonly [readonly [number, number], number]> = [1, 2, 4, 8].flatMap((x) => {
  const others = [1, 2, 4, 8].filter((b) => b !== x);
  return others.map((without) => {
    const [p, q] = others.filter((b) => b !== without) as [number, number];
    const pairs = [p | x, q | x].sort((a, b) => a - b) as [number, number];
    return [pairs, p | q] as const;
  });
});
/** Two diagonals side by side on one tile. */
export const TWINS = [[3, 12], [6, 9]] as const;
/** Lines over a tile open to all sides where a diagonal is one of them. */
export const MANY_LINES: ReadonlyArray<readonly number[]> = Array.from({ length: 64 }, (_, k) => [3, 5, 6, 9, 10, 12].filter((_, b) => k & (1 << b))).filter(
  (l) => l.length > 1 && l.reduce((m, p) => m | p, 0) === 15 && l.some((p) => p !== 5 && p !== 10),
);
/** The four curves on a crossing open to all sides. */
export const CORNERS = [3, 6, 9, 12] as const;
/** Positions of a steam shovel between the coal and the wagon. */
export const SHOVEL_FRAMES = 6;
/** Directions a mast can face: lines along u, along the diagonals, and along v. */
export const MASTS = 4;
/** How high the wires hang on a mast and on a house (in map pixels, two art pixels each), and how far they are from its middle (in tiles). */
export const WIRE = { height: 15.8, house: 8.5, side: 7 / 32 } as const;
export const TOWN_CARS = 4;
/** Moments in one nod of the oil pumps, and pictures of the refinery's flame. */
export const PUMP_FRAMES = 8;
export const FLAMES = 4;
/** Pictures of the steel mill: cold, and three with glowing steel. */
export const GLOW_FRAMES = 4;
/** Top of the refinery's flare as [u, v, z] in the unturned model, whose middle is (32, 32). */
export const FLARE = [56, 54, 54] as const;
/** Things carried to and from vehicles one at a time. */
export const ITEMS = ['coal', 'grain', 'wood', 'food', 'planks', 'mail', 'oil', 'fuel', 'ore', 'steel', 'cars'] as const;
/** Tops of the smoking chimneys, as [u, v, z] in the unturned model, and the model's middle. */
export const CHIMNEYS: Record<string, { at: ReadonlyArray<readonly [number, number, number]>; centre: number; size: number }> = {
  power_station: { at: [[17, 12, 87], [41, 12, 87]], centre: 32, size: 1.5 },
  coal_mine: { at: [[55, 9, 54]], centre: 32, size: 1 },
  food_factory: { at: [[54, 34, 52]], centre: 32, size: 1 },
  sawmill: { at: [[54, 14, 29]], centre: 32, size: 0.8 },
  refinery: { at: [[55, 10, 46]], centre: 32, size: 1 },
  iron_mine: { at: [[54, 9.5, 42]], centre: 32, size: 0.8 },
  steel_mill: { at: [[39, 24, 64], [52, 24, 64]], centre: 32, size: 1.4 },
  car_factory: { at: [[9, 9, 44]], centre: 32, size: 0.8 },
  oil_rig: { at: [[-1, 36, 48]], centre: 32, size: 0.9 },
  cottage_u: { at: [[22.5, 11.5, 27]], centre: 16, size: 0.5 },
  cottage_v: { at: [[11.5, 10.5, 27]], centre: 16, size: 0.5 },
};
/** What bridges can look like. */
export const ROAD_BRIDGES = ['wood', 'stone', 'brick', 'steel'] as const;
export const RAIL_BRIDGES = ['wood', 'stone', 'steel'] as const;
export type RoadBridge = (typeof ROAD_BRIDGES)[number];
export type RailBridge = (typeof RAIL_BRIDGES)[number];

/** How many sizes the company's headquarters comes in, one for each level. */
export const HEADQUARTERS = 5;
