/** Lists of picture rectangles, drawn together as one mesh. */
import { Mesh, MeshGeometry } from 'pixi.js';
import { atlasTexture, type Frame } from './atlas.ts';

/** Shows another picture of the same size in rectangle `k`. */
export function repaint(uvs: Float32Array, k: number, f: Frame): void {
  uvs.set([f.u0, f.v0, f.u1, f.v0, f.u1, f.v1, f.u0, f.v1], k * 8);
}

export class QuadList {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];

  get count(): number {
    return this.positions.length / 8;
  }

  clear(): void {
    this.positions.length = 0;
    this.uvs.length = 0;
  }

  /** Adds a picture with its origin at (px, py), cut to `clip` when given. */
  add(f: Frame, px: number, py: number, clip?: { x0: number; y0: number; x1: number; y1: number }, scale = 1): void {
    let x0 = px + f.x * scale;
    let y0 = py + f.y * scale;
    let x1 = x0 + f.w * scale;
    let y1 = y0 + f.h * scale;
    let { u0, v0, u1, v1 } = f;
    if (clip) {
      const cx0 = Math.max(x0, clip.x0);
      const cy0 = Math.max(y0, clip.y0);
      const cx1 = Math.min(x1, clip.x1);
      const cy1 = Math.min(y1, clip.y1);
      if (cx0 >= cx1 || cy0 >= cy1) return;
      const su = (u1 - u0) / f.w;
      const sv = (v1 - v0) / f.h;
      u1 = u0 + (cx1 - x0) * su;
      v1 = v0 + (cy1 - y0) * sv;
      u0 += (cx0 - x0) * su;
      v0 += (cy0 - y0) * sv;
      [x0, y0, x1, y1] = [cx0, cy0, cx1, cy1];
    }
    this.positions.push(x0, y0, x1, y0, x1, y1, x0, y1);
    this.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
  }
}

function indices(quads: number): Uint32Array {
  const out = new Uint32Array(quads * 6);
  for (let k = 0; k < quads; k++) out.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3], k * 6);
  return out;
}

export function meshFrom(q: QuadList): Mesh {
  const geometry = new MeshGeometry({ positions: new Float32Array(q.positions), uvs: new Float32Array(q.uvs), indices: indices(q.count) });
  return new Mesh({ geometry, texture: atlasTexture() });
}

/** A mesh whose rectangles change every frame; its buffers are reused and only ever grow. */
export class LiveMesh {
  readonly mesh: Mesh;
  private capacity = 256;

  constructor() {
    this.mesh = new Mesh({ geometry: LiveMesh.empty(this.capacity), texture: atlasTexture() });
  }

  private static empty(quads: number): MeshGeometry {
    return new MeshGeometry({ positions: new Float32Array(quads * 8), uvs: new Float32Array(quads * 8), indices: indices(quads) });
  }

  set(q: QuadList): void {
    if (q.count > this.capacity) {
      while (q.count > this.capacity) this.capacity *= 2;
      const old = this.mesh.geometry;
      this.mesh.geometry = LiveMesh.empty(this.capacity);
      old.destroy();
    }
    const g = this.mesh.geometry as MeshGeometry;
    // Unused rectangles collapse to a point and draw nothing.
    g.positions.fill(0);
    g.positions.set(q.positions);
    g.uvs.set(q.uvs);
    g.getBuffer('aPosition').update();
    g.getBuffer('aUV').update();
  }
}
