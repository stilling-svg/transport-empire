/**
 * Draws the land isometrically from the picture atlas.
 *
 * The map is split into chunks of CHUNK x CHUNK tiles. Each chunk is one mesh
 * that is built once and rebuilt only when a tile in it changes (roads, stops,
 * depots, houses). Chunks outside the screen are hidden.
 */
import { Container, Graphics, Text, type Mesh, type MeshGeometry } from 'pixi.js';
import { CHIMNEYS } from '../art/kinds.ts';
import industries from '../data/industries.json' with { type: 'json' };
import { Occupant, type IndustryType } from '../mapgen/types.ts';
import { liftAt } from '../sim/drawbridges.ts';
import type { World } from '../sim/world.ts';
import { frame, type Frame } from './atlas.ts';
import { refreshHarbours } from './coast.ts';
import { refreshPits } from './pits.ts';
import { signalsOf, type Signal } from './signals.ts';
import { refreshTurns } from './trackCrossings.ts';
import { catenaryLines } from './catenary.ts';
import { wireLines } from './powerLines.ts';
import { groundHeight, rampAt } from './slopes.ts';
import { CHUNK, HEIGHT_STEP, TILE_H, TILE_W, tileCenter, tileTop } from './iso.ts';
import { QuadList, meshFrom, repaint } from './quads.ts';
import { deckView, groundPieces, tileAt, tileObject, type DeckView, type TileObject } from './tilePictures.ts';
import { MapView, type Rotation } from './view.ts';

interface Chunk {
  gfx: Mesh;
  cx: number;
  cy: number;
  /** World-space bounds, used for culling. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Rectangles showing water, and which water picture they started with. */
  water: Array<{ quad: number; at: string }>;
  waterFrame: number;
  chimneys: Chimney[];
}

/** Where smoke comes out, in world pixels. */
export interface Chimney {
  /** The industry it belongs to, or -1 for a house. */
  industry: number;
  x: number;
  y: number;
  size: number;
}

export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How far names float above the ground, in world pixels. */
const TOWN_LABEL = 44;
const INDUSTRY_LABEL: Record<IndustryType, number> = { coal_mine: 34, power_station: 46, farm: 24, food_factory: 34, forest: 22, sawmill: 24, oil_field: 34, refinery: 45, iron_mine: 34, steel_mill: 42, car_factory: 30, oil_rig: 58 };

export interface Clip {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The game's own pixel lettering. */
const LABEL_FONT = 'Empire, system-ui, sans-serif';
const STILL_WATER = 'land.water.';
const STILL_FOAM = 'foam.0.';
const moves = (name: string): boolean => name.startsWith(STILL_WATER) || name.startsWith(STILL_FOAM);
/** The picture of moving water or foam at moment `k`, from its name at moment 0. */
const waterPicture = (name: string, k: number): string =>
  k === 0 ? name : name.startsWith(STILL_FOAM) ? `foam.${k}.${name.slice(STILL_FOAM.length)}` : `water.${k}.${name.slice(STILL_WATER.length)}`;

/** The chimneys of a building drawn at (px, py). About a third of the cottages have a fire going. */
function chimneysOf(o: TileObject, px: number, py: number, u: number, v: number, industry: number): Chimney[] {
  const parts = o.name.split('.');
  let kind = parts[0]!;
  if (kind === 'cottage') {
    if ((u * 7 + v * 13) % 3 !== 0) return [];
    kind = Number(parts[1]) % 2 === 0 ? 'cottage_u' : 'cottage_v';
  }
  const c = CHIMNEYS[kind];
  if (!c) return [];
  const turn = Number(parts.at(-1));
  return c.at.map(([a, b, z]) => {
    // The same quarter turns as the picture.
    let [p, q] = [a - c.centre, b - c.centre];
    for (let k = 0; k < turn; k++) [p, q] = [-q, p];
    return { industry, x: px + (p - q) / 2, y: py + (p + q + 2 * c.centre) / 4 - z / 2, size: c.size };
  });
}

function destroyMesh(m: Mesh): void {
  m.geometry.destroy();
  m.destroy();
}

export class MapRenderer {
  readonly root = new Container();
  /** Layer for things drawn on top of the terrain (previews, vehicles). */
  readonly overlayLayer = new Container();
  private readonly terrainLayer = new Container();
  private readonly labelLayer = new Container();
  /** The wires of the power lines, above what drives below them. */
  private readonly wires = new Graphics();
  private chunks: Chunk[] = [];
  private chunksX = 0;
  private townLabels: Text[] = [];
  private industryLabels: Text[] = [];
  private world: World | null = null;
  private mapView = new MapView(1, 1);
  /** What stands on each view tile, for hiding vehicles behind it. */
  private objects: Array<TileObject | null> = [];
  /** The railway bridges above view tiles. */
  private readonly decks = new Map<number, DeckView>();

