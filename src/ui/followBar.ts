/** The strip above the tool bar that shows which vehicle the camera follows. */
import { rich } from './icons.ts';

export class FollowBar {
  private readonly root: HTMLElement;
  private readonly name = document.createElement('button');
  private text = '';

  constructor(root: HTMLElement, handlers: { onOpen: () => void; onStop: () => void }) {
    this.root = root;
    this.name.type = 'button';
    this.name.className = 'follow-name';
    this.name.addEventListener('click', handlers.onOpen);
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.append(rich('✕'));
    stop.setAttribute('aria-label', 'Stop following');
    stop.addEventListener('click', handlers.onStop);
    root.append(this.name, stop);
  }

  show(name: string, status: string): void {
    this.root.hidden = false;
    if (this.text === name + status) return;
    this.text = name + status;
    const small = document.createElement('small');
    small.append(rich(status));
    this.name.replaceChildren(rich(`🎥 ${name}`), small);
  }

  hide(): void {
    this.root.hidden = true;
  }
}
