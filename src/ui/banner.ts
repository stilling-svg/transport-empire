/** The picture on the main menu: a goods train passing a small town, from the game's own art. */
import atlas from '../assets/atlas.json' with { type: 'json' };
import url from '../assets/atlas.png';

const frames = atlas.frames as unknown as Record<string, [number, number, number, number, number, number]>;
const image = new Image();
image.src = url;

const TREES = 'forest';

/** Fills a canvas with the scene, one canvas pixel per art pixel. */
export function drawBanner(canvas: HTMLCanvasElement): void {
  const paint = (): void => {
    const g = canvas.getContext('2d');
    if (!g) return;
    const [cx, cy] = [canvas.width / 2, 74];
    g.clearRect(0, 0, canvas.width, canvas.height);
    /** `u`, `v` as on the map; the railway runs from left to right through (0.5, 0.5). */
    const put = (name: string, u: number, v: number, up = 0): void => {
      const f = frames[name];
      if (f) g.drawImage(image, f[0], f[1], f[2], f[3], Math.round(cx + (u - v) * 32 + f[4]), Math.round(cy + (u + v) * 16 + f[5] - up), f[2], f[3]);
    };
    const things: Record<string, string> = {
      '-4,1': `${TREES}.0`, '-3,1': `${TREES}.2`, '-3,0': 'cottage.0.0', '-2,0': 'cottage.2.1', '-2,-1': 'church.0', '-1,-1': 'town2.0.0', '-1,-2': 'town2.1.1', '0,-2': 'cottage.1.0',
      '0,-3': 'cottage.3.1', '1,-3': `${TREES}.1`, '1,-4': `${TREES}.3`, '-4,0': `${TREES}.1`, '-3,-1': `${TREES}.0`, '0,-4': `${TREES}.2`, '-1,-3': `${TREES}.1`, '-2,-2': 'town3.0.0',
    };
    for (let s = -8; s <= 5; s++) {
      for (let u = -9; u <= 9; u++) {
        const v = s - u;
        if (Math.abs(u - v) > 11) continue;
        const mod = (n: number, m: number): number => ((n % m) + m) % m;
        if (s >= 3) put(`land.water.${mod(u, 6)}.${mod(v, 6)}`, u, v);
        else put(`land.${s <= -2 && s >= -3 && Math.abs(u - v) < 5 ? 'paving' : 'grass'}.0.0`, u, v);
        if (s === 2) put(`beach.${4 | 2}.0`, u, v);
        if (s === 3) put('foam.0.0.0', u, v), put('foam.0.3.0', u, v);
        if (s === 0) put('rail.d9', u, v);
        if (s === -1) put('rail.d6', u, v);
      }
    }
    for (let s = -8; s <= 5; s++) for (let u = -9; u <= 9; u++) if (things[`${u},${s - u}`]) put(things[`${u},${s - u}`]!, u, s - u);
    // Cars half a tile apart along the diagonal.
    const step = 0.5 * Math.SQRT1_2;
    ['kestrel', 'open.coal', 'open.coal', 'open.wood', 'open.wood', 'wagon.food'].forEach((car, k) => {
      const along = 1.1 - k * step;
      put(`${car}.7`, along + 0.25, -along + 0.25);
    });
    for (const [k, x] of [0, 1, 2, 3].map((n) => [n, n] as const)) put(`puff.${k}`, 1.25 - x * 0.22, -0.95 + x * 0.12, 17 + k * 6);
    // Clear of the sign that hangs over the middle of the shore.
    put('boat.2.0', -0.75, 3.95);
    put('boat.3.0', 3.85, -0.75);
  };
  if (image.complete) paint();
  else image.addEventListener('load', paint, { once: true });
}