  private crossingTiles: number[] | null = null;
  private signalList: Signal[] | null = null;
  /** The moment of the moving water being shown (0–7). */
  waterFrame = 0;

  /** World-space bounding box of the whole map. */
  bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  constructor() {
    this.terrainLayer.sortableChildren = true;
    this.root.addChild(this.terrainLayer, this.overlayLayer, this.wires, this.labelLayer);
  }

  /** The current rotation and coordinate conversions. */
  get view(): MapView {
    return this.mapView;
  }

  /** Puts something above the map but below the names. */
  addBelowLabels(layer: Container): void {
    this.root.addChildAt(layer, this.root.getChildIndex(this.labelLayer));
  }

  /** Smoking chimneys on the visible part of the map. */
  *chimneys(): Generator<Chimney> {
    for (const c of this.chunks) if (c.gfx.visible) yield* c.chimneys;
  }

  /** All level crossings. */
  crossings(): readonly number[] {
    const world = this.world;
    if (!world) return [];
    if (!this.crossingTiles) {
      this.crossingTiles = [];
      for (let i = 0; i < world.size; i++) if (world.rails[i] !== 0 && world.roads[i] !== 0) this.crossingTiles.push(i);
    }
    return this.crossingTiles;
  }

  /** The signals at all passing tracks. */
  signals(): readonly Signal[] {
    return this.world ? (this.signalList ??= signalsOf(this.world)) : [];
  }

  setWorld(world: World, rotation: Rotation = 0): void {
    this.clear();
    this.crossingTiles = null;
    this.signalList = null;
    refreshTurns(world);
    this.world = world;
    const { map } = world;
    this.mapView = new MapView(map.width, map.height, rotation);
    this.chunksX = Math.ceil(this.mapView.viewWidth / CHUNK);
    const chunksY = Math.ceil(this.mapView.viewHeight / CHUNK);
    this.objects = new Array<TileObject | null>(map.width * map.height).fill(null);
    for (let cy = 0; cy < chunksY; cy++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        const chunk = this.buildChunk(world, cx, cy);
        this.terrainLayer.addChild(chunk.gfx);
        this.chunks.push(chunk);
      }
    }
    this.bounds = {
      minX: Math.min(...this.chunks.map((c) => c.minX)),
      minY: Math.min(...this.chunks.map((c) => c.minY)),
      maxX: Math.max(...this.chunks.map((c) => c.maxX)),
      maxY: Math.max(...this.chunks.map((c) => c.maxY)),
    };
    this.buildLabels(world);
    this.hangWires(world);
    world.dirty.clear();
  }

  /** Rebuilds the chunks containing changed tiles. Returns true if anything was redrawn. */
  refreshDirty(): boolean {
    const world = this.world;
    if (!world) return false;
    for (const i of refreshTurns(world)) world.dirty.add(i);
    if (world.dirty.size === 0) return false;
    const { width } = world.map;
    this.crossingTiles = null;
    this.signalList = null;
    // Towns grow and the player builds: harbour fronts may change with it.
    for (const i of refreshHarbours(world)) world.dirty.add(i);
    for (const i of refreshPits(world)) world.dirty.add(i);
    this.hangWires(world);
    const keys = new Set<number>();
    for (const i of world.dirty) {
      const x = i % width;
      const y = (i - x) / width;
      const { u, v } = this.mapView.toView(x, y);
      // The neighbours too: whether a bend is part of a diagonal depends on the tiles next to it, and so does the shore.
      // A mast turns with the wires two tiles away, and cleared ground takes after the land up to three tiles away.
      const wide = 3;
      for (const [eu, ev] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
        const [a, b] = [u + eu * wide, v + ev * wide];
        if (a < 0 || b < 0 || a >= this.mapView.viewWidth || b >= this.mapView.viewHeight) continue;
        keys.add(Math.floor(b / CHUNK) * this.chunksX + Math.floor(a / CHUNK));
      }
    }
    world.dirty.clear();
    for (const k of keys) {
      const old = this.chunks[k];
      if (!old) continue;
      const fresh = this.buildChunk(world, old.cx, old.cy);
      fresh.gfx.visible = old.gfx.visible;
      this.terrainLayer.addChild(fresh.gfx);
      destroyMesh(old.gfx);
      this.chunks[k] = fresh;
    }
    return true;
  }

