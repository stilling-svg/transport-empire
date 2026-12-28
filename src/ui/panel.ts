/** A sheet of paper above the tool bar with info and actions for what was tapped. */
import { rich } from './icons.ts';

export interface PanelAction {
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}

export interface PanelContent {
  title: string;
  lines?: string[];
  /** Something drawn, between the lines and the table. */
  chart?: HTMLElement;
  /** Figures in columns; the first cell of each row is its name and the last row the total (unless `total` is false). */
  table?: { head: string[]; rows: string[][]; total?: boolean };
  actions?: PanelAction[];
  /** Shows the actions as a grid of icons (the ☰ menu). */
  grid?: boolean;
  /** The actions are news stories: long texts over the full width. */
  stories?: boolean;
  /** Called when the player closes the card with ✕. */
  onClose?: () => void;
}

function element(tag: string, className: string, text = ''): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.append(rich(text));
  return el;
}

export class Panel {
  private readonly root: HTMLElement;
  private title = '';

  constructor(root: HTMLElement) {
    this.root = root;
    this.hide();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Where the panel begins, in pixels from the top of the screen. */
  get top(): number {
    return this.root.getBoundingClientRect().top;
  }

  show(content: PanelContent): void {
    // The same sheet with new figures stays where it was scrolled to.
    const scroll = !this.root.hidden && this.title === content.title ? this.root.scrollTop : 0;
    this.title = content.title;
    this.root.replaceChildren();
    const head = element('div', 'panel-head');
    const close = element('button', 'close', '✕') as HTMLButtonElement;
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => {
      this.hide();
      content.onClose?.();
    });
    head.append(element('strong', '', content.title), close);
    this.root.append(head);

    for (const line of content.lines ?? []) this.root.append(element('div', 'panel-line', line));
    if (content.chart) this.root.append(content.chart);
    if (content.table) {
      const table = element('table', `panel-table${content.table.total === false ? ' plain' : ''}`);
      const row = (cells: string[], tag: string): void => {
        const tr = document.createElement('tr');
        cells.forEach((c, k) => {
          const cell = element(tag, c.startsWith('-') ? 'minus' : '', c);
          if (k === 0 && tag === 'td') cell.className = 'name';
          tr.append(cell);
        });
        table.append(tr);
      };
      row(content.table.head, 'th');
      for (const r of content.table.rows) row(r, 'td');
      this.root.append(table);
    }
    if (content.actions?.length) {
      const row = element('div', `panel-actions${content.grid ? ' grid' : content.stories ? ' stories' : ''}`);
      for (const a of content.actions) {
        const b = element('button', a.primary ? 'primary' : '') as HTMLButtonElement;
        b.type = 'button';
        // "Name · details" becomes a row with the details in small print.
        const [name, ...details] = a.label.split(' · ');
        if (details.length > 0) {
          b.classList.add('entry');
          b.append(element('span', 'entry-name', name), element('span', 'entry-note', details.join(' · ')));
        } else {
          const label = element('span', 'label', a.label);
          // In the grid the icon stands above the text.
          const first = label.firstElementChild;
          if (content.grid && first) b.append(first);
          b.append(label);
        }
        b.disabled = !!a.disabled;
        b.addEventListener('click', a.onClick);
        row.append(b);
      }
      this.root.append(row);
    }
    this.root.hidden = false;
    this.root.scrollTop = scroll;
  }

  hide(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }
}
