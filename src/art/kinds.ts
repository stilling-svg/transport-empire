/** Names shared by the drawing tool and the game; keeps the models out of the web build. */
export type Kind = 'grass' | 'rough' | 'field' | 'rock' | 'snow' | 'desert' | 'jungle' | 'paving' | 'yard' | 'water';
/** The texture repeats after this many tiles in each direction. */
export const PERIOD: Record<Kind, number> = { grass: 8, rough: 4, field: 4, rock: 4, snow: 4, desert: 6, jungle: 4, paving: 2, yard: 4, water: 6 };
export type Soil = 'earth' | 'stone' | 'sand' | 'sea';
/** How many different pictures there are of each. */
export const HOUSES = { cottage: 10, town2: 6, town3: 6, town4: 3 } as const;
export const CLUMPS = { forest: 8, jungle: 6, desert: 5, rough: 4, crag: 6, peak: 5 } as const;
export const HEADINGS = 8;