  private hangWires(world: World): void {
    this.wires.clear();
    for (const line of wireLines(world, this.mapView)) {
      this.wires.moveTo(line[0]!, line[1]!);
      for (let k = 2; k < line.length; k += 2) this.wires.lineTo(line[k]!, line[k + 1]!);
    }
    this.wires.stroke({ width: 0.5, color: 0x1c2028, alpha: 0.85 });
    if (!world.wires.includes(1)) return;
    for (const line of catenaryLines(world, this.mapView)) {
      this.wires.moveTo(line[0]!, line[1]!);
      for (let k = 2; k < line.length; k += 2) this.wires.lineTo(line[k]!, line[k + 1]!);
    }
    this.wires.stroke({ width: 0.45, color: 0x1c2028, alpha: 0.7 });
  }

  /** Hides chunks outside the view and keeps labels a constant on-screen size. */
  update(view: ViewRect, zoom: number): void {
    const pad = TILE_W * 2;
    for (const c of this.chunks) {
      c.gfx.visible =
        c.maxX >= view.x - pad &&
        c.minX <= view.x + view.width + pad &&
        c.maxY >= view.y - pad &&
        c.minY <= view.y + view.height + pad;
      // From far away the waves cannot be seen, so they rest.
      if (zoom >= 0.5 && c.gfx.visible && c.waterFrame !== this.waterFrame && c.water.length > 0) this.moveWater(c);
    }
    const s = 1 / zoom;
    for (const t of this.townLabels) t.scale.set(s);
    const showIndustries = zoom >= 0.9;
    for (const t of this.industryLabels) {
      t.visible = showIndustries;
      t.scale.set(s);
    }
  }

  /** Swaps the water pictures in a chunk; nothing else in it changes. */
  private moveWater(c: Chunk): void {
    c.waterFrame = this.waterFrame;
    const g = c.gfx.geometry as MeshGeometry;
    for (const w of c.water) repaint(g.uvs, w.quad, frame(waterPicture(w.at, c.waterFrame))!);
    g.getBuffer('aUV').update();
  }

  /** Rebuilds town and industry names (after an industry opens or closes). */
  rebuildLabels(): void {
    if (!this.world) return;
    for (const t of [...this.townLabels, ...this.industryLabels]) t.destroy();
    this.townLabels = [];
    this.industryLabels = [];
    this.buildLabels(this.world);
  }

  private clear(): void {
    for (const c of this.chunks) destroyMesh(c.gfx);
    this.chunks = [];
    this.decks.clear();
    for (const t of [...this.townLabels, ...this.industryLabels]) t.destroy();
    this.townLabels = [];
    this.industryLabels = [];
  }

