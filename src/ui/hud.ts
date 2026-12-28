/** Top bar: menu, date, speed, rotation, money, goal and news. Plain DOM over the canvas. */
import type { GameMap, MapSize } from '../mapgen/types.ts';
import { formatDate } from '../sim/calendar.ts';

import { iconize, rich } from './icons.ts';

export { formatDate };

export interface HudHandlers {
  /** Opens the game menu (☰). */
  onMenu: () => void;
  onSpeed: (speed: number) => void;
  /** +1 turns the map clockwise, -1 anticlockwise. */
  onRotate: (dir: 1 | -1) => void;
  /** Tapping the date shows the season and the weather. */
  onDate: () => void;
  /** Tapping the money opens the finances. */
  onMoney: () => void;
  /** Tapping the news button, or a headline about no place, opens the news archive. */
  onNews: () => void;
  /** Tapping the goal shows progress towards it. */
  onGoal: () => void;
  /** Tapping the trophy shows contracts and subsidies. */
  onContracts: () => void;
}

const SIZE_LABEL: Record<MapSize, string> = {
  small: 'Small 64×64',
  medium: 'Medium 128×128',
  large: 'Large 256×256',
};

const SPEEDS = [0, 1, 2, 4] as const;
export function formatMoney(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}$${Math.abs(Math.round(amount)).toLocaleString('en-US')}`;
}

export class Hud {
  private readonly root: HTMLElement;
  private readonly dateEl: HTMLElement;
  private readonly moneyEl: HTMLButtonElement;
  private readonly badge: HTMLElement;
  private readonly goalEl: HTMLButtonElement;
  private lastGoal = '';
  private readonly headline: HTMLButtonElement;
  private headlineTimer = 0;
  /** Goes to the place the headline is about; null when it is about no place. */
  private onHeadline: (() => void) | null = null;
  private readonly speedButtons: HTMLButtonElement[];
  private mapInfo = '';
  private lastDate = '';
  private lastMoney = NaN;

  /** Where the map begins below the top bar, in screen pixels. */
  get bottom(): number {
    return this.root.getBoundingClientRect().bottom;
  }

  constructor(root: HTMLElement, handlers: HudHandlers) {
    this.root = root;
    root.innerHTML = `
      <div class="bar">
        <div class="group">
          <button type="button" class="newsbtn menubtn" id="menubtn" aria-label="Menu">☰</button>
          <span class="title">Transport Empire</span>
          <button type="button" class="date" id="date" aria-label="Date and weather"></button>
          <button type="button" class="money" id="money" aria-label="Finances"></button>
          <button type="button" class="goal" id="goal" aria-label="Goal"></button>
        </div>
        <div class="group controls">
        <span class="speeds" role="group" aria-label="Game speed">
          ${SPEEDS.map((s) => `<button type="button" class="speed" data-speed="${s}">${s === 0 ? '⏸' : `${s}x`}</button>`).join('')}
        </span>
        <span class="rotate" role="group" aria-label="Rotate map">
          <button type="button" id="rot-left" aria-label="Rotate map anticlockwise">⟲</button>
          <button type="button" id="rot-right" aria-label="Rotate map clockwise">⟳</button>
        </span>
        <button type="button" class="newsbtn" id="subsbtn" aria-label="Contracts and subsidies">🏆</button>
        <button type="button" class="newsbtn" id="newsbtn" aria-label="News">📰<span class="badge" id="badge" hidden></span></button>
        </div>
      </div>
      <button type="button" class="headline" id="headline" hidden></button>
      <button type="button" class="layerbtn" id="layerbtn" aria-label="Find industries"></button>
    `;
    iconize(root);
    root.querySelector('#menubtn')!.addEventListener('click', handlers.onMenu);
    this.dateEl = root.querySelector('#date')!;
    this.dateEl.addEventListener('click', handlers.onDate);
    this.moneyEl = root.querySelector('#money')!;
    this.moneyEl.addEventListener('click', handlers.onMoney);
    this.badge = root.querySelector('#badge')!;
    this.goalEl = root.querySelector('#goal')!;
    this.goalEl.addEventListener('click', handlers.onGoal);
    root.querySelector('#subsbtn')!.addEventListener('click', handlers.onContracts);
    this.headline = root.querySelector('#headline')!;
    root.querySelector('#newsbtn')!.addEventListener('click', handlers.onNews);
    this.headline.addEventListener('click', () => {
      this.headline.hidden = true;
      (this.onHeadline ?? handlers.onNews)();
    });
    this.speedButtons = [...root.querySelectorAll<HTMLButtonElement>('.speed')];

    root.querySelector('#rot-left')!.addEventListener('click', () => handlers.onRotate(-1));
    root.querySelector('#rot-right')!.addEventListener('click', () => handlers.onRotate(1));
    for (const b of this.speedButtons) {
      b.addEventListener('click', () => handlers.onSpeed(Number(b.dataset.speed)));
    }
  }

  showMap(map: GameMap, ms: number): void {
    const type = map.settings.preset === 'custom' ? 'Custom' : map.settings.preset[0]!.toUpperCase() + map.settings.preset.slice(1);
    const retry = map.attempts > 1 ? ` · regenerated as “${map.usedSeed}”` : '';
    this.mapInfo =
      `Seed “${map.seed}” · ${type} · ${SIZE_LABEL[map.settings.size]} · ${map.towns.length} towns · ` +
      `${map.industries.length} industries${ms > 0 ? ` · ${Math.round(ms)} ms` : ''}${retry}`;
  }

  /** The button below the bar that opens the industry map. */
  get layerButton(): HTMLButtonElement {
    return this.root.querySelector('#layerbtn')!;
  }

  /** One line about the map being played (seed, type, size…), for the menu. */
  get mapInfoText(): string {
    return this.mapInfo;
  }

  showError(message: string): void {
    this.mapInfo = message;
    this.showHeadline(message, 'bad');
  }

  setSpeed(speed: number): void {
    for (const b of this.speedButtons) b.classList.toggle('active', Number(b.dataset.speed) === speed);
  }

  /** Short goal progress, e.g. "🎯 41%"; cheap to call every frame. */
  setGoal(text: string): void {
    if (text === this.lastGoal) return;
    this.lastGoal = text;
    this.goalEl.replaceChildren(rich(text));
  }

  /** Cheap to call every frame: only touches the DOM when the text changes. */
  setStatus(day: number, money: number, weather: string): void {
    const date = `${weather} ${formatDate(day)}`;
    if (date !== this.lastDate) {
      this.lastDate = date;
      this.dateEl.replaceChildren(rich(date));
    }
    if (money !== this.lastMoney) {
      this.lastMoney = money;
      this.moneyEl.textContent = formatMoney(money);
      this.moneyEl.classList.toggle('negative', money < 0);
    }
  }

  /** Shows the newest headline for a few seconds and the number of unread items. */
  showHeadline(text: string, kind: 'good' | 'bad' | 'info', onTap: (() => void) | null = null): void {
    this.onHeadline = onTap;
    const words = document.createElement('span');
    words.append(rich(`${{ good: '🟢', bad: '🔴', info: '🔵' }[kind]} `), text);
    this.headline.replaceChildren(words);
    if (onTap) {
      const show = document.createElement('span');
      show.className = 'show';
      show.append(rich('🔍 Show'));
      this.headline.append(show);
    }
    this.headline.dataset.kind = kind;
    this.headline.hidden = false;
    window.clearTimeout(this.headlineTimer);
    this.headlineTimer = window.setTimeout(() => (this.headline.hidden = true), 6000);
  }

  setUnread(count: number): void {
    this.badge.hidden = count === 0;
    this.badge.textContent = count > 9 ? '9+' : String(count);
  }

}
