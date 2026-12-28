/**
 * The main menu: Continue, New game, Load game and Tutorial. Also the list of
 * saved games, used both from the menu and from the in-game ☰ menu.
 */
import { formatDate } from '../sim/calendar.ts';
import type { SaveSummary } from '../sim/save.ts';
import { formatMoney } from './hud.ts';
import { drawBanner } from './banner.ts';
import { iconize } from './icons.ts';
import { SLOTS, SLOT_NAMES, listSaves, type SlotId } from './storage.ts';

export interface MainMenuHandlers {
  onContinue: () => void;
  onNewGame: () => void;
  onLoad: (slot: SlotId) => void;
  onTutorial: () => void;
  /** Whether music or sounds are on, and the switch for them. */
  isOn: (channel: 'music' | 'sounds') => boolean;
  onToggle: (channel: 'music' | 'sounds') => void;
}

/** One line about a saved game, e.g. "Ashford · 3 Mar 1937 · $412,000 · Medium". */
export function describeSave(s: SaveSummary): string {
  const size = s.size[0]!.toUpperCase() + s.size.slice(1);
  const level = s.difficulty[0]!.toUpperCase() + s.difficulty.slice(1);
  const when = new Date(s.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `${s.tutorial ? 'Tutorial · ' : ''}${s.label} · ${formatDate(s.day)} · ${formatMoney(s.money)} · ${size} · ${level} · saved ${when}`;
}

export class MainMenu {
  private readonly root: HTMLElement;
  private readonly handlers: MainMenuHandlers;
  /** Starts the map from a shared link; offered in the menu while set. */
  onPlayLink: (() => void) | null = null;

  constructor(root: HTMLElement, handlers: MainMenuHandlers) {
    this.root = root;
    this.handlers = handlers;
    this.root.hidden = true;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /** Shows the menu; Continue is offered when there is an autosave. */
  async open(): Promise<void> {
    const saves = await listSaves();
    const auto = saves.get('autosave') ?? null;
    const any = [...saves.values()].some((s) => s !== null);
    this.root.innerHTML = `
      <div class="setup-card menu-card" role="dialog" aria-label="Main menu">
        <canvas class="menu-banner" width="352" height="148" aria-hidden="true"></canvas>
        <h1 class="menu-title">Transport Empire</h1>
        <p class="menu-sub">Build roads and railways, carry goods and grow your company.</p>
        ${
          auto
            ? `<button type="button" class="menu-big primary" id="m-continue">▶ Continue <span class="menu-note">${describeSave(auto)}</span></button>`
            : ''
        }
        ${this.onPlayLink ? '<button type="button" class="menu-big" id="m-link">🔗 Play the shared map <span class="menu-note">Starts a new game and replaces the autosave</span></button>' : ''}
        <button type="button" class="menu-big${auto ? '' : ' primary'}" id="m-new">＋ New game</button>
        <button type="button" class="menu-big" id="m-load" ${any ? '' : 'disabled'}>📂 Load game</button>
        <button type="button" class="menu-big" id="m-tutorial">🎓 Tutorial <span class="menu-note">About 10 minutes: roads, a bus, a truck and trains</span></button>
        <div class="menu-sound"><button type="button" id="m-music"></button><button type="button" id="m-sounds"></button></div>
      </div>`;
    this.showSwitch('music', '🎵 Music');
    this.showSwitch('sounds', '🔊 Sounds');
    iconize(this.root);
    drawBanner(this.root.querySelector('canvas')!);
    this.root.hidden = false;
    this.root.querySelector('#m-continue')?.addEventListener('click', () => this.handlers.onContinue());
    this.root.querySelector('#m-link')?.addEventListener('click', () => this.onPlayLink?.());
    this.root.querySelector('#m-new')!.addEventListener('click', () => this.handlers.onNewGame());
    this.root.querySelector('#m-load')!.addEventListener('click', () => void this.openLoad(() => void this.open()));
    this.root.querySelector('#m-tutorial')!.addEventListener('click', () => this.handlers.onTutorial());
  }

  private showSwitch(channel: 'music' | 'sounds', name: string): void {
    const button = this.root.querySelector<HTMLButtonElement>(`#m-${channel}`)!;
    const show = (): void => {
      button.textContent = `${name}: ${this.handlers.isOn(channel) ? 'on' : 'off'}`;
      iconize(button);
    };
    show();
    button.addEventListener('click', () => {
      this.handlers.onToggle(channel);
      show();
    });
  }

  /** The list of saved games; `onBack` returns to where the player came from. */
  async openLoad(onBack: () => void): Promise<void> {
    const saves = await listSaves();
    this.root.innerHTML = `
      <div class="setup-card menu-card" role="dialog" aria-label="Load game">
        <h2>📂 Load game</h2>
        ${SLOTS.map((slot) => {
          const s = saves.get(slot);
          return `<button type="button" class="menu-big" data-slot="${slot}" ${s ? '' : 'disabled'}>
            ${SLOT_NAMES[slot]}<span class="menu-note">${s ? describeSave(s) : 'Empty'}</span></button>`;
        }).join('')}
        <p class="menu-sub">Saved games are kept in this browser on this device.</p>
        <button type="button" class="menu-big" id="m-back">Back</button>
      </div>`;
    iconize(this.root);
    this.root.hidden = false;
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-slot]')) {
      b.addEventListener('click', () => this.handlers.onLoad(b.dataset.slot as SlotId));
    }
    this.root.querySelector('#m-back')!.addEventListener('click', onBack);
  }
}