  private buildChunk(world: World, cx: number, cy: number): Chunk {
    const { map } = world;
    const view = this.mapView;
    // Chunks are laid out in view space so drawing order stays back-to-front.
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const x1 = Math.min(view.viewWidth, x0 + CHUNK);
    const y1 = Math.min(view.viewHeight, y0 + CHUNK);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const q = new QuadList();
    const water: Chunk['water'] = [];
    const chimneys: Chimney[] = [];

    const diagonal = (s: number, visit: (u: number, v: number) => void): void => {
      for (let u = Math.max(x0, s - (y1 - 1)); u <= Math.min(x1 - 1, s - y0); u++) visit(u, s - u);
    };
    const height = (u: number, v: number): number => {
      const i = tileAt(view, u, v);
      return i < 0 ? 0 : groundHeight(world, i);
    };
    /** Like the height, but a bridge counts from its deck and a ramp from its top. */
    const level = (u: number, v: number): number => {
      const i = tileAt(view, u, v);
      return i < 0 ? 0 : world.level[i]! + (rampAt(world, i, (mask) => mask) ? 1 : 0);
    };
    const ground = (u: number, v: number): void => this.addGround(q, world, u, v, undefined, water);
    // A tile that stands higher than those behind it hides what is there.
    const hill = (u: number, v: number): void => {
      if (level(u, v) > Math.min(height(u - 1, v), height(u, v - 1))) ground(u, v);
    };

    // Back to front along the diagonals. The ground runs one diagonal ahead,
    // so shadows and wide buildings lie on top of it.
    diagonal(x0 + y0, ground);
    for (let s = x0 + y0; s <= x1 - 1 + (y1 - 1); s++) {
      diagonal(s + 1, ground);
      diagonal(s, (u, v) => {
        const { px, py } = tileTop(u, v, height(u, v));
        minX = Math.min(minX, px - TILE_W / 2);
        maxX = Math.max(maxX, px + TILE_W / 2);
        minY = Math.min(minY, py - 50 - (level(u, v) - height(u, v)) * HEIGHT_STEP);
        maxY = Math.max(maxY, py + TILE_H + map.maxHeight * HEIGHT_STEP + 8);
        const deck = deckView(world, view, u, v);
        if (deck) {
          this.decks.set(v * view.viewWidth + u, deck);
          minY = Math.min(minY, tileTop(u, v, deck.height).py - 20);
        } else this.decks.delete(v * view.viewWidth + u);
        const o = tileObject(world, view, u, v);
        this.objects[v * view.viewWidth + u] = o;
        if (!o) return;
        const shadow = frame(`${(o.shadow ?? o.name).replace('.lit', '').replace(/@\d$/, '')}.s`, true);
        if (shadow) q.add(shadow, px, py - TILE_H * -o.back - o.lift * HEIGHT_STEP);
      });
      diagonal(s, (u, v) => {
        const o = this.objects[v * view.viewWidth + u];
        if (!o) return;
        const { px, py } = tileTop(u, v, height(u, v));
        q.add(frame(o.name)!, px, py - TILE_H * -o.back - o.lift * HEIGHT_STEP);
        for (const name of o.over ?? []) q.add(frame(name)!, px, py);
        const i = tileAt(view, u, v);
        const industry = map.occupant[i] === Occupant.Industry ? map.occupantId[i]! : -1;
        chimneys.push(...chimneysOf(o, px, py - TILE_H * -o.back - o.lift * HEIGHT_STEP, u, v, industry));
      });
      // The ramp in front of a bridge, drawn next, hides its end.
      diagonal(s, (u, v) => {
        const deck = this.decks.get(v * view.viewWidth + u);
        if (!deck) return;
        const { px, py } = tileTop(u, v, height(u, v));
        for (const [name, down] of [...deck.pieces, deck.front]) q.add(frame(name)!, px, py + down * HEIGHT_STEP);
      });
      diagonal(s + 1, hill);
    }
    const gfx = meshFrom(q);
    // Shadows fall to the right, so of two chunks side by side the left one goes on top.
    gfx.zIndex = cx + cy - (cx - cy) * 0.001;
    return { gfx, cx, cy, minX, minY, maxX, maxY, water, waterFrame: 0, chimneys };
  }

  private addGround(q: QuadList, world: World, u: number, v: number, clip?: Clip, water?: Chunk['water']): void {
    const i = tileAt(this.mapView, u, v);
    if (i < 0) return;
    const { px, py } = tileTop(u, v, groundHeight(world, i));
    for (const [name, down] of groundPieces(world, this.mapView, u, v)) {
      const moving = moves(name);
      if (moving) water?.push({ quad: q.count, at: name });
      q.add(frame(moving && !water ? waterPicture(name, this.waterFrame) : name)!, px, py + down * HEIGHT_STEP, clip);
    }
  }

