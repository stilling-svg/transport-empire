/** The picture atlas: one image with all art, and where each picture is in it. */
import { Assets, type Texture } from 'pixi.js';
import data from '../assets/atlas.json' with { type: 'json' };
import url from '../assets/atlas.png';

/** Art is drawn with two pixels per world pixel. */
export const ART_SCALE = 0.5;

export interface Frame {
  /** Offset and size in world pixels, from the tile's top corner. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Texture coordinates. */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

const frames = new Map<string, Frame>();
for (const [name, f] of Object.entries(data.frames)) {
  const [x, y, w, h, ox, oy] = f as [number, number, number, number, number, number];
  frames.set(name, {
    x: ox * ART_SCALE,
    y: oy * ART_SCALE,
    w: w * ART_SCALE,
    h: h * ART_SCALE,
    u0: x / data.width,
    v0: y / data.height,
    u1: (x + w) / data.width,
    v1: (y + h) / data.height,
  });
}

export function frame(name: string, optional = false): Frame | undefined {
  const f = frames.get(name);
  if (!f && !optional) throw new Error(`Missing picture: ${name}`);
  return f;
}

let texture: Texture | null = null;
export async function loadAtlas(): Promise<Texture> {
  texture = await Assets.load<Texture>({
    src: url,
    // Crisp pixels up close, smooth when zoomed out.
    data: { autoGenerateMipmaps: true, magFilter: 'nearest', minFilter: 'linear', mipmapFilter: 'linear' },
  });
  return texture;
}
/** Uses another picture with the same layout, such as the atlas in the colours of the season. */
export function useAtlas(other: Texture): void {
  texture = other;
}
export function atlasTexture(): Texture {
  if (!texture) throw new Error('The atlas is not loaded yet');
  return texture;
}
