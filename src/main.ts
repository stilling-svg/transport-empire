/**
 * Entry point: sets up PixiJS, the game, the main menu and the new game screen.
 * A link with a seed starts that map straight away, unless a saved game would
 * be overwritten; otherwise the main menu is shown on top of a sample map.
 */
import { Application } from 'pixi.js';
import { AudioPlayer } from './audio/player.ts';
import { Game } from './game.ts';
import { randomSeedString } from './mapgen/rng.ts';
import { completeSettings } from './mapgen/types.ts';
import { SeasonPainter } from './render/seasons.ts';
import { loadAtlas, useAtlas } from './render/atlas.ts';
import { BACKGROUND } from './render/palette.ts';
import { setUpIcons } from './ui/icons.ts';
import { readSettings } from './ui/settingsUrl.ts';
import { MainMenu } from './ui/mainMenu.ts';
import { SetupScreen } from './ui/setup.ts';
import { listSaves, type SlotId } from './ui/storage.ts';

/**
 * Only the map zooms. Browsers on iPhone ignore `user-scalable=no`, and a page
 * zoomed by accident hides the tool bars with no easy way back.
 */
function keepPageSize(): void {
  const stop = (e: Event): void => e.preventDefault();
  for (const type of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(type, stop, { passive: false });
  document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
}

async function start(): Promise<void> {
  keepPageSize();
  setUpIcons();
  // Names on the map use the game's own lettering, so it must be there first.
  await document.fonts.load('20px Empire').catch(() => []);
  const host = document.getElementById('game')!;
  const app = new Application();
  await app.init({
    background: BACKGROUND,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
    autoStart: false,
    resizeTo: host,
  });
  host.appendChild(app.canvas);

  const atlas = await loadAtlas();
  // Older browsers without WebGL 2 keep the summer colours.
  const webgl2 = 'gl' in app.renderer && app.renderer.gl instanceof WebGL2RenderingContext;
  const seasons = webgl2 ? new SeasonPainter(app.renderer, atlas) : null;
  if (seasons) useAtlas(seasons.texture);
  const audio = new AudioPlayer();
  const game = new Game(
    app,
    audio,
    seasons,
    document.getElementById('hud')!,
    document.getElementById('toolbar')!,
    document.getElementById('panel')!,
    document.getElementById('follow')!,
    document.getElementById('layer')!,
  );
  const setup = new SetupScreen(document.getElementById('setup')!, (seed, settings) => {
    menu.close();
    game.newWorld(seed, settings);
  });
  const menuRoot = document.getElementById('menu')!;
  const menu = new MainMenu(menuRoot, {
    onContinue: () => void loadFrom('autosave'),
    onNewGame: () => {
      menu.close();
      setup.open(game.currentSettings, true, () => void menu.open());
    },
    onLoad: (slot) => void loadFrom(slot),
    onChallenge: (plan) => {
      menu.close();
      game.startChallenge(plan);
    },
    onTutorial: () => {
      menu.close();
      game.startTutorial(document.getElementById('coach')!);
    },
    isOn: (channel) => audio.isOn(channel),
    onToggle: (channel) => audio.toggle(channel),
  });

  async function loadFrom(slot: SlotId): Promise<void> {
    if (await game.loadSlot(slot)) menu.close();
  }

  game.onNewGameRequested = () => setup.open(game.currentSettings, true);
  game.onMainMenuRequested = () => void menu.open();
  game.onScenariosRequested = () => menu.openScenarios();
  game.onTutorialExit = () => void menu.open();
  game.onLoadRequested = () => void menu.openLoad(() => menu.close());

  // Autosave when Safari is hidden or closed (the phone is locked, the app switched).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') game.autosaveNow();
  });
  window.addEventListener('pagehide', () => game.autosaveNow());

  const params = new URLSearchParams(window.location.search);
  const rot = Number(params.get('rot'));
  if (rot === 1 || rot === 2 || rot === 3) game.rotation = rot;
  const linked = readSettings(params);
  if (linked && (await listSaves()).get('autosave')) {
    // Never start a linked map on top of a game in progress: show it behind
    // the menu and let the player choose.
    game.newWorld(linked.seed, linked.settings, false);
    menu.onPlayLink = () => {
      menu.onPlayLink = null;
      menu.close();
      game.newWorld(linked.seed, linked.settings);
    };
    await menu.open();
  } else if (linked) {
    game.newWorld(linked.seed, linked.settings);
  } else {
    // A sample map behind the main menu (not autosaved).
    game.newWorld(randomSeedString(), completeSettings(), false);
    await menu.open();
  }
}

void start();