  /**
   * Redraws whatever stands in front of a vehicle over it: `cu`, `cv` is its
   * place in view space, `h` its height and `clip` the area it covers.
   */
  coverVehicle(q: QuadList, world: World, cu: number, cv: number, h: number, clip: Clip): void {
    const view = this.mapView;
    const u0 = Math.floor(cu);
    const v0 = Math.floor(cv);
    const roofs: Array<[string, number, number, number]> = [];
    const decks: Array<[Frame, number, number]> = [];
    for (let s = 0; s <= 10; s++) {
      for (let du = Math.max(0, (s - 3) >> 1); du <= Math.min(s, (s + 3) >> 1); du++) {
        const u = u0 + du;
        const v = v0 + s - du;
        if (u >= view.viewWidth || v >= view.viewHeight) continue;
        const i = tileAt(view, u, v);
        const own = groundHeight(world, i);
        // An open bridge is out of the way.
        const top = liftAt(world, i) > 0 ? own : world.level[i]!;
        if (s > 0 && top >= h + 1.5) this.addGround(q, world, u, v, clip);
        const deck = this.decks.get(v * view.viewWidth + u);
        if (deck) {
          // What is on the bridge or its ramp only has the near railing in front of it.
          const onIt = h > deck.height - 1.5;
          const railing = cu < u + (deck.alongU ? 1 : 0.75) && cv < v + (deck.alongU ? 0.75 : 1);
          const below = cu < u + (deck.alongU ? 1 : 0.8) && cv < v + (deck.alongU ? 0.8 : 1);
          if (onIt ? railing : below) {
            const { px, py } = tileTop(u, v, own);
            for (const [name, down] of onIt ? [deck.front] : [...deck.pieces, deck.front]) decks.push([frame(name)!, px, py + down * HEIGHT_STEP]);
          }
        }
        const o = this.objects[v * view.viewWidth + u];
        if (!o || o.strip === 'flat') continue;
        if (o.over && cu < u + 1 && cv < v + 1) for (const name of o.over) roofs.push([name, u, v, own]);
        // In front unless the vehicle is past the object's front edge on either side.
        const frontU = o.strip === 'v' ? u + 0.25 : u + 1;
        const frontV = o.strip === 'u' ? v + 0.25 : v + 1;
        if (o.front) {
          // A railing or tunnel mouth on the near side: only what has passed it is not behind it.
          const passed = o.name.startsWith('portal') ? 1 : 0.75;
          if (cu >= u + (o.front === 'v' ? passed : 1) || cv >= v + (o.front === 'u' ? passed : 1)) continue;
        } else if (cu >= frontU || cv >= frontV || (cu >= u + o.back && cv >= v + o.back)) continue;
        const f: Frame = frame(o.name)!;
        const { px, py } = tileTop(u, v, own);
        q.add(f, px, py - TILE_H * -o.back - o.lift * HEIGHT_STEP, clip);
      }
      for (const [f, x, y] of decks.splice(0)) q.add(f, x, y, clip);
      for (const [name, u, v, h0] of roofs.splice(0)) {
        const { px, py } = tileTop(u, v, h0);
        q.add(frame(name)!, px, py, clip);
      }
    }
  }

  private buildLabels(world: World): void {
    const { map } = world;
    for (const town of map.towns) {
      const h = map.heights[town.y * map.width + town.x]!;
      const tv = this.mapView.toView(town.x, town.y);
      const c = tileCenter(tv.u, tv.v, h);
      const label = new Text({
        text: town.name,
        style: {
          fontFamily: LABEL_FONT,
          fontSize: 17,
          fill: 0xffffff,
          stroke: { color: 0x1d2b36, width: 3, join: 'round' },
        },
      });
      label.anchor.set(0.5, 1);
      label.position.set(c.px, c.py - TOWN_LABEL);
      this.labelLayer.addChild(label);
      this.townLabels.push(label);
    }
    for (const ind of map.industries) {
      if (world.industryStats[ind.id]?.closed) continue;
      const h = map.heights[ind.y * map.width + ind.x]!;
      const p = this.mapView.pointToView(ind.x + 1, ind.y + 1);
      const top = tileTop(p.u - 1, p.v - 1, h);
      const label = new Text({
        text: industries[ind.type].name,
        style: {
          fontFamily: LABEL_FONT,
          fontSize: 13,
          fill: 0xf2e9c9,
          stroke: { color: 0x1d2b36, width: 3, join: 'round' },
        },
      });
      label.anchor.set(0.5, 1);
      label.position.set(top.px, top.py + TILE_H - INDUSTRY_LABEL[ind.type]);
      this.labelLayer.addChild(label);
      this.industryLabels.push(label);
    }
  }
}
