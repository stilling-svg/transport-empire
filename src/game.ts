/**
 * Glue between the simulation, the renderer and the DOM user interface:
 * tools, tapping, panels, the game loop and time controls.
 */
import type { Application } from 'pixi.js';
import { generateMap } from './mapgen/generator.ts';
import { Occupant, Terrain, WaterKind, completeSettings, type IndustryType, type MapSettings } from './mapgen/types.ts';
import { Camera, type PointerTool } from './render/camera.ts';
import { pickTile, tileCenter } from './render/iso.ts';
import { MapRenderer } from './render/mapRenderer.ts';
import { Overlay } from './render/overlay.ts';
import { HIGHLIGHT, PREVIEW_BAD, PREVIEW_OK } from './render/palette.ts';
import { SignalMarks } from './render/signalMarks.ts';
import { ReachLayer, type Reach } from './render/reachLayer.ts';
import { VehicleRenderer } from './render/vehicleRenderer.ts';
import type { Rotation } from './render/view.ts';
import { cargoInfo, type CargoId } from './sim/cargo.ts';
import { dateOf, daysUntil, monthIndex } from './sim/calendar.ts';
import { loadGame, saveGameToString, summarize } from './sim/save.ts';
import { describeSave } from './ui/mainMenu.ts';
import { Coach, type CoachButton } from './ui/coach.ts';
import { TUTORIAL_SEED, tutorialMap } from './mapgen/tutorialMap.ts';
import { TUTORIAL_STEPS } from './sim/tutorial.ts';
import { SLOT_NAMES, listSaves, readSave, writeSave, type SlotId } from './ui/storage.ts';
import { DIRS, dirInfo, RoadOwner, TICKS_PER_DAY } from './sim/constants.ts';
import { BANKRUPTCY_LOSE_MONTHS, DEADLINE_YEAR } from './sim/rules.ts';
import { SCENARIOS, dailyChallenge, endYear, medalFor, scoreOf, scoreText, startChallenge, type Challenge, type ChallengePlan, type Medal } from './sim/challenges.ts';
import { lacksWires } from './sim/electric.ts';
import { byTown, changeAt, townsFrom, travelFactor } from './sim/travel.ts';
import { LEVELS, footprint, headquartersCorner, headquartersProblem, requirements } from './sim/company.ts';
import { CONTRACTS, activeContracts, contractText, isActive, monthsLeft, stopsFor, type Contract } from './sim/contracts.ts';
import { isAwarded, placeName, placeTile, type Subsidy } from './sim/subsidies.ts';
import { MIN_REPUTATION_FOR_STATIONS, growthRate } from './sim/towns.ts';
import { inStore, industryInfo, stopAccepts, stopSupplies } from './sim/economy.ts';
import { hasTransformer, transformerProblem, powerDemand, powerGrids, powerPrice, POWER } from './sim/power.ts';
import { pitsOf } from './render/pits.ts';
import { EARNINGS, LEDGER_KEYS, LEDGER_LABELS, ledgerTotal, type Ledger } from './sim/finance.ts';
import { DEPOT_CAPACITY, SERVICE_INTERVAL_DAYS, industryName, vehicleAgeYears } from './sim/events.ts';
import { Sky } from './render/sky.ts';
import type { SeasonPainter } from './render/seasons.ts';
import { farmFactor, seasonOf, weatherAt, type Season, type WeatherKind } from './sim/weather.ts';
import { hasKind, tilesOf } from './sim/stations.ts';
import { reachArea, reached } from './sim/reach.ts';
import { deckAt, deckOf } from './sim/flyover.ts';
import costs from './data/costs.json' with { type: 'json' };
import { SIGNAL_PRICE, atSignal, nextSetting, roomAt, signalProblem } from './sim/signals.ts';
import type { LocoId, Order, ShipId, Stop, StopKind, Vehicle } from './sim/types.ts';
import { PLANE_IDS, SHIP_IDS, isRoadVehicle, isShip } from './sim/shipModels.ts';
import { FIRST_FLIGHT, airportAt, airportsOf, planAirport, terminalTiles } from './sim/airports.ts';
import { HARBOUR_PRICE, SHIPYARD_PRICE } from './sim/ships.ts';
import { berthOf, bodyOf, spanAt } from './sim/water.ts';
import { MODELS, stopKindFor, type RoadModelId } from './sim/vehicles.ts';
import { LOCOS, LOCO_IDS, MAX_WAGONS, mailVans, mostMailVans, nextMailVans, trainCapacity, trainLength, trainPrice, routeCarries, nextSteel, wagonChangeCost, wagonFor, wagonName } from './sim/trains.ts';
import type { ActionResult } from './sim/world.ts';
import { twinOf } from './sim/diagonal.ts';
import { planWarehouse } from './sim/warehouses.ts';
import { World } from './sim/world.ts';
import { Life } from './render/life.ts';
import type { AudioPlayer } from './audio/player.ts';
import { Soundscape, hear, type Ear } from './audio/soundscape.ts';
import { IndustryLayer } from './render/industryLayer.ts';
import { LayerBar } from './ui/layerBar.ts';
import { FollowBar } from './ui/followBar.ts';
import { arrowStep, type ArrowStep } from './ui/arrowPlan.ts';
import { ARROWS, Arrows, arrowScale } from './ui/arrows.ts';
import { extendPath, straightened, tidyPaths } from './ui/dragPath.ts';
import { Hud, formatDate, formatMoney } from './ui/hud.ts';
import { yearChart } from './ui/chart.ts';
import { affordable, copyPrice, dueForReplacement, kindOf, orderNew, onSameRoute, replacementCost, replacementName, replacements, isLoco, type Replacement, type Worn } from './sim/fleet.ts';
import { losesMoney, routeAdvice } from './sim/advice.ts';
import { Panel, type PanelAction } from './ui/panel.ts';
import { RIVAL_ICONS } from './ui/icons.ts';
import { crew, describeRival, ranking } from './sim/rivals.ts';
import { MEDAL_ICON, MEDAL_NAME, bestOf, noteResult } from './ui/results.ts';
import { writeSettings } from './ui/settingsUrl.ts';
import { Toolbar, type Tool } from './ui/toolbar.ts';

