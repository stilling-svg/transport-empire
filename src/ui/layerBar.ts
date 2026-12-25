/** The button that opens the industry layer, and the strip that chooses which industries it shows. */
import type { IndustryType } from '../mapgen/types.ts';
import { rich } from './icons.ts';
import { MARKS, MARK_TYPES } from './industryMarks.ts';

export class LayerBar {
  private readonly root: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly kinds = new Map<IndustryType, HTMLButtonElement>();

  constructor(root: HTMLElement, button: HTMLButtonElement, handlers: { onToggle: () => void; onKind: (type: IndustryType) => void }) {
    this.root = root;
    this.button = button;
    button.append(rich('🗺'));
    button.addEventListener('click', handlers.onToggle);
    for (const type of MARK_TYPES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'kind';
      b.style.setProperty('--kind', `#${MARKS[type].colour.toString(16).padStart(6, '0')}`);
      b.addEventListener('click', () => handlers.onKind(type));
      this.kinds.set(type, b);
      root.append(b);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'kind';
    close.append(rich('✕'));
    close.setAttribute('aria-label', 'Close the industry map');
    close.addEventListener('click', handlers.onToggle);
    root.append(close);
  }

  show(only: IndustryType | null, counts: ReadonlyMap<IndustryType, number>): void {
    this.root.hidden = false;
    this.button.classList.add('active');
    for (const [type, b] of this.kinds) {
      const label = document.createElement('span');
      label.textContent = `${MARKS[type].name} ${counts.get(type) ?? 0}`;
      b.replaceChildren(rich(MARKS[type].icon), label);
      b.classList.toggle('active', only === type);
      b.setAttribute('aria-pressed', String(only === type));
    }
  }

  hide(): void {
    this.root.hidden = true;
    this.button.classList.remove('active');
  }
}
