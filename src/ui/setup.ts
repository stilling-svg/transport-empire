/**
 * "New game" screen: map type, terrain sliders in %, map size, towns and seed.
 */
import { RIVAL_ICONS, iconize } from './icons.ts';
import { randomSeedString } from '../mapgen/rng.ts';
import { DEADLINE_YEAR, difficultyRules } from '../sim/rules.ts';
import {
  MIX_KEYS,
  MIX_LIMITS,
  PRESETS,
  completeSettings,
  grassShare,
  normalizeMix,
  type Difficulty,
  type MapSettings,
  type MixKey,
  type PresetId,
  type TerrainMix,
} from '../mapgen/types.ts';

/** How many rivals a new game suggests. */
const DEFAULT_RIVALS = 1;

const PRESET_LABELS: Array<{ id: Exclude<PresetId, 'custom'>; icon: string; name: string }> = [
  { id: 'temperate', icon: '🌳', name: 'Temperate' },
  { id: 'desert', icon: '🏜', name: 'Desert' },
  { id: 'jungle', icon: '🌴', name: 'Jungle' },
  { id: 'mountains', icon: '🏔', name: 'Mountains' },
  { id: 'islands', icon: '🏝', name: 'Islands' },
];

const DIFFICULTY_LABELS: Array<{ id: Difficulty; icon: string; name: string }> = [
  { id: 'easy', icon: '🙂', name: 'Easy' },
  { id: 'normal', icon: '💼', name: 'Normal' },
  { id: 'hard', icon: '🔥', name: 'Hard' },
  { id: 'sandbox', icon: '🏖', name: 'Sandbox' },
];

/** One line about money and the goal for a difficulty. */
function difficultyNote(d: Difficulty): string {
  const r = difficultyRules(d);
  const k = (n: number) => (n >= 1e6 ? `$${n / 1e6}M` : `$${n / 1000}k`);
  const money = `Start with ${k(r.startMoney)}, loans up to ${k(r.maxLoan)} at ${Math.round(r.interestRate * 100)} %.`;
  return r.goal > 0
    ? `${money} Goal: ${k(r.goal)} total profit by ${DEADLINE_YEAR}.`
    : `${money} No goal and no deadline – just build.`;
}

const MIX_LABELS: Record<MixKey, string> = {
  water: '🌊 Water',
  mountains: '⛰ Mountains',
  forest: '🌲 Forest',
  jungle: '🌴 Jungle',
  desert: '🏜 Desert',
};

export class SetupScreen {
  private readonly root: HTMLElement;
  private settings: MapSettings = completeSettings();
  private onCancel: (() => void) | null = null;
  private seed = randomSeedString();
  private readonly onStart: (seed: string, settings: MapSettings) => void;