const TERRAIN_NAMES: Record<number, string> = {
  [Terrain.Grass]: 'Grass',
  [Terrain.Rough]: 'Rough land',
  [Terrain.Farmland]: 'Farmland',
  [Terrain.Forest]: 'Forest',
  [Terrain.Rock]: 'Mountains / rocks',
  [Terrain.Water]: 'Water',
  [Terrain.Desert]: 'Desert',
  [Terrain.Jungle]: 'Jungle',
};
const WATER_NAMES: Record<number, string> = {
  [WaterKind.Sea]: 'Sea',
  [WaterKind.Lake]: 'Lake',
  [WaterKind.River]: 'River',
};
const WEATHER_ICONS: Record<WeatherKind, string> = { clear: '☀', cloudy: '⛅', rain: '🌧', storm: '⛈', snow: '❄' };
const WEATHER_NAMES: Record<WeatherKind, string> = { clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', snow: 'Snowfall' };
const SEASON_NAMES: Record<Season, string> = { winter: 'Winter', spring: 'Spring', summer: 'Summer', autumn: 'Autumn' };
const PART_NAMES: Record<StopKind, string> = { rail: 'platform tile', bus: 'bus stop', truck: 'warehouse', dock: 'harbour', air: 'airport' };
const STOP_KIND_NAMES = { bus: 'bus stops', truck: 'warehouses', rail: 'train stations', dock: 'harbours and oil platforms', air: 'airports' } as const;
const ALL_CARGO: CargoId[] = ['passengers', 'mail', 'coal', 'grain', 'wood', 'food', 'planks', 'oil', 'fuel', 'ore', 'steel', 'cars'];

const VEHICLE_STATE: Record<string, string> = {
  idle: 'in the depot, no route',
  driving: 'driving',
  loading: 'loading at a stop',
  lost: 'cannot find a way',
  servicing: 'being serviced',
};

function shipStatus(world: World, v: Vehicle): string {
  if (v.brokenTicks > 0) return `broken down (${Math.ceil(v.brokenTicks / TICKS_PER_DAY)} days)`;
  if (v.state === 'driving') {
    if (v.held) {
      const next = v.path[v.pathIndex + 1];
      return next !== undefined && spanAt(world, next) ? 'waiting for a bridge to open' : 'waiting for room in the harbour';
    }
    if (v.goingToDepot) return 'heading to the shipyard for service';
    const stop = world.stops.get(v.orders[v.orderIndex]?.stopId ?? -1);
    return stop ? `sailing to ${stop.name}` : 'sailing';
  }
  if (v.state === 'lost') return 'finds no way over the water';
  if (v.state === 'loading') return 'in harbour';
  return v.state === 'idle' ? 'in the shipyard, no route' : 'being serviced';
}

function planeStatus(world: World, v: Vehicle): string {
  const f = v.flight!;
  const stop = world.stops.get(v.orders[v.orderIndex]?.stopId ?? -1);
  const goal = v.goingToDepot ? 'its hangar' : (stop?.name ?? 'its airport');
  if (v.state === 'loading') return 'at the terminal';
  if (v.state === 'idle') return 'in the hangar, no route';
  if (v.state === 'servicing') return 'being serviced';
  if (v.state === 'lost') return 'waiting for a free stand';
  switch (f.phase) {
    case 'wait':
      return v.brokenTicks > 0 ? `being repaired (${Math.ceil(v.brokenTicks / TICKS_PER_DAY)} days)` : f.ticks > 0 ? 'waiting for better weather' : 'waiting for the runway';
    case 'takeoff':
      return `taking off for ${goal}`;
    case 'hold':
      return `circling over ${goal}`;
    case 'cross':
      return `taxiing to ${v.goingToDepot ? 'its hangar' : 'the terminal'}`;
    case 'landing':
      return `landing at ${goal}`;
    default:
      return `flying to ${goal}`;
  }
}

function vehicleStatus(world: World, v: Vehicle): string {
  if (v.state === 'servicing' && v.orders.length > 1 && v.arrivals === 0) return 'about to leave the depot';
  if (v.passing) return 'overtaking';
  if (isShip(v)) return shipStatus(world, v);
  if (v.flight) return planeStatus(world, v);
  if (v.brokenTicks > 0) return `broken down (${Math.ceil(v.brokenTicks / TICKS_PER_DAY)} days)`;
  if (v.goingToDepot && v.state === 'driving') return 'heading to the depot for service';
  if (v.state === 'driving') {
    const stop = world.stops.get(v.orders[v.orderIndex]?.stopId ?? -1);
    return stop ? `driving to ${stop.name}` : 'driving';
  }
  if (v.model === 'train' && v.state === 'lost') {
    if (lacksWires(world, v)) return 'waiting for wires over its route';
    if (atSignal(world, v.tile, v.trail[0] ?? -1)) return 'waiting at a signal';
    return v.holding ? 'waiting on a passing track' : 'waiting for free track';
  }
  return VEHICLE_STATE[v.state] ?? v.state;
}
const cargoName = (c: CargoId): string => cargoInfo(c).name;
const amount = (c: CargoId, n: number): string => `${Math.round(n)} ${cargoInfo(c).unit}`;
const signed = (n: number): string => (n > 0 ? `+${formatMoney(n)}` : formatMoney(n));

/** Max simulation ticks per frame, so a slow frame cannot snowball. */
const MAX_TICKS_PER_FRAME = 240;

interface RouteEdit {
  vehicleId: number;
  orders: Order[];
  /** Editing an existing route (Save) rather than a new one (Start). */
  existing: boolean;
}

const figures = (m: RoadModelId): string => `${amount(MODELS[m].cargo[0]!, MODELS[m].capacity)}, ${MODELS[m].speedKmh} km/h, ${formatMoney(MODELS[m].runningCost)}/year to run`;
const years = (n: number): string => `${n} year${n === 1 ? '' : 's'}`;
/** "2 too old, 1 soon, 3 with a better model". */
function dueText(list: readonly Worn[]): string {
  const n = (why: Worn['why']): number => list.filter((d) => d.why === why).length;
  return [n('old') && `${n('old')} too old`, n('soon') && `${n('soon')} soon too old`, n('newer') && `${n('newer')} with a better model`, n('wagons') && `${n('wagons')} with old wagons`].filter(Boolean).join(', ');
}

/** A finger on a build arrow. */
interface ArrowPress {
  arrow: number;
  timer: number;
  /** Steps taken, and how many of them built something, for what price. */
  steps: number;
  built: number;
  cost: number;
}

/** Following a vehicle starts at least this close; the player can zoom as they like afterwards. */
const FOLLOW_ZOOM = 2;
/** Going to a story in the news comes at least this close. */
const CLOSE_ZOOM = 1.5;
/** How far a finger may wobble and still be a tap (for road, track and arrows). */
const WOBBLE = 9;
/** Holding an arrow builds on after this many ms, then once every so often. */
const HOLD_AFTER = 380;
const HOLD_EVERY = 150;

/** The tools that build stops, and what they build. */
const REACH_TOOLS: Partial<Record<Tool, StopKind>> = { busstop: 'bus', truckstop: 'truck', station: 'rail', harbour: 'dock', airport: 'air' };

/** "3 wagons", or "3 coaches + 1 mail" for a train with mail vans. */
const wagonCount = (n: number, mail: number): string => (mail > 0 ? `${n} coach${n > 1 ? 'es' : ''} + ${mail} mail` : `${n} wagon${n > 1 ? 's' : ''}`);

export class Game {
  private readonly renderer = new MapRenderer();
  private readonly overlay = new Overlay();
  /** Yellow borders around what stops and stations reach. */
  private readonly reach = new ReachLayer();
  private readonly signalMarks = new SignalMarks();
  private readonly vehicles = new VehicleRenderer();
  private readonly camera: Camera;
  private readonly hud: Hud;
  private readonly toolbar: Toolbar;
  private readonly panel: Panel;
  private world!: World;
  private speed = 1;
  private accumulator = 0;
  private lastFrame = performance.now();
  private needsRender = true;
  private dragPath: number[] = [];
  private tapTile = -1;
  private downAt = { x: 0, y: 0 };
  /** Whether the finger has moved enough to draw a road or track rather than tap. */
  private drawing = false;
  private readonly arrows: Arrows;
  /** The tile the build arrows stand around, or -1. */
  private arrowTile = -1;
  /** The way the last piece was built, in tiles: its arrow is highlighted. */
  private heading = { dx: 0, dy: 0 };
  private press: ArrowPress | null = null;
  /** Where the arrows stood before each piece, so undo can put them back. */
  private arrowTrail: number[] = [];
  private routeEdit: RouteEdit | null = null;
  /** Redraws the open panel with fresh numbers (called about once a second). */
  private panelRefresh: (() => void) | null = null;
  /** Vehicle whose route is shown on the map, or -1. */
  private shownVehicle = -1;
  /** Station whose panel is open, or -1. */
  private shownStop = -1;
  /** Vehicle the camera follows, or -1. */
  private following = -1;
  private readonly followBar: FollowBar;
  /** The station that is being made longer, or -1. */
  private extending = -1;
  /** Marks on all industries, opened with the map button. */
  private readonly industries = new IndustryLayer();
  private readonly layerBar: LayerBar;
  private seenNews = 0;
  private unreadNews = 0;
  private frameCount = 0;
  private readonly life = new Life();
  private readonly sky = new Sky();
  private readonly seasons: SeasonPainter | null;
  private readonly app: Application;
  private readonly audio: AudioPlayer;
  private readonly soundscape: Soundscape;
  /** Which of the four sides the map is viewed from. */
  rotation: Rotation = 0;

  constructor(app: Application, audio: AudioPlayer, seasons: SeasonPainter | null, hud: HTMLElement, toolbar: HTMLElement, panel: HTMLElement, follow: HTMLElement, layer: HTMLElement) {
    this.app = app;
    this.audio = audio;
    this.soundscape = new Soundscape(audio);
    this.life.onPaid = (tile) => this.audio.play('coin', { ...hear(this.ear(), tile), rate: 0.96 + Math.random() * 0.1 });
    // The thunder comes a moment after the light.
    this.sky.onLightning = () => this.audio.play('thunder', { delay: 0.5 + Math.random(), rate: 0.85 + Math.random() * 0.3 });
    this.seasons = seasons;
    app.stage.addChild(this.renderer.root, this.sky.screen, this.industries.screen);
    this.renderer.addBelowLabels(this.sky.clouds);
    app.canvas.addEventListener('webglcontextrestored', () => {
      this.seasons?.forget();
      this.needsRender = true;
    });
    this.renderer.overlayLayer.addChild(this.vehicles.layer, this.life.layer, this.reach.gfx, this.overlay.gfx, this.signalMarks.gfx);

    this.arrows = new Arrows(app.canvas.parentElement ?? document.body);
    this.camera = new Camera(this.renderer.root, app.canvas, () => (this.needsRender = true));
    this.camera.tool = this.pointerTool();
    this.camera.onTap = (x, y) => this.onTap(x, y);
    this.camera.onTwist = (dir) => this.rotate(dir);
    this.camera.onLetGo = () => this.stopFollowing();
    this.followBar = new FollowBar(follow, { onOpen: () => this.showVehicle(this.following), onStop: () => this.stopFollowing() });
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'q' || e.key === 'Q') this.rotate(-1);
      if (e.key === 'e' || e.key === 'E') this.rotate(1);
    });

    this.hud = new Hud(hud, {
      onMenu: () => this.showMenu(),
      onSpeed: (s) => this.setSpeed(s),
      onRotate: (dir) => this.rotate(dir),
      onDate: () => this.showWeather(),
      onMoney: () => this.showFinances(),
      onNews: () => this.showNews(),
      onGoal: () => this.showGoal(),
      onContracts: () => this.showContracts(),
    });
    this.layerBar = new LayerBar(layer, this.hud.layerButton, {
      onToggle: () => this.toggleIndustryMap(),
      onKind: (type) => {
        this.industries.only = this.industries.only === type ? null : type;
        this.showIndustryKinds();
      },
    });
    this.toolbar = new Toolbar(
      toolbar,
      (tool) => this.selectTool(tool),
      () => this.undo(),
    );
    this.panel = new Panel(panel);
    this.setSpeed(1);

    window.addEventListener('resize', () => {
      app.resize();
      this.needsRender = true;
    });
    requestAnimationFrame(this.frame);
  }

  /** Called by the new game screen (wired up in main.ts). */
  onNewGameRequested: (() => void) | null = null;
  /** Opens the main menu (wired up in main.ts). */
  onMainMenuRequested: (() => void) | null = null;
  /** Opens the list of scenarios (wired up in main.ts). */
  onScenariosRequested: (() => void) | null = null;
  /** Opens the list of saved games (wired up in main.ts). */
  onLoadRequested: (() => void) | null = null;
  /** Whether this game is written to the autosave (not the sample map or the tutorial). */
  private autosave = false;
  private lastAutosaveMonth = -1;

  private openSetup(): void {
    this.onNewGameRequested?.();
  }

  /** Settings of the map being played, for the new game screen. */
  get currentSettings(): MapSettings {
    return this.world ? this.world.map.settings : completeSettings();
  }

  /**
   * Starts a new game on a generated map. `autosave` is off for the sample map
   * behind the main menu.
   */
  newWorld(seed: string, settings: MapSettings, autosave = true): void {
    const t0 = performance.now();
    try {
      const map = generateMap(seed, settings);
      const ms = performance.now() - t0;
      this.attachWorld(new World(map), autosave, ms);
      // The seed must not stay in the address: reloading the page would then
      // start the map afresh on top of the autosave. See copyLink().
      const url = new URL(window.location.href);
      url.search = '';
      window.history.replaceState(null, '', url);
      this.updateRotationParam();
      this.autosaveNow();
    } catch (err) {
      this.hud.showError(err instanceof Error ? err.message : String(err));
    }
  }

  /** Starts a scenario or the daily challenge, with its task on the screen. */
  startChallenge(plan: ChallengePlan): void {
    try {
      this.attachWorld(startChallenge(plan), true, 0);
      const url = new URL(window.location.href);
      url.search = '';
      window.history.replaceState(null, '', url);
      this.updateRotationParam();
      this.autosaveNow();
      this.setSpeed(0);
      this.showGoal();
    } catch (err) {
      this.hud.showError(err instanceof Error ? err.message : String(err));
    }
  }

  /** Continues a saved game. Returns false (and says why) if it cannot be read. */
  async loadSlot(slot: SlotId): Promise<boolean> {
    try {
      const save = await readSave(slot);
      if (!save) throw new Error('That save is empty');
      const world = loadGame(save.data);
      this.attachWorld(world, save.summary.tutorial !== true, 0);
      const url = new URL(window.location.href);
      url.search = '';
      window.history.replaceState(null, '', url);
      this.updateRotationParam();
      this.toolbar.showHint(`Loaded ${SLOT_NAMES[slot].toLowerCase()} · ${formatDate(world.day)}`, 'ok', true);
      return true;
    } catch (err) {
      this.hud.showError(`Could not load: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  /** Writes the game to a slot (quietly for autosaves). */
  saveTo(slot: SlotId, quiet = false): void {
    if (!this.world) return;
    try {
      const data = saveGameToString(this.world, this.tutorialActive);
      const summary = summarize(this.world, this.tutorialActive);
      writeSave(slot, summary, data).then(
        () => {
          if (!quiet) this.toolbar.showHint(`Saved to ${SLOT_NAMES[slot].toLowerCase()}`, 'ok', true);
        },
        (err: unknown) => this.hud.showError(`Could not save: ${err instanceof Error ? err.message : String(err)}`),
      );
    } catch (err) {
      this.hud.showError(`Could not save: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Autosave when the player leaves Safari or locks the phone. */
  autosaveNow(): void {
    if (this.autosave && this.world) this.saveTo(this.world.challenge ? 'challenge' : 'autosave', true);
  }

  // -------------------------------------------------------------------------
  // Tutorial

  /** Current tutorial step, or -1 when no tutorial runs (it never touches the autosave). */
  private tutorialStep = -1;
  private coach: Coach | null = null;
  /** Called when the player leaves the tutorial (main.ts opens the main menu). */
  onTutorialExit: (() => void) | null = null;

  private get tutorialActive(): boolean {
    return this.tutorialStep >= 0;
  }

  startTutorial(coachRoot: HTMLElement): void {
    this.coach ??= new Coach(coachRoot);
    this.attachWorld(new World(tutorialMap()), false, 0);
    const url = new URL(window.location.href);
    url.search = '';
    window.history.replaceState(null, '', url);
    this.toolbar.setMode('road');
    this.tutorialStep = 0;
    this.showTutorialStep();
  }

  private endTutorial(): void {
    this.tutorialStep = -1;
    this.coach?.hide();
  }

  private showTutorialStep(): void {
    const k = this.tutorialStep;
    const step = TUTORIAL_STEPS[k];
    if (!step || !this.coach) return;
    const last = k === TUTORIAL_STEPS.length - 1;
    const buttons: CoachButton[] = last
      ? [
          { label: 'Keep playing here', onClick: () => this.endTutorial() },
          {
            label: 'Start a real game',
            primary: true,
            onClick: () => {
              this.endTutorial();
              this.openSetup();
            },
          },
        ]
      : [
          {
            label: 'Skip tutorial',
            onClick: () => {
              this.endTutorial();
              this.setSpeed(0);
              this.onTutorialExit?.();
            },
          },
          ...(step.done ? [] : [{ label: 'Next', primary: true, onClick: () => this.nextTutorialStep() }]),
        ];
    this.coach.show(k + 1, TUTORIAL_STEPS.length, step.title, step.text, buttons);
  }

  private nextTutorialStep(): void {
    this.tutorialStep++;
    this.showTutorialStep();
  }

  /** Moves on when the player has done what the current step asks. */
  private checkTutorial(): void {
    const step = TUTORIAL_STEPS[this.tutorialStep];
    if (step?.done && step.done(this.world)) {
      this.toolbar.showHint('✅ Well done!', 'ok', true);
      this.nextTutorialStep();
    }
  }

  private attachWorld(world: World, autosave: boolean, ms: number): void {
    this.endTutorial();
    {
      const map = world.map;
      this.world = world;
      this.autosave = autosave;
      this.lastAutosaveMonth = monthIndex(world.day);
      this.renderer.setWorld(this.world, this.rotation);
      this.overlay.view = this.renderer.view;
      this.vehicles.clear();
      this.overlay.clear();
      this.routeEdit = null;
      this.shownVehicle = -1;
      this.shownStop = -1;
      this.stopFollowing();
      this.closeIndustryMap();
      this.seenNews = 0;
      this.unreadNews = 0;
      this.hud.setUnread(0);
      this.panel.hide();
      this.selectTool('view');
      this.camera.fit(this.renderer.bounds);
      this.hud.showMap(map, ms);
      this.setSpeed(1);
    }
    this.toolbar.setUndoEnabled(false);
    this.needsRender = true;
  }

  // -------------------------------------------------------------------------
  // Game loop

  private frame = (now: number): void => {
    const dt = Math.max(0, Math.min(now - this.lastFrame, 250));
    this.lastFrame = now;
    if (this.world) {
      if (this.speed > 0) {
        this.accumulator += (dt / 1000) * this.speed * TICKS_PER_DAY;
        const ticks = Math.min(Math.floor(this.accumulator), MAX_TICKS_PER_FRAME);
        this.accumulator -= Math.floor(this.accumulator);
        for (let t = 0; t < ticks && this.world.status !== 'bankrupt'; t++) {
          this.world.step();
          if (t >= ticks - 2) this.vehicles.track(this.world);
          if (this.world.gameEvents.length > 0) break;
        }
      }
      if (this.renderer.refreshDirty()) this.needsRender = true;
      this.vehicles.setPart(this.accumulator);
      this.keepFollowing();
      this.camera.update(dt / 1000);
      this.placeArrows();
      const view = this.camera.viewRect();
      const zoom = this.camera.currentZoom;
      // Decoration moves a little faster at high speed and stands still when paused.
      const lifeTime = Math.min(dt / 1000, 0.1) * Math.sqrt(this.speed);
      const water = this.life.waterFrame;
      const extras = this.life.update(this.world, this.renderer, view, zoom, lifeTime, this.vehicles.obstacles);
      if (this.life.waterFrame !== water) this.needsRender = true;
      this.renderer.waterFrame = this.life.waterFrame;
      this.renderer.update(view, zoom);
      const busesVisible = this.vehicles.update(this.world, this.renderer, view, extras, this.life.enabled) || extras.length > 0;
      this.life.drawSmoke(this.renderer, view, zoom, lifeTime, this.vehicles.funnels);
      // Smoke alone does not need every frame.
      if (this.life.enabled && this.speed > 0 && this.frameCount % 4 === 0) this.needsRender = true;
      if (this.seasons?.update(this.world)) this.needsRender = true;
      const { x, y } = this.renderer.root.position;
      const building = this.toolbar.current !== 'view' || this.routeEdit !== null;
      const skyTime = this.speed > 0 ? Math.min(dt / 1000, 0.1) : 0;
      const sky = this.sky.update(this.world, view, zoom, { width: this.app.screen.width, height: this.app.screen.height, x, y }, skyTime, building);
      if (sky && (this.speed > 0 || building)) this.needsRender = true;
      this.placeIndustryMarks(building);
      if (this.updateReach()) this.needsRender = true;
      if (this.updateSignalMarks()) this.needsRender = true;
      this.soundscape.update(this.world, this.ear(), this.world.status === 'bankrupt' ? 0 : this.speed, dt / 1000, this.sky.enabled);
      this.hud.setStatus(this.world.day, this.world.money, WEATHER_ICONS[weatherAt(this.world.map, this.world.day).kind]);
      this.hud.setGoal(this.goalBadge());
      if (this.tutorialActive && this.frameCount % 15 === 0) this.checkTutorial();
      if (this.autosave) {
        const month = monthIndex(this.world.day);
        if (month !== this.lastAutosaveMonth) {
          this.lastAutosaveMonth = month;
          this.autosaveNow();
        }
      }
      this.checkNews();
      this.checkGameEvents();
      if (this.world.labelsDirty) {
        this.world.labelsDirty = false;
        this.renderer.rebuildLabels();
        this.needsRender = true;
      }
      if (++this.frameCount % 30 === 0 && this.panelRefresh && this.panel.isOpen) this.panelRefresh();
      // Keep the route line just ahead of the moving vehicle.
      if (this.shownVehicle >= 0 && !this.routeEdit && this.speed > 0) {
        const shown = this.world.vehicles.find((x) => x.id === this.shownVehicle);
        if (shown) this.overlay.showRoute(this.world, shown);
      }
      if (this.needsRender || (busesVisible && this.speed > 0)) {
        this.app.render();
        this.needsRender = false;
      }
    }
    requestAnimationFrame(this.frame);
  };

  /** What the sounds need to know about the screen. */
  private ear(): Ear {
    const { width, height } = this.app.screen;
    const mapWidth = this.world.map.width;
    return {
      width,
      height,
      zoom: this.camera.currentZoom,
      middle: () => this.pick(width / 2, height / 2),
      place: (tile) => {
        const tx = tile % mapWidth;
        const { u, v } = this.renderer.view.toView(tx, (tile - tx) / mapWidth);
        const { px, py } = tileCenter(u, v, this.world.heightOf(tile));
        return { x: this.camera.toScreenX(px), y: this.camera.toScreenY(py) };
      },
    };
  }

  /** Turns the map 90° (dir +1 = clockwise), keeping the same spot in the middle of the screen. */
  rotate(dir: 1 | -1): void {
    if (!this.world) return;
    const { map } = this.world;
    const c = this.camera.center();
    let anchor = this.pick(this.camera.toScreenX(c.x), this.camera.toScreenY(c.y));
    if (anchor < 0) anchor = Math.floor(map.height / 2) * map.width + Math.floor(map.width / 2);
    const ax = anchor % map.width;
    const ay = (anchor - ax) / map.width;

    this.rotation = (((this.rotation + dir) % 4) + 4) % 4 as Rotation;
    this.renderer.setWorld(this.world, this.rotation);
    this.life.turned();
    this.sky.clear();
    this.overlay.view = this.renderer.view;
    this.overlay.clear();
    this.dragPath = [];
    this.tapTile = -1;
    if (this.routeEdit) this.showRouteEditor();
    this.camera.stopGlide();

    const { u, v } = this.renderer.view.toView(ax, ay);
    const p = tileCenter(u, v, map.heights[anchor]!);
    this.camera.centerOn(p.px, p.py);
    this.keepFollowing(true);
    if (this.arrowTile >= 0) this.showArrows(this.arrowTile);
    this.updateRotationParam();
    this.needsRender = true;
  }

  private updateRotationParam(): void {
    const url = new URL(window.location.href);
    if (this.rotation === 0) url.searchParams.delete('rot');
    else url.searchParams.set('rot', String(this.rotation));
    window.history.replaceState(null, '', url);
  }

  private setSpeed(speed: number): void {
    this.speed = speed;
    this.hud.setSpeed(speed);
  }

  // -------------------------------------------------------------------------
  // Tools

  private selectTool(tool: Tool): void {
    if (tool !== 'view') this.cancelRouteEdit();
    this.toolbar.setTool(tool);
    this.extending = -1;
    this.hideArrows();
    this.arrowTrail = [];
    this.overlay.clear();
    this.dragPath = [];
    this.tapTile = -1;
    if (tool !== 'view') {
      this.panel.hide();
      this.shownStop = -1;
      this.stopFollowing();
    }
    this.needsRender = true;
  }

  private pick(sx: number, sy: number): number {
    const w = this.camera.toWorld(sx, sy);
    const { world } = this;
    return pickTile({ ...world.map, maxHeight: world.map.maxHeight + costs.maxRaise + costs.flyoverClearance, heights: world.level }, this.renderer.view, w.x, w.y, (i) => (deckOf(world, i) ? world.tunnelHeight[i]! : 0));
  }

  /** Like pick, but a tap on the face of a slope or cliff finds the ground beside it. */
  private pickNear(sx: number, sy: number): number {
    for (const d of [0, -8, 8, -16, 16, -28, 28]) {
      const tile = this.pick(sx, sy + d);
      if (tile >= 0) return tile;
    }
    return -1;
  }

  private pointerTool(): PointerTool {
    return {
      active: () => this.toolbar.current !== 'view',
      down: (x, y) => {
        this.downAt = { x, y };
        this.drawing = false;
        const arrow = this.arrows.hit(x, y);
        if (arrow >= 0) {
          this.pressArrow(arrow);
          return;
        }
        const t = this.pick(x, y);
        this.dragPath = [];
        this.tapTile = t;
        extendPath(this.dragPath, t, this.world.map.width);
        this.previewDrag();
      },
      move: (x, y) => {
        const tool = this.toolbar.current;
        if (tool === 'road' || tool === 'rail') {
          if (!this.drawing) {
            if (Math.hypot(x - this.downAt.x, y - this.downAt.y) < WOBBLE) return;
            if (this.press) {
              // Not a press after all, but a drag from the end of the road.
              if (this.press.steps > 0) return;
              this.releaseArrow();
              this.dragPath = [this.arrowTile];
            }
            this.drawing = true;
            this.arrows.hide();
          }
        }
        const t = this.pick(x, y);
        if (tool === 'road' || tool === 'rail' || tool === 'station' || tool === 'siding' || tool === 'bridge' || tool === 'power' || tool === 'wires' || tool === 'demolish') {
          extendPath(this.dragPath, t, this.world.map.width);
          this.previewDrag();
        } else if (tool === 'tunnel') {
          // Only the start and the direction matter.
          if (t >= 0 && t !== this.tapTile) {
            this.tapTile = t;
            this.previewDrag();
          }
        } else if (t !== this.tapTile) {
          this.tapTile = -1;
          this.overlay.clear();
          this.needsRender = true;
        }
      },
      up: () => {
        const tool = this.toolbar.current;
        if (this.press) {
          if (this.press.steps === 0) this.stepArrow(this.press);
          this.releaseArrow();
          return;
        }
        let result: ActionResult | null = null;
        if (tool === 'road' || tool === 'rail') {
          this.drawnLine(tool);
          return;
        }
        if (tool === 'station') result = this.world.placeStation(this.dragPath);
        else if (tool === 'siding' && this.dragPath.length > 0) result = this.world.buildSiding(this.dragPath);
        else if (tool === 'bridge' && this.dragPath.length > 0) result = this.world.buildFlyover(this.dragPath);
        else if (tool === 'tunnel' && this.dragPath.length > 0 && this.tapTile >= 0) {
          result = this.world.buildTunnel(this.toolbar.currentMode === 'rail' ? 'rail' : 'road', this.dragPath[0]!, this.tapTile);
        } else if (tool === 'raildepot' && this.tapTile >= 0) result = this.world.placeDepot(this.tapTile, 'rail');
        else if (tool === 'signal' && this.tapTile >= 0) result = this.placeSignal(this.tapTile);
        else if (tool === 'power' && this.dragPath.length > 0) result = this.buildPower();
        else if (tool === 'transformer' && this.tapTile >= 0) result = this.buildTransformer(this.tapTile);
        else if (tool === 'wires' && this.dragPath.length > 0) result = this.world.buildWires(this.dragPath);
        else if (tool === 'headquarters' && this.tapTile >= 0) result = this.world.placeHeadquarters(headquartersCorner(this.world, this.tapTile));
        else if (tool === 'demolish' && this.dragPath.length > 0) result = this.world.demolish(this.dragPath);
        else if (tool === 'busstop' && this.tapTile >= 0) result = this.world.placeStop(this.tapTile, 'bus');
        else if (tool === 'truckstop' && this.tapTile >= 0) result = this.world.placeWarehouse(this.tapTile);
        else if (tool === 'harbour' && this.tapTile >= 0) result = this.world.placeHarbour(this.tapTile);
        else if (tool === 'shipyard' && this.tapTile >= 0) result = this.world.placeShipyard(this.tapTile);
        else if (tool === 'airport' && this.tapTile >= 0) result = this.world.placeAirport(this.tapTile);
        else if (tool === 'depot' && this.tapTile >= 0) result = this.world.placeDepot(this.tapTile);
        // There is only one, so there is nothing more to build with this tool.
        if (result?.ok && tool === 'headquarters') this.selectTool('view');
        if (result) this.report(result, tool);
        this.dragPath = [];
        this.tapTile = -1;
        this.overlay.clear();
        if (tool === 'station') this.showExtensions();
        this.needsRender = true;
      },
      cancel: () => {
        this.releaseArrow();
        this.dragPath = [];
        this.tapTile = -1;
        this.overlay.clear();
        this.toolbar.setTool(this.toolbar.current);
        if (this.arrowTile >= 0) this.showArrows(this.arrowTile);
        this.needsRender = true;
      },
    };
  }

  // -------------------------------------------------------------------------
  // Build arrows

  /** The finger is lifted with the road or track tool: builds what was drawn, or puts the arrows where it tapped. */
  private drawnLine(tool: 'road' | 'rail'): void {
    const tapped = this.dragPath[0] ?? this.pickNear(this.downAt.x, this.downAt.y);
    if (this.drawing) {
      const line = this.lineToBuild(tool);
      const result = tool === 'road' ? this.world.buildRoad(line) : this.world.buildRail(line);
      const [before, end] = [line[line.length - 2]!, line[line.length - 1]!];
      if (result.ok) {
        this.arrowTrail.push(line[0]!);
        this.arrowTile = end;
        const { width } = this.world.map;
        this.heading = Math.abs(end - before) === 1 ? { dx: end - before, dy: 0 } : { dx: 0, dy: (end - before) / width };
      }
      this.report(result, tool);
    }
    this.dragPath = [];
    this.tapTile = -1;
    this.overlay.clear();
    if (this.drawing) {
      if (this.arrowTile >= 0) this.showArrows(this.arrowTile);
    } else if (tapped >= 0) {
      this.heading = this.onwards(tapped);
      const blocked = ARROWS.map((_, k) => this.arrowPlan(tapped, k)).find((s) => s.startReason === undefined) ? undefined : this.arrowPlan(tapped, 0).startReason;
      if (blocked !== undefined) {
        this.hideArrows();
        this.toolbar.showHint(blocked, 'error', true);
      } else {
        this.showArrows(tapped);
        this.toolbar.showHint('Tap an arrow to build · hold it to keep going');
      }
    } else {
      this.hideArrows();
      this.toolbar.setTool(tool);
    }
    this.drawing = false;
    this.needsRender = true;
  }

  /** The direction that carries a dead end on, or none. */
  private onwards(tile: number): { dx: number; dy: number } {
    const bits = (this.toolbar.current === 'rail' ? this.world.rails : this.world.roads)[tile]!;
    const back = DIRS.find((d) => d.bit === bits);
    return back ? { dx: -back.dx, dy: -back.dy } : { dx: 0, dy: 0 };
  }

  /** The direction of an arrow in tiles, as the map is turned now. */
  private arrowDir(arrow: number): { dx: number; dy: number } {
    const { view } = this.renderer;
    const { du, dv } = ARROWS[arrow]!;
    const a = view.fromView(0, 0);
    const b = view.fromView(du, dv);
    return { dx: b.x - a.x, dy: b.y - a.y };
  }

  private arrowPlan(tile: number, arrow: number): ArrowStep {
    const { dx, dy } = this.arrowDir(arrow);
    return arrowStep(this.world, this.toolbar.current === 'rail' ? 'rail' : 'road', tile, dx, dy);
  }

  /** Puts the arrows around a tile and slides the map if they would be hidden. */
  private showArrows(tile: number): void {
    this.arrowTile = tile;
    this.refreshArrows();
    const p = this.arrowPoint();
    const top = this.hud.bottom;
    const bottom = this.toolbar.top;
    const keep = (v: number, lo: number, hi: number): number => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
    const scale = arrowScale(this.camera.currentZoom);
    const [mx, my] = [98 * scale + 6, 78 * scale + 26];
    this.camera.glideBy(keep(p.x, mx, this.app.screen.width - mx) - p.x, keep(p.y, top + my, bottom - my) - p.y);
    this.placeArrows();
    this.needsRender = true;
  }

  private refreshArrows(): void {
    const { arrowTile: tile } = this;
    if (tile < 0) return;
    this.arrows.show(
      ARROWS.map((_, k) => {
        const plan = this.arrowPlan(tile, k);
        const { dx, dy } = this.arrowDir(k);
        return {
          ok: plan.ok,
          forward: dx === this.heading.dx && dy === this.heading.dy,
          price: plan.ok && (plan.bridge || plan.raises) ? formatMoney(plan.cost) : undefined,
        };
      }),
    );
    this.overlay.clear();
    this.overlay.outline(this.world, [tile], HIGHLIGHT, 1.2);
  }

  private hideArrows(): void {
    this.releaseArrow();
    this.arrowTile = -1;
    this.arrows.hide();
  }

  /** Where the arrow tile will be on the screen when the map has stopped sliding. */
  private arrowPoint(): { x: number; y: number } {
    const { width } = this.world.map;
    const tx = this.arrowTile % width;
    const { u, v } = this.renderer.view.toView(tx, (this.arrowTile - tx) / width);
    const { px, py } = tileCenter(u, v, this.world.heightOf(this.arrowTile));
    const { x, y } = this.camera.gliding;
    return { x: this.camera.toScreenX(px) + x, y: this.camera.toScreenY(py) + y };
  }

  /** The arrows do not slide with the map, so they stay under the finger. */
  private placeArrows(): void {
    if (this.arrowTile < 0 || !this.arrows.visible) return;
    const { x, y } = this.arrowPoint();
    this.arrows.place(x, y, this.camera.currentZoom);
    // Towns grow and money comes in: what can be built changes.
    if (this.frameCount % 60 === 0 && !this.press) this.refreshArrows();
  }

  private pressArrow(arrow: number): void {
    this.releaseArrow();
    const press: ArrowPress = { arrow, timer: 0, steps: 0, built: 0, cost: 0 };
    const hold = (): void => {
      if (this.press === press && this.holdArrow(press)) press.timer = window.setTimeout(hold, HOLD_EVERY);
    };
    press.timer = window.setTimeout(hold, HOLD_AFTER);
    this.press = press;
    this.arrows.press(arrow);
  }

  private releaseArrow(): void {
    if (!this.press) return;
    window.clearTimeout(this.press.timer);
    this.press = null;
    this.arrows.press(-1);
  }

  /** One more step while an arrow is held. Returns false when it is time to stop. */
  private holdArrow(press: ArrowPress): boolean {
    const next = this.arrowPlan(this.arrowTile, press.arrow);
    if (next.ok && next.bridge) {
      // Never a bridge by accident: that takes a tap of its own.
      const cost = formatMoney(next.cost);
      this.toolbar.showHint(press.steps === 0 ? `Let go to build a bridge for ${cost}` : `Water ahead · tap the arrow for a bridge for ${cost}`);
      return false;
    }
    const layer = this.toolbar.current === 'rail' ? this.world.rails : this.world.roads;
    const joins = next.builds && layer[next.path[next.path.length - 1]!] !== 0;
    return this.stepArrow(press) && !joins;
  }

  /** Builds one step in the direction of an arrow and moves the arrows to its end. */
  private stepArrow(press: ArrowPress): boolean {
    const tool = this.toolbar.current;
    if (this.arrowTile < 0 || (tool !== 'road' && tool !== 'rail')) return false;
    const step = this.arrowPlan(this.arrowTile, press.arrow);
    press.steps++;
    if (!step.ok) {
      this.toolbar.showHint(step.reason ?? 'Cannot build here', 'error', true);
      return false;
    }
    if (step.builds) {
      const result = tool === 'road' ? this.world.buildRoad(step.path) : this.world.buildRail(step.path);
      if (result.ok) {
        // Everything built in one press is one undo.
        if (press.built++ > 0) this.world.joinUndo();
        else this.arrowTrail.push(this.arrowTile);
        press.cost += result.cost;
      }
      this.report({ ...result, cost: result.ok ? press.cost : result.cost }, tool);
      if (!result.ok) return false;
    }
    // The map slides the other way, so the arrow stays under the finger.
    const from = this.arrowPoint();
    this.arrowTile = step.path[step.path.length - 1]!;
    this.heading = this.arrowDir(press.arrow);
    const to = this.arrowPoint();
    this.camera.glideBy(from.x - to.x, from.y - to.y);
    this.refreshArrows();
    this.needsRender = true;
    return true;
  }

  /** The drag as a tidy line with diagonals where that can be built, else exactly as drawn. */
  private lineToBuild(tool: 'road' | 'rail'): number[] {
    const { width, water } = this.world.map;
    const lines = tidyPaths(this.dragPath, width);
    // Bridges are straight, so over water a finger that strays a little still gives a straight line.
    if (this.dragPath.some((i) => water[i] !== WaterKind.None)) lines.push(...straightened(this.dragPath, width));
    return lines.find((p) => (tool === 'road' ? this.world.planRoad(p) : this.world.planRail(p)).ok) ?? this.dragPath;
  }

  private previewDrag(): void {
    const tool = this.toolbar.current;
    if (tool === 'road' || tool === 'rail') {
      const path = this.lineToBuild(tool);
      const plan = tool === 'road' ? this.world.planRoad(path) : this.world.planRail(path);
      const what = tool === 'road' ? 'Road' : 'Track';
      this.overlay.showPlan(this.world, plan);
      const bridges = plan.tiles.filter((t) => t.bridge).length;
      if (this.dragPath.length < 2) this.toolbar.showHint(`Keep dragging to lay the ${what.toLowerCase()}`);
      else if (plan.ok) {
        const raised = plan.raised.length;
        const extra = (bridges > 0 ? ` · ${bridges} bridge tile${bridges > 1 ? 's' : ''}` : '') + (raised > 0 ? ` · ${raised} raised` : '');
        this.toolbar.showHint(
          `${what} · ${path.length} tiles${extra} · ${formatMoney(plan.cost)}`,
          'ok',
        );
      } else this.toolbar.showHint(plan.reason ?? 'Cannot build here', 'error');
    } else if (tool === 'station') {
      const plan = this.world.planStation(this.dragPath);
      const fresh = this.world.newPlatform(this.dragPath);
      this.overlay.showTiles(this.world, fresh, plan.ok ? PREVIEW_OK : PREVIEW_BAD);
      if (plan.ok) {
        const track = plan.trackCost > 0 ? ` + track ${formatMoney(plan.trackCost)}` : '';
        this.toolbar.showHint(
          `Platform · ${fresh.length} tile${fresh.length > 1 ? 's' : ''} · ${formatMoney(plan.stationCost)}${track}${this.joinNote(fresh)} · ${this.reachNote(fresh, 'rail')}`,
          'ok',
        );
      } else if (fresh.length === 0) {
        this.toolbar.showHint(plan.reason ?? '');
      } else if (this.dragPath.length < 2 && plan.reason?.startsWith('A new station')) {
        this.toolbar.showHint('Keep dragging – a new station needs 2–6 tiles');
      } else this.toolbar.showHint(plan.reason ?? 'Cannot build a platform here', 'error');
    } else if (tool === 'siding') {
      const plan = this.world.planSiding(this.dragPath);
      if (plan.plan) this.overlay.showPlan(this.world, plan.plan);
      else this.overlay.showTiles(this.world, plan.path.length > 0 ? plan.path : this.dragPath, PREVIEW_BAD);
      if (plan.ok) this.toolbar.showHint(`Passing track · trains up to ${plan.wagons} wagon${plan.wagons > 1 ? 's' : ''} · ${formatMoney(plan.cost)}`, 'ok');
      else this.toolbar.showHint(plan.reason ?? 'Cannot build here', plan.path.length > 0 ? 'error' : 'info');
    } else if (tool === 'bridge') {
      const plan = this.world.planFlyover(this.dragPath);
      if (plan.ok) {
        const parts = plan.sides.flatMap((s) => s.tiles);
        const deck = plan.deck.map((index) => ({ index, ok: true, cost: 0, bridge: true, level: plan.height }));
        this.overlay.showPlan(this.world, { ok: true, tiles: [...parts, ...deck], cost: plan.cost, links: [], raised: [] });
        const n = plan.deck.length;
        this.toolbar.showHint(`Bridge · ${n} tile${n > 1 ? 's' : ''} + ${parts.length} of ramp and track · ${formatMoney(plan.cost)}`, 'ok');
      } else {
        this.overlay.showTiles(this.world, this.dragPath, PREVIEW_BAD);
        this.toolbar.showHint(plan.reason ?? 'Cannot build here', this.dragPath.length < 2 ? 'info' : 'error');
      }
    } else if (tool === 'tunnel') {
      if (this.dragPath.length === 0 || this.tapTile < 0) return;
      const mode = this.toolbar.currentMode === 'rail' ? 'rail' : 'road';
      const plan = this.world.planTunnel(mode, this.dragPath[0]!, this.tapTile);
      this.overlay.showTiles(this.world, plan.tiles, plan.ok ? PREVIEW_OK : PREVIEW_BAD, 0.3);
      if (plan.ok) {
        this.overlay.outline(this.world, [plan.tiles[0]!, plan.tiles[plan.tiles.length - 1]!]);
        this.toolbar.showHint(`${mode === 'road' ? 'Road' : 'Railway'} tunnel · ${plan.tiles.length} tiles · ${formatMoney(plan.cost)}`, 'ok');
      } else if (this.tapTile === this.dragPath[0]) this.toolbar.showHint(plan.reason ?? '');
      else this.toolbar.showHint(plan.reason ?? 'Cannot build a tunnel here', 'error');
    } else if (tool === 'power') {
      const path = this.powerPath();
      const plan = this.world.planPower(path);
      this.overlay.showTiles(this.world, path, plan.ok ? PREVIEW_OK : PREVIEW_BAD, 0.4);
      if (plan.ok) this.toolbar.showHint(`Power line · ${path.length} tiles · ${formatMoney(plan.cost)}`, 'ok');
      else this.toolbar.showHint(plan.reason ?? '', path.length < 2 ? 'info' : 'error');
    } else if (tool === 'demolish') {
      this.overlay.showTiles(this.world, this.dragPath, PREVIEW_BAD);
    } else if (tool === 'signal' && this.tapTile >= 0) {
      const at = this.nearTrack(this.tapTile);
      const problem = signalProblem(this.world, at);
      this.overlay.showTiles(this.world, [at], problem ? PREVIEW_BAD : PREVIEW_OK, 0.35);
      const price = this.world.signals[at] === 0 ? ` · ${formatMoney(SIGNAL_PRICE)}` : '';
      this.toolbar.showHint(problem ?? `Signal · ${this.signalNote(at, nextSetting(this.world, at))}${price}`, problem ? 'error' : 'ok');
    } else if (tool === 'transformer' && this.tapTile >= 0) {
      const at = this.nearLine(this.tapTile);
      const problem = transformerProblem(this.world, at);
      this.overlay.showTiles(this.world, [at], problem ? PREVIEW_BAD : PREVIEW_OK, 0.45);
      this.toolbar.showHint(problem ?? `Transformer station · ${formatMoney(POWER.transformer)}`, problem ? 'error' : 'ok');
    } else if (tool === 'wires' && this.dragPath.length > 0) {
      const plan = this.world.planWires(this.dragPath);
      const show = plan.ok ? [...new Set(plan.tiles.map((t) => this.world.surface(t)))] : this.dragPath;
      this.overlay.showTiles(this.world, show, plan.ok ? PREVIEW_OK : PREVIEW_BAD, 0.45);
      this.toolbar.showHint(plan.ok ? `Wires · ${plan.tiles.length} tiles · ${formatMoney(plan.cost)}` : (plan.reason ?? ''), plan.ok ? 'ok' : 'error');
    } else if (tool === 'headquarters' && this.tapTile >= 0) {
      const at = headquartersCorner(this.world, this.tapTile);
      const problem = headquartersProblem(this.world, at);
      this.overlay.showTiles(this.world, footprint(this.world, at), problem ? PREVIEW_BAD : PREVIEW_OK, 0.45);
      this.toolbar.showHint(problem ?? 'Headquarters · free', problem ? 'error' : 'ok');
    } else if (tool === 'airport' && this.tapTile >= 0) {
      const plan = planAirport(this.world, this.tapTile);
      const early = dateOf(this.world.day).year < FIRST_FLIGHT;
      const ok = plan.ok && !early;
      this.overlay.showTiles(this.world, plan.tiles.length > 0 ? plan.tiles : [this.tapTile], ok ? PREVIEW_OK : PREVIEW_BAD, 0.45);
      if (early) this.toolbar.showHint(`The first planes come in ${FIRST_FLIGHT}`, 'error');
      else if (!plan.ok) this.toolbar.showHint(plan.reason, 'error');
      else {
        const parts = terminalTiles(this.world, plan.site);
        this.toolbar.showHint(`Airport · ${formatMoney(plan.cost)}${this.joinNote(parts)} · ${this.reachNote(parts, 'air')}`, 'ok');
      }
    } else if ((tool === 'harbour' || tool === 'shipyard') && this.tapTile >= 0) {
      const plan = this.world.planQuay(this.tapTile);
      this.overlay.showTiles(this.world, [plan.ok ? plan.tile : this.tapTile], plan.ok ? PREVIEW_OK : PREVIEW_BAD, 0.45);
      if (!plan.ok) this.toolbar.showHint(plan.reason, 'error');
      else if (tool === 'shipyard') this.toolbar.showHint(`Shipyard · ${formatMoney(SHIPYARD_PRICE)}${this.waterNote(plan)}`, 'ok');
      else this.toolbar.showHint(`Harbour · ${formatMoney(HARBOUR_PRICE)}${this.joinNote([plan.tile])} · ${this.reachNote([plan.tile], 'dock')}${this.waterNote(plan)}`, 'ok');
    } else if (tool === 'truckstop' && this.tapTile >= 0) {
      const plan = planWarehouse(this.world, this.tapTile);
      if ('reason' in plan) {
        this.overlay.showTiles(this.world, [this.tapTile], PREVIEW_BAD, 0.45);
        this.toolbar.showHint(plan.reason, 'error');
      } else {
        this.overlay.showTiles(this.world, [plan.tile], PREVIEW_OK, 0.45);
        this.toolbar.showHint(`Warehouse · ${formatMoney(plan.cost)}${this.joinNote([plan.tile])} · ${this.reachNote([plan.tile], 'truck')}`, 'ok');
      }
    } else if (this.tapTile >= 0) {
      this.overlay.showTiles(this.world, [this.tapTile], PREVIEW_OK, 0.35);
      const kind = REACH_TOOLS[tool];
      if (kind && this.world.stopAt[this.tapTile]! < 0) {
        this.toolbar.showHint(`Bus stop${this.joinNote([this.tapTile])} · ${this.reachNote([this.tapTile], kind)}`);
      }
    }
    this.needsRender = true;
  }

  /** The drag with clean diagonals. */
  private powerPath(): number[] {
    return tidyPaths(this.dragPath, this.world.map.width)[0]!;
  }

  private buildPower(): ActionResult {
    const path = this.powerPath();
    const result = this.world.buildPower(path);
    return result.ok ? { ...result, reason: this.powerNote(path[0]!) } : result;
  }

  /** The tapped tile, or the nearest one with room below a line: wires hang high above their tiles. */
  private nearLine(tile: number): number {
    const { width, height } = this.world.map;
    const [x, y] = [tile % width, Math.floor(tile / width)];
    let best = tile;
    let near = transformerProblem(this.world, tile) === null ? 0 : Infinity;
    for (let b = Math.max(0, y - 2); b <= Math.min(height - 1, y + 2); b++) {
      for (let a = Math.max(0, x - 2); a <= Math.min(width - 1, x + 2); a++) {
        const far = Math.hypot(a - x, b - y);
        if (far < near && transformerProblem(this.world, b * width + a) === null) [best, near] = [b * width + a, far];
      }
    }
    return best;
  }

  /** The tapped tile, or the nearest straight track right beside it: a finger is wider than the rails. */
  private nearTrack(tile: number): number {
    const { world } = this;
    if (!signalProblem(world, tile)) return tile;
    const { width, height } = world.map;
    const [x, y] = [tile % width, Math.floor(tile / width)];
    let [best, near] = [tile, Infinity];
    for (let b = Math.max(0, y - 1); b <= Math.min(height - 1, y + 1); b++) {
      for (let a = Math.max(0, x - 1); a <= Math.min(width - 1, x + 1); a++) {
        const i = b * width + a;
        // One that is there already comes first, so the next tap turns it.
        const far = Math.hypot(a - x, b - y) - (world.signals[i] !== 0 ? 1 : 0);
        if (far < near && !signalProblem(world, i)) [best, near] = [i, far];
      }
    }
    return best;
  }

  private placeSignal(tapped: number): ActionResult {
    const tile = this.nearTrack(tapped);
    const turned = this.world.signals[tile] !== 0;
    const result = this.world.placeSignal(tile);
    if (!result.ok) return result;
    return { ...result, reason: `${turned ? '' : 'tap again to turn it · '}${this.signalNote(tile, this.world.signals[tile]!)}` };
  }

  /** How long the trains are that can wait at a signal with this setting. */
  private signalNote(tile: number, ways: number): string {
    const rooms = DIRS.filter((d) => ways & d.bit).map((d) => roomAt(this.world, tile, d.bit));
    const note = (n: number): string => (n > 0 ? `up to ${n} wagon${n > 1 ? 's' : ''}` : 'no room');
    if (rooms.every((n) => n === 0)) return 'no room for a train to wait here';
    return `${rooms.length > 1 ? 'both ways' : 'one way'} · trains ${[...new Set(rooms.map(note))].join(' / ')} can wait`;
  }

  /** With the signal tool: an arrow at every signal, and at the one about to be placed. */
  private updateSignalMarks(): boolean {
    const { world } = this;
    const { view } = this.renderer;
    const key = this.toolbar.current === 'signal' ? `${this.tapTile}|${world.builds}|${view.rotation}|${world.map.usedSeed}` : '';
    return this.signalMarks.update(key, view, () => {
      const at = this.tapTile >= 0 ? this.nearTrack(this.tapTile) : -1;
      const fresh = at >= 0 && !signalProblem(world, at) ? at : -1;
      const out = [];
      for (let i = 0; i < world.size; i++) {
        const ways = i === fresh ? nextSetting(world, i) : world.signals[i]!;
        if (ways !== 0) out.push({ tile: i, ways, height: world.heightOf(i), fresh: i === fresh });
      }
      return out;
    });
  }

  private buildTransformer(tapped: number): ActionResult {
    const tile = this.nearLine(tapped);
    const result = this.world.placeTransformer(tile);
    return result.ok ? { ...result, reason: this.powerNote(tile) } : result;
  }

  /** What the power line on a tile joins together, or what is missing. */
  private powerNote(tile: number): string {
    const grid = powerGrids(this.world).find((g) => g.tiles.includes(tile));
    if (!grid) return '';
    const names = grid.towns.map((id) => this.world.map.towns[id]!.name);
    if (grid.stations.length === 0) return 'not joined to a power station yet';
    if (names.length === 0) return 'now lead it on to a town';
    const coal = grid.stations.some((id) => this.world.industryStats[id]!.stock > 0);
    const waiting = grid.waiting.map((id) => this.world.map.towns[id]!.name);
    return `supplies ${names.join(', ')}${coal ? '' : ' as soon as coal is delivered'}${waiting.length > 0 ? ` · 🔌 ${waiting.join(', ')} needs a transformer station` : ''}`;
  }

  private joinNote(tiles: readonly number[]): string {
    const names = this.world.joins(tiles);
    return names.length ? ` · joins ${names.join(' and ')}` : '';
  }

  /** "reaches Ashby and Ashby Coal Mine", for a stop about to be built. */
  private reachNote(tiles: readonly number[], kind: StopKind): string {
    const { world } = this;
    const kinds = tiles.map(() => kind);
    const { towns, industries } = reached(world, reachArea(world.map, tiles, kinds), kinds);
    const names = [...towns.map((id) => world.map.towns[id]!.name), ...industries.map((id) => industryName(world, id))];
    return names.length ? `reaches ${names.join(' and ')}` : `reaches no town${kind === 'bus' ? '' : ' or industry'}`;
  }

  /** Which towns and industries lie at the same water, so the player sees where ships could go. */
  private waterNote(plan: { tile: number; dir: number }): string {
    const { world } = this;
    const d = dirInfo(plan.dir);
    const body = bodyOf(world, plan.tile + d.dx + d.dy * world.map.width);
    const harbours = [...world.quays.keys()].filter((q) => world.depotAt[q]! < 0 && bodyOf(world, berthOf(world, q)) === body).length;
    return harbours > 0 ? ` · ${harbours} harbour${harbours > 1 ? 's' : ''} on this water` : ' · no harbour on this water yet';
  }

  /** The stop tiles under the finger, before it is lifted. */
  private stopBeingBuilt(): number[] {
    const tool = this.toolbar.current;
    if (tool === 'station') return this.world.newPlatform(this.dragPath);
    if (tool === 'harbour') {
      const plan = this.tapTile >= 0 ? this.world.planQuay(this.tapTile) : null;
      return plan?.ok ? [plan.tile] : [];
    }
    if (tool === 'truckstop') {
      const plan = this.tapTile >= 0 ? planWarehouse(this.world, this.tapTile) : null;
      return plan && !('reason' in plan) ? [plan.tile] : [];
    }
    return this.tapTile >= 0 && this.world.stopAt[this.tapTile]! < 0 ? [this.tapTile] : [];
  }

  /**
   * Yellow borders: around the station whose panel is open, or with a stop tool
   * around all stations of that kind and the one being built.
   */
  private updateReach(): boolean {
    const { world } = this;
    const { view } = this.renderer;
    const tool = this.toolbar.current;
    const kind = REACH_TOOLS[tool];
    let key = '';
    if (kind) {
      let tiles = 0;
      for (const s of world.stops.values()) tiles += s.tiles.length;
      key = [tool, this.extending, this.tapTile, this.dragPath.join(), world.stops.size, tiles].join('|');
    } else if (this.shownStop >= 0) key = `stop|${this.shownStop}|${world.stops.get(this.shownStop)?.tiles.length}`;
    // Towns grow and industries come and go.
    if (key) key += `|${view.rotation}|${Math.floor(world.day / 5)}`;
    return this.reach.update(key, this.camera.currentZoom, view, (i) => world.heightOf(i), () => this.reaches(kind));
  }

  private reaches(kind: StopKind | undefined): Reach[] {
    const { world } = this;
    const reach = (tiles: readonly number[], kinds: readonly StopKind[], strong: boolean): Reach => {
      const area = reachArea(world.map, tiles, kinds);
      return { area, strong, tiles: strong ? reached(world, area, kinds).tiles : [] };
    };
    if (!kind) {
      const stop = world.stops.get(this.shownStop);
      return stop ? [reach(stop.tiles, stop.kinds, true)] : [];
    }
    const fresh = this.stopBeingBuilt();
    const out = [...world.stops.values()].filter((s) => !s.owner && hasKind(s, kind)).map((s) => reach(s.tiles, s.kinds, s.id === this.extending && fresh.length === 0));
    if (fresh.length > 0) out.push(reach(fresh, fresh.map(() => kind), true));
    return out;
  }

  private report(result: ActionResult, tool: Tool): void {
    if (result.ok) {
      // Big things land with a deeper thud.
      const small = tool === 'road' || tool === 'rail';
      this.audio.play(tool === 'demolish' ? 'demolish' : 'build', { rate: (small ? 1 : 0.8) + Math.random() * 0.1 });
      const what = {
        road: 'Road built',
        busstop: 'Bus stop built',
        truckstop: 'Warehouse built',
        depot: 'Depot built',
        harbour: 'Harbour built',
        shipyard: 'Shipyard built · tap it to buy ships',
        airport: 'Airport built · tap it to buy planes',
        rail: 'Track built',
        station: 'Station built',
        raildepot: 'Train depot built',
        siding: 'Passing track built',
        bridge: 'Bridge built',
        signal: result.cost > 0 ? 'Signal placed' : 'Signal turned',
        tunnel: 'Tunnel built',
        power: 'Power line built',
        transformer: 'Transformer station built',
        headquarters: 'Your headquarters is open',
        wires: 'Wires hung over the track',
        demolish: 'Removed',
        view: '',
      }[tool];
      const cost = result.cost > 0 ? ` for ${formatMoney(result.cost)}` : '';
      this.toolbar.showHint(`${what}${cost}${result.reason ? ` · ${result.reason}` : ''}`, 'ok', true);
    } else {
      this.toolbar.showHint(result.reason ?? 'Not possible here', 'error', true);
    }
    this.toolbar.setUndoEnabled(this.world.canUndo);
  }

  private undo(): void {
    if (this.world.undo()) {
      this.toolbar.showHint('Undone', 'ok', true);
      this.panel.hide();
      if (this.routeEdit) this.showRouteEditor();
      const back = this.arrowTrail.pop();
      if (this.arrowTile >= 0) {
        const tile = back ?? this.arrowTile;
        this.heading = this.onwards(tile);
        this.showArrows(tile);
      }
    } else this.toolbar.showHint('Nothing to undo', 'info', true);
    this.toolbar.setUndoEnabled(this.world.canUndo);
    this.needsRender = true;
  }

  // -------------------------------------------------------------------------
  // Tapping and info panels

  private onTap(sx: number, sy: number): void {
    const tile = this.pick(sx, sy);
    if (this.routeEdit) {
      this.addRouteStop(tile);
      return;
    }
    const marked = this.industries.hit(sx, sy, this.camera.currentZoom);
    if (marked >= 0) {
      const ind = this.world.map.industries[marked]!;
      this.showPlace(ind.y * this.world.map.width + ind.x);
      return;
    }
    const w = this.camera.toWorld(sx, sy);
    const hit = this.vehicles.hitTest(w.x, w.y, 22 / this.camera.currentZoom);
    if (hit >= 0) {
      this.showVehicle(hit);
      return;
    }
    if (tile < 0) {
      this.closePanel();
      return;
    }
    this.showInfo(tile);
  }

  private showPanel(content: Parameters<Panel['show']>[0], refresh: (() => void) | null = null): void {
    this.panelRefresh = refresh;
    this.shownStop = -1;
    if (this.shownVehicle >= 0 && !this.routeEdit) {
      // Another panel replaces the vehicle panel: stop drawing its route.
      this.shownVehicle = -1;
      this.overlay.clear();
      this.needsRender = true;
    }
    const userClose = content.onClose;
    this.panel.show({
      ...content,
      onClose: () => {
        this.panelRefresh = null;
        this.shownStop = -1;
        if (this.shownVehicle >= 0) {
          this.shownVehicle = -1;
          this.overlay.clear();
          this.needsRender = true;
        }
        userClose?.();
      },
    });
  }

  private closePanel(): void {
    this.panelRefresh = null;
    this.shownStop = -1;
    if (this.shownVehicle >= 0) {
      this.shownVehicle = -1;
      this.overlay.clear();
      this.needsRender = true;
    }
    this.panel.hide();
  }

  private showInfo(tile: number): void {
    const { world } = this;
    const { map } = world;
    const x = tile % map.width;
    const y = (tile - x) / map.width;

    const depotId = airportAt(world, tile)?.id ?? world.depotAt[tile]!;
    if (depotId >= 0) {
      this.showDepot(depotId);
      return;
    }
    const stopId = world.stopAt[tile]!;
    if (stopId >= 0 && world.stops.get(stopId)?.rig === undefined) {
      this.showStop(stopId);
      return;
    }
    if (map.water[tile] !== WaterKind.None && map.occupant[tile] === Occupant.Industry) {
      this.showIndustry(map.occupantId[tile]!);
      return;
    }
    if (map.occupant[tile] === Occupant.Headquarters) {
      this.showCompany();
      return;
    }
    const pit = pitsOf(world).get(tile);
    if (map.occupant[tile] === Occupant.Industry || pit) {
      this.showIndustry(pit?.industry ?? map.occupantId[tile]!);
      return;
    }
    const town =
      map.occupant[tile] === Occupant.Town
        ? map.towns[map.occupantId[tile]!]
        : world.roadOwner[tile] === RoadOwner.Town
          ? map.towns.reduce((best, t) =>
              Math.hypot(t.x - x, t.y - y) < Math.hypot(best.x - x, best.y - y) ? t : best,
            )
          : undefined;
    if (town) {
      this.showTown(town.id);
      return;
    }
    const water = map.water[tile]!;
    const lines = [`Height ${map.heights[tile]}`];
    const company = world.rivalAt(tile);
    const hasRail = world.rails[tile] !== 0;
    if (world.portal[tile] !== 0) lines.push(`${hasRail ? 'Railway' : 'Road'} tunnel · ${world.tunnelAt(tile).length} tiles`);
    else if (world.roads[tile] !== 0) {
      lines.push(hasRail ? 'Level crossing' : water !== WaterKind.None ? 'Road bridge' : 'Road');
      if (company) lines.push(`Built by ${company} · everybody may drive here`);
    } else if (hasRail) lines.push(water !== WaterKind.None ? 'Railway bridge' : 'Railway track');
    if (spanAt(world, tile)) lines.push('🚢 Opens for ships');
    if (world.wires[tile] !== 0) lines.push('🚈 With wires for electric trains');
    if (world.signals[tile] !== 0) lines.push(`🚦 Signal · ${this.signalNote(tile, world.signals[tile]!)}`);
    if (world.roads[tile + world.size] !== 0) lines.push('A road tunnel runs below');
    else if (deckOf(world, tile)) lines.push(`Railway bridge above · ${deckAt(world, tile).length} tile${deckAt(world, tile).length > 1 ? 's' : ''}`);
    else if (world.rails[tile + world.size] !== 0 && !twinOf(world.rails, tile)) lines.push('A railway tunnel runs below');
    if (world.power[tile] !== 0) lines.push(`${hasTransformer(world, tile) ? '🔌 Transformer station' : '⚡ Power line'} · ${this.powerNote(tile)}`);
    this.showPanel({
      title: water !== WaterKind.None ? WATER_NAMES[water]! : TERRAIN_NAMES[map.terrain[tile]!]!,
      lines,
    });
  }

  private showStop(stopId: number): void {
    const render = (): void => {
      const stop = this.world.stops.get(stopId);
      if (!stop) {
        this.closePanel();
        return;
      }
      const rival = this.ownerLine(stop.owner);
      const supplies = stopSupplies(this.world, stop);
      const accepts = ALL_CARGO.filter((c) =>
        stopAccepts(this.world, stop, c),
      );
      const waiting = (Object.entries(stop.waiting) as Array<[CargoId, number]>)
        .filter(([, n]) => n > 0)
        .map(([c, n]) => `${cargoName(c)} ${amount(c, n)}`);
      const others = rival ? [] : this.world.joinable(stopId);
      const calling = this.world.vehicles.filter((v) => v.orders.some((o) => o.stopId === stopId)).length;
      this.showPanel(
        {
          title: stop.name,
          lines: [
            rival,
            this.stationParts(stop),
            hasKind(stop, 'rail')
              ? `Longest platform ${this.world.longestPlatform(stop)} tiles (trains up to ${this.world.longestPlatform(stop) * 2 - 1} wagons)`
              : '',
            `Waiting: ${waiting.length ? waiting.join(', ') : 'nothing'}`,
            ...(stop.bound?.length ? [`Passengers want to go to ${this.bound(stop.bound, stopId)}`] : []),
            ...(stop.towns.length > 0 && calling > 0 ? [this.reachLine(stop)] : []),
            `Supplies: ${supplies.length ? supplies.map(cargoName).join(', ') : 'nothing nearby'}`,
            `Accepts: ${accepts.length ? accepts.map(cargoName).join(', ') : 'nothing nearby'}`,
            `Vehicles calling here: ${calling}`,
            others.length ? `Next to ${others.map((s) => s.name).join(' and ')}. As one station they share the waiting cargo and reach everything both reach.` : '',
          ].filter(Boolean),
          actions: [
            ...(others.length ? [{ label: 'Join into one station', primary: true, onClick: () => this.joinStations(stopId) }] : []),
            ...(rival ? [this.openRivals()] : []),
            ...(hasKind(stop, 'rail') ? [{ label: '🚉 Add platform tiles', onClick: () => this.extendStation(stopId) }] : []),
          ],
        },
        render,
      );
      this.shownStop = stopId;
    };
    render();
  }

  /** "2 bus stops · 1 loading bay · 4 platform tiles". */
  private stationParts(stop: Stop): string {
    return (Object.keys(PART_NAMES) as StopKind[])
      .map((k) => [k, k === 'air' ? airportsOf(this.world, stop).length : tilesOf(stop, k).length] as const)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${n} ${PART_NAMES[k]}${n > 1 ? 's' : ''}`)
      .join(' · ');
  }

  /** "Ashby 24, Brookfield 9 (change at Hillside)", the biggest groups first. */
  private bound(list: ReadonlyArray<{ to: number; n: number }>, from = -1): string {
    const groups = byTown(this.world, list);
    const text = groups.slice(0, 6).map((g) => {
      const change = from >= 0 ? changeAt(this.world, from, g.stop) : null;
      return `${g.name} ${g.n}${change ? ` (change at ${change.name})` : ''}`;
    });
    return text.join(', ') + (groups.length > 6 ? ` and ${groups.length - 6} more towns` : '');
  }

  /** How many towns people can travel to from a stop, and what that does. */
  private reachLine(stop: Stop): string {
    const n = townsFrom(this.world, stop).size;
    if (n === 0) return 'No passengers yet: a route from here must lead to another town';
    const more = Math.round((travelFactor(n) - 1) * 100);
    return `People can travel to ${n} town${n > 1 ? 's' : ''} from here${more > 0 ? ` · +${more} % passengers` : ' · more towns bring more passengers'}`;
  }

  /** Shows where one more platform tile fits; each tap on such a tile builds it. */
  private extendStation(stopId: number): void {
    const { tiles, reason } = this.world.extensions(stopId);
    if (tiles.length === 0) {
      this.toolbar.showHint(`This station cannot get longer: ${reason || 'something is in the way'}`, 'error', true);
      return;
    }
    this.toolbar.setMode('rail');
    this.selectTool('station');
    this.extending = stopId;
    this.showExtensions();
  }

  private showExtensions(): void {
    if (this.extending < 0) return;
    const { tiles } = this.world.extensions(this.extending);
    if (tiles.length === 0) {
      this.extending = -1;
      return;
    }
    this.overlay.showTiles(this.world, tiles, PREVIEW_OK, 0.55);
    this.overlay.outline(this.world, tiles);
    this.toolbar.showHint(`Tap a green tile to add one platform tile · ${formatMoney(this.world.planStation([tiles[0]!]).cost)}`, 'ok');
    this.needsRender = true;
  }

  private joinStations(stopId: number): void {
    const tile = this.world.stops.get(stopId)?.tile ?? -1;
    const res = this.world.joinStations(stopId);
    this.toolbar.showHint(res.ok ? `One station now: ${res.reason}` : (res.reason ?? 'Not possible here'), res.ok ? 'ok' : 'error', true);
    this.toolbar.setUndoEnabled(this.world.canUndo);
    this.needsRender = true;
    const id = this.world.stopAt[tile] ?? -1;
    if (id >= 0) this.showStop(id);
  }

  private showIndustry(id: number): void {
    const render = (): void => {
      const ind = this.world.map.industries[id]!;
      const info = industryInfo(ind.type);
      const stats = this.world.industryStats[id]!;
      const lines: string[] = [];
      if (info.accepts.length) lines.push(`Accepts: ${info.accepts.map(cargoName).join(', ')}`);
      for (const c of info.produces) {
        const pct = stats.producedLastMonth > 0 ? Math.round((stats.transportedLastMonth / stats.producedLastMonth) * 100) : 0;
        lines.push(
          info.productionPerMonth > 0
            ? `Produces ${amount(c, stats.production)} ${cargoName(c).toLowerCase()} a month`
            : info.accepts.length > 1
              ? `Makes 2 t ${cargoName(c).toLowerCase()} from ${info.accepts.map((a) => `1 t ${cargoName(a).toLowerCase()}`).join(' and ')}`
              : `Makes ${cargoName(c).toLowerCase()} from what is delivered`,
        );
        lines.push(`Last month: ${amount(c, stats.producedLastMonth)} made, ${pct} % transported`);
      }
      const st = this.world.industryStats[id]!;
      if (info.accepts.length > 1) {
        const store = info.accepts.map((c) => ({ c, have: inStore(this.world, id, c) }));
        lines.push(`In store: ${store.map(({ c, have }) => `${amount(c, have)} ${cargoName(c).toLowerCase()}`).join(' · ')}`);
        const lacks = store.filter((s) => s.have <= 0);
        if (lacks.length === 1) lines.push(`⚠ Waiting for ${cargoName(lacks[0]!.c).toLowerCase()}`);
      }
      if (ind.type === 'oil_rig') lines.push('🚢 Only ships get here: add the platform to the route of a tanker');
      const share = Math.round(farmFactor(this.world.day) * 100);
      if (ind.type === 'farm' && share !== 100) lines.push(share > 100 ? `🌾 Harvest time: ${share} % of the usual grain` : `🌾 Quiet season: ${share} % of the usual grain`);
      if (st.closingIn > 0) lines.push(`⚠ Closes in ${st.closingIn} months unless you start serving it`);
      if (st.strikeMonths > 0) lines.push(st.strikeWarned ? '⚠ Workers threaten to strike next month' : '⚠ On strike');
      if (st.boostMonths > 0) lines.push(`Double production for ${st.boostMonths} more months`);
      const actions: Parameters<Panel['show']>[0]['actions'] = this.contractActions('industry', id);
      if (ind.type === 'power_station') {
        lines.push(`Coal store: ${Math.round(st.stock)} of ${POWER.maxStore} t`);
        const towns = [...new Set(powerGrids(this.world).filter((g) => g.stations.includes(id)).flatMap((g) => g.towns))];
        if (towns.length > 0) {
          const need = towns.reduce((sum, t) => sum + powerDemand(this.world, t), 0);
          lines.push(`⚡ Supplies ${towns.map((t) => this.world.map.towns[t]!.name).join(', ')} · they want ${Math.round(need)} t a month`);
          lines.push(`Last month: ${Math.round(st.powerLastMonth)} t burnt · sold for about ${formatMoney(Math.round(st.powerLastMonth * powerPrice(this.world)))}`);
          const waiting = [...new Set(powerGrids(this.world).filter((g) => g.stations.includes(id)).flatMap((g) => g.waiting))].filter((t) => !towns.includes(t));
          if (waiting.length > 0) {
            lines.push(`🔌 ${waiting.map((t) => this.world.map.towns[t]!.name).join(', ')} needs a transformer station on the line`);
            actions.push({ label: '🔌 Build transformer station', primary: true, onClick: () => this.startPowerLine('transformer') });
          }
        } else lines.push('⚡ Join it to towns with power lines and sell them electricity');
        actions.push({ label: '⚡ Build power line', primary: towns.length === 0, onClick: () => this.startPowerLine() });
      }
      this.showPanel({ title: industryName(this.world, id), lines, actions }, render);
    };
    render();
  }

  private startPowerLine(tool: 'power' | 'transformer' = 'power'): void {
    this.toolbar.setMode('power');
    this.selectTool(tool);
  }

  // -------------------------------------------------------------------------
  // Depots and vehicles

  /** Whose something is, when it belongs to a rival. */
  private ownerLine(owner: number | undefined): string {
    return owner ? `${RIVAL_ICONS[owner]} Belongs to ${this.world.rivals[owner - 1]!.name}` : '';
  }

  private openRivals(): PanelAction {
    return { label: '🏁 All companies', onClick: () => this.showRanking() };
  }

  /** A rival's depot: to look at only. */
  private showRivalDepot(depotId: number): void {
    const render = (): void => {
      const depot = this.world.depots.get(depotId);
      if (!depot) return this.closePanel();
      const list = this.world.vehiclesIn(depotId);
      this.showPanel(
        {
          title: `Depot · ${list.length} vehicle${list.length === 1 ? '' : 's'}`,
          lines: [this.ownerLine(depot.owner)],
          actions: [...list.map((v) => ({ label: v.name, onClick: () => this.showVehicle(v.id) })), this.openRivals()],
        },
        render,
      );
    };
    render();
  }

  private showDepot(depotId: number): void {
    if (this.world.depots.get(depotId)?.owner) {
      this.showRivalDepot(depotId);
      return;
    }
    if (this.world.depots.get(depotId)?.kind === 'ship') {
      this.showShipyard(depotId);
      return;
    }
    if (this.world.depots.get(depotId)?.kind === 'air') {
      this.showAirport(depotId);
      return;
    }
    if (this.world.depots.get(depotId)?.kind === 'rail') {
      this.showTrainDepot(depotId);
      return;
    }
    const render = (): void => {
      if (!this.world.depots.has(depotId)) {
        this.closePanel();
        return;
      }
      const list = this.world.vehiclesIn(depotId);
      // For each job the newest model and the one before it.
      const sale = [this.onSale('bus', 'passengers'), this.onSale('bus', 'mail'), this.onSale('truck', 'coal')];
      const newest = new Set(sale.map((kind) => kind.at(-1)));
      const buy = (model: RoadModelId): { label: string; onClick: () => void; primary?: boolean; disabled?: boolean } => ({
        label: `${MODELS[model].name} · ${figures(model)} · ${formatMoney(MODELS[model].price)}`,
        primary: newest.has(model),
        disabled: this.world.buyProblem(depotId, model) !== null,
        onClick: () => (MODELS[model].stop === 'truck' ? this.chooseTruckCargo(depotId, model) : this.buy(depotId, model)),
      });
      const full = list.length >= DEPOT_CAPACITY;
      this.showPanel(
        {
          title: `Depot · ${list.length} / ${DEPOT_CAPACITY} vehicles`,
          lines: [
            full
              ? 'This depot is full. Build another depot to buy more vehicles.'
              : list.length === 0
                ? 'Buy a vehicle, then tap the stops it should visit.'
                : `Vehicles here get a service about every ${SERVICE_INTERVAL_DAYS} days. Tap one to see it.`,
          ],
          actions: [
            ...sale.flatMap((kind) => [...kind].reverse().map(buy)),
            ...list.map((v) => ({
              label: `${v.brokenTicks > 0 ? '⚠ ' : ''}${v.name}`,
              onClick: () => this.showVehicle(v.id),
            })),
          ],
        },
        render,
      );
    };
    render();
  }

  /** The two newest models on sale for a job, the older one first. */
  private onSale(stop: StopKind, cargo: CargoId): RoadModelId[] {
    return (Object.keys(MODELS) as RoadModelId[]).filter((m) => MODELS[m].stop === stop && MODELS[m].cargo.includes(cargo) && this.world.isAvailable(m)).sort((a, b) => MODELS[a].fromYear - MODELS[b].fromYear).slice(-2);
  }

  private showShipyard(depotId: number): void {
    const render = (): void => {
      if (!this.world.depots.has(depotId)) {
        this.closePanel();
        return;
      }
      const list = this.world.vehiclesIn(depotId);
      const sale = SHIP_IDS.filter((m) => this.world.isAvailable(m));
      const people = (m: ShipId): boolean => MODELS[m].cargo[0] === 'passengers';
      this.showPanel(
        {
          title: `Shipyard · ${list.length} / ${DEPOT_CAPACITY} ships`,
          lines: list.length >= DEPOT_CAPACITY ? ['This shipyard is full. Build another one to buy more ships.'] : ['Buy a ship, then tap the harbours it should visit.'],
          actions: [
            ...sale.map((m) => ({
              label: `${MODELS[m].name} · ${figures(m)} · ${formatMoney(MODELS[m].price)}`,
              primary: people(m) && !sale.some((o) => people(o) && MODELS[o].fromYear > MODELS[m].fromYear),
              disabled: this.world.buyProblem(depotId, m) !== null,
              onClick: () => (people(m) ? this.buy(depotId, m) : this.chooseShipCargo(depotId, m)),
            })),
            ...list.map((v) => ({ label: `${v.brokenTicks > 0 ? '⚠ ' : ''}${v.name}`, onClick: () => this.showVehicle(v.id) })),
          ],
        },
        render,
      );
    };
    render();
  }

  /** An airport: planes for sale, and those that live here. */
  private showAirport(depotId: number): void {
    const render = (): void => {
      const { world } = this;
      const airport = world.airports.get(depotId);
      if (!airport) {
        this.closePanel();
        return;
      }
      const stop = world.stops.get(world.stopAt[terminalTiles(world, airport)[0]!]!);
      const list = world.vehiclesIn(depotId);
      const forSale = PLANE_IDS.filter((m) => world.isAvailable(m));
      this.showPanel(
        {
          title: `${stop?.name ?? 'Airport'} · ${list.length} / ${DEPOT_CAPACITY} planes`,
          lines: [
            ...(list.length >= DEPOT_CAPACITY
              ? ['The hangar is full. Build another airport to buy more planes.']
              : [
                  ...forSale.map((m) => `${MODELS[m].name}: ${MODELS[m].capacity} passengers and ${MODELS[m].mail} bags of mail · ${MODELS[m].speedKmh} km/h · ${formatMoney(MODELS[m].runningCost)}/year to run`),
                  'Buy a plane, then tap the airports it should visit. Long trips pay best.',
                ]),
          ],
          actions: [
            ...forSale.map((m) => ({
              label: `${MODELS[m].name} ${formatMoney(MODELS[m].price)}`,
              primary: m === forSale.at(-1),
              disabled: world.buyProblem(depotId, m) !== null,
              onClick: () => this.buy(depotId, m),
            })),
            ...list.map((v) => ({ label: `${v.brokenTicks > 0 ? '⚠ ' : ''}${v.name}`, onClick: () => this.showVehicle(v.id) })),
            ...(stop ? [{ label: '✈ Passengers and mail here', onClick: () => this.showStop(stop.id) }] : []),
          ],
        },
        render,
      );
    };
    render();
  }

  private chooseShipCargo(depotId: number, model: ShipId): void {
    this.showPanel({
      title: `What should the ${MODELS[model].name} carry?`,
      lines: ['A ship carries one kind of cargo.'],
      actions: [...MODELS[model].cargo.map((c) => ({ label: cargoName(c), onClick: () => this.buy(depotId, model, c) })), { label: 'Back', onClick: () => this.showShipyard(depotId) }],
    });
  }

  private chooseTruckCargo(depotId: number, model: RoadModelId): void {
    this.showPanel({
      title: `What should the ${MODELS[model].name} carry?`,
      lines: ['Coal, grain, wood, crude oil and iron ore come from industries; food, planks, fuel, steel and cars from factories.'],
      actions: MODELS[model].cargo.map((c) => ({ label: cargoName(c), onClick: () => this.buy(depotId, model, c) })),
    });
  }

  private showTrainDepot(depotId: number): void {
    const render = (): void => {
      if (!this.world.depots.has(depotId)) {
        this.closePanel();
        return;
      }
      const list = this.world.vehiclesIn(depotId);
      const full = list.length >= DEPOT_CAPACITY;
      this.showPanel(
        {
          title: `Train depot · ${list.length} / ${DEPOT_CAPACITY} trains`,
          lines: [
            full
              ? 'This depot is full. Build another train depot to buy more trains.'
              : 'A train is a locomotive plus wagons for one cargo. Passenger trains can have mail vans too. It must fit the platforms it calls at.',
          ],
          actions: [
            {
              label: `Buy train from ${formatMoney(trainPrice('passengers', 1, 'kestrel', 0, this.world.steelWagons))}`,
              primary: true,
              disabled: this.world.buyProblem(depotId, 'train') !== null,
              onClick: () => this.chooseLoco(depotId),
            },
            ...list.map((v) => ({
              label: `${v.brokenTicks > 0 ? '⚠ ' : ''}${v.name}`,
              onClick: () => this.showVehicle(v.id),
            })),
          ],
        },
        render,
      );
    };
    render();
  }

  /** Locomotive choice; skipped while only one is for sale. */
  private chooseLoco(depotId: number): void {
    const locos = LOCO_IDS.filter((l) => this.world.isAvailable(l));
    if (locos.length === 1) {
      this.chooseTrainCargo(depotId, locos[0]!);
      return;
    }
    // The newest that can run without wires.
    const best = locos.filter((l) => !LOCOS[l].electric).pop();
    this.showPanel({
      title: 'Which locomotive?',
      lines: locos.map((l) => `${LOCOS[l].name}: ${LOCOS[l].speedKmh} km/h · ${formatMoney(LOCOS[l].runningCost)}/year to run${LOCOS[l].electric ? ' · 🚈 needs rail wires' : ''}`),
      actions: [
        ...locos.map((l) => ({
          label: `${LOCOS[l].name} · ${LOCOS[l].speedKmh} km/h · ${formatMoney(LOCOS[l].price)}`,
          primary: l === best,
          onClick: () => this.chooseTrainCargo(depotId, l),
        })),
        { label: 'Back', onClick: () => this.showTrainDepot(depotId) },
      ],
    });
  }

  private chooseTrainCargo(depotId: number, loco: LocoId = 'kestrel'): void {
    this.showPanel({
      title: 'What should the train carry?',
      lines: ['All wagons carry the same cargo, but passenger trains can have mail vans too.'],
      actions: [
        ...ALL_CARGO.map((c) => ({
          label: `${cargoName(c)} · ${wagonName(c, this.world.steelWagons)}`,
          onClick: () => this.chooseWagons(depotId, c, loco),
        })),
        { label: 'Back', onClick: () => this.chooseLoco(depotId) },
      ],
    });
  }

  /** A button for the number of mail vans in a passenger train; each tap adds one, then it starts over. */
  private mailVansButton(cargo: CargoId, mail: number, set: (mail: number) => void): PanelAction[] {
    if (cargo !== 'passengers') return [];
    const most = mostMailVans(MAX_WAGONS);
    return [{ label: `${cargoName('mail')} vans: ${mail === 0 ? 'none' : `${mail} (${amount('mail', trainCapacity('mail', mail, this.world.steelWagons))})`} · tap to ${mail < most ? 'add one' : 'remove them'}`, onClick: () => set(mail < most ? mail + 1 : 0) }];
  }

  private chooseWagons(depotId: number, cargo: CargoId, loco: LocoId, mail = 0): void {
    const actions: PanelAction[] = this.mailVansButton(cargo, mail, (m) => this.chooseWagons(depotId, cargo, loco, m));
    for (let k = 1; k + mail <= MAX_WAGONS; k++) {
      const n = k + mail;
      const price = trainPrice(cargo, n, loco, mail, this.world.steelWagons);
      actions.push({
        label: `${wagonCount(k, mail)} · ${trainLength(n)} tile${trainLength(n) > 1 ? 's' : ''} · ${amount(cargo, trainCapacity(cargo, k, this.world.steelWagons))} · ${formatMoney(price)}`,
        primary: k === 3,
        disabled: this.world.buyProblem(depotId, 'train', price) !== null,
        onClick: () => this.buyTrain(depotId, cargo, n, loco, mail),
      });
    }
    actions.push({ label: 'Back', primary: false, disabled: false, onClick: () => this.chooseTrainCargo(depotId, loco) });
    this.showPanel({
      title: `How many ${wagonName(cargo, this.world.steelWagons)}s?`,
      lines: ['A train takes 1 tile per 2 cars (locomotive included). Longer trains carry more but need longer platforms.', ...(cargo === 'passengers' ? ['Mail vans carry mail between the same stations. "Full load" only waits for the passengers.'] : [])],
      actions,
    });
  }

  private buyTrain(depotId: number, cargo: CargoId, wagons: number, loco: LocoId, mail: number): void {
    const price = trainPrice(cargo, wagons, loco, mail, this.world.steelWagons);
    const problem = this.world.buyProblem(depotId, 'train', price);
    const v = problem ? null : this.world.buyTrain(depotId, cargo, wagons, loco, mail);
    if (!v) {
      this.toolbar.showHint(problem ?? 'Cannot buy that here', 'error', true);
      return;
    }
    this.toolbar.showHint(`Bought ${v.name} for ${formatMoney(v.price)}`, 'ok', true);
    this.startRouteEdit(v.id, false);
  }

  private buy(depotId: number, model: RoadModelId, cargo?: CargoId): void {
    const problem = this.world.buyProblem(depotId, model);
    const v = problem ? null : this.world.buyVehicle(depotId, model, cargo);
    if (!v) {
      this.toolbar.showHint(problem ?? 'Cannot buy that here', 'error', true);
      return;
    }
    this.toolbar.showHint(`Bought ${v.name} for ${formatMoney(v.price)}`, 'ok', true);
    this.startRouteEdit(v.id, false);
  }

  /** Vehicle card: status, numbers and its route drawn on the map. */
  private showVehicle(vehicleId: number): void {
    const render = (): void => {
      const v = this.world.vehicles.find((x) => x.id === vehicleId);
      if (!v) {
        this.closePanel();
        return;
      }
      const route = v.orders.map((o, k) => {
        const name = this.world.stops.get(o.stopId)?.name ?? '?';
        const here = k === v.orderIndex ? '▶ ' : '';
        return `${here}${k + 1}. ${name}${o.fullLoad ? ' (full load)' : ''}`;
      });
      const rival = this.ownerLine(v.owner);
      const others = rival ? 0 : onSameRoute(this.world, v).length - 1;
      const follow: PanelAction =
        this.following === v.id
          ? { label: '🎥 Stop following', onClick: () => (this.stopFollowing(), render()) }
          : { label: '🎥 Follow', onClick: () => this.startFollowing(v.id) };
      const nextService = Math.max(0, Math.round(v.lastServiceDay + SERVICE_INTERVAL_DAYS - this.world.day));
      this.showPanel(
        {
          title: v.name,
          lines: [
            ...(rival ? [rival] : []),
            ...(v.model === 'train' ? [this.world.trainDescription(v)] : []),
            ...(v.model === 'train' && (v.pendingWagons !== v.wagons || v.pendingCargo || v.pendingMail !== undefined || v.pendingSteel !== undefined)
              ? [`🔧 Gets ${v.pendingWagons - nextMailVans(v)} × ${wagonName(v.pendingCargo ?? v.cargo, nextSteel(v))} for ${cargoName(v.pendingCargo ?? v.cargo).toLowerCase()}${nextMailVans(v) > 0 ? ` and ${nextMailVans(v)} × mail van` : ''} at its next depot visit`]
              : []),
            `${cargoName(v.cargo)} · ${amount(v.cargo, v.load)} of ${amount(v.cargo, v.capacity)} · ${vehicleStatus(this.world, v)}`,
            ...(v.mail ? [`${cargoName('mail')} · ${amount('mail', v.mail.load)} of ${amount('mail', v.mail.capacity)}`] : []),
            ...(v.riders?.length ? [`Going to ${this.bound(v.riders)}`] : []),
            ...(isRoadVehicle(v) && this.world.roadSpeed < 1 ? [`${WEATHER_ICONS[weatherAt(this.world.map, this.world.day).kind]} The weather slows it by ${Math.round((1 - this.world.roadSpeed) * 100)} %`] : []),
            `Reliability ${Math.round(v.reliability * 100)} % · ${v.breakdowns} breakdowns · service in ${nextService} days · ${Math.floor(vehicleAgeYears(this.world, v))} years old`,
            `Profit this year ${signed(v.profitThisYear)} · last year ${signed(v.profitLastYear)}`,
            route.length ? `Route: ${route.join('  ')}` : 'No route yet',
            ...(others > 0 ? [`🔗 Shares this route with ${others} other${others > 1 ? 's' : ''}`] : []),
            ...(v.replaceWith ? [`🔧 Becomes a new ${replacementName(v.replaceWith)} at its next depot visit`] : []),
            ...(lacksWires(this.world, v) ? ['⚠ Needs wires over the whole route and to its depot: ⚡ → Rail wires, then tap the track'] : []),
            ...(rival ? [] : routeAdvice(this.world, v).map((a) => `⚠ ${a}`)),
          ],
          actions: rival ? [follow, this.openRivals()] : [
            { label: 'Edit route', primary: true, onClick: () => this.startRouteEdit(v.id, true) },
            { label: 'Copy', onClick: () => this.showCopies(v.id) },
            ...(others > 0 ? [{ label: 'On this route', onClick: () => this.showVehicleList(v.id) }] : []),
            { label: 'Replace', onClick: () => this.showReplacements(v.id) },
            ...(v.model === 'train'
              ? [{ label: 'Change wagons', onClick: () => this.chooseNewWagons(v.id) }]
              : []),
            follow,
            {
              label: 'Send for service',
              disabled: v.goingToDepot || v.state === 'servicing',
              onClick: () => {
                const res = this.world.serviceVehicle(v.id);
                this.toolbar.showHint(res.ok ? `${v.name} is heading to the depot` : (res.reason ?? ''), res.ok ? 'ok' : 'error', true);
                render();
              },
            },
            {
              label: `Sell for ${formatMoney(Math.round(v.price * 0.75))}`,
              onClick: () => {
                const res = this.world.sellVehicle(v.id);
                this.toolbar.showHint(res.ok ? `Sold ${v.name}` : (res.reason ?? ''), res.ok ? 'ok' : 'error', true);
                this.closePanel();
              },
            },
          ],
        },
        render,
      );
      this.shownVehicle = v.id;
      this.overlay.showRoute(this.world, v);
      this.needsRender = true;
    };
    this.selectTool('view');
    render();
  }

  /** How many more of the same to buy. */
  private showCopies(vehicleId: number): void {
    const { world } = this;
    const v = world.vehicles.find((x) => x.id === vehicleId);
    if (!v) return;
    const price = copyPrice(this.world, v);
    const { room, affordable } = world.maxCopies(v);
    const what = v.model === 'train' ? `${LOCOS[v.loco].name} with ${wagonCount(v.pendingWagons - nextMailVans(v), nextMailVans(v))}` : MODELS[v.model].name;
    const counts = [...new Set([1, 2, 3, 4, 5, 8, 12, Math.min(room, affordable)])].filter((n) => n > 0 && n <= Math.max(1, room)).sort((a, b) => a - b);
    this.showPanel({
      title: `Copy ${v.name}`,
      lines: [
        `${what} for ${cargoName(v.pendingCargo ?? v.cargo).toLowerCase()} · ${formatMoney(price)} each`,
        v.orders.length > 1 ? 'The copies get the same route and leave the depot one after the other.' : 'It has no route yet, so the copies wait in the depot.',
        ...(v.model === 'train' ? ['More trains on one line need passing tracks, signals or more platforms.'] : []),
        room === 0 ? '⚠ The depot is full. Build another one that this vehicle can reach.' : `Room for ${room} more in the depots it can reach`,
      ],
      actions: [
        ...counts.map((n) => ({
          label: `${n} cop${n > 1 ? 'ies' : 'y'} · ${formatMoney(price * n)}`,
          primary: n === 1,
          disabled: n > room || n > affordable,
          onClick: () => {
            const res = world.copyVehicle(v.id, n);
            this.toolbar.showHint(res.ok ? `Bought ${n} cop${n > 1 ? 'ies' : 'y'} of ${v.name} for ${formatMoney(res.cost)}` : (res.reason ?? ''), res.ok ? 'ok' : 'error', true);
            this.showVehicle(v.id);
          },
        })),
        { label: 'Back', onClick: () => this.showVehicle(v.id) },
      ],
    });
  }

  /** A new vehicle in place of this one, or of all of its kind. */
  private showReplacements(vehicleId: number): void {
    const { world } = this;
    const v = world.vehicles.find((x) => x.id === vehicleId);
    if (!v) return;
    const kind = kindOf(v);
    const all = world.vehicles.filter((o) => kindOf(o) === kind && o.cargo === v.cargo && world.depots.has(o.depotId));
    const about = (to: Replacement): string =>
      isLoco(to)
        ? `${LOCOS[to].name}: ${LOCOS[to].speedKmh} km/h · ${formatMoney(LOCOS[to].runningCost)}/year to run${LOCOS[to].electric ? ' · 🚈 needs rail wires' : ''}`
        : `${MODELS[to].name}: ${MODELS[to].speedKmh} km/h · carries ${amount(v.cargo, MODELS[to].capacity)} · ${formatMoney(MODELS[to].runningCost)}/year to run`;
    const order = (list: readonly Vehicle[], to: Replacement): void => {
      const tried = list.map((o) => world.replaceVehicle(o.id, to));
      const done = tried.filter((x) => x.ok).length;
      const name = replacementName(to);
      this.toolbar.showHint(
        done === 0 ? (tried[0]?.reason ?? 'Not possible') : `${done > 1 ? `${done} vehicles become` : `${v.name} becomes`} a new ${name} at the next depot visit`,
        done === 0 ? 'error' : 'ok',
        true,
      );
      this.showVehicle(v.id);
    };
    const choices = replacements(world, v);
    this.showPanel({
      title: `Replace ${v.name}`,
      lines: [
        ...choices.map(about),
        `It is ${Math.floor(vehicleAgeYears(world, v))} years old. It drives to its depot, is swapped there and goes on with its route${v.model === 'train' ? '; the wagons stay' : ''}.`,
        'You get 25 % of the old price back, and pay when it is swapped. Selling it yourself gives 75 %.',
      ],
      actions: [
        ...choices.reverse().flatMap((to) => {
          const cost = replacementCost(v, to);
          const total = all.reduce((s, o) => s + replacementCost(o, to), 0);
          const name = `${to === kind ? 'New ' : ''}${replacementName(to)}`;
          return [
            { label: `${name} · only this one · ${formatMoney(cost)}`, primary: to !== kind, disabled: !world.finance.canAfford(cost), onClick: () => order([v], to) },
            ...(all.length > 1
              ? [{ label: `${name} · all ${all.length} of this kind for ${cargoName(v.cargo).toLowerCase()} · ${formatMoney(total)}`, disabled: !world.finance.canAfford(cost), onClick: () => order(all, to) }]
              : []),
          ];
        }),
        ...(v.replaceWith ? [{ label: 'Keep it as it is', onClick: () => (world.keepVehicle(v.id), this.showVehicle(v.id)) }] : []),
        { label: 'Back', onClick: () => this.showVehicle(v.id) },
      ],
    });
  }

  // -------------------------------------------------------------------------
  // Following a vehicle with the camera

  private startFollowing(vehicleId: number): void {
    this.closePanel();
    this.following = vehicleId;
    this.keepFollowing();
    this.camera.comeCloser(FOLLOW_ZOOM);
  }

  private stopFollowing(): void {
    if (this.following < 0) return;
    this.following = -1;
    this.camera.stopFollowing();
    this.followBar.hide();
  }

  /** Tells the camera where the vehicle is now; with `now` it goes there without sliding. */
  private keepFollowing(now = false): void {
    if (this.following < 0) return;
    const v = this.world.vehicles.find((x) => x.id === this.following);
    if (!v) {
      this.stopFollowing();
      return;
    }
    this.followBar.show(v.name, vehicleStatus(this.world, v));
    const { x, y } = this.vehicles.spot(this.world, this.renderer, v);
    // The middle of the map that is not covered by the bars or an open panel.
    const top = this.hud.bottom;
    const bottom = Math.max(top + 60, this.panel.isOpen ? this.panel.top : this.toolbar.top);
    this.camera.follow(x, y, this.app.screen.width / 2, (top + bottom) / 2, now);
  }

  // -------------------------------------------------------------------------
  // The industry map

  private toggleIndustryMap(): void {
    if (this.industries.visible) {
      this.closeIndustryMap();
      return;
    }
    this.closePanel();
    this.industries.show(() => (this.needsRender = true));
    this.showIndustryKinds();
  }

  private closeIndustryMap(): void {
    this.industries.hide();
    this.layerBar.hide();
    this.needsRender = true;
  }

  private showIndustryKinds(): void {
    const counts = new Map<IndustryType, number>();
    for (const ind of this.world.map.industries) if (!this.world.industryStats[ind.id]!.closed) counts.set(ind.type, (counts.get(ind.type) ?? 0) + 1);
    this.layerBar.show(this.industries.only, counts);
    this.needsRender = true;
  }

  private placeIndustryMarks(building: boolean): void {
    if (!this.industries.visible) return;
    const { map } = this.world;
    const { width, height } = this.app.screen;
    const zoom = this.camera.currentZoom;
    // An industry may have opened or closed.
    if (this.frameCount % 60 === 0) this.showIndustryKinds();
    const bottom = this.panel.isOpen ? this.panel.top : this.toolbar.top - 60;
    const area = { left: 18, right: width - 18, top: this.hud.bottom + 22, bottom: Math.max(this.hud.bottom + 60, bottom - 18) };
    this.industries.update(this.world, { width, height }, area, zoom, !building, (id) => {
      const ind = map.industries[id]!;
      const { u, v } = this.renderer.view.pointToView(ind.x + 1, ind.y + 1);
      const p = tileCenter(u - 0.5, v - 0.5, map.heights[ind.y * map.width + ind.x]!);
      // Above the roofs when they are large enough to be seen.
      return { x: this.camera.toScreenX(p.px), y: this.camera.toScreenY(p.py) - (zoom < 0.5 ? 0 : 26 * zoom) };
    });
  }

  /** Other cargo or another number of wagons for a train that already runs: changed at its depot. */
  private chooseNewWagons(vehicleId: number, cargo?: CargoId, vans?: number): void {
    const v = this.world.vehicles.find((x) => x.id === vehicleId);
    if (!v || v.model !== 'train') return;
    const carry = cargo ?? v.pendingCargo ?? v.cargo;
    // New wagons are of steel once these are sold.
    const steel = this.world.steelWagons;
    const wagon = { name: wagonName(carry, steel), price: wagonFor(carry, steel).price };
    const mail = carry === 'passengers' ? (vans ?? nextMailVans(v)) : 0;
    const asked = carry === (v.pendingCargo ?? v.cargo) && mail === nextMailVans(v) && steel === nextSteel(v) ? v.pendingWagons : -1;
    const shortest = Math.min(
      ...v.orders.map((o) => {
        const st = this.world.stops.get(o.stopId);
        return st ? this.world.longestPlatform(st) : Infinity;
      }),
    );
    const actions: NonNullable<Parameters<Panel['show']>[0]['actions']> = [
      { label: `🔧 Carry something other than ${cargoName(carry).toLowerCase()}`, primary: true, onClick: () => this.chooseNewCargo(v.id) },
      ...this.mailVansButton(carry, mail, (m) => this.chooseNewWagons(v.id, carry, m)),
    ];
    for (let k = 1; k + mail <= MAX_WAGONS; k++) {
      const n = k + mail;
      const same = n === v.wagons && carry === v.cargo && mail === mailVans(v) && steel === !!v.steel;
      const cost = same ? 0 : wagonChangeCost(v, n, carry, mail, steel);
      const money = same ? 'now' : cost > 0 ? `pay ${formatMoney(cost)}` : cost < 0 ? `get ${formatMoney(-cost)}` : 'free';
      actions.push({
        label: `${n === asked ? '✓ ' : ''}${wagonCount(k, mail)} · ${amount(carry, trainCapacity(carry, k, steel))} · ${trainLength(n)} tile${trainLength(n) > 1 ? 's' : ''} · ${money}`,
        primary: n === asked,
        disabled: trainLength(n) > shortest || (cost > 0 && !this.world.finance.canAfford(cost)),
        onClick: () => {
          const res = this.world.changeWagons(v.id, n, carry, mail, steel);
          const what = `${k} ${wagon.name.toLowerCase()}${k > 1 ? 's' : ''} for ${cargoName(carry).toLowerCase()}${mail > 0 ? ` and ${mail} mail van${mail > 1 ? 's' : ''}` : ''}`;
          const text = !res.ok ? (res.reason ?? 'Not possible') : same ? `${v.name} stays as it is` : v.wagons === n && v.cargo === carry && mailVans(v) === mail && !!v.steel === steel ? `${v.name} now has ${what}` : `${v.name} drives to its depot to get ${what}`;
          this.toolbar.showHint(text, res.ok ? 'ok' : 'error', true);
          this.showVehicle(v.id);
        },
      });
    }
    actions.push({ label: 'Back', onClick: () => this.showVehicle(v.id) });
    this.showPanel({
      title: `Wagons for ${v.name}`,
      lines: [
        `Now ${this.world.trainDescription(v)}. The train drives to its depot to change, then carries on with its route.`,
        ...(steel && !v.steel ? [`✨ New wagons are of steel: each carries ${amount(carry, wagonFor(carry, true).capacity)} instead of ${wagonFor(carry, false).capacity} and costs less to run. All wagons are changed.`] : []),
        ...(carry !== v.cargo ? [`New: ${wagon.name.toLowerCase()}s for ${cargoName(carry).toLowerCase()}. What is on board when it changes is lost.`] : []),
        ...(v.orders.length > 1 && !routeCarries(this.world, v.orders, carry) ? [`⚠ Nothing on its route both supplies and buys ${cargoName(carry).toLowerCase()}. Change the route as well.`] : []),
        `New wagons cost ${formatMoney(wagon.price)} each; old ones are sold for 75 %. Greyed out: too long for the platforms on the route.`,
      ],
      actions,
    });
  }

  /** The cargo a running train should change to; what fits its route comes first. */
  private chooseNewCargo(vehicleId: number): void {
    const v = this.world.vehicles.find((x) => x.id === vehicleId);
    if (!v || v.model !== 'train') return;
    const fits = (c: CargoId): boolean => v.orders.length > 1 && routeCarries(this.world, v.orders, c);
    const list = [...ALL_CARGO].sort((a, b) => Number(fits(b)) - Number(fits(a)));
    this.showPanel({
      title: `What should ${v.name} carry?`,
      lines: v.orders.length > 1 ? ['✅ can be loaded and sold on its route'] : ['All wagons carry the same cargo.'],
      actions: [
        ...list.map((c) => ({
          label: `${fits(c) ? '✅ ' : ''}${cargoName(c)} · ${wagonName(c, this.world.steelWagons)}${c === v.cargo ? ' (now)' : ''}`,
          primary: fits(c) && c !== v.cargo,
          onClick: () => this.chooseNewWagons(v.id, c),
        })),
        { label: 'Back', onClick: () => this.chooseNewWagons(v.id) },
      ],
    });
  }

  // -------------------------------------------------------------------------
  // Routes

  private startRouteEdit(vehicleId: number, existing: boolean): void {
    // Choosing stations needs a map that stands still.
    this.stopFollowing();
    this.selectTool('view');
    const v = this.world.vehicles.find((x) => x.id === vehicleId);
    this.shownVehicle = -1;
    this.routeEdit = {
      vehicleId,
      orders: existing && v ? v.orders.map((o) => ({ ...o })) : [],
      existing,
    };
    this.showRouteEditor();
  }

  private addRouteStop(tile: number): void {
    const edit = this.routeEdit!;
    const v = this.world.vehicles.find((x) => x.id === edit.vehicleId);
    const stopId = v && isShip(v) ? this.harbourNear(tile) : v?.flight ? this.airportNear(tile) : tile >= 0 ? this.world.stopAt[tile]! : -1;
    if (!v || stopId < 0) {
      this.toolbar.showHint('Tap a stop to add it to the route', 'error', true);
      return;
    }
    const owner = this.world.stops.get(stopId)?.owner;
    if (owner) {
      this.toolbar.showHint(`This stop belongs to ${this.world.rivals[owner - 1]!.name}`, 'error', true);
      return;
    }
    if (!this.world.stopFits(stopId, v.model)) {
      const need = STOP_KIND_NAMES[stopKindFor(v.model)];
      this.toolbar.showHint(`${v.name} can only use ${need}`, 'error', true);
      return;
    }
    edit.orders.push({ stopId, fullLoad: false });
    this.showRouteEditor();
  }

  /** The station of the airport that a tapped tile belongs to. */
  private airportNear(tile: number): number {
    const airport = tile < 0 ? undefined : airportAt(this.world, tile);
    if (airport) return this.world.stopAt[terminalTiles(this.world, airport)[0]!]!;
    return tile < 0 ? -1 : this.world.stopAt[tile]!;
  }

  /** The harbour or platform at a tapped tile or right beside it: a ship lying there may be in the way. */
  private harbourNear(tile: number): number {
    if (tile < 0) return -1;
    const { world } = this;
    const { map } = world;
    if (map.occupant[tile] === Occupant.Industry) {
      const rig = [...world.stops.values()].find((s) => s.rig === map.occupantId[tile]);
      if (rig) return rig.id;
    }
    const own = world.stops.get(world.stopAt[tile]!);
    if (own && !own.owner) return own.id;
    const near = DIRS.map((d) => world.stops.get(world.stopAt[tile + d.dx + d.dy * map.width] ?? -1)).find((s) => hasKind(s, 'dock'));
    return near?.id ?? -1;
  }

  /** Small menu for one stop in the route being edited. */
  private editOrder(index: number): void {
    const edit = this.routeEdit;
    const order = edit?.orders[index];
    if (!edit || !order) return;
    const name = this.world.stops.get(order.stopId)?.name ?? '?';
    this.showPanel({
      title: `${index + 1}. ${name}`,
      onClose: () => this.cancelRouteEdit(),
      lines: [order.fullLoad ? 'The vehicle waits here until it is full.' : 'The vehicle loads what is waiting and drives on.'],
      actions: [
        {
          label: order.fullLoad ? 'Do not wait for full load' : 'Wait for full load',
          primary: true,
          onClick: () => {
            order.fullLoad = !order.fullLoad;
            this.showRouteEditor();
          },
        },
        {
          label: 'Remove from route',
          onClick: () => {
            edit.orders.splice(index, 1);
            this.showRouteEditor();
          },
        },
        { label: 'Back', onClick: () => this.showRouteEditor() },
      ],
    });
  }

  private showRouteEditor(): void {
    const edit = this.routeEdit;
    if (!edit) return;
    edit.orders = edit.orders.filter((o) => this.world.stops.has(o.stopId));
    const v = this.world.vehicles.find((x) => x.id === edit.vehicleId);
    if (!v) {
      this.cancelRouteEdit();
      return;
    }
    const kind = STOP_KIND_NAMES[stopKindFor(v.model)];
    this.showPanel({
      title: `Route for ${v.name}`,
      onClose: () => this.cancelRouteEdit(),
      strip: {
        empty: `Tap ${kind} on the map to add them.`,
        items: edit.orders.map((o, k) => ({
          label: `${k + 1}. ${this.world.stops.get(o.stopId)!.name}${o.fullLoad ? ' ⏳' : ''}`,
          onClick: () => this.editOrder(k),
        })),
      },
      // ✕ cancels.
      actions: [
        {
          label: edit.existing ? 'Save' : 'Start',
          primary: true,
          disabled: edit.orders.length < 2,
          onClick: () => (edit.existing && onSameRoute(this.world, v).length > 1 ? this.askWhoseRoute(v, edit.orders) : this.saveRoute(v, edit, false)),
        },
      ],
    });
    this.overlay.clear();
    this.overlay.outline(
      this.world,
      edit.orders.flatMap((o) => tilesOf(this.world.stops.get(o.stopId)!, stopKindFor(v.model))),
    );
    this.toolbar.showHint(edit.orders.length ? `Tap ${kind} to add · tap a name to edit` : `Choosing ${kind}: tap them on the map`, 'info');
    this.needsRender = true;
  }

  /** Several vehicles share the route that was changed. */
  private askWhoseRoute(v: Vehicle, orders: readonly Order[]): void {
    const edit = this.routeEdit!;
    const n = onSameRoute(this.world, v).length;
    this.showPanel({
      title: 'Whose route?',
      onClose: () => this.cancelRouteEdit(),
      lines: [`${n} vehicles share the old route of ${v.name}. New route: ${orders.map((o) => this.world.stops.get(o.stopId)?.name ?? '?').join(' – ')}`],
      actions: [
        { label: `All ${n}`, primary: true, onClick: () => this.saveRoute(v, edit, true) },
        { label: `Only ${v.name}`, onClick: () => this.saveRoute(v, edit, false) },
        { label: 'Back', onClick: () => this.showRouteEditor() },
      ],
    });
  }

  private saveRoute(v: Vehicle, edit: RouteEdit, all: boolean): void {
    const orders = edit.orders.filter((o) => this.world.stops.has(o.stopId));
    const n = onSameRoute(this.world, v).length;
    const res = all ? this.world.setSharedRoute(v.id, orders) : this.world.setRoute(v.id, orders);
    this.cancelRouteEdit();
    const saved = all ? `New route saved for ${n} vehicles` : edit.existing ? `New route saved for ${v.name}` : `${v.name} is on its way`;
    const gap = res.ok && lacksWires(this.world, v);
    this.toolbar.showHint(gap ? `${v.name} needs wires over the whole route: ⚡ → Rail wires` : res.ok ? saved : (res.reason ?? 'Could not set route'), res.ok && !gap ? 'ok' : 'error', true);
    if (res.ok || all) this.showVehicle(v.id);
  }

  private cancelRouteEdit(): void {
    if (!this.routeEdit) return;
    this.routeEdit = null;
    this.overlay.clear();
    this.closePanel();
    this.toolbar.setTool(this.toolbar.current);
    this.needsRender = true;
  }

  // -------------------------------------------------------------------------
  // News

  private checkNews(): void {
    const w = this.world;
    if (w.newsCount === this.seenNews) return;
    const fresh = w.newsCount - this.seenNews;
    this.seenNews = w.newsCount;
    this.unreadNews += fresh;
    const headline = [...w.news].reverse().find((n) => !n.quiet);
    if (headline) {
      const { tile } = headline;
      this.hud.showHeadline(headline.text, headline.kind, tile === undefined ? null : () => this.showPlace(tile));
      this.audio.play('bell', { rate: headline.kind === 'bad' ? 0.7 : 1 });
    }
    this.hud.setUnread(this.unreadNews);
    if (this.shownVehicle >= 0 && this.panelRefresh) this.panelRefresh();
  }

  private showNews(): void {
    this.unreadNews = 0;
    this.hud.setUnread(0);
    const items = this.world.news.filter((n) => !n.quiet).slice(-12).reverse();
    const icon = { good: '🟢', bad: '🔴', info: '🔵' } as const;
    this.selectTool('view');
    this.showPanel({
      title: '📰 News',
      lines: items.length ? ['Tap a story to go there'] : ['Nothing has happened yet.'],
      actions: items.map((n) => ({
        label: `${icon[n.kind]} ${n.text.replaceAll(' · ', ', ')} · ${formatDate(n.day)}${n.tile === undefined ? '' : ' · 🔍 show'}`,
        disabled: n.tile === undefined,
        onClick: () => this.showPlace(n.tile!),
      })),
      stories: true,
    });
  }

  /** Goes to a place on the map and opens what stands there. */
  private showPlace(tile: number): void {
    this.selectTool('view');
    this.showInfo(tile);
    this.jumpTo(tile);
    this.camera.atLeast(CLOSE_ZOOM);
    this.jumpTo(tile);
  }

  /** Centres the map on a tile, near enough to see it well. */
  private closeTo(tile: number): void {
    this.camera.atLeast(CLOSE_ZOOM);
    this.jumpTo(tile);
  }

  private toggleWeather(): void {
    this.sky.enabled = !this.sky.enabled;
    this.needsRender = true;
  }

  /** Season, weather and what they do, opened from the date. */
  private showWeather(): void {
    const render = (): void => {
      const { map, day } = this.world;
      const { kind } = weatherAt(map, day);
      const slow = Math.round((1 - this.world.roadSpeed) * 100);
      const farms = Math.round(farmFactor(day) * 100);
      const calm = day < 365;
      this.showPanel(
        {
          title: `${SEASON_NAMES[seasonOf(day)]} · ${formatDate(day)}`,
          lines: [
            `${WEATHER_ICONS[kind]} ${WEATHER_NAMES[kind]}`,
            slow > 0 ? `Buses and lorries drive ${slow} % slower. Trains keep their speed.` : 'All vehicles drive at full speed.',
            `🌾 Farms make ${farms} % of their usual grain this month.`,
            calm ? 'The first year is calm: weather and winter only hurt from 1931.' : 'Snowfall slows road traffic by 20 %, storms by 10 %. Harvest is from August to October.',
          ],
          actions: [
            {
              label: this.sky.enabled ? 'Hide rain, snow and clouds' : 'Show rain, snow and clouds',
              onClick: () => {
                this.toggleWeather();
                render();
              },
            },
          ],
        },
        render,
      );
    };
    render();
  }

  /** Centres the camera on a tile. */
  private jumpTo(at: number): void {
    this.stopFollowing();
    const { map } = this.world;
    const tile = this.world.surface(at);
    const x = tile % map.width;
    const y = (tile - x) / map.width;
    const { u, v } = this.renderer.view.toView(x, y);
    const p = tileCenter(u, v, map.heights[tile]!);
    const place = (): void => {
      // The middle of the map that is not covered by the bars or an open panel.
      const top = this.hud.bottom;
      const bottom = Math.max(top + 60, this.panel.isOpen ? this.panel.top : this.toolbar.top);
      this.camera.centerOn(p.px, p.py, (top + bottom) / 2);
      this.needsRender = true;
    };
    place();
    // Once more when the panel that is opened together with the jump is there.
    queueMicrotask(place);
  }

  // -------------------------------------------------------------------------
  // The ☰ menu and its lists

  private showMenu(): void {
    this.selectTool('view');
    this.showPanel({
      title: 'Menu',
      grid: true,
      lines: [this.hud.mapInfoText, this.autosave ? 'The game saves itself every month.' : ''].filter(Boolean),
      actions: [
        ...(this.tutorialActive
          ? [{ label: '🎓 Leave the tutorial', primary: true, onClick: () => this.toMainMenu() }]
          : [{ label: '💾 Save game…', primary: true, onClick: () => void this.showSaveSlots() }]),
        { label: '📂 Load game…', onClick: () => this.onLoadRequested?.() },
        { label: '🚌 Vehicles', onClick: () => this.showVehicleList() },
        { label: '🚉 Stations', onClick: () => this.showStationList() },
        { label: '🗺 Industries', onClick: () => (this.industries.visible ? this.closePanel() : this.toggleIndustryMap()) },
        { label: '🏘 Towns', onClick: () => this.showTownList() },
        { label: '💰 Finances', onClick: () => this.showFinances() },
        { label: '🏢 Company', onClick: () => this.showCompany() },
        ...(this.world.rivals.length > 0 ? [{ label: '🏁 Companies', onClick: () => this.showRanking() }] : []),
        { label: '📜 Contracts', onClick: () => this.showContracts() },
        { label: '🏆 Subsidies', onClick: () => this.showSubsidies() },
        { label: '📰 News', onClick: () => this.showNews() },
        { label: '🎯 Goal', onClick: () => this.showGoal() },
        {
          label: `✨ Motion: ${this.life.enabled ? 'on' : 'off'}`,
          onClick: () => {
            this.life.enabled = !this.life.enabled;
            this.needsRender = true;
            this.showMenu();
          },
        },
        {
          label: `🌧 Weather: ${this.sky.enabled ? 'on' : 'off'}`,
          onClick: () => {
            this.toggleWeather();
            this.showMenu();
          },
        },
        ...([['music', '🎵 Music'], ['sounds', '🔊 Sounds']] as const).map(([channel, name]) => ({
          label: `${name}: ${this.audio.isOn(channel) ? 'on' : 'off'}`,
          onClick: () => {
            this.audio.toggle(channel);
            this.showMenu();
          },
        })),
        { label: '🔗 Copy link', onClick: () => void this.copyLink() },
        { label: '＋ New game…', onClick: () => this.openSetup() },
        { label: '🚪 Main menu', onClick: () => this.toMainMenu() },
      ],
    });
  }

  private async showSaveSlots(): Promise<void> {
    const saves = await listSaves();
    this.showPanel({
      title: '💾 Save game',
      lines: ['Choose a slot. A slot that is in use is overwritten.'],
      actions: [
        ...(['slot1', 'slot2', 'slot3'] as const).map((slot) => {
          const s = saves.get(slot);
          return {
            label: `${SLOT_NAMES[slot]} · ${s ? describeSave(s) : 'empty'}`,
            onClick: () => {
              this.saveTo(slot);
              this.closePanel();
            },
          };
        }),
        { label: 'Back', onClick: () => this.showMenu() },
      ],
    });
  }

  private async copyLink(): Promise<void> {
    try {
      const url = new URL(window.location.href);
      url.search = '';
      const { seed, settings } = this.world.map;
      if (seed !== TUTORIAL_SEED) writeSettings(url.searchParams, seed, settings);
      await navigator.clipboard.writeText(url.href);
      this.toolbar.showHint('Link to this map copied', 'ok', true);
    } catch {
      this.toolbar.showHint('Could not copy the link', 'error', true);
    }
  }

  /** Saves (if this game autosaves), pauses and opens the main menu. */
  toMainMenu(): void {
    this.autosaveNow();
    this.endTutorial();
    this.setSpeed(0);
    this.closePanel();
    this.onMainMenuRequested?.();
  }

  private visitVehicle(v: Vehicle): void {
    if (v.state !== 'idle' || !this.world.depots.get(v.depotId)) this.jumpTo(v.tile);
    this.showVehicle(v.id);
  }

  /** The vehicles that should be replaced, why, and a button for all of them. */
  private showWorn(): void {
    const render = (): void => {
      const w = this.world;
      const list = dueForReplacement(w);
      const now = affordable(w, list);
      const ordered = w.vehicles.filter((v) => !v.owner && (v.replaceWith !== undefined || v.pendingSteel)).length;
      const why = { old: 'too old, breaks down often', soon: 'soon too old', newer: 'there is a better model', wagons: 'steel wagons carry more' };
      this.showPanel(
        {
          title: `🔧 Needs replacing (${list.length})`,
          lines: [
            list.length > 0 ? 'Each drives to its depot, is swapped there and goes on with its route. You pay when it is swapped.' : 'All your vehicles are in good order.',
            ...(ordered > 0 ? [`⏳ ${ordered} on the way to be replaced`] : []),
            ...(now.length < list.length ? [`⚠ There is money for ${now.length} of them now`] : []),
          ],
          actions: [
            ...(now.length > 0
              ? [
                  {
                    label: `Replace ${now.length === list.length ? `all ${list.length}` : `the first ${now.length}`} · ${formatMoney(now.reduce((s, d) => s + d.cost, 0))}`,
                    primary: true,
                    onClick: () => {
                      const done = now.filter((d) => orderNew(w, d)).length;
                      this.toolbar.showHint(`${done} vehicle${done === 1 ? ' goes' : 's go'} to the depot to be replaced`, 'ok', true);
                      render();
                    },
                  },
                ]
              : []),
            ...list.map(({ v, why: y, years: n, to, cost }) => ({
              label: `${y === 'old' ? '🔴 ' : y === 'soon' ? '⏰ ' : '✨ '}${v.name} · ${years(n)} old: ${why[y]} · ${to === 'wagons' ? 'Steel wagons' : `New ${replacementName(to)}`} for ${formatMoney(cost)}`,
              onClick: () => this.visitVehicle(v),
            })),
            { label: 'Back', onClick: () => this.showVehicleList() },
          ],
        },
        render,
      );
    };
    render();
  }

  /** All vehicles, or those that share the route of one. */
  private showVehicleList(sharing = -1): void {
    const render = (): void => {
      const w = this.world;
      const one = w.vehicles.find((v) => v.id === sharing);
      const due = new Map(one ? [] : dueForReplacement(w).map((d) => [d.v.id, d]));
      const list = [...(one ? onSameRoute(w, one) : w.vehicles.filter((v) => !v.owner))].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
      this.showPanel(
        {
          title: one ? `🔗 Same route (${list.length})` : `🚌 Vehicles (${list.length})`,
          lines: list.length === 0 ? ['No vehicles yet. Buy them in a depot.'] : one ? [`Together ${signed(list.reduce((s, v) => s + v.profitThisYear, 0))} this year · ${signed(list.reduce((s, v) => s + v.profitLastYear, 0))} last year`] : [],
          actions: [
            ...(due.size > 0 ? [{ label: `🔧 Needs replacing: ${due.size} · ${dueText([...due.values()])}`, primary: true, onClick: () => this.showWorn() }] : []),
            ...list.map((v) => ({
              label: `${v.brokenTicks > 0 ? '⚠ ' : losesMoney(v) ? '🔴 ' : ''}${due.has(v.id) ? '🔧 ' : ''}${v.name} · ${vehicleStatus(w, v)} · ${signed(v.profitThisYear)} this year · ${years(Math.floor(vehicleAgeYears(w, v)))} old`,
              onClick: () => this.visitVehicle(v),
            })),
          ],
        },
        render,
      );
    };
    render();
  }

  private showStationList(): void {
    const w = this.world;
    const list = [...w.stops.values()].filter((st) => !st.owner).sort((a, b) => a.name.localeCompare(b.name));
    const icon = { rail: '🚉', bus: '🚏', truck: '📦', dock: '⚓', air: '✈' } as const;
    this.showPanel({
      title: `🚉 Stations (${list.length})`,
      lines: list.length ? [] : ['No stations yet.'],
      actions: list.map((st) => {
        const waiting = Object.entries(st.waiting)
          .filter(([, n]) => (n ?? 0) >= 1)
          .map(([c, n]) => amount(c as CargoId, n ?? 0))
          .join(', ');
        return {
          label: `${(Object.keys(icon) as StopKind[]).filter((k) => hasKind(st, k)).map((k) => icon[k]).join('')} ${st.name}${waiting ? ` · waiting: ${waiting}` : ''}`,
          onClick: () => {
            this.jumpTo(st.tile);
            this.showStop(st.id);
          },
        };
      }),
    });
  }

  private showTownList(): void {
    const w = this.world;
    const list = w.map.towns
      .map((t) => t)
      .sort((a, b) => b.population - a.population);
    this.showPanel({
      title: `🏘 Towns (${list.length})`,
      lines: [],
      actions: list.map((t) => ({
        label: `${t.name} · ${t.population.toLocaleString('en-US')} people · reputation ${Math.round(w.townStats[t.id]!.reputation)}`,
        onClick: () => {
          this.jumpTo(t.y * w.map.width + t.x);
          this.showTown(t.id);
        },
      })),
    });
  }

  // -------------------------------------------------------------------------
  // Goal, victory and bankruptcy

  /** Short text for the top bar: progress towards the goal. */
  private goalBadge(): string {
    const w = this.world;
    if (w.status === 'bankrupt') return '💀';
    if (w.challenge) {
      const c = w.challenge;
      if (c.result) return `${c.result.medal ? MEDAL_ICON[c.result.medal] : '🏁'} Done`;
      const score = scoreOf(w, c);
      const next = Math.min(3, medalFor(c, score) + 1) as Medal;
      return `${MEDAL_ICON[next]} ${Math.min(medalFor(c, score) === 3 ? 100 : 99, Math.max(0, Math.floor((score / c.medals[next - 1]!) * 100)))}%`;
    }
    if (w.status === 'won') return '🏁 Won';
    if (w.rules.goal <= 0 || w.status === 'free' || w.status === 'timeUp') return '🎯 Free';
    const pct = Math.max(0, Math.floor((w.finance.totalProfit / w.rules.goal) * 100));
    return `🎯 ${Math.min(pct, 99)}%`;
  }

  private showGoal(): void {
    const render = (): void => {
      const w = this.world;
      if (w.challenge) {
        this.showTask(w.challenge, render);
        return;
      }
      const f = w.finance;
      const year = dateOf(w.day).year;
      const lines = [`Difficulty: ${w.rules.name}`, `Total profit so far: ${formatMoney(f.totalProfit)}`];
      if (w.rules.goal > 0) {
        lines.push(`Goal: ${formatMoney(w.rules.goal)} total profit by 1 Jan ${DEADLINE_YEAR}`);
        if (w.status === 'playing') {
          lines.push(`${DEADLINE_YEAR - year} years left · ${formatMoney(Math.max(0, w.rules.goal - f.totalProfit))} to go`);
        }
      } else lines.push('Sandbox: no goal and no deadline.');
      if (w.status === 'won') lines.push('🏁 Goal reached – you are playing on freely.');
      if (w.status === 'free' && w.rules.goal > 0) lines.push('You are playing on without a goal.');
      lines.push(
        'Total profit is all income minus all costs since the start (building and new vehicles count as costs).',
        `Bankrupt: if you have no money and the loan is at its maximum for ${BANKRUPTCY_LOSE_MONTHS} months in a row.`,
      );
      if (w.brokeMonths > 0) lines.push(`⚠️ ${w.brokeMonths} month(s) without money – earn or cut costs!`);
      this.showPanel({ title: '🎯 Goal', lines }, render);
    };
    this.selectTool('view');
    render();
  }

  /** The task of the scenario or daily challenge, with the medals and where the player stands. */
  private showTask(c: Challenge, render: () => void): void {
    const w = this.world;
    const score = scoreOf(w, c);
    const waiting = w.tick === 0;
    const left = monthsLeft(w, daysUntil(endYear(c)));
    this.showPanel(
      {
        title: `${c.date ? '📅' : '🚩'} ${c.title}`,
        lines: [
          c.text,
          ...([3, 2, 1] as const).map((m) => `${score >= c.medals[m - 1]! ? '✅' : '⬜'} ${MEDAL_ICON[m]} ${MEDAL_NAME[m]}: ${scoreText(c, c.medals[m - 1]!)}`),
          c.result ? `🏁 Finished: ${scoreText(c, c.result.score)}` : `So far: ${scoreText(c, score)} · ${left >= 24 ? `${Math.floor(left / 12)} years` : `${left} months`} left`,
          c.tip,
          ...(w.brokeMonths > 0 ? [`⚠️ ${w.brokeMonths} month(s) without money – earn or cut costs!`] : []),
        ],
        actions: waiting ? [{ label: '▶ Start', primary: true, onClick: () => (this.closePanel(), this.setSpeed(1)) }] : [],
      },
      render,
    );
  }

  /** The end of a scenario or daily challenge. */
  private showResult(c: Challenge): void {
    const { score, medal } = c.result!;
    const better = noteResult(c.id, { score, medal });
    const best = bestOf(c.id);
    const k = SCENARIOS.findIndex((s) => s.challenge.id === c.id);
    const next = k >= 0 && medal > 0 ? SCENARIOS[k + 1] : undefined;
    const again = c.date ? dailyChallenge(c.date) : SCENARIOS[k];
    this.showPanel({
      title: medal > 0 ? `${MEDAL_ICON[medal]} ${MEDAL_NAME[medal]}!` : '⏰ Time is up',
      lines: [
        `${c.title}: ${scoreText(c, score)}`,
        medal === 3 ? 'The best there is. Well done!' : `${MEDAL_NAME[(medal + 1) as Medal]} takes ${scoreText(c, c.medals[medal]!)}.`,
        better ? 'This is your best result.' : best ? `Your best is ${scoreText(c, best.score)}.` : '',
      ].filter(Boolean),
      actions: [
        ...(next ? [{ label: `🚩 Next: ${next.challenge.title}`, primary: true, onClick: () => this.toScenarios() }] : []),
        { label: '🔗 Copy result', primary: !next, onClick: () => void this.copyResult(c) },
        ...(again ? [{ label: 'Try again', onClick: () => this.startChallenge(again) }] : []),
        { label: 'Keep playing', onClick: () => this.playOn() },
        { label: '🚪 Main menu', onClick: () => this.toMainMenu() },
      ],
    });
  }

  private toScenarios(): void {
    this.autosaveNow();
    this.closePanel();
    this.onScenariosRequested?.();
  }

  /** A line of text to send to friends. */
  private async copyResult(c: Challenge): Promise<void> {
    const { score, medal } = c.result!;
    const url = new URL(window.location.href);
    url.search = '';
    const text = `Transport Empire · ${c.title}${c.date ? ` ${c.date}` : ''}: ${scoreText(c, score)}${medal ? ` ${MEDAL_ICON[medal]}` : ''}\n${url.href}`;
    try {
      await navigator.clipboard.writeText(text);
      this.toolbar.showHint('Result copied – paste it in a message', 'ok', true);
    } catch {
      this.toolbar.showHint('Could not copy the result', 'error', true);
    }
  }

  /** Shows victory, time up or bankruptcy once, and pauses the game. */
  private checkGameEvents(): void {
    const event = this.world.gameEvents.shift();
    if (!event) return;
    this.setSpeed(0);
    this.selectTool('view');
    const f = this.world.finance;
    if (event === 'won') this.audio.play('fanfare');
    else this.audio.play('bell', { rate: 0.5 });
    const { challenge } = this.world;
    if (challenge?.result && event !== 'bankrupt') {
      this.showResult(challenge);
      this.autosaveNow();
      return;
    }
    if (event === 'won') {
      this.showPanel({
        title: '🏁 You did it!',
        lines: [
          `Your company made ${formatMoney(f.totalProfit)} in total profit by ${formatDate(this.world.day)}.`,
          'You can keep playing as long as you like.',
        ],
        actions: [
          { label: 'Keep playing', primary: true, onClick: () => this.playOn() },
          { label: 'New game…', onClick: () => this.openSetup() },
        ],
      });
    } else if (event === 'timeUp') {
      this.showPanel({
        title: '⏰ Time is up',
        lines: [
          `It is ${DEADLINE_YEAR} and the goal of ${formatMoney(this.world.rules.goal)} was not reached (total profit ${formatMoney(f.totalProfit)}).`,
          'You can keep playing without a goal, or start again.',
        ],
        actions: [
          { label: 'Keep playing', primary: true, onClick: () => this.playOn() },
          { label: 'New game…', onClick: () => this.openSetup() },
        ],
      });
    } else {
      this.showPanel({
        title: '💀 Bankrupt',
        lines: [
          `For ${BANKRUPTCY_LOSE_MONTHS} months the company had no money and could not borrow more. The banks have taken over.`,
          'The game is over. You can still look around the map.',
        ],
        actions: [
          ...(challenge ? [{ label: 'Try again', primary: true, onClick: () => this.startChallenge(challenge.date ? dailyChallenge(challenge.date) : SCENARIOS.find((s) => s.challenge.id === challenge.id)!) }] : []),
          { label: 'New game…', primary: !challenge, onClick: () => this.openSetup() },
        ],
      });
    }
  }

  private playOn(): void {
    this.world.playOn();
    this.closePanel();
    this.setSpeed(1);
  }

  // -------------------------------------------------------------------------
  // Towns and subsidies

  private showTown(townId: number): void {
    const render = (): void => {
      const w = this.world;
      const town = w.map.towns[townId]!;
      const s = w.townStats[townId]!;
      const tick = (ok: boolean): string => (ok ? '✅' : '⬜');
      const rep = Math.round(s.reputation);
      const repWord = rep >= 80 ? 'excellent' : rep >= 60 ? 'good' : rep >= 40 ? 'fair' : rep >= MIN_REPUTATION_FOR_STATIONS ? 'poor' : 'very poor';
      this.showPanel(
        {
          title: town.name,
          lines: [
            `Population ${town.population.toLocaleString('en-US')} · growing ${(growthRate(s) * 100).toFixed(2)} % a month`,
            'Grows faster when last month it had:',
            `${tick(s.pickedLastMonth > 0)} passengers or mail carried · ${tick(s.foodLastMonth > 0)} food · ${tick(s.planksLastMonth > 0)} planks · ${tick(s.fuelLastMonth > 0)} fuel · ${tick(s.carsLastMonth > 0)} cars · ${tick(s.powerLastMonth > 0)} electricity`,
            `⚡ Electricity: ${s.powered ? 'on' : 'none'} · wants ${Math.round(powerDemand(w, townId))} t of coal a month${s.powerLastMonth > 0 ? ` · used ${Math.round(s.powerLastMonth)} t last month` : ''}`,
            ...(!s.powered && powerGrids(w).some((g) => g.waiting.includes(townId)) ? ['🔌 The power line needs a transformer station to supply more than one town'] : []),
            `Reputation ${rep} / 100 (${repWord})${rep < MIN_REPUTATION_FOR_STATIONS ? ' – no new stations allowed' : ''}`,
            'Good service raises it; felling trees nearby lowers it.',
            'Town streets are free to use',
          ],
          actions: this.contractActions('town', townId),
        },
        render,
      );
    };
    this.selectTool('view');
    render();
  }

  /** Buttons for the contracts and offers of a town or industry. */
  private contractActions(kind: 'town' | 'industry', id: number): Array<{ label: string; onClick: () => void }> {
    return this.world.contracts
      .filter((c) => c.to.kind === kind && c.to.id === id)
      .map((c) => ({ label: `📜 ${this.contractLine(c)}`, onClick: () => this.showContract(c.id) }));
  }

  private contractLine(c: Contract): string {
    const w = this.world;
    if (!isActive(c)) return `Offer: ${contractText(w, c)} · bonus ${formatMoney(c.bonus)}`;
    return `${cargoName(c.cargo)} to ${placeName(w, c.to)} · ${Math.floor(c.delivered)} of ${amount(c.cargo, c.amount)} · ${this.months(c.dueDay)} left`;
  }

  /** Which of the player's stops count for a contract. */
  private contractStops(c: Contract): string {
    const names = stopsFor(this.world, c).map((s) => s.name);
    if (names.length === 0) return `🔍 None of your stops for ${cargoName(c.cargo).toLowerCase()} reaches ${placeName(this.world, c.to)} yet.`;
    return `🔍 Counts at: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}`;
  }

  /** Time until a day: "5 months". */
  private months(day: number): string {
    const n = monthsLeft(this.world, day);
    return `${n} month${n === 1 ? '' : 's'}`;
  }

  private showContracts(): void {
    const render = (): void => {
      const w = this.world;
      const active = activeContracts(w);
      const offers = w.contracts.filter((c) => !isActive(c));
      const open = (c: Contract): { label: string; onClick: () => void } => ({ label: this.contractLine(c), onClick: () => this.showContract(c.id) });
      this.showPanel(
        {
          title: '📜 Contracts',
          lines: [
            'Deliver the amount in time for a bonus on top of the normal pay. Too late costs a fine.',
            `${active.length} of ${CONTRACTS.maxActive} contracts running · ${offers.length ? `${offers.length} on offer` : 'no offers right now, new ones come every few months'}`,
          ],
          actions: [...active.map((c) => ({ ...open(c), primary: true })), ...offers.map(open), { label: '🏆 Subsidies', onClick: () => this.showSubsidies() }, { label: '🏢 Company', onClick: () => this.showCompany() }],
        },
        render,
      );
    };
    this.selectTool('view');
    render();
  }

  private showContract(id: number): void {
    const render = (): void => {
      const w = this.world;
      const c = w.contracts.find((x) => x.id === id);
      if (!c) {
        this.showContracts();
        return;
      }
      const running = isActive(c);
      const full = !running && activeContracts(w).length >= CONTRACTS.maxActive;
      this.showPanel(
        {
          title: running ? '📜 Contract' : '📜 Contract offer',
          lines: [
            `Deliver ${contractText(w, c)}`,
            running
              ? `${Math.floor(c.delivered)} of ${amount(c.cargo, c.amount)} delivered · ${this.months(c.dueDay)} left`
              : `You get ${c.months} months from the day you accept. The offer ends in ${this.months(c.offerEndsDay)}.`,
            `✅ On time: bonus ${formatMoney(c.bonus)} on top of the normal pay`,
            `⚠ Too late: fine ${formatMoney(c.penalty)}`,
            c.cargo === 'passengers' || c.cargo === 'mail' ? 'It must come from another town.' : 'It may come from anywhere on the map.',
            this.contractStops(c),
            ...(running ? [] : ['Only what is delivered after you accept counts.']),
            ...(full ? [`You already have ${CONTRACTS.maxActive} contracts running.`] : []),
          ],
          actions: [
            ...(running
              ? []
              : [{
                  label: 'Accept',
                  primary: true,
                  disabled: full,
                  onClick: () => {
                    const res = w.acceptContract(c.id);
                    this.toolbar.showHint(res.ok ? `Contract accepted: ${c.months} months to go` : (res.reason ?? 'Not possible'), res.ok ? 'ok' : 'error', true);
                    render();
                  },
                }]),
            {
              label: '🔍 Show on map',
              onClick: () => {
                this.overlay.showTiles(w, [placeTile(w, c.to)], PREVIEW_OK);
                this.closeTo(placeTile(w, c.to));
              },
            },
            { label: 'All contracts', onClick: () => this.showContracts() },
          ],
        },
        render,
      );
    };
    this.selectTool('view');
    render();
  }

  /** The company's level, what the next one takes, and the headquarters. */
  /** All companies side by side: what they are worth, earn and run. */
  private showRanking(): void {
    const render = (): void => {
      const w = this.world;
      const list = ranking(w);
      const first = w.finance.years.length === 0;
      this.showPanel(
        {
          title: '🏁 Companies',
          lines: ['Value is money, vehicles and everything built, minus the loan.'],
          table: {
            head: ['', 'Value', first ? 'Profit so far' : 'Profit last year', 'Vehicles'],
            rows: list.map((c, k) => [
              `${c.closed ? '💀' : `${k + 1}.`} ${RIVAL_ICONS[c.company]} ${c.name}`,
              c.closed ? 'Bankrupt' : c.value < 0 ? `-${formatMoney(-c.value)}` : formatMoney(c.value),
              c.closed ? '' : signed(c.profit),
              c.closed ? '' : String(c.vehicles),
            ]),
            total: false,
          },
          actions: w.rivals.filter((r) => !r.closed).map((r) => ({ label: `${RIVAL_ICONS[r.id]} ${r.name}`, onClick: () => this.showRival(r.id) })),
        },
        render,
      );
    };
    this.selectTool('view');
    render();
  }

  /** One rival: its character and its lines. */
  private showRival(id: number): void {
    const render = (): void => {
      const w = this.world;
      const r = w.rivals[id - 1]!;
      const name = (stop: number): string => w.stops.get(stop)?.name ?? '?';
      this.showPanel(
        {
          title: `${RIVAL_ICONS[id]} ${r.name}`,
          lines: [r.closed ? 'Bankrupt. Its roads are free for anyone to use or remove.' : describeRival(r), ...(r.closed ? [] : [r.lines.length ? 'Tap a line to see it.' : 'It has not opened any lines yet.'])],
          actions: [
            ...r.lines.map((l) => ({
              label: `${cargoName(l.cargo)}: ${name(l.stops[0])} → ${name(l.stops[1])} · ${crew(w, l).length} vehicles`,
              onClick: () => this.showPlace(w.stops.get(l.stops[0])?.tile ?? 0),
            })),
            this.openRivals(),
          ],
        },
        render,
      );
    };
    render();
  }

  private showCompany(): void {
    const render = (): void => {
      const w = this.world;
      const { level, contractsDone, contractsFailed, headquarters } = w.company;
      const next = LEVELS[level];
      const words = { delivered: 'tons, bags and passengers delivered', towns: 'towns served', contracts: 'contracts done' };
      const number = (n: number): string => Math.floor(n).toLocaleString('en-US');
      this.showPanel(
        {
          title: `🏢 ${LEVELS[level - 1]!.name}`,
          lines: [
            `Level ${level} of ${LEVELS.length} · contracts done ${contractsDone}${contractsFailed > 0 ? `, missed ${contractsFailed}` : ''}`,
            ...(next
              ? [`To become a ${next.name.toLowerCase()}:`, ...requirements(w, level + 1).map((r) => `${r.have >= r.need ? '✅' : '⬜'} ${number(Math.min(r.have, r.need))} of ${number(r.need)} ${words[r.label]}`)]
              : ['🏁 You have reached the highest level.']),
            next ? 'A higher level brings bigger contracts and a grander headquarters.' : 'Your headquarters is as grand as it gets.',
          ],
          actions: [
            { label: headquarters < 0 ? '🏢 Build headquarters (free)' : 'Move headquarters', primary: headquarters < 0, onClick: () => this.selectTool('headquarters') },
            ...(headquarters < 0 ? [] : [{ label: '🔍 Show on map', onClick: () => this.closeTo(headquarters) }]),
            { label: '📜 Contracts', onClick: () => this.showContracts() },
          ],
        },
        render,
      );
    };
    this.selectTool('view');
    render();
  }

  private showSubsidies(): void {
    const render = (): void => {
      const w = this.world;
      const day = w.day;
      const offers = w.subsidies.filter((s) => !isAwarded(s));
      const won = w.subsidies.filter((s) => isAwarded(s) && !s.owner);
      const lost = w.subsidies.filter((s) => isAwarded(s) && s.owner);
      const months = (d: number): string => `${Math.max(0, Math.ceil((d - day) / 30))} months`;
      const route = (s: Subsidy): string =>
        `${cargoName(s.cargo)}: ${placeName(w, s.from)} → ${placeName(w, s.to)}`;
      const lines = [
        'Be the first to deliver on a route to win ×' + w.rules.subsidyMultiplier + ' pay on it for 2 years.',
        offers.length ? '— On offer —' : 'No offers right now. New ones come every few months.',
        ...offers.map((s) => `${route(s)} · offer ends in ${months(s.offerEndsDay)}`),
        ...(won.length ? ['— Won —', ...won.map((s) => `🏆 ${route(s)} · ×${s.multiplier} for ${months(s.awardedUntilDay)}`)] : []),
        ...(lost.length ? ['— Won by others —', ...lost.map((s) => `${RIVAL_ICONS[s.owner!]} ${route(s)}`)] : []),
      ];
      this.showPanel(
        {
          title: '🏆 Subsidies',
          lines,
          actions: w.subsidies.slice(0, 6).map((s) => ({
            label: `Show: ${route(s)}`,
            onClick: () => this.showSubsidyRoute(s),
          })),
        },
        render,
      );
    };
    this.selectTool('view');
    render();
  }

  /** Marks both ends of a subsidy route and centres the map between them. */
  private showSubsidyRoute(s: Subsidy): void {
    const w = this.world;
    const a = placeTile(w, s.from);
    const b = placeTile(w, s.to);
    const { width } = w.map;
    const mid = Math.round(((a % width) + (b % width)) / 2) + Math.round((Math.floor(a / width) + Math.floor(b / width)) / 2) * width;
    this.overlay.showTiles(w, [a, b], PREVIEW_OK);
    this.jumpTo(mid);
    this.toolbar.showHint(`${placeName(w, s.from)} → ${placeName(w, s.to)}`, 'info', true);
  }

  // -------------------------------------------------------------------------
  // Finances

  private showFinances(): void {
    let allYears = false;
    const render = (): void => {
      const f = this.world.finance;
      const row = (key: (typeof LEDGER_KEYS)[number], l: Ledger): string =>
        EARNINGS.includes(key) ? signed(l[key]) : l[key] === 0 ? '$0' : signed(-l[key]);
      const rows = [
        ...LEDGER_KEYS.map((k) => [LEDGER_LABELS[k], row(k, f.thisMonth), row(k, f.lastMonth), row(k, f.thisYear)]),
        ['Total', signed(ledgerTotal(f.thisMonth)), signed(ledgerTotal(f.lastMonth)), signed(ledgerTotal(f.thisYear))],
      ];
      this.showPanel(
        {
          title: '💰 Finances',
          lines: [`Money ${formatMoney(f.money)} · loan ${formatMoney(f.loan)} of ${formatMoney(f.maxLoan)}`],
          // Building the first lines would dwarf everything after them, so old years are left out at first.
          chart: yearChart(allYears ? f.results(this.world.year) : f.results(this.world.year).slice(-10)),
          table: { head: ['', 'This month', 'Last month', 'This year'], rows },
          actions: [
            ...(f.years.length >= 10 ? [{ label: allYears ? 'Last 10 years' : 'All years', onClick: () => ((allYears = !allYears), render()) }] : []),
            {
              label: `Borrow ${formatMoney(f.loanStep)}`,
              disabled: f.loan + f.loanStep > f.maxLoan,
              onClick: () => {
                this.world.borrow();
                render();
              },
            },
            {
              label: `Repay ${formatMoney(f.loanStep)}`,
              disabled: f.loan < f.loanStep || f.money < f.loanStep,
              onClick: () => {
                this.world.repay();
                render();
              },
            },
          ],
        },
        render,
      );
    };
    this.selectTool('view');
    render();
  }
}
