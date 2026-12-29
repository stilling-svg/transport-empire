/**
 * The small pictures in menus and buttons: 16x16 pixels, drawn from simple
 * shapes in the same colours as the map, with a dark outline added around them.
 * In texts they are written as the emoji they replace (see src/ui/icons.ts).
 */
export const ICON = 16;

const COLOURS: Record<string, number> = {
  k: 0x2a2430, // ink
  w: 0xfbf6e6, // white
  c: 0xe6d8b0, // cream
  s: 0xb9b6ac, // light steel
  g: 0x6f737c, // steel
  d: 0x464a55, // dark steel
  r: 0xc8372f, // company red
  R: 0x8c2230,
  o: 0xe58a35, // orange
  y: 0xf3c64a, // brass
  Y: 0xb98524,
  b: 0x4f8fc4, // blue
  B: 0x2d5a8c,
  t: 0x8fd0dc, // glass
  l: 0x7fbb4c, // leaf
  L: 0x3f7f3a,
  e: 0xa3683d, // wood
  E: 0x6b4029,
  n: 0xe3c88c, // sand
  v: 0x8045b6, // violet
};

type Draw = (p: Pen) => void;

class Pen {
  readonly px: string[] = new Array<string>(ICON * ICON).fill('');
  dot(x: number, y: number, c: string): this {
    if (x >= 0 && y >= 0 && x < ICON && y < ICON) this.px[y * ICON + x] = c;
    return this;
  }
  box(x: number, y: number, w: number, h: number, c: string): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, c);
    return this;
  }
  disc(cx: number, cy: number, r: number, c: string): this {
    for (let y = 0; y < ICON; y++) for (let x = 0; x < ICON; x++) if (Math.hypot(x - cx, y - cy) <= r) this.dot(x, y, c);
    return this;
  }
  line(x0: number, y0: number, x1: number, y1: number, c: string): this {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let k = 0; k <= n; k++) this.dot(Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n), c);
    return this;
  }
  /** Rows of colours from (x, y); a dot or space leaves the pixel alone. */
  rows(x: number, y: number, ...rows: string[]): this {
    rows.forEach((row, j) => [...row].forEach((c, i) => void (c !== '.' && c !== ' ' && this.dot(x + i, y + j, c === '_' ? '' : c))));
    return this;
  }
}

const wheel = (p: Pen, x: number, y: number): Pen => p.box(x, y, 3, 3, 'd').dot(x + 1, y + 1, 's');
const house = (p: Pen, x: number, y: number, wall: string, roof: string): Pen => {
  for (let k = 0; k < 4; k++) p.box(x + 3 - k, y + k, 2 + k * 2, 1, roof);
  return p.box(x + 1, y + 4, 6, 5, wall);
};
/** An arrow running three quarters of the way round; `flip` turns it clockwise. */
const turn = (flip: boolean): Draw => (p) => {
  const rows = ['..w..........', '.ww..wwww....', 'wwwwwwwwwww..', '.ww..w...www.', '..w.......ww.', '..........ww.', '..........ww.', '.ww.......ww.', '.www.....www.', '..wwwwwwwww..', '....wwwww....'];
  p.rows(1, 2, ...rows.map((r) => (flip ? [...r].reverse().join('') : r)));
};

/** A medal on a ribbon: face, edge and shine. */
const medal = (p: Pen, face: string, edge: string, shine: string): void => {
  p.box(4, 0, 3, 6, 'r').box(9, 0, 3, 6, 'b').disc(7.5, 9.5, 4.8, edge).disc(7.5, 9.5, 3.6, face).dot(6, 8, shine).dot(7, 7, shine).box(7, 9, 2, 3, edge);
};

