/** Turning finger movement into a continuous path of 4-adjacent tiles. */

/** Extends a drag path tile by tile towards `target`; stepping back onto the path trims it. */
export function extendPath(path: number[], target: number, width: number): void {
  if (target < 0) return;
  if (path.length === 0) {
    path.push(target);
    return;
  }
  let last = path[path.length - 1]!;
  let guard = 0;
  while (last !== target && guard++ < 512) {
    const lx = last % width;
    const ly = (last - lx) / width;
    const tx = target % width;
    const ty = (target - tx) / width;
    let nx = lx;
    let ny = ly;
    if (Math.abs(tx - lx) >= Math.abs(ty - ly)) nx += Math.sign(tx - lx);
    else ny += Math.sign(ty - ly);
    const next = ny * width + nx;
    const k = path.lastIndexOf(next);
    if (k >= 0) path.length = k + 1;
    else path.push(next);
    last = next;
  }
}

/**
 * How far (in tiles) a tidied path may stray from where the finger went. Slanted
 * drags get more room; along the grid a one-tile side step is meant as such
 * (a passing loop, for example).
 */
const TOLERANCE = 0.9;
const SLANTED_TOLERANCE = 1.5;

/**
 * Tidier versions of a drag, best first and the drag itself last: a finger that
 * moves at an angle gives a clean diagonal plus a straight piece instead of
 * random steps. The game uses the first one that can be built.
 */
export function tidyPaths(raw: readonly number[], width: number): number[][] {
  const paths = [raw.slice()];
  if (raw.length < 3) return paths;
  const points = raw.map((i) => [i % width, Math.floor(i / width)] as const);
  const corners = [0, ...bends(points, 0, points.length - 1), points.length - 1];
  const step = oneStep(points, width);
  for (const straightFirst of [true, false]) {
    const out = [raw[0]!];
    for (let k = 1; k < corners.length; k++) out.push(...leg(points[corners[k - 1]!]!, points[corners[k]!]!, straightFirst, width));
    if (new Set(out).size === out.length) paths.unshift(out);
  }
  if (step) paths.unshift(step);
  return paths;
}

/** A drag along the grid that ends one tile to the side: steps over where the finger did, not at an end. */
function oneStep(points: ReadonlyArray<readonly [number, number]>, width: number): number[] | null {
  const [a, b] = [points[0]!, points[points.length - 1]!];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const alongX = Math.abs(dx) >= Math.abs(dy);
  const [long, off] = alongX ? [dx, dy] : [dy, dx];
  if (Math.abs(off) !== 1 || Math.abs(long) < 2) return null;
  const main = (p: readonly [number, number]): number => ((alongX ? p[0] - a[0] : p[1] - a[1]) * Math.sign(long));
  const side = (p: readonly [number, number]): number => ((alongX ? p[1] - a[1] : p[0] - a[0]) * off);
  if (points.some((p) => side(p) < 0 || side(p) > 1 || main(p) < 0 || main(p) > Math.abs(long))) return null;
  // The last place where the finger was still on the first line.
  const at = Math.max(...points.filter((p) => side(p) === 0).map(main));
  const tile = (m: number, s: number): number => {
    const [u, v] = [m * Math.sign(long), s * off];
    return (a[1] + (alongX ? v : u)) * width + a[0] + (alongX ? u : v);
  };
  return Array.from({ length: Math.abs(long) + 2 }, (_, k) => (k <= at ? tile(k, 0) : tile(k - 1, 1)));
}

/** The drag as one line along its longer side, ending level with the start or with the finger. */
export function straightened(raw: readonly number[], width: number): number[][] {
  if (raw.length < 3) return [];
  const [a, b] = [raw[0]!, raw[raw.length - 1]!];
  const [x0, y0] = [a % width, Math.floor(a / width)];
  const [dx, dy] = [(b % width) - x0, Math.floor(b / width) - y0];
  const alongX = Math.abs(dx) >= Math.abs(dy);
  const [long, off] = alongX ? [dx, dy] : [dy, dx];
  if (Math.abs(off) > Math.max(1, Math.abs(long) / 4)) return [];
  const step = Math.sign(long) * (alongX ? 1 : width);
  const side = Math.sign(off) * (alongX ? width : 1);
  const line = Array.from({ length: Math.abs(long) + 1 }, (_, k) => a + k * step);
  const last = line[line.length - 1]!;
  return [[...line, ...Array.from({ length: Math.abs(off) }, (_, k) => last + (k + 1) * side)], line];
}

/** Where the drag really turns (Douglas–Peucker). */
function bends(points: ReadonlyArray<readonly [number, number]>, from: number, to: number): number[] {
  const [ax, ay] = points[from]!;
  const [bx, by] = points[to]!;
  const length = Math.hypot(bx - ax, by - ay) || 1;
  const slope = Math.min(Math.abs(bx - ax), Math.abs(by - ay)) / Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
  let worst = slope > 0.4 ? SLANTED_TOLERANCE : TOLERANCE;
  let at = -1;
  for (let k = from + 1; k < to; k++) {
    const [x, y] = points[k]!;
    const off = Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / length;
    if (off > worst) [worst, at] = [off, k];
  }
  return at < 0 ? [] : [...bends(points, from, at), at, ...bends(points, at, to)];
}

/** Tiles from a (not included) to b: one straight and one diagonal piece. */
function leg(a: readonly [number, number], b: readonly [number, number], straightFirst: boolean, width: number): number[] {
  let [x, y] = a;
  const [dx, dy] = [b[0] - x, b[1] - y];
  const long = Math.abs(dx) >= Math.abs(dy);
  const diagonal = Math.min(Math.abs(dx), Math.abs(dy));
  const straight = Math.max(Math.abs(dx), Math.abs(dy)) - diagonal;
  const out: number[] = [];
  const go = (alongX: boolean): void => {
    if (alongX) x += Math.sign(dx);
    else y += Math.sign(dy);
    out.push(y * width + x);
  };
  if (straightFirst) for (let k = 0; k < straight; k++) go(long);
  for (let k = 0; k < diagonal; k++) {
    go(!long);
    go(long);
  }
  if (!straightFirst) for (let k = 0; k < straight; k++) go(long);
  return out;
}
