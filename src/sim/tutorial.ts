/**
 * The tutorial's steps (milestone 6). Each step has a text for the coach box
 * and, for steps the player must do, a check on the world that tells when the
 * step is done. The UI only shows the text; this file decides progress.
 */
import { findRoadPath } from './pathfinding.ts';
import { hasSiding } from './passing.ts';
import { trackPath } from './signals.ts';
import { hasKind, tilesOf } from './stations.ts';
import type { Stop, Vehicle } from './types.ts';
import type { World } from './world.ts';

export interface TutorialStep {
  title: string;
  text: string;
  /** Returns true when the player has done what the step asks. Missing = a Next button. */
  done?: (w: World) => boolean;
}

const ASHBY = 0;
const BROOKFIELD = 1;
const MINE = 0;
const PLANT = 1;

/** Road tiles of the town streets near a town centre. */
function townRoads(w: World, townId: number): number[] {
  const t = w.map.towns[townId]!;
  const out: number[] = [];
  for (let y = t.y - 2; y <= t.y + 2; y++) {
    for (let x = t.x - 2; x <= t.x + 2; x++) {
      const i = y * w.map.width + x;
      if (w.roads[i] !== 0) out.push(i);
    }
  }
  return out;
}

function connected(w: World, a: number, b: number): boolean {
  return findRoadPath(w.roads, w.map.width, w.map.height, a, b) !== null;
}

function townsLinked(w: World): boolean {
  const a = townRoads(w, ASHBY)[0];
  const b = townRoads(w, BROOKFIELD)[0];
  return a !== undefined && b !== undefined && connected(w, a, b);
}

function busStopFor(w: World, townId: number) {
  return [...w.stops.values()].find((s) => hasKind(s, 'bus') && s.towns.includes(townId));
}

function bayFor(w: World, industryId: number) {
  return [...w.stops.values()].find((s) => hasKind(s, 'truck') && s.industries.includes(industryId));
}

function railStationFor(w: World, industryId: number): Stop | undefined {
  return [...w.stops.values()].find((s) => hasKind(s, 'rail') && s.industries.includes(industryId) && w.longestPlatform(s) >= 2);
}

/** The train stations at the mine and at the power station, or null while one is missing. */
function stationsFor(w: World): [Stop, Stop] | null {
  const a = railStationFor(w, MINE);
  const b = railStationFor(w, PLANT);
  return a && b && a !== b ? [a, b] : null;
}

/** The track between the two stations, or null. */
function railLine(w: World): number[] | null {
  const ends = stationsFor(w);
  return ends && trackPath(w, tilesOf(ends[0], 'rail')[0]!, new Set(tilesOf(ends[1], 'rail')));
}

function coalTrains(w: World): Vehicle[] {
  return w.vehicles.filter((v) => v.model === 'train' && v.cargo === 'coal' && v.orders.length >= 2);
}

