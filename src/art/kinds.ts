/** Names shared by the drawing tool and the game; keeps the models out of the web build. */
export type Kind = 'grass' | 'rough' | 'field' | 'rock' | 'snow' | 'desert' | 'jungle' | 'paving' | 'yard' | 'water';
/** The texture repeats after this many tiles in each direction. */
export const PERIOD: Record<Kind, number> = { grass: 8, rough: 4, field: 4, rock: 4, snow: 4, desert: 6, jungle: 4, paving: 2, yard: 4, water: 6 };
export type Soil = 'earth' | 'stone' | 'sand' | 'sea';
/** How many different pictures there are of each. */
export const HOUSES = { cottage: 10, town2: 6, town3: 6, town4: 3 } as const;
export const CLUMPS = { forest: 8, jungle: 6, desert: 5, rough: 4, crag: 6, peak: 5 } as const;
export const HEADINGS = 8;
/** Pictures in one round of moving water. */
export const WATER_FRAMES = 8;
/** Sizes of a puff of smoke, positions of a crossing gate, and kinds of people and town cars. */
export const PUFFS = 5;
export const GATE_FRAMES = 5;
export const PEOPLE = 6;
export const TOWN_CARS = 4;
/** Things carried to and from vehicles one at a time. */
export const ITEMS = ['coal', 'grain', 'wood', 'food', 'planks', 'mail'] as const;
/** Tops of the smoking chimneys, as [u, v, z] in the unturned model, and the model's middle. */
export const CHIMNEYS: Record<string, { at: ReadonlyArray<readonly [number, number, number]>; centre: number; size: number }> = {
  power_station: { at: [[17, 12, 87], [41, 12, 87]], centre: 32, size: 1.5 },
  coal_mine: { at: [[55, 9, 54]], centre: 32, size: 1 },
  food_factory: { at: [[54, 34, 52]], centre: 32, size: 1 },
  sawmill: { at: [[54, 14, 29]], centre: 32, size: 0.8 },
  cottage_u: { at: [[22.5, 11.5, 27]], centre: 16, size: 0.5 },
  cottage_v: { at: [[11.5, 10.5, 27]], centre: 16, size: 0.5 },
};
