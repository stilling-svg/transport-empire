/** Bottom tool bar, within thumb reach, plus a one-line hint above it. */

import { iconize, rich } from './icons.ts';

export type Tool = 'view' | 'road' | 'busstop' | 'truckstop' | 'depot' | 'tunnel' | 'rail' | 'station' | 'raildepot' | 'siding' | 'bridge' | 'signal' | 'power' | 'transformer' | 'wires' | 'harbour' | 'shipyard' | 'airport' | 'headquarters' | 'demolish';
export type Mode = 'road' | 'rail' | 'power' | 'ship' | 'air';

const TOOLS: Array<{ id: Tool; label: string; icon: string; modes?: Mode[] }> = [
  { id: 'view', label: 'View', icon: '✋' },
  { id: 'road', label: 'Road', icon: '🛣', modes: ['road'] },
  { id: 'busstop', label: 'Bus stop', icon: '🚏', modes: ['road'] },
  { id: 'truckstop', label: 'Freight', icon: '📦', modes: ['road'] },
  { id: 'depot', label: 'Depot', icon: '🏠', modes: ['road'] },
  { id: 'rail', label: 'Track', icon: '🛤', modes: ['rail'] },
  { id: 'station', label: 'Station', icon: '🚉', modes: ['rail'] },
  { id: 'siding', label: 'Passing track', icon: '🔀', modes: ['rail'] },
  { id: 'bridge', label: 'Bridge', icon: '🌉', modes: ['rail'] },
  { id: 'signal', label: 'Signal', icon: '🚦', modes: ['rail'] },
  { id: 'raildepot', label: 'Train depot', icon: '🏭', modes: ['rail'] },
  { id: 'tunnel', label: 'Tunnel', icon: '🕳', modes: ['road', 'rail'] },
  { id: 'power', label: 'Power line', icon: '⚡', modes: ['power'] },
  { id: 'transformer', label: 'Transformer', icon: '🔌', modes: ['power'] },
  { id: 'wires', label: 'Rail wires', icon: '🚈', modes: ['power'] },
  { id: 'harbour', label: 'Harbour', icon: '⚓', modes: ['ship'] },
  { id: 'shipyard', label: 'Shipyard', icon: '🛠', modes: ['ship'] },
  { id: 'airport', label: 'Airport', icon: '🛫', modes: ['air'] },
  { id: 'demolish', label: 'Remove', icon: '✖' },
];

/** What the button at the left switches between. */
const MODES: ReadonlyArray<{ id: Mode; label: string; icon: string }> = [
  { id: 'road', label: 'Road', icon: '🚗' },
  { id: 'rail', label: 'Rail', icon: '🚂' },
  { id: 'power', label: 'Power', icon: '⚡' },
  { id: 'ship', label: 'Ships', icon: '🚢' },
  { id: 'air', label: 'Planes', icon: '✈' },
];

const HINTS: Record<Tool, string> = {
  view: 'Drag to move · pinch to zoom · twist or ⟲ ⟳ to rotate · tap to inspect',
  road: 'Drag to build a road, or tap a tile for arrows · two fingers to move',
  busstop: 'Bus stop for passengers and mail · tap a straight road or a road end · hold to see what it reaches',
  truckstop: 'Loading bay for freight · tap a straight road or a road end · hold to see what it reaches',
  depot: 'Tap an empty tile next to a road to build a depot',
  rail: 'Drag to lay track, or tap a tile for arrows · cross roads straight over',
  station: 'Drag 2–6 tiles in a line (empty land or track) for a station · drag on from a platform, or tap the tile after it, to make it longer',
  siding: 'Drag along a straight track to lay a second one beside it, where trains can pass each other',
  bridge: 'Drag straight across a track or road · the ramps are added for you, so trains pass above and below',
  signal: 'Tap straight track before a switch or crossing · tap again to turn the signal round, once more for both ways',
  raildepot: 'Tap an empty tile at the end of a track to build a train depot',
  tunnel: 'Drag from the foot of a hill towards the other side · the exit is found for you',
  power: 'Drag from a power station to a town · goes over roads, track, woods and water',
  transformer: 'Tap a power line on open land · needed to supply more than one town',
  wires: 'Tap a track to put wires over all of it, or drag along a part · for electric locomotives (from 1940)',
  harbour: 'Tap the coast of the sea or a lake · beside a bus stop or station they become one · hold to see what it reaches',
  shipyard: 'Tap the coast of the sea or a lake · ships are bought and serviced here',
  airport: 'Tap empty land near a town (6 × 3 tiles, from 1935) · beside a bus stop or station they become one · hold to see what it reaches',
  headquarters: 'Tap level, empty land for your headquarters · 2 × 2 tiles · free, and you can move it later',
  demolish: 'Drag over your roads, track, tunnels, stops, harbours, airports, depots or power lines to remove them',
};