function hasPassingTrack(w: World): boolean {
  const line = railLine(w);
  return line !== null && hasSiding(w, line, -1, Math.max(1, ...coalTrains(w).map((v) => v.wagons)));
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    title: 'Welcome!',
    text: 'You run a young transport company. Drag with one finger to move the map, pinch to zoom, and twist two fingers (or use ⟲ ⟳) to turn it. Ashby is the town at the top, Brookfield the one on the right.',
  },
  {
    title: 'Build a road',
    text: 'Tap 🛣 Road in the tool bar, then drag along the ground from a street in Ashby to a street in Brookfield. The price shows before you let go. You can also tap a tile and use the arrows. Use Undo if you make a mistake.',
    done: townsLinked,
  },
  {
    title: 'Two bus stops',
    text: 'Tap 🚏 Bus stop and tap a straight road tile in each town (or right next to it). The highlighted area shows which houses the stop serves.',
    done: (w) => townsLinked(w) && !!busStopFor(w, ASHBY) && !!busStopFor(w, BROOKFIELD),
  },
  {
    title: 'A depot',
    text: 'Vehicles are bought in a depot. Tap 🏠 Depot and tap an empty tile right next to your road.',
    done: (w) => [...w.depots.values()].some((d) => d.kind === 'road'),
  },
  {
    title: 'Buy a bus',
    text: 'Tap ✋ View, then tap your depot and buy a Rambler Bus. Tap the two bus stops in order and press Start.',
    done: (w) => w.vehicles.some((v) => v.model === 'bus' && v.orders.length >= 2),
  },
  {
    title: 'Watch it go',
    text: 'The bus picks up passengers and is paid when it delivers them – more for longer trips. Try 2x or 4x speed at the top. Wait for the first delivery.',
    done: (w) => w.vehicles.some((v) => v.model === 'bus' && v.arrivals >= 2),
  },
  {
    title: 'Freight: coal',
    text: 'Coal pays well. Build a road from the coal mine (the wooden tower with the red wheel, on the left) to the power station (the two red-and-white chimneys at the bottom), and a 📦 warehouse beside it at each end. A road from there to your depot helps too.',
    done: (w) => {
      const a = bayFor(w, MINE);
      const b = bayFor(w, PLANT);
      return !!a && !!b && connected(w, a.tile, b.tile);
    },
  },
  {
    title: 'Buy a truck',
    text: 'Buy a Hauler Truck for coal in a depot connected to the new road (build another depot if needed). Give it the mine first, tick "Full load" there, then the power station, and press Start.',
    done: (w) => w.vehicles.some((v) => v.model === 'truck' && v.cargo === 'coal' && v.orders.length >= 2),
  },
  {
    title: 'On to the railway',
    text: 'Well done! Trucks are cheap to start with, but one train carries as much as many trucks. The next steps build a coal railway beside your road. Tap the 🚗 button at the far left of the tool bar until it shows 🚂.',
  },
  {
    title: 'Two train stations',
    text: 'Tap 🚉 Station and drag 3 tiles in a straight line near the coal mine, then 3 near the power station. The yellow border shows what each one reaches. Leave some room between the stations and your road.',
    done: (w) => stationsFor(w) !== null,
  },
  {
    title: 'Lay the track',
    text: 'Tap 🛤 Track and drag from the end of one platform to the end of the other. Track may cross a road, but only straight over it.',
    done: (w) => railLine(w) !== null,
  },
  {
    title: 'A train depot',
    text: 'Tap 🏭 Train depot and tap an empty tile right next to your track (not next to a platform).',
    done: (w) => railLine(w) !== null && [...w.depots.values()].some((d) => d.kind === 'rail'),
  },
  {
    title: 'Buy a train',
    text: 'Tap ✋ View, tap the train depot and buy a Kestrel for coal with 3 wagons. Tap the station at the mine, then the one at the power station, and press Start. No need for "Full load" this time. Short of money? ☰ → Finances lets you borrow.',
    done: (w) => coalTrains(w).length >= 1,
  },
  {
    title: 'First delivery',
    text: 'A train takes the whole line for itself until it reaches a platform. Speed up the game and wait for its first delivery at the power station.',
    done: (w) => coalTrains(w).some((v) => v.arrivals >= 2),
  },
  {
    title: 'A passing track',
    text: 'Two trains cannot pass each other on one track. Tap 🔀 Passing track and drag along 6 or more tiles of straight track, about halfway. A second track appears beside it, and trains wait there by themselves.',
    done: hasPassingTrack,
  },
  {
    title: 'A second train',
    text: 'Tap ✋ View, tap your train and then Copy → 1 copy. The new train gets the same wagons and route.',
    done: (w) => coalTrains(w).length >= 2,
  },
  {
    title: 'You are ready!',
    text: 'Watch the two trains meet at the passing track. Later you can add 🚦 signals and 🌉 bridges to busy lines. ☰ has saving, lists and the main menu. Have fun!',
  },
];

export const TUTORIAL_TOWNS = { ASHBY, BROOKFIELD };
export const TUTORIAL_INDUSTRIES = { MINE, PLANT };
