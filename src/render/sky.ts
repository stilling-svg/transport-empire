/**
 * Clouds, rain, snow and lightning. Only for show: it never takes taps, clouds
 * are faint, and they are gone while the player builds or looks closely.
 */
import { Container, Sprite, Texture } from 'pixi.js';
import { weatherAt, type Weather } from '../sim/weather.ts';
import type { World } from '../sim/world.ts';
import { TILE_H, TILE_W } from './iso.ts';
import type { ViewRect } from './mapRenderer.ts';

const KEY = 'transport-empire-weather';
const CLOUD_ALPHA = 0.4;
const SHADOW_ALPHA = 0.16;
/** Clouds fade between these zooms, so nothing hides the map up close. */
const CLOUDS_FROM = 1.6;
const CLOUDS_GONE = 2.6;
/** Pixels a second on the screen. */
const CLOUD_SPEED = 13;
const MAX_DROPS = 170;

function readSetting(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

interface Cloud {
  body: Sprite;
  shadow: Sprite;
  x: number;
  y: number;
  size: number;
  age: number;
}

/** A soft-edged heap of round blobs in big pixels. */
function cloudPicture(k: number): Texture {
  const [w, h] = [96, 52];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const wobble = (n: number): number => Math.abs(Math.sin((k + 1) * 78.2 + n * 37.7));
  // Round tops of different heights on a flat bottom.
  const blobs = Array.from({ length: 6 }, (_, n) => {
    const t = n / 5;
    const r = 7 + 11 * Math.sin((0.1 + t * 0.8) * Math.PI) * (0.65 + 0.35 * wobble(n));
    return { x: 16 + t * (w - 32), y: 40 - r * 0.75, r };
  });
  for (const [grow, alpha] of [[4, 0.35], [2, 0.7], [0, 1]] as const) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const inside = blobs.some((b) => (x - b.x) ** 2 + ((y - b.y) * (y > b.y ? 1.35 : 1)) ** 2 < (b.r + grow) ** 2);
        if (!inside) continue;
        g.clearRect(x, y, 1, 1);
        g.fillStyle = `rgba(255,255,255,${alpha})`;
        g.fillRect(x, y, 1, 1);
      }
    }
  }
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'nearest';
  return texture;
}

const wrap = (a: number, b: number): number => ((a % b) + b) % b;

/** 1 well inside the diamond of a map with side `n`, 0 at its edge and outside. */
function overMap(n: number, x: number, y: number): number {
  const inside = 1 - Math.abs(x) / (n * (TILE_W / 2)) - Math.abs(y / (n * (TILE_H / 2)) - 1);
  return Math.max(0, Math.min(1, inside * 5));
}

export class Sky {
  /** Clouds and their shadows, on the map below the names. */
  readonly clouds = new Container();
  /** Rain, snow and dim light, fixed to the screen. */
  readonly screen = new Container();
  private readonly shadows = new Container();
  private readonly bodies = new Container();
  private readonly dim = new Sprite(Texture.WHITE);
  private readonly flash = new Sprite(Texture.WHITE);
  private readonly drops: Sprite[] = [];
  private pictures: Texture[] = [];
  private list: Cloud[] = [];
  private sinceCloud = 0;
  private time = 0;
  private lightning = 0;
  private nextLightning = 6;
  private fade = 1;
  private on = readSetting();
  private seen: World | null = null;
  onLightning: (() => void) | null = null;

  constructor() {
    this.clouds.eventMode = 'none';
    this.screen.eventMode = 'none';
    this.clouds.addChild(this.shadows, this.bodies);
    this.dim.tint = 0x1b2a44;
    this.screen.addChild(this.dim, this.flash);
    for (let k = 0; k < MAX_DROPS; k++) {
      const s = new Sprite(Texture.WHITE);
      s.visible = false;
      this.drops.push(s);
      this.screen.addChild(s);
    }
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(on: boolean) {
    this.on = on;
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off');
    } catch {
      // Private browsing: the choice lasts until the page is closed.
    }
    this.clear();
  }

  /** Forgets the clouds, for a new map or after it has been turned. */
  clear(): void {
    for (const c of this.list.splice(0)) this.remove(c);
    this.sinceCloud = 0;
  }

  private remove(c: Cloud): void {
    c.body.destroy();
    c.shadow.destroy();
  }

  /**
   * Moves everything `dt` seconds on. `hideClouds` is set while the player
   * builds. Returns true if there is something to draw.
   */
  update(world: World, view: ViewRect, zoom: number, screen: { width: number; height: number; x: number; y: number }, dt: number, hideClouds: boolean): boolean {
    if (world !== this.seen) {
      this.seen = world;
      this.clear();
    }
    this.clouds.visible = this.on;
    this.screen.visible = this.on;
    if (!this.on) return false;
    this.time += dt;
    const weather = weatherAt(world.map, world.day);
    const cloudy = this.moveClouds(world.map.width, view, zoom, dt, hideClouds, weather.kind !== 'clear');
    const falling = this.fall(weather, screen, dt);
    return cloudy || falling;
  }