  constructor(root: HTMLElement, onStart: (seed: string, settings: MapSettings) => void) {
    this.root = root;
    this.onStart = onStart;
    this.root.hidden = true;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Opens the screen, starting from the given settings. `canCancel` when a game is running. */
  open(settings: MapSettings, canCancel: boolean, onCancel: (() => void) | null = null): void {
    this.onCancel = onCancel;
    this.settings = { ...settings, mix: { ...settings.mix } };
    this.seed = randomSeedString();
    this.render(canCancel);
    this.root.hidden = false;
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private render(canCancel: boolean): void {
    const s = this.settings;
    const rivals = (s.rivals ??= DEFAULT_RIVALS);
    this.root.innerHTML = `
      <div class="setup-card" role="dialog" aria-label="New game">
        <h2>New game</h2>
        <div class="setup-label">Map type</div>
        <div class="presets">
          ${PRESET_LABELS.map(
            (p) =>
              `<button type="button" class="preset${s.preset === p.id ? ' active' : ''}" data-preset="${p.id}"><span class="icon">${p.icon}</span>${p.name}</button>`,
          ).join('')}
          <span class="preset custom${s.preset === 'custom' ? ' active' : ''}"><span class="icon">✏️</span>Custom</span>
        </div>
        <div class="setup-label">Terrain (share of the map)</div>
        <div class="sliders">
          ${MIX_KEYS.map(
            (k) => `
            <label class="slider">
              <span class="slider-name">${MIX_LABELS[k]}</span>
              <input type="range" min="0" max="${k === 'water' ? MIX_LIMITS.waterMax : MIX_LIMITS.totalMax}" step="1" value="${s.mix[k]}" data-mix="${k}" />
              <span class="slider-value" data-value="${k}">${s.mix[k]} %</span>
            </label>`,
          ).join('')}
          <div class="slider grass"><span class="slider-name">🌾 Grassland</span><span class="slider-rest" id="grass">${grassShare(s.mix)} %</span></div>
        </div>
        <div class="setup-row">
          <label>Map size
            <select id="setup-size">
              <option value="small"${s.size === 'small' ? ' selected' : ''}>Small 64×64</option>
              <option value="medium"${s.size === 'medium' ? ' selected' : ''}>Medium 128×128</option>
              <option value="large"${s.size === 'large' ? ' selected' : ''}>Large 256×256</option>
            </select>
          </label>
          <label>Towns
            <select id="setup-towns">
              <option value="few"${s.towns === 'few' ? ' selected' : ''}>Few</option>
              <option value="normal"${s.towns === 'normal' ? ' selected' : ''}>Normal</option>
              <option value="many"${s.towns === 'many' ? ' selected' : ''}>Many</option>
            </select>
          </label>
        </div>
        <div class="setup-label">Difficulty</div>
        <div class="presets difficulty">
          ${DIFFICULTY_LABELS.map(
            (d) =>
              `<button type="button" class="preset${s.difficulty === d.id ? ' active' : ''}" data-difficulty="${d.id}"><span class="icon">${d.icon}</span>${d.name}</button>`,
          ).join('')}
        </div>
        <div class="setup-note" id="setup-goal">${difficultyNote(s.difficulty)}</div>
        <div class="setup-label">Rival companies</div>
        <div class="presets rivals">
          ${[0, 1, 2, 3].map((n) => `<button type="button" class="preset${rivals === n ? ' active' : ''}" data-rivals="${n}">${n === 0 ? 'None' : `<span class="icon">${RIVAL_ICONS.slice(1, n + 1).join('')}</span>${n}`}</button>`).join('')}
        </div>
        <div class="setup-note">Computer companies that build roads and compete with you for passengers and freight. The more there are, the harder it gets.</div>
        <div class="setup-row">
          <label>Seed
            <input id="setup-seed" type="text" autocomplete="off" spellcheck="false" value="${this.seed}" />
          </label>
          <button type="button" id="setup-dice" aria-label="Random seed">🎲</button>
        </div>
        <div class="setup-actions">
          <button type="button" class="primary" id="setup-start">Start game</button>
          ${canCancel ? '<button type="button" id="setup-cancel">Cancel</button>' : ''}
        </div>
      </div>
    `;
    iconize(this.root);

    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      b.addEventListener('click', () => {
        const id = b.dataset.preset as Exclude<PresetId, 'custom'>;
        this.settings.preset = id;
        this.settings.mix = { ...PRESETS[id] };
        this.render(canCancel);
      });
    }
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-difficulty]')) {
      b.addEventListener('click', () => {
        this.settings.difficulty = b.dataset.difficulty as Difficulty;
        for (const o of this.root.querySelectorAll<HTMLButtonElement>('[data-difficulty]')) {
          o.classList.toggle('active', o === b);
        }
        this.root.querySelector('#setup-goal')!.textContent = difficultyNote(this.settings.difficulty);
      });
    }
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-rivals]')) {
      b.addEventListener('click', () => {
        this.settings.rivals = Number(b.dataset.rivals);
        for (const o of this.root.querySelectorAll<HTMLButtonElement>('[data-rivals]')) o.classList.toggle('active', o === b);
      });
    }
    for (const input of this.root.querySelectorAll<HTMLInputElement>('input[data-mix]')) {
      input.addEventListener('input', () => {
        const k = input.dataset.mix as MixKey;
        const mix: TerrainMix = { ...this.settings.mix, [k]: Number(input.value) };
        this.settings.mix = normalizeMix(mix, k);
        this.settings.preset = matchingPreset(this.settings.mix);
        this.updateSliders();
      });
    }
    this.root.querySelector<HTMLSelectElement>('#setup-size')!.addEventListener('change', (e) => {
      this.settings.size = (e.target as HTMLSelectElement).value as MapSettings['size'];
    });
    this.root.querySelector<HTMLSelectElement>('#setup-towns')!.addEventListener('change', (e) => {
      this.settings.towns = (e.target as HTMLSelectElement).value as MapSettings['towns'];
    });
    const seedInput = this.root.querySelector<HTMLInputElement>('#setup-seed')!;
    seedInput.addEventListener('input', () => (this.seed = seedInput.value.trim()));
    this.root.querySelector('#setup-dice')!.addEventListener('click', () => {
      this.seed = randomSeedString();
      seedInput.value = this.seed;
    });
    this.root.querySelector('#setup-start')!.addEventListener('click', () => {
      const seed = this.seed || randomSeedString();
      this.close();
      this.onStart(seed, completeSettings(this.settings));
    });
    this.root.querySelector('#setup-cancel')?.addEventListener('click', () => {
      this.close();
      this.onCancel?.();
    });
  }

  /** Moves the sliders after one of them pushed the others down. */
  private updateSliders(): void {
    const { mix, preset } = this.settings;
    for (const k of MIX_KEYS) {
      const input = this.root.querySelector<HTMLInputElement>(`input[data-mix="${k}"]`)!;
      if (Number(input.value) !== mix[k]) input.value = String(mix[k]);
      this.root.querySelector(`[data-value="${k}"]`)!.textContent = `${mix[k]} %`;
    }
    this.root.querySelector('#grass')!.textContent = `${grassShare(mix)} %`;
    for (const b of this.root.querySelectorAll<HTMLElement>('.preset')) {
      const id = b.dataset.preset ?? 'custom';
      b.classList.toggle('active', id === preset);
    }
  }
}

function matchingPreset(mix: TerrainMix): PresetId {
  for (const [id, p] of Object.entries(PRESETS)) {
    if (MIX_KEYS.every((k) => p[k] === mix[k])) return id as PresetId;
  }
  return 'custom';
}
