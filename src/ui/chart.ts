/** The bars in the finance panel: what came in and went out every year, and the profit as a line. */
import type { YearResult } from '../sim/finance.ts';
import { formatMoney } from './hud.ts';

const NS = 'http://www.w3.org/2000/svg';
const [W, H] = [320, 132];
/** Room for the figures at the side and the years below. */
const [LEFT, RIGHT, TOP, BOTTOM] = [44, 4, 8, 16];

/** A round figure at or above `x`: 1, 2 or 5 with zeros. */
export function roundUp(x: number): number {
  if (x <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 5, 10].find((k) => k * unit >= x)! * unit;
}

/** "$1.5M", "-$200k": short enough for the side of a chart. */
export function shortMoney(x: number): string {
  const n = Math.abs(x);
  const text = n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(Math.round(n));
  return `${x < 0 ? '-' : ''}$${text}`;
}

function add(parent: Element, tag: string, at: Record<string, string | number>, text = ''): Element {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(at)) el.setAttribute(k, String(v));
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}

export function yearChart(results: readonly YearResult[]): HTMLElement {
  const box = document.createElement('div');
  box.className = 'panel-chart';
  const svg = add(box, 'svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const now = results[results.length - 1]!;
  svg.setAttribute('aria-label', `Earned and spent from ${results[0]!.year} to ${now.year}. This year so far: profit ${formatMoney(now.earned - now.spent)}`);
  const top = roundUp(Math.max(1000, ...results.flatMap((r) => [r.earned, r.spent])));
  const low = Math.min(0, ...results.map((r) => r.earned - r.spent));
  const bottom = low < 0 ? -roundUp(-low) : 0;
  const y = (x: number): number => TOP + ((top - x) / (top - bottom)) * (H - TOP - BOTTOM);
  for (const x of [top, top / 2, 0, ...(bottom < 0 && y(bottom) - y(0) > 10 ? [bottom] : [])]) {
    add(svg, 'line', { x1: LEFT, x2: W - RIGHT, y1: y(x), y2: y(x), class: x === 0 ? 'zero' : 'grid' });
    add(svg, 'text', { x: LEFT - 4, y: y(x) + 3, 'text-anchor': 'end' }, shortMoney(x));
  }
  // A few years do not fill the whole width with giant bars.
  const slot = Math.min(36, (W - LEFT - RIGHT) / results.length);
  const bar = Math.max(1.5, slot * 0.36);
  const middle = (k: number): number => LEFT + slot * (k + 0.5);
  results.forEach((r, k) => {
    const soFar = k === results.length - 1 ? ' now' : '';
    add(svg, 'rect', { x: middle(k) - bar, y: y(r.earned), width: bar, height: y(0) - y(r.earned), class: `in${soFar}` });
    add(svg, 'rect', { x: middle(k), y: y(r.spent), width: bar, height: y(0) - y(r.spent), class: `out${soFar}` });
    const every = Math.ceil(30 / slot);
    if (k % every === 0) add(svg, 'text', { x: middle(k), y: H - 4, 'text-anchor': 'middle' }, slot < 28 ? `’${String(r.year % 100).padStart(2, '0')}` : String(r.year));
  });
  const profit = results.map((r, k) => [middle(k), y(r.earned - r.spent)] as const);
  if (profit.length > 1) add(svg, 'polyline', { points: profit.map((p) => p.join(',')).join(' '), class: 'profit' });
  for (const [cx, cy] of profit) add(svg, 'rect', { x: cx - 2, y: cy - 2, width: 4, height: 4, class: 'dot' });
  const key = document.createElement('div');
  key.className = 'chart-key';
  for (const [name, text] of [['in', 'Earned'], ['out', 'Spent'], ['dot', 'Profit']] as const) {
    const item = document.createElement('span');
    const mark = document.createElement('i');
    mark.className = name;
    item.append(mark, text);
    key.append(item);
  }
  box.append(key);
  return box;
}
