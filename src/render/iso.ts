/** Isometric projection constants and helpers. */

/** Width and height of one tile's diamond in world pixels. */
export const TILE_W = 32;
export const TILE_H = 16;
/** How many pixels one height step lifts a tile. */
export const HEIGHT_STEP = 4;
/** Tiles per render chunk along each axis. */
export const CHUNK = 32;

/** World position of the top corner of tile (x, y) at height h. */
export function tileTop(x: number, y: number, h: number): { px: number; py: number } {
  return {
    px: (x - y) * (TILE_W / 2),
    py: (x + y) * (TILE_H / 2) - h * HEIGHT_STEP,
  };
}

/** World position of the centre of tile (x, y) at height h. */
export function tileCenter(x: number, y: number, h: number): { px: number; py: number } {
  const t = tileTop(x, y, h);
  return { px: t.px, py: t.py + TILE_H / 2 };
}

/** Cheap deterministic per-tile hash for visual variation (not gameplay). */
export function tileHash(x: number, y: number): number {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Inverse projection: the tile under a world point, honouring tile heights. -1 if none. */
export function pickTile(
  map: { width: number; height: number; maxHeight: number; heights: Uint8Array },
  view: { viewWidth: number; viewHeight: number; fromView(u: number, v: number): { x: number; y: number } },
  wx: number,
  wy: number,
  /** The height of a bridge above a tile, if any: tapping it picks that tile. */
  over: (tile: number) => number = () => 0,
): number {
  const a = wx / (TILE_W / 2);
  for (let h = map.maxHeight; h >= 0; h--) {
    const b = (wy + h * HEIGHT_STEP) / (TILE_H / 2);
    const u = Math.floor((a + b) / 2);
    const v = Math.floor((b - a) / 2);
    if (u < 0 || v < 0 || u >= view.viewWidth || v >= view.viewHeight) continue;
    const { x, y } = view.fromView(u, v);
    const i = y * map.width + x;
    if (map.heights[i] === h || over(i) === h) return i;
  }
  return -1;
}
