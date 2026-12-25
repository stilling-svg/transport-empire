/**
 * The industry layer: the map darkens a little and every industry gets a mark
 * that keeps its size, so it can be found from far away. A green dot shows
 * that it is on a route in use.
 */
import { Assets, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { ICON, ICON_NAMES } from '../art/icons.ts';
import sheet from '../assets/icons.png';
import type { IndustryType } from '../mapgen/types.ts';
import { workingIndustries } from '../sim/economy.ts';
import type { World } from '../sim/world.ts';
import { EMOJI } from '../ui/icons.ts';
import { MARKS, MARK_TYPES, markAt, markScale, markSpot, spread, type Area } from '../ui/industryMarks.ts';

interface Pin {
  root: Container;
  dot: Graphics;
  x: number;
  y: number;
}

/** Half the width of a plate at scale 1. */
const HALF = 11;

export class IndustryLayer {
  /** Lies over the map and does not move with it. */
  readonly screen = new Container();
  private readonly shade = new Sprite(Texture.WHITE);
  private readonly marks = new Container();
  private readonly pins = new Map<number, Pin>();
  private readonly pictures = new Map<IndustryType, Texture>();
  private loading = false;
  private on = false;
  private world: World | null = null;
  private working = new Set<number>();
  private age = 0;
  /** Only this kind is shown, or all when null. */
  only: IndustryType | null = null;

  constructor() {
    this.shade.tint = 0x10181f;
    this.screen.visible = false;
    this.screen.addChild(this.shade, this.marks);
  }

  get visible(): boolean {
    return this.on;
  }

  /** `ready` is called when the pictures have been loaded, the first time. */
  show(ready: () => void): void {
    this.on = true;
    this.screen.visible = true;
    this.age = 0;
    if (this.loading) return;
    this.loading = true;
    void Assets.load<Texture>({ src: sheet, data: { scaleMode: 'nearest' } }).then((all) => {
      for (const type of MARK_TYPES) {
        const k = ICON_NAMES.indexOf(EMOJI[MARKS[type].icon]!);
        this.pictures.set(type, new Texture({ source: all.source, frame: new Rectangle(k * ICON, 0, ICON, ICON) }));
      }
      ready();
    });
  }

  hide(): void {
    this.on = false;
    this.screen.visible = false;
    this.only = null;
  }

  /** Puts the marks where their industries are now. `dim` darkens the map below. */
  update(world: World, size: { width: number; height: number }, area: Area, zoom: number, dim: boolean, place: (id: number) => { x: number; y: number }): void {
    if (!this.on || this.pictures.size === 0) return;
    if (world !== this.world) {
      this.world = world;
      this.clear();
      this.age = 0;
    }
    if (this.age++ % 60 === 0) this.working = workingIndustries(world);
    this.shade.width = size.width;
    this.shade.height = size.height;
    this.shade.alpha = dim ? 0.42 : 0;
    const scale = markScale(zoom);
    const seen: Pin[] = [];
    for (const ind of world.map.industries) {
      const shown = world.industryStats[ind.id]?.closed === false && (this.only === null || this.only === ind.type);
      const at = shown ? place(ind.id) : null;
      // Looking for one kind: those outside the screen wait at its edge.
      const spot = at && markSpot(at.x, at.y, area, this.only !== null);
      let pin = this.pins.get(ind.id);
      if (!spot) {
        if (pin) pin.root.visible = false;
        continue;
      }
      if (!pin) this.pins.set(ind.id, (pin = this.makePin(ind.type)));
      pin.root.visible = true;
      pin.root.scale.set(spot.edge ? 1 : scale);
      pin.root.alpha = spot.edge ? 0.8 : 1;
      pin.dot.visible = this.working.has(ind.id);
      [pin.x, pin.y] = [spot.x, spot.y];
      seen.push(pin);
    }
    spread(seen, HALF * 2 * scale + 3, area);
    for (const p of seen) p.root.position.set(Math.round(p.x), Math.round(p.y));
  }

  /** The industry whose mark was tapped, or -1. */
  hit(x: number, y: number, zoom: number): number {
    if (!this.on) return -1;
    const seen = [...this.pins].filter(([, p]) => p.root.visible);
    return markAt(seen, x, y, HALF * markScale(zoom) + 8);
  }

  private makePin(type: IndustryType): Pin {
    const { colour, round } = MARKS[type];
    const root = new Container();
    const plate = new Graphics();
    const outline = (half: number, c: number): void => {
      if (round) plate.circle(0, 0, half).fill(c);
      else plate.rect(-half, -half, half * 2, half * 2).fill(c);
    };
    // A round plate needs a little more room for a square icon.
    const half = round ? HALF + 2 : HALF;
    outline(half + 1, 0x1d1a24);
    outline(half, colour);
    outline(half - 2, 0xfbf3dc);
    const icon = new Sprite(this.pictures.get(type)!);
    icon.anchor.set(0.5);
    const dot = new Graphics().circle(HALF - 1, -HALF + 1, 4.5).fill(0x1d1a24).circle(HALF - 1, -HALF + 1, 3.5).fill(0x6fd04a);
    root.addChild(plate, icon, dot);
    this.marks.addChild(root);
    return { root, dot, x: 0, y: 0 };
  }

  private clear(): void {
    for (const p of this.pins.values()) p.root.destroy({ children: true });
    this.pins.clear();
  }
}