  private moveClouds(n: number, view: ViewRect, zoom: number, dt: number, hide: boolean, many: boolean): boolean {
    // Going away works while the game is paused too, and is quick.
    const goal = hide ? 0 : Math.max(0, Math.min(1, (CLOUDS_GONE - zoom) / (CLOUDS_GONE - CLOUDS_FROM)));
    const before = this.fade;
    this.fade = goal < this.fade ? Math.max(goal, this.fade - 0.08) : Math.min(goal, this.fade + 0.02);
    this.sinceCloud += dt;
    const wait = this.list.length === 0 ? (many ? 5 : 15) : many ? 14 : 38;
    if (dt > 0 && goal > 0 && this.list.length < (many ? 3 : 2) && this.sinceCloud > wait) {
      if (this.pictures.length === 0) this.pictures = [0, 1, 2].map(cloudPicture);
      const picture = this.pictures[Math.floor(Math.random() * this.pictures.length)]!;
      // Of a fixed size on the map up close, but not lost when far out.
      const size = Math.max(1.2, Math.min(8, 1.5 / zoom)) * (0.8 + Math.random() * 0.5);
      // Its middle: somewhere the player can see, upwind, and over the map.
      const x = view.x + Math.random() * 0.6 * view.width;
      const y = view.y + (0.05 + Math.random() * 0.8) * view.height;
      if (overMap(n, x, y) > 0.3) {
        this.sinceCloud = 0;
        const c: Cloud = { body: new Sprite(picture), shadow: new Sprite(picture), x, y, size, age: 0 };
        c.shadow.tint = 0x141e32;
        for (const s of [c.body, c.shadow]) {
          s.anchor.set(0.5);
          s.scale.set(size);
        }
        this.bodies.addChild(c.body);
        this.shadows.addChild(c.shadow);
        this.list.push(c);
      }
    }
    for (const c of this.list) {
      c.age += dt;
      c.x += (CLOUD_SPEED / zoom) * dt;
      c.y += (CLOUD_SPEED / zoom) * 0.15 * dt;
      // Fades in slowly, and out again towards the edge of the map.
      const alpha = this.fade * Math.min(1, c.age / 4) * overMap(n, c.x, c.y);
      c.body.position.set(c.x, c.y);
      c.shadow.position.set(c.x - 18 * c.size, c.y + 34 * c.size);
      c.body.alpha = CLOUD_ALPHA * alpha;
      c.shadow.alpha = SHADOW_ALPHA * alpha;
    }
    this.list = this.list.filter((c) => {
      // Gone at the edge of the map, or when it and its shadow are out of view.
      const [w, h] = [80 * c.size, 60 * c.size];
      const inView = c.x + w > view.x && c.x - w < view.x + view.width && c.y + h > view.y && c.y - h < view.y + view.height;
      const keep = inView && overMap(n, c.x, c.y) > 0;
      if (!keep) this.remove(c);
      return keep;
    });
    return this.list.length > 0 && (this.fade > 0 || before > 0);
  }

  private fall(weather: Weather, screen: { width: number; height: number; x: number; y: number }, dt: number): boolean {
    const { kind, strength } = weather;
    const wet = kind === 'rain' || kind === 'storm' || kind === 'snow';
    const { width, height } = screen;
    this.dim.visible = wet;
    this.dim.setSize(width, height);
    this.dim.alpha = (kind === 'storm' ? 0.16 : kind === 'rain' ? 0.09 : 0.03) * strength;

    this.lightning = Math.max(0, this.lightning - dt * 1.6);
    if (kind === 'storm' && strength === 1) {
      this.nextLightning -= dt;
      if (this.nextLightning <= 0) {
        // One soft flash with a long pause: never flickering.
        this.nextLightning = 9 + Math.random() * 12;
        this.lightning = 1;
        this.onLightning?.();
      }
    }
    this.flash.visible = this.lightning > 0;
    this.flash.setSize(width, height);
    this.flash.alpha = 0.16 * this.lightning;

    const wanted = wet ? Math.round(Math.min(MAX_DROPS, ((width * height) / (kind === 'snow' ? 3600 : 3200)) * strength * (kind === 'storm' ? 1.5 : 1))) : 0;
    this.drops.forEach((s, k) => {
      s.visible = k < wanted;
      if (!s.visible) return;
      const [a, b, c] = [wrap(k * 0.6180339887, 1), wrap(k * 0.7548776662, 1), wrap(k * 0.5698402909, 1)];
      if (kind === 'snow') {
        const size = 2 + Math.floor(c * 2.4);
        s.setSize(size, size);
        s.rotation = 0;
        s.alpha = 0.9;
        const sway = Math.sin(this.time * (0.8 + c) + k) * 9;
        s.position.set(wrap(a * width + sway - this.time * 12 + screen.x, width), wrap(b * height + this.time * (38 + c * 34) + screen.y, height));
      } else {
        s.setSize(2, 11 + c * 7);
        s.rotation = 0.24;
        s.alpha = 0.36 + c * 0.18;
        const v = 520 + c * 200;
        s.position.set(wrap(a * width - this.time * v * 0.24 + screen.x, width + 20), wrap(b * height + this.time * v + screen.y, height + 20) - 20);
      }
    });
    return wanted > 0 || this.lightning > 0;
  }
}
