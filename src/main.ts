/**
 * Entry point: sets up PixiJS, the game and the new game screen.
 * A link with a seed starts that map straight away; otherwise the new game
 * screen is shown on top of a sample map.
 */
import { Application } from 'pixi.js';
import { Game } from './game.ts';
import { randomSeedString } from './mapgen/rng.ts';
import { completeSettings } from './mapgen/types.ts';
import { BACKGROUND } from './render/palette.ts';
import { readSettings } from './ui/settingsUrl.ts';
import { SetupScreen } from './ui/setup.ts';

async function start(): Promise<void> {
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

  const game = new Game(
    app,
    document.getElementById('hud')!,
    document.getElementById('toolbar')!,
    document.getElementById('panel')!,
  );
  const setup = new SetupScreen(document.getElementById('setup')!, (seed, settings) =>
    game.newWorld(seed, settings),
  );
  game.onNewGameRequested = () => setup.open(game.currentSettings, true);

  const params = new URLSearchParams(window.location.search);
  const rot = Number(params.get('rot'));
  if (rot === 1 || rot === 2 || rot === 3) game.rotation = rot;
  const linked = readSettings(params);
  if (linked) {
    game.newWorld(linked.seed, linked.settings);
  } else {
    // A sample map behind the new game screen.
    game.newWorld(randomSeedString(), completeSettings());
    setup.open(completeSettings(), false);
  }
}

void start();
