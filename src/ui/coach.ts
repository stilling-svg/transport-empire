/** The tutorial's coach box: a yellow note at the top with the current step. */
import { rich } from './icons.ts';

export interface CoachButton {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

export class Coach {
  private readonly root: HTMLElement;
  private lastKey = '';

  constructor(root: HTMLElement) {
    this.root = root;
    this.root.hidden = true;
  }

  show(step: number, total: number, title: string, text: string, buttons: CoachButton[]): void {
    const key = `${step}|${buttons.map((b) => b.label).join()}`;
    if (key === this.lastKey && !this.root.hidden) return;
    this.lastKey = key;
    this.root.innerHTML = `
      <div class="coach-step">Tutorial · step ${step} of ${total} · ${title}</div>
      <div class="coach-text"></div>
      <div class="coach-actions">${buttons
        .map((b, k) => `<button type="button" data-k="${k}"${b.primary ? ' class="primary"' : ''}>${b.label}</button>`)
        .join('')}</div>`;
    this.root.querySelector('.coach-text')!.append(rich(text));
    for (const el of this.root.querySelectorAll<HTMLButtonElement>('button[data-k]')) {
      el.addEventListener('click', () => buttons[Number(el.dataset.k)]!.onClick());
    }
    this.root.hidden = false;
    // Below the top bar, so speed and rotation stay usable.
    const hud = document.getElementById('hud');
    if (hud) this.root.style.top = `${Math.round(hud.getBoundingClientRect().bottom + 8)}px`;
  }

  hide(): void {
    this.root.hidden = true;
    this.lastKey = '';
  }
}
