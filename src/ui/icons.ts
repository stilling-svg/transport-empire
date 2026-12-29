/**
 * Puts the game's own pixel icons in texts. Texts are written with emoji (easy
 * to read in the code); on screen each one is replaced by its pixel picture.
 */
import { ICON_NAMES } from '../art/icons.ts';
import sheet from '../assets/icons.png';

export const EMOJI: Record<string, string> = {
  '✋': 'hand', '🛣': 'road', '🚏': 'bus_stop', '📦': 'crate', '🏠': 'garage', '🛤': 'track', '🔀': 'siding', '🚦': 'signal', '🌉': 'bridge', '🚉': 'station', '🏭': 'shed', '✖': 'demolish',
  '↶': 'undo', '🚗': 'truck', '🚂': 'loco', '🚌': 'bus', '☰': 'menu', '⏸': 'pause', '▶': 'play', '⟲': 'left', '⟳': 'right', '🏆': 'trophy',
  '📰': 'news', '🎯': 'goal', '✕': 'close', '🔗': 'link', '＋': 'plus', '📂': 'folder', '🎓': 'cap', '💾': 'ledger', '🏘': 'town', '💰': 'money',
  '✨': 'sparkle', '⚠': 'warning', '🔧': 'wrench', '⏳': 'hourglass', '✓': 'check', '✅': 'check', '⬜': 'todo', '🟢': 'good', '🔴': 'bad',
  '🔵': 'info', '🏁': 'flag', '💀': 'skull', '⏰': 'clock', '🚪': 'door', '🙂': 'easy', '💼': 'case', '🔥': 'fire', '🏖': 'parasol',
  '🌳': 'tree', '🌲': 'pine', '🏜': 'cactus', '🌴': 'palm', '🏔': 'mountain', '⛰': 'mountain', '🏝': 'island', '✏': 'pencil', '🌊': 'wave',
  '🌾': 'grass', '🕳': 'tunnel', '🎲': 'dice', '☀': 'sun', '⛅': 'cloud', '🌧': 'rain', '⛈': 'storm', '❄': 'snow', '🎵': 'music', '🔊': 'sound', '🎥': 'camera', '⚡': 'power', '🔌': 'transformer', '🔍': 'search', '🗺': 'map', '⛏': 'coal', '🍞': 'bread', '🪚': 'saw', '🛢': 'oil', '⛽': 'refinery', '🪨': 'ore', '🔩': 'steel', '🚘': 'car', '🏢': 'office', '📜': 'contract', '🥉': 'bronze', '🥈': 'silver', '🥇': 'gold', '🔒': 'lock', '📅': 'calendar', '🚩': 'pennant', '🚈': 'catenary', '🚢': 'ship', '⚓': 'harbour', '✈': 'plane', '🛫': 'airport', '🛠': 'shipyard', '🏗': 'rig', '🟥': 'company0', '🟦': 'company1', '🟪': 'company2', '🟨': 'company3',
};

/** The companies by number: the player first. */
export const RIVAL_ICONS = ['🟥', '🟦', '🟪', '🟨'] as const;

const PATTERN = new RegExp(`(${Object.keys(EMOJI).join('|')})\\uFE0F?`, 'gu');

/** Call once at the start: tells the style sheet where the icons are. */
export function setUpIcons(): void {
  const root = document.documentElement.style;
  root.setProperty('--icons', `url("${sheet}")`);
  root.setProperty('--icon-count', String(ICON_NAMES.length));
}

export function icon(name: string): HTMLElement {
  const el = document.createElement('i');
  el.className = 'pi';
  el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('--k', String(ICON_NAMES.indexOf(name)));
  return el;
}

/** A text with its emoji turned into icons. */
export function rich(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  let from = 0;
  for (const m of text.matchAll(PATTERN)) {
    if (m.index > from) out.append(text.slice(from, m.index));
    out.append(icon(EMOJI[m[1]!]!));
    from = m.index + m[0].length;
  }
  if (from < text.length) out.append(text.slice(from));
  return out;
}

/** Turns the emoji in everything below `root` into icons. */
export function iconize(root: HTMLElement): void {
  const texts: Text[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  for (const t of texts) if (t.data.search(PATTERN) >= 0) t.replaceWith(rich(t.data));
}
