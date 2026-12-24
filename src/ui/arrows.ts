/**
 * The eight build arrows around the end of a road or track. They are only
 * pictures: the game hit-tests them itself, so a pinch or a drag can start on one.
 */

/** Directions in view space (u runs down to the right, v down to the left). */
export const ARROWS = [
  { du: 1, dv: 0, x: 65, y: 44, angle: 26.6 },
  { du: 0, dv: 1, x: -65, y: 44, angle: 153.4 },
  { du: -1, dv: 0, x: -65, y: -44, angle: 206.6 },
  { du: 0, dv: -1, x: 65, y: -44, angle: -26.6 },
  { du: 1, dv: 1, x: 0, y: 78, angle: 90 },
  { du: -1, dv: 1, x: -78, y: 0, angle: 180 },
  { du: -1, dv: -1, x: 0, y: -78, angle: 270 },
  { du: 1, dv: -1, x: 78, y: 0, angle: 0 },
] as const;

/** How far from the middle of an arrow a finger still hits it. */
const REACH = 27;

export interface ArrowLook {
  ok: boolean;
  /** Pointing on along the line that is being built. */
  forward: boolean;
  /** A price to show (for bridges). */
  price?: string;
}

/** Close up, the arrows make room for the bigger tile between them. */
export function arrowScale(zoom: number): number {
  return Math.max(1, (16 * zoom + 26) / 65);
}

export class Arrows {
  private readonly root = document.createElement('div');
  private readonly items: HTMLElement[];
  private at = { x: 0, y: 0, scale: 0 };

  constructor(parent: HTMLElement) {
    this.root.className = 'arrows';
    this.root.hidden = true;
    this.items = ARROWS.map((a) => {
      const el = document.createElement('div');
      el.className = a.du !== 0 && a.dv !== 0 ? 'arrow small' : 'arrow';
      el.innerHTML = `<svg viewBox="-12 -12 24 24" style="transform: rotate(${a.angle}deg)"><path d="M10 0 1 -9V-4H-9V4H1V9Z"/></svg><span></span>`;
      this.root.append(el);
      return el;
    });
    parent.append(this.root);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(looks: readonly ArrowLook[]): void {
    this.root.hidden = false;
    looks.forEach((look, k) => {
      const el = this.items[k]!;
      el.classList.toggle('blocked', !look.ok);
      el.classList.toggle('forward', look.ok && look.forward);
      el.querySelector('span')!.textContent = look.price ?? '';
    });
  }

  hide(): void {
    this.root.hidden = true;
    this.press(-1);
  }

  /** Marks one arrow as pressed (-1 for none). */
  press(index: number): void {
    this.items.forEach((el, k) => el.classList.toggle('pressed', k === index));
  }

  /** Puts the arrows around a point on the screen. */
  place(x: number, y: number, zoom: number): void {
    const scale = arrowScale(zoom);
    if (x === this.at.x && y === this.at.y && scale === this.at.scale) return;
    if (scale !== this.at.scale) {
      ARROWS.forEach((a, k) => (this.items[k]!.style.transform = `translate(${a.x * scale}px, ${a.y * scale}px)`));
    }
    this.at = { x, y, scale };
    this.root.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** The arrow under a point on the screen, or -1. */
  hit(x: number, y: number): number {
    if (!this.visible) return -1;
    let best = -1;
    let near = REACH;
    ARROWS.forEach((a, k) => {
      const d = Math.hypot(x - this.at.x - a.x * this.at.scale, y - this.at.y - a.y * this.at.scale);
      if (d < near) [near, best] = [d, k];
    });
    return best;
  }
}