export class Toolbar {
  private readonly buttons = new Map<Tool, HTMLButtonElement>();
  private readonly undoButton: HTMLButtonElement;
  private readonly hint: HTMLElement;
  private tool: Tool = 'view';
  private mode: Mode = 'road';
  private readonly modeButton: HTMLButtonElement;
  private hintTimer = 0;

  constructor(root: HTMLElement, onTool: (tool: Tool) => void, onUndo: () => void) {
    root.innerHTML = `
      <div class="hintrow">
        <div class="hint" id="hint"></div>
        <button type="button" class="undo" id="undo" aria-label="Undo" title="Undo" disabled><span class="icon">↶</span></button>
      </div>
      <div class="tools">
        <button type="button" class="tool mode" id="mode"><span class="icon">🚗</span><span>Road</span></button>
        ${TOOLS.map(
          (t) =>
            `<button type="button" class="tool" data-tool="${t.id}"><span class="icon">${t.icon}</span><span>${t.label}</span></button>`,
        ).join('')}
      </div>
    `;
    iconize(root);
    this.hint = root.querySelector('#hint')!;
    this.undoButton = root.querySelector('#undo')!;
    for (const b of root.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) {
      const id = b.dataset.tool as Tool;
      this.buttons.set(id, b);
      b.addEventListener('click', () => onTool(id));
    }
    this.undoButton.addEventListener('click', onUndo);
    this.modeButton = root.querySelector('#mode')!;
    this.modeButton.addEventListener('click', () => {
      const next = MODES[(MODES.findIndex((m) => m.id === this.mode) + 1) % MODES.length]!;
      this.setMode(next.id);
      // A tool from the other mode makes no sense any more.
      const info = TOOLS.find((t) => t.id === this.tool);
      if (info?.modes && !info.modes.includes(this.mode)) onTool('view');
      // Lines come first here.
      if (this.mode === 'power') onTool('power');
      if (this.mode === 'ship') onTool('harbour');
      if (this.mode === 'air') onTool('airport');
    });
    this.setMode('road');
    this.setTool('view');
  }

  /** Where the map ends above the hint, in screen pixels. */
  get top(): number {
    return this.hint.getBoundingClientRect().top;
  }

  get current(): Tool {
    return this.tool;
  }

  /** Whether the bar shows the tools for roads, railways, power, ships or planes. */
  get currentMode(): Mode {
    return this.mode;
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    for (const [id, b] of this.buttons) b.classList.toggle('active', id === tool);
    this.showHint(HINTS[tool]);
  }

  /** Switches the tool bar between road tools (🚗), rail tools (🚂), power lines (⚡), ships (🚢) and planes (✈). */
  setMode(mode: Mode): void {
    this.mode = mode;
    const m = MODES.find((x) => x.id === mode)!;
    this.modeButton.innerHTML = `<span class="icon">${m.icon}</span><span>${m.label}</span>`;
    iconize(this.modeButton);
    for (const t of TOOLS) {
      const b = this.buttons.get(t.id);
      if (b) b.hidden = t.modes !== undefined && !t.modes.includes(mode);
    }
  }

  setUndoEnabled(enabled: boolean): void {
    this.undoButton.disabled = !enabled;
  }

  /** Shows a hint; a temporary one returns to the tool's default after a few seconds. */
  showHint(text: string, kind: 'info' | 'ok' | 'error' = 'info', temporary = false): void {
    window.clearTimeout(this.hintTimer);
    this.hint.replaceChildren(rich(text));
    this.hint.dataset.kind = kind;
    if (temporary) {
      this.hintTimer = window.setTimeout(() => this.showHint(HINTS[this.tool]), 3500);
    }
  }
}
