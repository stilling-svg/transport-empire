/**
 * A tiny pixel-art ray caster. Models are built from simple solids in tile
 * space and drawn without smoothing, with hand-picked colour ramps, dithered
 * light, cast shadows and dark outlines. One model gives all four view angles.
 *
 * Space: u runs down-right on screen, v down-left, z up. One tile is 32 x 32
 * units and becomes 64 x 32 art pixels (screen x = u - v, y = (u + v) / 2 - z).
 */
export const UNIT = 32;

/** Colours from darkest to lightest; light picks the step. */
export type Ramp = readonly number[];
/** Colour ramp plus steps lighter or darker than the light alone gives. */
export type Texel = readonly [Ramp, number];
/** Paints a surface from its own coordinates (a along, b up or across). */
export type Material = (a: number, b: number) => Texel | null;

type V3 = readonly [number, number, number];
interface Hit {
  t: number;
  n: V3;
  texel: Texel;
}
export interface Solid {
  /** Bounds: u0, v0, z0, u1, v1, z1. */
  box: [number, number, number, number, number, number];
  hit(o: V3, d: V3): Hit | null;
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

function bounds(ps: readonly V3[]): Solid['box'] {
  const c = (k: 0 | 1 | 2) => ps.map((p) => p[k]);
  return [Math.min(...c(0)), Math.min(...c(1)), Math.min(...c(2)), Math.max(...c(0)), Math.max(...c(1)), Math.max(...c(2))];
}

/** A flat convex polygon. `a` runs along the first edge, `b` away from it. Two-sided. */
export function face(ps: readonly V3[], mat: Material, up: V3): Solid {
  let n = norm(cross(sub(ps[1]!, ps[0]!), sub(ps[2]!, ps[0]!)));
  if (dot(n, up) < 0) n = [-n[0], -n[1], -n[2]];
  const ea = norm(sub(ps[1]!, ps[0]!));
  let eb = cross(n, ea);
  if (dot(eb, sub(ps[ps.length - 1]!, ps[0]!)) < 0) eb = [-eb[0], -eb[1], -eb[2]];
  const flat = ps.map((p) => [dot(sub(p, ps[0]!), ea), dot(sub(p, ps[0]!), eb)] as const);
  return {
    box: bounds(ps),
    hit(o, d) {
      const dn = dot(d, n);
      if (Math.abs(dn) < 1e-9) return null;
      const t = dot(sub(ps[0]!, o), n) / dn;
      const p: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
      const r = sub(p, ps[0]!);
      const a = dot(r, ea);
      const b = dot(r, eb);
      let sign = 0;
      for (let i = 0; i < flat.length; i++) {
        const [x0, y0] = flat[i]!;
        const [x1, y1] = flat[(i + 1) % flat.length]!;
        const c = (x1 - x0) * (b - y0) - (y1 - y0) * (a - x0);
        if (Math.abs(c) < 1e-6) continue;
        if (sign === 0) sign = Math.sign(c);
        else if (Math.sign(c) !== sign) return null;
      }
      const texel = mat(a, b);
      return texel && { t, n, texel };
    },
  };
}

export interface BoxMats {
  top: Material;
  /** Walls facing +v (left on screen) and -v. */
  v: Material;
  /** Walls facing +u (right on screen) and -u. */
  u: Material;
}

export function box(u0: number, v0: number, z0: number, u1: number, v1: number, z1: number, m: BoxMats | Material): Solid[] {
  const mats = typeof m === 'function' ? { top: m, v: m, u: m } : m;
  return [
    face([[u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]], mats.top, [0, 0, 1]),
    face([[u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]], mats.v, [0, 1, 0]),
    face([[u1, v0, z0], [u0, v0, z0], [u0, v0, z1], [u1, v0, z1]], mats.v, [0, -1, 0]),
    face([[u1, v1, z0], [u1, v0, z0], [u1, v0, z1], [u1, v1, z1]], mats.u, [1, 0, 0]),
    face([[u0, v0, z0], [u0, v1, z0], [u0, v1, z1], [u0, v0, z1]], mats.u, [-1, 0, 0]),
  ];
}

/** A gable roof with eaves `e` wide; the ridge runs along u (or along v). */
export function gable(u0: number, v0: number, u1: number, v1: number, z: number, rise: number, alongU: boolean, roof: Material, wall: Material, e = 1.5): Solid[] {
  const out: Solid[] = [];
  if (alongU) {
    const m = (v0 + v1) / 2;
    const drop = (rise * e) / ((v1 - v0) / 2);
    for (const [ve, s] of [[v1 + e, 1], [v0 - e, -1]] as const) {
      out.push(face([[u0 - e, ve, z - drop], [u1 + e, ve, z - drop], [u1 + e, m, z + rise], [u0 - e, m, z + rise]], roof, [0, s, 1]));
    }
    out.push(face([[u1, v1, z], [u1, v0, z], [u1, m, z + rise]], wall, [1, 0, 0]));
    out.push(face([[u0, v0, z], [u0, v1, z], [u0, m, z + rise]], wall, [-1, 0, 0]));
  } else {
    const m = (u0 + u1) / 2;
    const drop = (rise * e) / ((u1 - u0) / 2);
    for (const [ue, s] of [[u1 + e, 1], [u0 - e, -1]] as const) {
      out.push(face([[ue, v0 - e, z - drop], [ue, v1 + e, z - drop], [m, v1 + e, z + rise], [m, v0 - e, z + rise]], roof, [s, 0, 1]));
    }
    out.push(face([[u0, v1, z], [u1, v1, z], [m, v1, z + rise]], wall, [0, 1, 0]));
    out.push(face([[u1, v0, z], [u0, v0, z], [m, v0, z + rise]], wall, [0, -1, 0]));
  }
  return out;
}

/** A four-sided roof meeting in a point. */
export function pyramid(u0: number, v0: number, u1: number, v1: number, z: number, rise: number, roof: Material, du = 0, dv = 0): Solid[] {
  const p: V3 = [(u0 + u1) / 2 + du, (v0 + v1) / 2 + dv, z + rise];
  return [
    face([[u0, v1, z], [u1, v1, z], p], roof, [0, 1, 1]),
    face([[u1, v0, z], [u0, v0, z], p], roof, [0, -1, 1]),
    face([[u1, v1, z], [u1, v0, z], p], roof, [1, 0, 1]),
    face([[u0, v0, z], [u0, v1, z], p], roof, [-1, 0, 1]),
  ];
}

export function ellipsoid(cu: number, cv: number, cz: number, r: number, rz: number, mat: Material): Solid {
  return {
    box: [cu - r, cv - r, cz - rz, cu + r, cv + r, cz + rz],
    hit(o, d) {
      const k = r / rz;
      const p: V3 = [o[0] - cu, o[1] - cv, (o[2] - cz) * k];
      const q: V3 = [d[0], d[1], d[2] * k];
      const A = dot(q, q);
      const B = dot(p, q);
      const D = B * B - A * (dot(p, p) - r * r);
      if (D < 0) return null;
      const t = (-B + Math.sqrt(D)) / A;
      const h: V3 = [p[0] + q[0] * t, p[1] + q[1] * t, p[2] + q[2] * t];
      const texel = mat(h[0] - h[1], h[2]);
      return texel && { t, n: norm([h[0], h[1], h[2] * k]), texel };
    },
  };
}

/** Upright cylinder or cone frustum with radius r0 at the bottom and r1 at the top. */
export function column(cu: number, cv: number, z0: number, z1: number, r0: number, r1: number, mat: Material, top: Material = mat): Solid {
  const R = Math.max(r0, r1);
  const s = (r1 - r0) / (z1 - z0);
  return {
    box: [cu - R, cv - R, z0, cu + R, cv + R, z1],
    hit(o, d) {
      const pu = o[0] - cu;
      const pv = o[1] - cv;
      let best: Hit | null = null;
      if (r1 > 0) {
        const t = (z1 - o[2]) / d[2];
        const x = pu + d[0] * t;
        const y = pv + d[1] * t;
        const tx = x * x + y * y <= r1 * r1 ? top(x, y) : null;
        if (tx) best = { t, n: [0, 0, 1], texel: tx };
      }
      const rz = r0 + (o[2] - z0) * s;
      const A = d[0] * d[0] + d[1] * d[1] - d[2] * d[2] * s * s;
      const B = pu * d[0] + pv * d[1] - rz * d[2] * s;
      const D = B * B - A * (pu * pu + pv * pv - rz * rz);
      if (D >= 0 && Math.abs(A) > 1e-9) {
        for (const t of [(-B + Math.sqrt(D)) / A, (-B - Math.sqrt(D)) / A]) {
          const z = o[2] + d[2] * t;
          if (z < z0 || z > z1 || (best && t <= best.t)) continue;
          const x = pu + d[0] * t;
          const y = pv + d[1] * t;
          const texel = mat(Math.atan2(y, x) * R, z - z0);
          if (texel) best = { t, n: norm([x, y, -s * Math.hypot(x, y)]), texel };
        }
      }
      return best;
    },
  };
}

/** Lying cylinder along u (from u0 to u1) or, with alongU false, along v. */
export function barrel(a0: number, a1: number, c: number, z: number, r: number, alongU: boolean, mat: Material, end: Material): Solid {
  const A = alongU ? 0 : 1;
  const C = alongU ? 1 : 0;
  return {
    box: alongU ? [a0, c - r, z - r, a1, c + r, z + r] : [c - r, a0, z - r, c + r, a1, z + r],
    hit(o, d) {
      const pc = o[C] - c;
      const pz = o[2] - z;
      let best: Hit | null = null;
      const qa = d[C] * d[C] + d[2] * d[2];
      const qb = pc * d[C] + pz * d[2];
      const D = qb * qb - qa * (pc * pc + pz * pz - r * r);
      if (D < 0) return null;
      const t = (-qb + Math.sqrt(D)) / qa;
      const a = o[A] + d[A] * t;
      if (a >= a0 && a <= a1) {
        const nc = (pc + d[C] * t) / r;
        const nz = (pz + d[2] * t) / r;
        const texel = mat(a - a0, nz * r);
        if (texel) best = { t, n: alongU ? [0, nc, nz] : [nc, 0, nz], texel };
      }
      for (const [e, s] of [[a1, 1], [a0, -1]] as const) {
        const te = (e - o[A]) / d[A];
        const x = pc + d[C] * te;
        const y = pz + d[2] * te;
        if (x * x + y * y > r * r || (best && te <= best.t)) continue;
        const texel = end(x, y);
        if (texel) best = { t: te, n: alongU ? [s, 0, 0] : [0, s, 0], texel };
      }
      return best;
    },
  };
}

/** Moves solids by (du, dv, dz) after turning them r quarter turns (fractions allowed) about a centre. */
export function place(solids: readonly Solid[], du: number, dv: number, dz = 0, r = 0, centre = UNIT / 2): Solid[] {
  const clean = (x: number): number => (Math.abs(x) < 1e-12 ? 0 : x);
  const cos = clean(Math.cos((r * Math.PI) / 2));
  const sin = clean(Math.sin((r * Math.PI) / 2));
  const fwd = (u: number, v: number): [number, number] => [u * cos - v * sin, u * sin + v * cos];
  const back = (u: number, v: number): [number, number] => [u * cos + v * sin, -u * sin + v * cos];
  return solids.map((s) => {
    const [u0, v0, z0, u1, v1, z1] = s.box;
    const cs = [fwd(u0 - centre, v0 - centre), fwd(u1 - centre, v0 - centre), fwd(u0 - centre, v1 - centre), fwd(u1 - centre, v1 - centre)];
    const us = cs.map((c) => c[0] + centre + du);
    const vs = cs.map((c) => c[1] + centre + dv);
    return {
      box: [Math.min(...us), Math.min(...vs), z0 + dz, Math.max(...us), Math.max(...vs), z1 + dz],
      hit(o, d) {
        const p = back(o[0] - du - centre, o[1] - dv - centre);
        const q = back(d[0], d[1]);
        const h = s.hit([p[0] + centre, p[1] + centre, o[2] - dz], [q[0], q[1], d[2]]);
        if (!h) return null;
        const n = fwd(h.n[0], h.n[1]);
        return { ...h, n: [n[0], n[1], h.n[2]] };
      },
    };
  });
}

/** Tilts solids that point along +u nose up by `angle` (radians), about the ground below their middle. */
export function pitched(solids: readonly Solid[], angle: number, centre = UNIT / 2): Solid[] {
  const [c, n] = [Math.cos(angle), Math.sin(angle)];
  const fwd = (u: number, z: number): [number, number] => [u * c - z * n, u * n + z * c];
  const back = (u: number, z: number): [number, number] => [u * c + z * n, -u * n + z * c];
  return solids.map((s) => {
    const [u0, v0, z0, u1, v1, z1] = s.box;
    const cs = [fwd(u0 - centre, z0), fwd(u1 - centre, z0), fwd(u0 - centre, z1), fwd(u1 - centre, z1)];
    return {
      box: [Math.min(...cs.map((p) => p[0])) + centre, v0, Math.min(...cs.map((p) => p[1])), Math.max(...cs.map((p) => p[0])) + centre, v1, Math.max(...cs.map((p) => p[1]))],
      hit(o, d) {
        const p = back(o[0] - centre, o[2]);
        const q = back(d[0], d[2]);
        const h = s.hit([p[0] + centre, o[1], p[1]], [q[0], d[1], q[1]]);
        if (!h) return null;
        const m = fwd(h.n[0], h.n[2]);
        return { ...h, n: [m[0], h.n[1], m[1]] };
      },
    };
  });
}

/** Something drawn with its own outline. Ground has no outline and casts no shadow. */
export interface Item {
  solids: Solid[];
  ground?: boolean;
  /** Drawn without a dark outline, so it blends into its surroundings. */
  soft?: boolean;
}

/** Towards the light: from the lower left and above, so shadows fall to the right. */
const LIGHT = norm([-0.55, 0.45, 1]);
const VIEW: V3 = [1, 1, 1];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export interface Image {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8ClampedArray;
}

/** Tests whether a point lies in the shadow of any item that is not ground. */
function shadowTest(items: readonly Item[]): (p: V3) => boolean {
  // Shadow casters by tile, for quick lookups along the light ray.
  const cells = new Map<string, Solid[]>();
  let zMax = 0;
  for (const item of items) {
    if (item.ground) continue;
    for (const s of item.solids) {
      zMax = Math.max(zMax, s.box[5]);
      for (let cu = Math.floor(s.box[0] / UNIT); cu <= Math.floor(s.box[3] / UNIT); cu++) {
        for (let cv = Math.floor(s.box[1] / UNIT); cv <= Math.floor(s.box[4] / UNIT); cv++) {
          const key = `${cu},${cv}`;
          const list = cells.get(key);
          if (list) list.push(s);
          else cells.set(key, [s]);
        }
      }
    }
  }
  return (p: V3): boolean => {
    let last = '';
    for (let t = 0; p[2] + LIGHT[2] * t <= zMax; t += 6) {
      const key = `${Math.floor((p[0] + LIGHT[0] * t) / UNIT)},${Math.floor((p[1] + LIGHT[1] * t) / UNIT)}`;
      if (key === last) continue;
      last = key;
      for (const s of cells.get(key) ?? []) {
        if (s.box[5] < p[2]) continue;
        const h = s.hit(p, LIGHT);
        if (h && h.t > 0.6) return true;
      }
    }
    return false;
  };
}

/** Draws items into an image whose top-left art pixel is (x0, y0). */
export function render(items: readonly Item[], x0: number, y0: number, width: number, height: number): Image {
  const n = width * height;
  const depth = new Float32Array(n).fill(-1e9);
  const id = new Int32Array(n).fill(-1);
  const ramps: Array<Ramp | null> = new Array<Ramp | null>(n).fill(null);
  const level = new Float32Array(n);
  const lit = new Float32Array(n);

  items.forEach((item, k) => {
    for (const s of item.solids) {
      const [u0, v0, z0, u1, v1, z1] = s.box;
      const xa = Math.max(0, Math.floor(u0 - v1 - x0));
      const xb = Math.min(width - 1, Math.ceil(u1 - v0 - x0));
      const ya = Math.max(0, Math.floor((u0 + v0) / 2 - z1 - y0));
      const yb = Math.min(height - 1, Math.ceil((u1 + v1) / 2 - z0 - y0));
      for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
          const sx = x + x0 + 0.5;
          const sy = y + y0 + 0.5;
          const h = s.hit([sy + sx / 2, sy - sx / 2, 0], VIEW);
          const i = y * width + x;
          if (!h || h.t <= depth[i]! + 1e-4) continue;
          depth[i] = h.t;
          id[i] = k;
          ramps[i] = h.texel[0];
          level[i] = h.texel[1];
          lit[i] = Math.max(0, dot(h.n, LIGHT));
        }
      }
    }
  });

  const shaded = shadowTest(items);
  const data = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const ramp = ramps[i];
      if (!ramp) continue;
      const sx = x + x0 + 0.5;
      const sy = y + y0 + 0.5;
      const t = depth[i]!;
      let light = lit[i]!;
      if (light > 0.02 && shaded([sy + sx / 2 + t, sy - sx / 2 + t, t])) light *= 0.42;
      const item = items[id[i]!]!;
      const dither = item.ground ? 0 : (BAYER[(y & 3) * 4 + (x & 3)]! / 16 - 0.5) * 0.55;
      let l = 1.6 + light * 3.9 + level[i]! + dither;
      if (!item.ground && !item.soft) {
        // Dark outline where something farther away (or nothing) begins.
        for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) {
          if (j >= 0 && id[j] !== id[i] && depth[j]! < t - 2) {
            l = Math.min(l - 2, 1.2);
            break;
          }
        }
      }
      const c = ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(l)))]!;
      data[i * 4] = c >> 16;
      data[i * 4 + 1] = (c >> 8) & 255;
      data[i * 4 + 2] = c & 255;
      data[i * 4 + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Only the shadow the items cast on flat ground at height 0, as see-through dark pixels. */
export function renderShadow(items: readonly Item[], x0: number, y0: number, width: number, height: number): Image {
  const shaded = shadowTest(items);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = x + x0 + 0.5;
      const sy = y + y0 + 0.5;
      if (!shaded([sy + sx / 2, sy - sx / 2, 0])) continue;
      data.set([0x12, 0x1c, 0x34, 104], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** Screen box (art pixels) that holds all items: x0, y0, x1, y1. */
export function extent(solids: readonly Solid[]): [number, number, number, number] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { box: b } of solids) {
    x0 = Math.min(x0, b[0] - b[4]);
    x1 = Math.max(x1, b[3] - b[1]);
    y0 = Math.min(y0, (b[0] + b[1]) / 2 - b[5]);
    y1 = Math.max(y1, (b[3] + b[4]) / 2 - b[2]);
  }
  return [Math.floor(x0) - 1, Math.floor(y0) - 1, Math.ceil(x1) + 1, Math.ceil(y1) + 1];
}