export const ICONS: Record<string, Draw> = {
  hand: (p) => p.rows(3, 1, '....cc....', '.cc.cc.cc.', '.cc.cc.cc.', '.cc.cc.cc.', '.cc.cc.cc.', '.cccccccc.', 'c.cccccccc', 'cccccccccc', 'cccccccccn', '.ccccccccn', '..ccccccn.', '...nnnnn..', '...rrrrr..', '...RRRRR..'),
  road: (p) => {
    for (let y = 1; y < 15; y++) p.box(Math.round(6 - y * 0.35), y, 4 + Math.round(y * 0.7), 1, 'g');
    p.box(7, 2, 2, 2, 'w').box(7, 6, 2, 3, 'w').box(7, 11, 2, 3, 'w');
  },
  bus_stop: (p) => p.box(7, 7, 2, 8, 's').box(4, 14, 8, 1, 'g').box(3, 1, 10, 7, 'b').rows(4, 2, '.wwwwww.', '.wttttw.', '.wwwwww.', '..d..d..'),
  crate: (p) => p.box(2, 3, 12, 11, 'e').box(2, 3, 12, 2, 'n').box(2, 12, 12, 2, 'n').box(2, 3, 2, 11, 'n').box(12, 3, 2, 11, 'n').line(4, 5, 11, 11, 'E').line(5, 5, 11, 10, 'E'),
  garage: (p) => {
    for (let k = 0; k < 4; k++) p.box(6 - k * 2 + (k > 2 ? 1 : 0), 1 + k, 4 + k * 4 - (k > 2 ? 2 : 0), 1, 'r');
    p.box(2, 5, 12, 9, 'c').box(4, 7, 8, 7, 'g').box(4, 9, 8, 1, 's').box(4, 11, 8, 1, 's').box(4, 13, 8, 1, 's');
  },
  track: (p) => {
    for (let k = 0; k < 4; k++) p.box(4 - k, 2 + k * 3 + (k > 2 ? 1 : 0), 8 + k * 2, 2, 'e');
    p.line(6, 1, 3, 14, 's').line(9, 1, 12, 14, 's').line(5, 1, 2, 14, 'w').line(10, 1, 13, 14, 'w');
  },
  siding: (p) => {
    // Seen from above: a straight track with a second one that leaves it and comes back.
    for (let y = 1; y < 15; y += 3) p.box(1, y, 6, 1, 'e');
    for (let y = 4; y < 12; y += 3) p.box(8, y, 6, 1, 'e');
    p.box(2, 0, 1, 16, 'w').box(5, 0, 1, 16, 'w');
    p.line(5, 1, 9, 4, 's').line(9, 4, 9, 11, 's').line(9, 11, 5, 14, 's');
    p.line(6, 0, 12, 4, 's').line(12, 4, 12, 11, 's').line(12, 11, 6, 15, 's');
  },
  signal: (p) => p.box(7, 11, 2, 4, 's').box(5, 14, 6, 1, 'g').box(4, 0, 8, 12, 'd').disc(7.5, 3, 2.3, 'r').dot(7, 2, 'w').disc(7.5, 8.5, 2.3, 'l').dot(7, 8, 'w'),
  bridge: (p) => p.box(0, 5, 16, 2, 's').box(0, 7, 16, 1, 'g').box(0, 3, 16, 1, 'r').box(1, 3, 1, 3, 'r').box(5, 3, 1, 3, 'r').box(10, 3, 1, 3, 'r').box(14, 3, 1, 3, 'r').box(2, 8, 2, 7, 'g').box(12, 8, 2, 7, 'g').box(5, 9, 6, 1, 'e').box(5, 12, 6, 1, 'e').box(5, 14, 6, 1, 'e').box(6, 8, 1, 7, 'w').box(9, 8, 1, 7, 'w'),
  tunnel: (p) => { p.disc(7.5, 8, 7, 's').box(1, 8, 14, 6, 's').disc(7.5, 8.5, 4.6, 'd').box(3, 9, 10, 5, 'd').disc(7.5, 9, 3.6, 'k').box(4, 9, 8, 5, 'k').box(7, 9, 2, 2, 'w').box(7, 12, 2, 2, 'w').box(7, 1, 2, 3, 'w').box(1, 6, 2, 1, 'g').box(12, 6, 2, 1, 'g').box(1, 10, 2, 1, 'g').box(13, 10, 2, 1, 'g'); },
  station: (p) => p.box(1, 3, 14, 2, 'r').box(2, 5, 12, 1, 'R').box(3, 6, 1, 6, 'w').box(12, 6, 1, 6, 'w').box(5, 7, 6, 5, 'c').box(7, 8, 2, 4, 'E').box(1, 12, 14, 2, 's').box(1, 13, 14, 1, 'g').disc(7.5, 2, 1.6, 'w'),
  shed: (p) => {
    p.disc(7.5, 8, 6.4, 'E').box(1, 8, 14, 6, 'E');
    p.disc(7.5, 8.4, 4.3, 'd').box(3, 9, 10, 5, 'd').box(5, 7, 5, 5, 'r').box(6, 8, 3, 2, 'y').box(4, 12, 7, 1, 's').box(3, 13, 10, 1, 'g');
  },
  demolish: (p) => p.line(3, 13, 9, 7, 'e').line(4, 13, 10, 7, 'e').line(3, 14, 5, 12, 'E').rows(4, 1, '..sssss...', '.sssssss..', 's..eesssg.', '....eesssg', '......sssg', '.......ssg', '.......sg.', '........g.'),
  undo: (p) => p.rows(2, 3, '...w........', '..ww........', '.wwwwwwww...', 'wwwwwwwwww..', '.wwwwwwwwww.', '..ww....www.', '...w.....ww.', '.........ww.', '........www.', '..wwwwwwww..', '..wwwwwww...'),
  truck: (p) => { p.box(1, 4, 8, 7, 'l').box(1, 9, 8, 2, 'L').box(9, 5, 5, 6, 'r').box(11, 6, 3, 2, 't').box(1, 11, 14, 1, 'd'); wheel(wheel(p, 2, 11), 10, 11); },
  loco: (p) => { p.box(1, 3, 5, 8, 'r').box(2, 5, 3, 3, 't').box(0, 2, 7, 1, 'R').box(6, 6, 8, 5, 'L').box(6, 6, 8, 1, 'l').box(11, 2, 2, 4, 'd').box(10, 1, 4, 1, 'g').box(8, 5, 2, 1, 'y').box(1, 11, 14, 1, 'R'); wheel(wheel(wheel(p, 1, 11), 6, 11), 11, 11); },
  bus: (p) => { p.box(1, 3, 14, 8, 'r').box(1, 3, 14, 1, 'c').box(2, 5, 3, 3, 't').box(6, 5, 3, 3, 't').box(10, 5, 4, 3, 't').box(1, 9, 14, 1, 'c').box(1, 10, 14, 1, 'R'); wheel(wheel(p, 3, 11), 10, 11); },
  menu: (p) => p.box(2, 3, 12, 2, 'w').box(2, 7, 12, 2, 'w').box(2, 11, 12, 2, 'w'),
  pause: (p) => p.box(4, 3, 3, 10, 'w').box(9, 3, 3, 10, 'w'),
  play: (p) => { for (let k = 0; k < 6; k++) p.box(4 + k, 2 + k, 1, 12 - k * 2, 'w'); },
  left: turn(false),
  right: turn(true),
  trophy: (p) => p.box(4, 2, 8, 6, 'y').box(5, 8, 6, 1, 'y').box(10, 2, 2, 6, 'Y').box(2, 3, 2, 1, 'y').box(2, 4, 1, 2, 'y').box(3, 6, 1, 1, 'y').box(12, 3, 2, 1, 'Y').box(13, 4, 1, 2, 'Y').box(12, 6, 1, 1, 'Y').box(7, 9, 2, 3, 'Y').box(4, 12, 8, 2, 'E').box(5, 3, 1, 3, 'w'),
  news: (p) => p.box(1, 3, 11, 11, 'w').box(12, 6, 2, 8, 'c').box(2, 4, 9, 2, 'k').box(2, 7, 4, 4, 'g').box(7, 7, 4, 1, 's').box(7, 9, 4, 1, 's').box(7, 11, 4, 1, 's').box(2, 12, 9, 1, 's'),
  goal: (p) => p.disc(7.5, 7.5, 6.4, 'r').disc(7.5, 7.5, 4.7, 'w').disc(7.5, 7.5, 3, 'r').disc(7.5, 7.5, 1.2, 'y'),
  close: (p) => p.line(4, 4, 11, 11, 'w').line(5, 4, 11, 10, 'w').line(4, 5, 10, 11, 'w').line(11, 4, 4, 11, 'w').line(10, 4, 4, 10, 'w').line(11, 5, 5, 11, 'w'),
  link: (p) => p.rows(1, 4, '.bbbb...bbbb..', 'bb..bb.bb..bb.', 'b....bbb....b.', 'b..wwwwwww..b.', 'b....bbb....b.', 'bb..bb.bb..bb.', '.bbbb...bbbb..'),
  plus: (p) => p.box(6, 3, 4, 10, 'w').box(3, 6, 10, 4, 'w'),
  folder: (p) => p.box(1, 3, 6, 2, 'Y').box(1, 5, 13, 8, 'Y').box(4, 2, 8, 5, 'w').box(5, 4, 6, 1, 's').box(2, 7, 13, 6, 'y').box(2, 12, 13, 1, 'Y'),
  cap: (p) => { for (let k = 0; k < 4; k++) p.box(6 - k * 2, 2 + k, 4 + k * 4, 1, 'B'); p.box(2, 6, 12, 1, 'B').box(5, 7, 6, 1, 'B').box(4, 8, 8, 4, 'b').box(13, 6, 1, 5, 'y').box(12, 11, 3, 2, 'y'); },
  ledger: (p) => p.box(2, 2, 11, 12, 'r').box(2, 2, 2, 12, 'R').box(5, 4, 6, 4, 'c').box(6, 5, 4, 1, 'g').box(3, 13, 10, 1, 'w').box(9, 9, 2, 5, 'y'),
  town: (p) => { house(p, 1, 2, 'c', 'r'); house(p, 7, 5, 'b', 'g'); p.box(4, 8, 2, 3, 'E').box(10, 11, 2, 3, 'E').box(9, 10, 1, 1, 'y'); },
  money: (p) => p.disc(7.5, 9.5, 5.2, 'y').disc(8.5, 10, 4.2, 'Y').disc(7, 9.2, 4.2, 'y').box(5, 2, 6, 2, 'y').box(5, 4, 6, 1, 'E').rows(5, 6, '..k..', '.kkkk', 'k.k..', '.kkk.', '..k.k', 'kkkk.', '..k..'),
  sparkle: (p) => p.box(6, 1, 2, 12, 'y').box(1, 6, 12, 2, 'y').box(5, 5, 4, 4, 'w').box(12, 10, 1, 5, 'w').box(10, 12, 5, 1, 'w').box(12, 2, 2, 2, 'y'),
  warning: (p) => { for (let k = 0; k < 12; k++) p.box(7 - Math.floor(k / 2), 2 + k, 2 + Math.floor(k / 2) * 2, 1, 'y'); p.box(7, 6, 2, 4, 'k').box(7, 11, 2, 2, 'k'); },
  wrench: (p) => p.line(3, 13, 9, 7, 's').line(4, 13, 10, 7, 's').line(3, 12, 9, 6, 'g').rows(8, 1, '..ss..', '.ss...', 'ss...s', 'sss.ss', 'gsssss', '.gsss.'),
  hourglass: (p) => { p.box(3, 1, 10, 2, 'e').box(3, 13, 10, 2, 'e'); for (let k = 0; k < 5; k++) p.box(4 + k, 3 + k, 8 - k * 2, 1, k > 1 ? 'y' : 't').box(8 - k - 1, 8 + k, 2 + k * 2, 1, k > 2 ? 'y' : 't'); },
  check: (p) => { for (let k = 0; k < 3; k++) p.line(2, 7 + k, 6, 11 + k, 'l').line(6, 11 + k, 13, 3 + k, 'l'); },
  todo: (p) => p.box(3, 3, 10, 10, 'g').box(4, 4, 8, 8, 'c'),
  good: (p) => p.disc(7.5, 7.5, 4.4, 'l').disc(6, 6, 1.2, 'w'),
  bad: (p) => p.disc(7.5, 7.5, 4.4, 'r').disc(6, 6, 1.2, 'w'),
  info: (p) => p.disc(7.5, 7.5, 4.4, 'b').disc(6, 6, 1.2, 'w'),
  flag: (p) => { p.box(2, 1, 2, 14, 'e'); for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) p.dot(4 + x, 2 + y, ((x >> 1) + (y >> 1)) % 2 ? 'k' : 'w'); },
  skull: (p) => p.disc(7.5, 6.5, 5.2, 'w').box(5, 10, 6, 4, 'w').box(4, 6, 3, 3, 'k').box(9, 6, 3, 3, 'k').box(7, 9, 2, 1, 'k').box(6, 12, 1, 2, 'k').box(9, 12, 1, 2, 'k'),
  clock: (p) => p.disc(7.5, 7.5, 6.4, 'y').disc(7.5, 7.5, 5, 'w').line(7, 7, 7, 3, 'k').line(8, 7, 8, 4, 'k').line(8, 8, 11, 8, 'k'),
  door: (p) => p.box(3, 1, 10, 13, 'e').box(5, 3, 6, 11, 'L').box(6, 4, 4, 3, 't').box(9, 9, 1, 2, 'y').box(2, 13, 12, 2, 's'),
  easy: (p) => p.disc(7.5, 7.5, 6.3, 'l').box(5, 5, 1, 2, 'k').box(10, 5, 1, 2, 'k').box(5, 10, 6, 1, 'k').dot(4, 9, 'k').dot(11, 9, 'k'),
  case: (p) => p.box(5, 2, 6, 2, 'E').box(6, 3, 4, 1, 'n').box(1, 4, 14, 9, 'e').box(1, 8, 14, 1, 'E').box(7, 7, 2, 3, 'y').box(2, 5, 12, 1, 'o'),
  fire: (p) => p.disc(7.5, 9.5, 4.8, 'r').rows(4, 1, '...r....', '..rr..r.', '..rrr.rr', '.rrrrrr.', 'rrrrrrr.').disc(7.5, 10.8, 3.2, 'o').box(6, 7, 2, 3, 'o').disc(7.5, 12, 1.8, 'y'),
  parasol: (p) => { p.box(7, 3, 2, 11, 'e'); for (let k = 0; k < 5; k++) for (let x = 6 - Math.min(k + 1, 5); x <= 9 + Math.min(k + 1, 5); x++) p.dot(x, 2 + k, Math.floor(x / 3) % 2 ? 'r' : 'w'); p.box(1, 13, 14, 2, 'n'); },
  tree: (p) => p.box(7, 10, 2, 5, 'E').disc(7.5, 6, 5.2, 'L').disc(6.5, 5, 3.6, 'l'),
  pine: (p) => { p.box(7, 12, 2, 3, 'E'); for (const [y, w] of [[1, 1], [2, 2], [3, 3], [4, 2], [5, 3], [6, 4], [7, 3], [8, 4], [9, 5], [10, 5], [11, 6]] as const) p.box(8 - w, y, w * 2, 1, 'L').box(8 - w, y, w, 1, 'l'); },
  cactus: (p) => p.box(6, 2, 4, 12, 'L').box(6, 2, 2, 12, 'l').box(2, 5, 2, 4, 'l').box(2, 8, 4, 2, 'l').box(12, 4, 2, 4, 'L').box(10, 7, 4, 2, 'L').box(1, 13, 14, 2, 'n'),
  palm: (p) => p.line(8, 6, 7, 14, 'e').line(9, 6, 8, 14, 'E').rows(1, 1, '..lll..lll....', '.lllll.lllll..', 'll..llllL..ll.', 'l..lllllllL.l.', '..ll.LLl..ll..', '..l...L....l..', '..l........l..').box(3, 14, 10, 1, 'n'),
  mountain: (p) => { for (let k = 0; k < 12; k++) p.box(7 - Math.ceil(k / 2), 2 + k, 2 + Math.ceil(k / 2) * 2, 1, k < 4 ? 'w' : 's').box(8, 2 + k, 1 + Math.ceil(k / 2), 1, k < 3 ? 'c' : 'g'); },
  island: (p) => { p.box(1, 11, 14, 4, 'b').box(3, 10, 10, 2, 'n').box(2, 13, 4, 1, 't').box(9, 13, 4, 1, 't'); p.line(8, 5, 7, 10, 'e').rows(3, 1, '.ll..lll..', 'llll.llll.', 'l..lLl..ll', '..ll.Ll..l', '..l...l...'); },
  pencil: (p) => { for (let k = 0; k < 8; k++) p.box(4 + k, 9 - k, 3, 3, k > 6 ? 'r' : k > 5 ? 's' : 'y'); p.box(3, 11, 2, 2, 'n').dot(2, 13, 'k').dot(3, 12, 'k'); },
  wave: (p) => { for (let x = 1; x < 15; x++) { const y = Math.round(5 + Math.sin(x * 0.9) * 1.6); p.box(x, y, 1, 14 - y, 'b').box(x, y, 1, 2, 't').box(x, y + 5, 1, 1, 't'); } },
  grass: (p) => { for (const [x, y, t] of [[3, 14, 1], [5, 14, 4], [7, 14, 7], [9, 14, 9], [11, 14, 12], [12, 14, 14]] as const) p.line(x, y, t, 4 + (x % 3) * 2, 'l').line(x + 1, y, t + 1, 5 + (x % 3) * 2, 'L'); },
  sun: (p) => p.box(7, 1, 2, 14, 'y').box(1, 7, 14, 2, 'y').line(3, 3, 12, 12, 'y').line(12, 3, 3, 12, 'y').disc(7.5, 7.5, 4, 'o').disc(7.3, 7.3, 3, 'y'),
  cloud: (p) => p.disc(11, 5, 3.4, 'y').disc(5, 9, 3.2, 's').disc(9, 8, 3.8, 'w').box(3, 9, 11, 4, 's').box(4, 9, 9, 3, 'w'),
  rain: (p) => p.disc(5, 5, 3.2, 's').disc(9, 4.5, 3.6, 's').box(2, 5, 12, 4, 's').box(4, 5, 8, 2, 'w').line(4, 10, 3, 13, 'b').line(8, 10, 7, 13, 'b').line(12, 10, 11, 13, 'b'),
  storm: (p) => p.disc(5, 5, 3.2, 'g').disc(9, 4.5, 3.6, 'g').box(2, 5, 12, 4, 'g').box(4, 4, 7, 2, 's').rows(6, 8, '..yy', '.yy.', 'yyyy', '..yy', '.yy.', '.y..'),
  snow: (p) => p.box(7, 1, 2, 14, 't').box(1, 7, 14, 2, 't').line(3, 3, 12, 12, 't').line(12, 3, 3, 12, 't').box(6, 6, 4, 4, 'w').box(7, 2, 2, 2, 'w').box(7, 12, 2, 2, 'w').box(2, 7, 2, 2, 'w').box(12, 7, 2, 2, 'w'),
  music: (p) => p.box(5, 2, 9, 3, 'y').box(5, 5, 9, 1, 'Y').box(5, 5, 2, 7, 'y').box(12, 5, 2, 6, 'y').disc(4.5, 12.5, 2.2, 'y').disc(11.5, 11.5, 2.2, 'y').dot(4, 12, 'w').dot(11, 11, 'w'),
  sound: (p) => p.box(2, 6, 3, 5, 's').rows(5, 3, '...s', '..ss', '.sss', 'ssss', 'ssss', 'ssss', 'ssss', '.sss', '..ss', '...s').box(7, 5, 1, 7, 'w').line(11, 6, 11, 10, 'y').line(13, 4, 13, 12, 'y'),
  camera: (p) => p.disc(4.5, 4, 2.4, 's').disc(9.5, 4, 2.4, 's').dot(4, 4, 'd').dot(5, 4, 'd').dot(9, 4, 'd').dot(10, 4, 'd').box(2, 7, 9, 6, 'r').box(2, 12, 9, 1, 'R').box(4, 9, 3, 2, 'y').rows(11, 7, '..s', '.ss', 'sss', 'sss', '.ss', '..s'),
  power: (p) => p.rows(3, 1, '....yyyy..', '...yyyy...', '..yyyy....', '..yyy.....', '.yyyyyyy..', '.yyyyyyY..', '....yyY...', '...yyY....', '..yyY.....', '..yY......', '.yY.......', '.Y........'),
  transformer: (p) => p.box(3, 6, 10, 8, 'g').rows(4, 7, 'G.G.G.G.', 'G.G.G.G.', 'G.G.G.G.', 'G.G.G.G.', 'G.G.G.G.').box(4, 3, 1, 3, 'w').box(7, 3, 1, 3, 'w').box(11, 3, 1, 3, 'w').box(2, 14, 12, 1, 's').line(4, 2, 11, 2, 'y'),
  search: (p) => p.disc(6, 6, 5, 's').disc(6, 6, 3.4, 'b').dot(5, 4, 'w').dot(4, 5, 'w').line(10, 10, 14, 14, 'n').line(11, 10, 14, 13, 'n').line(10, 11, 13, 14, 'n'),
  map: (p) => p.rows(1, 3, 'nnnn.....nnnn.', 'nlln.nnnnnllln', 'nllnnlllnnlbbn', 'nlbnnllrnnbbbn', 'nbbnnlrlnnblln', 'nbbnnbllnnllrn', 'nblnnbblnnlrln', 'nllnnblbnnllln', 'nlnnnllnnnllnn', 'nn...nnn..nn..'),
  coal: (p) => p.rows(2, 2, '.....dd.....', '...ddgd..dd.', '..ddsddddgd.', '..dddddsddd.', '.ssssssssss.', '.eeeeeeeeee.', '.eEEeEEeEEe.', '.eEEeEEeEEe.', '..eeeeeeee..', '..dd....dd..', '..dd....dd..'),
  bread: (p) => p.disc(5, 6, 3.6, 'e').disc(10, 6, 3.6, 'e').box(3, 6, 10, 7, 'e').disc(5.5, 6.5, 2.6, 'n').disc(9.5, 6.5, 2.6, 'n').box(4, 7, 8, 5, 'n').box(5, 8, 1, 2, 'o').box(9, 9, 1, 2, 'o'),
  saw: (p) => p.disc(7.5, 7.5, 5.2, 's').dot(7, 1, 's').dot(8, 1, 's').dot(1, 7, 's').dot(1, 8, 's').dot(14, 7, 's').dot(14, 8, 's').dot(7, 14, 's').dot(8, 14, 's').box(2, 3, 2, 1, 's').box(12, 3, 1, 2, 's').box(12, 12, 2, 1, 's').box(3, 11, 1, 2, 's').disc(7.5, 7.5, 3, 'g').disc(7.5, 7.5, 1.2, 'd'),
  oil: (p) => p.box(3, 2, 10, 12, 'd').box(4, 1, 8, 1, 'g').box(4, 14, 8, 1, 'd').box(3, 2, 10, 1, 'g').box(3, 5, 10, 1, 's').box(3, 10, 10, 1, 's').box(4, 3, 2, 11, 'g').box(8, 6, 2, 1, 'y').box(7, 7, 4, 2, 'y').box(8, 9, 2, 1, 'y'),
  refinery: (p) => { p.box(2, 3, 3, 11, 's').box(4, 3, 1, 11, 'g').box(6, 6, 3, 8, 's').box(8, 6, 1, 8, 'g').box(2, 5, 3, 1, 'r').box(6, 8, 3, 1, 'r').box(9, 10, 5, 4, 'c').box(9, 11, 5, 1, 'r').box(12, 5, 1, 5, 'g').disc(12.5, 3.2, 1.6, 'o').dot(12, 1, 'r').dot(12, 3, 'y').box(1, 14, 14, 1, 'g'); },
  ore: (p) => p.rows(2, 3, '....RRR.....', '..RRrrRR....', '.RrroorrRR..', '.RroorrrrRR.', 'RrrrrRRrrorR', 'RRrrRRrroorR', '.RRRRRRrrrR.', '...dRRRRRRd.'),
  steel: (p) => p.box(2, 3, 12, 3, 's').box(2, 5, 12, 1, 'g').box(6, 6, 4, 5, 's').box(9, 6, 1, 5, 'g').box(2, 11, 12, 3, 's').box(2, 13, 12, 1, 'g').box(2, 3, 12, 1, 'w'),
  car: (p) => p.box(1, 8, 14, 4, 'r').box(4, 4, 7, 4, 'r').box(5, 5, 2, 3, 't').box(8, 5, 2, 3, 't').box(1, 11, 14, 1, 'R').box(14, 8, 1, 2, 'y').disc(4, 12, 1.7, 'd').disc(12, 12, 1.7, 'd').dot(4, 12, 's').dot(12, 12, 's'),
  office: (p) => p.box(4, 1, 8, 14, 'c').box(4, 1, 8, 1, 'w').box(10, 2, 2, 13, 'n').rows(5, 3, 'bb.bb', '.....', 'yb.bb', '.....', 'bb.by', '.....', 'bb.bb').box(7, 12, 2, 3, 'e').box(3, 10, 10, 1, 'r').box(1, 15, 14, 1, 'g'),
  contract: (p) => p.box(3, 2, 10, 12, 'w').box(12, 3, 1, 11, 'c').box(5, 4, 6, 1, 'g').box(5, 6, 6, 1, 'g').box(5, 8, 4, 1, 'g').disc(10.5, 11, 2.2, 'r').dot(10, 10, 'o').box(9, 13, 1, 2, 'R').box(12, 13, 1, 2, 'R'),
  bronze: (p) => medal(p, 'e', 'E', 'o'),
  silver: (p) => medal(p, 's', 'g', 'w'),
  gold: (p) => medal(p, 'y', 'Y', 'w'),
  lock: (p) => p.box(4, 7, 9, 7, 'y').box(4, 13, 9, 1, 'Y').box(5, 3, 1, 4, 's').box(11, 3, 1, 4, 's').box(6, 2, 5, 1, 's').box(8, 9, 1, 3, 'd'),
  calendar: (p) => p.box(2, 3, 12, 11, 'w').box(2, 3, 12, 3, 'r').box(4, 1, 1, 3, 's').box(11, 1, 1, 3, 's').box(4, 8, 2, 2, 's').box(7, 8, 2, 2, 's').box(10, 8, 2, 2, 's').box(4, 11, 2, 2, 's').box(7, 11, 2, 2, 'r'),
  pennant: (p) => p.box(3, 1, 1, 14, 's').rows(4, 2, 'rrrr......', 'rrrrrrr...', 'rrrrrrrrr.', 'rrrrrrr...', 'rrrr......').box(1, 14, 5, 1, 'g'),
  ...Object.fromEntries((['r', 'b', 'v', 'y'] as const).map((c, k): [string, Draw] => [`company${k}`, (p) => p.box(2, 5, 12, 8, c).box(3, 3, 7, 2, c).box(3, 6, 3, 3, 't').box(7, 6, 3, 3, 't').box(11, 6, 2, 3, 't').box(2, 12, 12, 1, 'd').box(4, 12, 2, 2, 'k').box(10, 12, 2, 2, 'k')])),
  catenary: (p) => p.box(2, 1, 1, 13, 's').box(2, 2, 7, 1, 's').line(0, 4, 15, 4, 'y').line(6, 7, 9, 4, 'g').line(12, 7, 9, 4, 'g').box(4, 7, 11, 5, 'r').box(6, 8, 3, 2, 't').box(10, 8, 3, 2, 't').box(4, 11, 11, 1, 'R').box(5, 12, 2, 2, 'd').box(12, 12, 2, 2, 'd').box(1, 14, 14, 1, 'g'),
  ship: (p) => p.box(6, 1, 2, 4, 'r').box(6, 1, 2, 1, 'k').box(3, 5, 8, 3, 'w').box(4, 6, 1, 1, 'B').box(6, 6, 1, 1, 'B').box(8, 6, 1, 1, 'B').box(12, 3, 1, 5, 'e').box(1, 8, 14, 2, 'r').box(2, 10, 12, 1, 'r').box(3, 11, 10, 1, 'R').box(0, 12, 16, 1, 't').box(0, 13, 16, 2, 'b'),
  harbour: (p) => p.box(7, 1, 2, 13, 's').box(4, 4, 8, 2, 's').disc(7.5, 2, 2, 's').disc(7.5, 2, 0.8, 'd').line(1, 9, 5, 14, 's').line(2, 9, 6, 14, 's').line(14, 9, 10, 14, 's').line(13, 9, 9, 14, 's').box(5, 13, 6, 2, 's').box(0, 8, 3, 1, 's').box(13, 8, 3, 1, 's'),
  plane: (p) => p.line(3, 13, 12, 4, 'w').line(4, 13, 13, 4, 'w').line(3, 12, 11, 4, 'c').box(12, 2, 2, 2, 'B').box(11, 3, 3, 2, 'w').line(3, 3, 9, 7, 's').line(3, 4, 9, 8, 's').line(12, 13, 8, 7, 's').line(11, 13, 7, 8, 's').line(1, 10, 4, 11, 'r').line(5, 15, 4, 12, 'r').box(3, 11, 2, 2, 'r'),
  airport: (p) => p.box(1, 8, 9, 5, 'c').box(2, 9, 7, 2, 'B').box(1, 7, 9, 1, 'r').box(11, 4, 3, 9, 'w').box(10, 1, 5, 3, 'B').box(10, 1, 5, 1, 'r').box(12, 0, 1, 1, 'e').box(0, 13, 16, 3, 'g').box(2, 14, 3, 1, 'w').box(7, 14, 3, 1, 'w').box(12, 14, 3, 1, 'w'),
  shipyard: (p) => p.box(1, 2, 14, 2, 'r').box(2, 4, 12, 7, 'c').box(4, 5, 8, 6, 'd').rows(4, 6, '..rrrr..', '.rrrrrr.', '.wwwwww.', '..rrrr..', '...RR...').box(3, 11, 10, 1, 'e').box(0, 12, 16, 3, 'b').box(1, 12, 4, 1, 't').box(9, 13, 5, 1, 't'),
  rig: (p) => { p.box(3, 8, 11, 2, 's').box(3, 9, 11, 1, 'g').box(4, 10, 1, 3, 'g').box(12, 10, 1, 3, 'g').box(8, 10, 1, 3, 'g').box(9, 5, 4, 3, 'r').box(10, 6, 1, 1, 't'); p.line(6, 0, 4, 7, 'y').line(6, 0, 8, 7, 'y').line(5, 4, 7, 4, 'y').box(0, 13, 16, 2, 'b').box(2, 13, 4, 1, 't'); },
  dice: (p) => p.box(2, 2, 12, 12, 'w').box(12, 3, 2, 11, 'c').box(3, 12, 11, 2, 'c').box(4, 4, 2, 2, 'r').box(9, 4, 2, 2, 'r').box(4, 9, 2, 2, 'r').box(9, 9, 2, 2, 'r').box(7, 7, 1, 1, 'r'),
};

/** The names in the order of the picture strip. */
export const ICON_NAMES = Object.keys(ICONS);

/** One icon as RGBA bytes. */
export function drawIcon(name: string): Uint8Array {
  const pen = new Pen();
  ICONS[name]!(pen);
  const out = new Uint8Array(ICON * ICON * 4);
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < ICON && y < ICON && pen.px[y * ICON + x] !== '';
  for (let y = 0; y < ICON; y++) {
    for (let x = 0; x < ICON; x++) {
      let c = pen.px[y * ICON + x]!;
      if (!c && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) c = 'k';
      if (!c) continue;
      const rgb = COLOURS[c]!;
      out.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], (y * ICON + x) * 4);
    }
  }
  return out;
}
