/** One view per line of the list: expressions, notes and tables. */
import type { ExprItem, Item, NoteItem, Result, TableItem } from '../engine/types';
import { COLOR_NAMES } from '../engine/types';
import { formatNumber, formatValue, numberLatex } from '../math/format';
import { textToLatex } from '../math/fromtext';
import { latexToText } from '../math/totext';
import { newColumn } from '../store';
import { h, icons, popover, toast } from './dom';
import { MathField, staticMath } from './mathfield';

export interface Host {
  /** The document changed; `quick` means more changes are coming (dragging a slider). */
  changed(quick?: boolean): void;
  select(id: string): void;
  remove(id: string): void;
  insertAfter(id: string, items: Item[], focus?: boolean): void;
  replace(id: string, items: Item[]): void;
  move(id: string, by: -1 | 1): void;
  addSliders(id: string, names: string[]): void;
  enableComplex(): void;
  startDrag(id: string, e: PointerEvent): void;
}

export interface RowView {
  item: Item; el: HTMLElement;
  update(r: Result | undefined, index: number): void;
  focus(end?: 'start' | 'end'): void;
  reflow?(): void;
  dispose?(): void;
}

const nameHtml = (n: string) => { const [a, s] = n.split('_'); return s ? `${a}_{${s}}` : a; };
export const nameLatex = (n: string) => { const [a, s] = n.split('_'); const g = a.length > 1 ? '\\' + a : a; return s ? `${g}_{${s}}` : g; };

function shell(item: Item, host: Host, icon: HTMLElement | null, body: HTMLElement) {
  const num = h('span.num');
  const tab = h('div.tab', { title: 'Drag to reorder' }, num, icon);
  tab.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('button')) host.startDrag(item.id, e); });
  const del = h('button.icon.del', { title: 'Delete', 'aria-label': 'Delete line', html: icons.close, onclick: () => host.remove(item.id) });
  const el = h('div.row.' + item.type, { 'data-id': item.id }, tab, body, del);
  return { el, num };
}

function stylePanel(item: ExprItem, host: Host, r: Result | undefined): HTMLElement {
  const box = h('div.style-panel');
  const point = r?.plots.some((p) => p.k === 'points');
  const filled = r?.plots.some((p) => p.k === 'region' || p.k === 'poly');
  const draw = () => {
    const parts: (Node | false | undefined)[] = [
      h('label.check', {}, h('input', { type: 'checkbox', checked: !item.hidden, onchange: (e: Event) => { item.hidden = !(e.target as HTMLInputElement).checked; host.changed(); } }), 'Show on graph'),
      h('div.swatches', { role: 'group', 'aria-label': 'Color' }, ...COLOR_NAMES.map((c) => h('button.swatch', { title: c === 'ink' ? 'black or white' : c, 'aria-label': c, 'aria-pressed': String(item.color === c), style: `--c:var(--curve-${c})`, onclick: () => { item.color = c; host.changed(); draw(); } }))),
      !point && h('div.segmented', { role: 'group', 'aria-label': 'Line style' }, ...(['solid', 'dashed', 'dotted'] as const).map((l) => h('button', { 'aria-pressed': String(item.line === l), onclick: () => { item.line = l; host.changed(); draw(); } }, l[0].toUpperCase() + l.slice(1)))),
      h('label.field', {}, point ? 'Size' : 'Thickness', h('input', { type: 'range', min: '1', max: '10', step: '0.5', value: String(item.width), oninput: (e: Event) => { item.width = Number((e.target as HTMLInputElement).value); host.changed(true); } })),
      h('label.field', {}, 'Opacity', h('input', { type: 'range', min: '0.1', max: '1', step: '0.05', value: String(item.opacity), oninput: (e: Event) => { item.opacity = Number((e.target as HTMLInputElement).value); host.changed(true); } })),
      filled && h('label.check', {}, h('input', { type: 'checkbox', checked: item.fill, onchange: (e: Event) => { item.fill = (e.target as HTMLInputElement).checked; host.changed(); } }), 'Shade the area'),
    ];
    box.replaceChildren(...parts.filter((p): p is Node => !!p));
  };
  draw();
  return box;
}

export class ExprRow implements RowView {
  el: HTMLElement;
  field: MathField;
  private num: HTMLElement;
  private dot: HTMLElement;
  private extra = h('div.extra');
  private kind = '';
  private result?: Result;
  private raf = 0;
  private slide?: { input: HTMLInputElement; value: () => void; play: HTMLElement };
  private quietUntil = 0;
  private timer = 0;

  constructor(public item: ExprItem, private host: Host) {
    this.dot = h('button.dot', { onclick: () => { if (this.result?.error) return; item.hidden = !item.hidden; host.changed(); } });
    let hold = 0;
    this.dot.addEventListener('pointerdown', () => (hold = window.setTimeout(() => this.openStyle(), 450)));
    for (const ev of ['pointerup', 'pointerleave']) this.dot.addEventListener(ev, () => clearTimeout(hold));
    this.dot.addEventListener('contextmenu', (e) => { e.preventDefault(); this.openStyle(); });
    const wrap = h('div.math');
    const style = h('button.icon.style', { title: 'Line style and color', 'aria-label': 'Line style and color', html: icons.style, onclick: () => this.openStyle() });
    const s = shell(item, host, this.dot, h('div.body', {}, wrap, this.extra));
    s.el.lastElementChild!.after(style);
    this.el = s.el; this.num = s.num;
    this.field = new MathField(wrap, item.latex, {
      edit: () => {
        if (this.field.latex === item.latex) return;
        item.latex = this.field.latex;
        delete item.constant;
        this.quietUntil = performance.now() + 700;
        host.changed();
      },
      enter: () => host.insertAfter(item.id, [], true),
      up: () => host.move(item.id, -1), down: () => host.move(item.id, 1),
      erase: () => { host.move(item.id, -1); host.remove(item.id); },
      focus: () => host.select(item.id),
      paste: (t) => this.paste(t),
    }, 'Expression');
    this.el.addEventListener('mousedown', (e) => {
      if (e.button || (e.target as Element).closest('button,input,.mathfield,.tab')) return;
      e.preventDefault(); this.field.focus('end');
    });
  }

  private openStyle() { popover(this.dot, stylePanel(this.item, this.host, this.result), { cls: 'padded' }); }

  /** Several lines become several expressions; a grid of numbers becomes a table. */
  private paste(text: string): boolean {
    const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (lines.length < 2 || this.item.latex.trim()) return false;
    const grid = lines.map((l) => l.trim().split(/\t|\s*,\s*|\s+/));
    const numeric = (r: string[]) => r.every((c) => c !== '' && !Number.isNaN(Number(c)));
    const data = numeric(grid[0]) ? grid : grid.slice(1);
    if (grid[0].length > 1 && data.length && data.every((r) => r.length === grid[0].length && numeric(r))) {
      this.host.replace(this.item.id, [{ id: '', type: 'table', cols: grid[0].map((_, i) => newColumn(i ? `y_{${i}}` : 'x_{1}', COLOR_NAMES[Math.max(0, i - 1) % 6], data.map((r) => textToLatex(r[i])))) }]);
    } else this.host.replace(this.item.id, lines.map((l) => ({ latex: textToLatex(l) }) as ExprItem));
    return true;
  }

  focus(end?: 'start' | 'end') { this.field.focus(end); }
  reflow() { this.field.reflow(); }
  dispose() { cancelAnimationFrame(this.raf); clearTimeout(this.timer); }

  update(r: Result | undefined, index: number) {
    this.result = r;
    const { item } = this;
    this.num.textContent = String(index + 1);
    this.dot.style.setProperty('--c', `var(--curve-${item.color})`);
    const drawable = !!r?.plots.length;
    this.dot.className = 'dot' + (r?.error ? ' err' : drawable ? (item.hidden ? ' off' : '') : ' none') + (r?.plots[0]?.k === 'points' ? ' pt' : '');
    this.dot.innerHTML = r?.error ? icons.warn : '';
    this.dot.title = r?.error ?? (item.hidden ? 'Show on graph' : 'Hide from graph');
    this.dot.setAttribute('aria-label', this.dot.title);
    this.el.classList.toggle('no-graph', !drawable);
    this.drawExtra(r);
  }

  private drawExtra(r: Result | undefined) {
    clearTimeout(this.timer);
    // Hold error text back while someone is still typing.
    const wait = this.quietUntil - performance.now();
    if (r?.error && !r.missing?.length && wait > 0) {
      this.timer = window.setTimeout(() => this.drawExtra(this.result), wait);
      if (this.kind !== 'error') { this.kind = ''; this.extra.replaceChildren(); }
      return;
    }
    const { item } = this;
    const point = r?.plots.length === 1 && r.plots[0].k === 'points' && (r.value?.ty === 'pt' || r.value?.ty === 'cx');
    const kind = r?.missing?.length ? 'missing' : r?.wantsComplex ? 'complex' : r?.error ? 'error' : r?.slider ? 'slider:' + r.slider.name : r?.fit ? 'fit' : item.constant ? 'constant' : r?.domain ? 'domain:' + r.domain : point ? 'point' : r?.value ? 'value' : '';
    if (kind.startsWith('slider') && kind === this.kind) { this.slide!.value(); return; }
    if ((kind.startsWith('domain') || kind === 'point') && kind === this.kind) { if (point) this.extra.querySelector('output')!.textContent = formatValue(r!.value!); return; }
    if (this.raf) this.stop();
    this.kind = kind;
    this.extra.replaceChildren(...this.build(r, kind));
  }

  private build(r: Result | undefined, kind: string): Node[] {
    const { item, host } = this;
    if (!r || !kind) return [];
    if (r.error) {
      const out: Node[] = [h('p.error', {}, r.error)];
      if (r.missing?.length) {
        const add = h('p.missing', {}, 'Add slider:');
        for (const m of r.missing) add.append(h('button.chip', { onclick: () => host.addSliders(item.id, [m]) }, staticMath(nameHtml(nameLatex(m)))));
        if (r.missing.length > 1) add.append(h('button.chip', { onclick: () => host.addSliders(item.id, r.missing!) }, 'all'));
        if (r.missing.includes('e')) add.append(h('span', {}, 'For Euler’s number, type “euler”.'));
        // Until typing pauses, offer sliders without calling it an error.
        out[0] = add;
      }
      if (r.wantsComplex) (r.missing?.length ? (out[0] as HTMLElement) : out[out.push(h('p.missing')) - 1] as HTMLElement).append(h('button.chip', { onclick: () => host.enableComplex() }, 'Turn on complex mode'));
      return out;
    }
    if (r.slider) return [this.slider()];
    if (r.fit) return [h('dl.fit', {}, h('dt', {}, 'R²'), h('dd', {}, formatNumber(r.fit.r2, 6)), ...r.fit.params.flatMap((p) => [h('dt', {}, staticMath(nameLatex(p.name))), h('dd', {}, formatNumber(p.value, 8))]))];
    if (item.constant) return [h('p.caption', {}, item.constant.name + (item.constant.unit === 'no unit' ? '' : `, ${item.constant.unit}`))];
    if (r.domain) {
      const d = (item.domain ??= r.domain === 't' ? { min: '0', max: '1' } : { min: '', max: '' });
      const box = (k: 'min' | 'max') => h('input.bound', { value: latexToText(d[k]), placeholder: k === 'min' ? '0' : '12pi', 'aria-label': k === 'min' ? 'Domain start' : 'Domain end', onfocus: () => host.select(item.id), oninput: (e: Event) => { d[k] = textToLatex((e.target as HTMLInputElement).value); host.changed(); } });
      return [h('div.domain', {}, box('min'), h('span', {}, '≤'), staticMath(r.domain === 't' ? 't' : '\\theta'), h('span', {}, '≤'), box('max'))];
    }
    const copy = (text: () => string) => () => { navigator.clipboard.writeText(text()).then(() => toast('Value copied'), () => {}); };
    const out = h('output', {}, formatValue(r.value!));
    if (kind === 'point') return [h('div.point', {},
      h('label.check', {}, h('input', { type: 'checkbox', checked: !!item.showLabel, onchange: (e: Event) => { item.showLabel = (e.target as HTMLInputElement).checked; host.changed(); this.kind = ''; this.update(this.result, Number(this.num.textContent) - 1); } }), 'Label'),
      item.showLabel ? h('input.label-text', { value: item.label ?? '', placeholder: 'Coordinates', 'aria-label': 'Label text', oninput: (e: Event) => { item.label = (e.target as HTMLInputElement).value; host.changed(); } }) : null, out)];
    if (!formatValue(r.value!)) return [];
    return [h('div.value', {}, h('button.result', { title: 'Copy value', onclick: copy(() => r.value!.ty === 'num' ? String(r.value!.v) : formatValue(r.value!)) }, '= ', out))];
  }

  // ---- Slider ----
  private bounds() {
    const s = (this.item.slider ??= { min: '-10', max: '10', step: '' });
    const n = (v: string, d: number) => { const x = Number(v.replace('−', '-')); return v.trim() && Number.isFinite(x) ? x : d; };
    const min = n(s.min, -10), max = Math.max(n(s.max, 10), min + 1e-9);
    const auto = 10 ** Math.floor(Math.log10((max - min) / 100));
    return { min, max, step: Math.abs(n(s.step, 0)) || auto };
  }
  /** Write a new value into the expression, as dragging or the graph would. */
  setValue(v: number) {
    const { step } = this.bounds();
    const digits = Math.max(0, Math.min(12, Math.ceil(-Math.log10(step)) + 1));
    const name = this.result?.slider?.name;
    if (!name) return;
    this.item.latex = `${nameLatex(name)}=${numberLatex(Number(v.toFixed(digits)))}`;
    this.field.latex = this.item.latex;
  }
  private slider(): HTMLElement {
    const { item, host } = this, s = this.bounds();
    const v0 = this.result!.slider!.value;
    if (v0 < s.min) item.slider!.min = String(Math.floor(v0)); 
    if (v0 > s.max) item.slider!.max = String(Math.ceil(v0));
    const input = h('input.track', { type: 'range', 'aria-label': `Value of ${this.result!.slider!.name}` }) as HTMLInputElement;
    const value = () => {
      const b = this.bounds();
      input.min = String(b.min); input.max = String(b.max); input.step = 'any';
      const v = this.result!.slider!.value;
      input.value = String(v);
      input.style.setProperty('--p', `${Math.max(0, Math.min(1, (v - b.min) / (b.max - b.min))) * 100}%`);
    };
    const set = (v: number) => { const b = this.bounds(); this.setValue(Math.max(b.min, Math.min(b.max, b.min + Math.round((v - b.min) / b.step) * b.step))); host.changed(true); };
    input.addEventListener('focus', () => host.select(item.id));
    input.addEventListener('input', () => { this.stop(); set(Number(input.value)); });
    input.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (!d) return;
      e.preventDefault();
      set(this.result!.slider!.value + d * this.bounds().step);
    });
    const bound = (k: 'min' | 'max' | 'step', label: string) => {
      const el = h('input.bound', { value: item.slider![k], placeholder: k === 'step' ? 'auto' : '', 'aria-label': label, title: label, onfocus: () => host.select(item.id), onchange: () => { item.slider![k] = el.value; value(); host.changed(); } }) as HTMLInputElement;
      return el;
    };
    const play = h('button.icon.play', { title: 'Play', 'aria-label': 'Play slider', html: icons.play, onclick: () => (this.raf ? this.stop() : this.start(set)) });
    this.slide = { input, value, play };
    value();
    return h('div.slider', {}, play, bound('min', 'Minimum'), input, bound('max', 'Maximum'), h('label.step', {}, 'step', bound('step', 'Step')));
  }
  private start(set: (v: number) => void) {
    let dir = 1, last = performance.now(), v = this.result!.slider!.value;
    this.slide!.play.innerHTML = icons.pause; this.slide!.play.title = 'Pause';
    const tick = (now: number) => {
      const b = this.bounds();
      v += (dir * (b.max - b.min) * Math.min(100, now - last)) / 4000;
      last = now;
      if (v >= b.max) { v = b.max; dir = -1; } else if (v <= b.min) { v = b.min; dir = 1; }
      set(v);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  private stop() {
    if (!this.raf) return;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.slide) { this.slide.play.innerHTML = icons.play; this.slide.play.title = 'Play'; }
  }
}

export class NoteRow implements RowView {
  el: HTMLElement;
  private num: HTMLElement;
  private area: HTMLTextAreaElement;
  constructor(public item: NoteItem, host: Host) {
    const area = (this.area = h('textarea.note-text', { rows: 1, value: item.text, placeholder: 'Write a note', 'aria-label': 'Note' }) as HTMLTextAreaElement);
    const fit = () => { area.style.height = 'auto'; area.style.height = area.scrollHeight + 'px'; };
    area.addEventListener('input', () => { item.text = area.value; fit(); host.changed(); });
    area.addEventListener('focus', () => host.select(item.id));
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); host.insertAfter(item.id, [], true); }
      if (e.key === 'Backspace' && !area.value) { e.preventDefault(); host.move(item.id, -1); host.remove(item.id); }
      if (e.key === 'ArrowUp' && !area.selectionStart) host.move(item.id, -1);
      if (e.key === 'ArrowDown' && area.selectionEnd === area.value.length) host.move(item.id, 1);
    });
    const s = shell(item, host, h('span.glyph', { html: icons.note }), h('div.body', {}, area));
    this.el = s.el; this.num = s.num;
    requestAnimationFrame(fit);
  }
  update(_: Result | undefined, i: number) { this.num.textContent = String(i + 1); }
  focus() { this.area.focus(); }
}

export class TableRow implements RowView {
  el: HTMLElement;
  private num: HTMLElement;
  private grid = h('div.grid');
  private error = h('p.error');
  private fields: MathField[][] = [];
  private heads: MathField[] = [];
  private dots: HTMLElement[] = [];
  constructor(public item: TableItem, private host: Host) {
    const s = shell(item, host, h('span.glyph', { html: icons.table }), h('div.body', {}, this.grid, this.error));
    this.el = s.el; this.num = s.num;
    this.build();
  }
  private get rows() { return Math.max(1, ...this.item.cols.map((c) => { let n = c.cells.length; while (n && !c.cells[n - 1].trim()) n--; return n; })) + 1; }

  private build() {
    const { item, host } = this, n = this.rows;
    this.grid.replaceChildren();
    this.grid.style.gridTemplateColumns = `repeat(${item.cols.length}, minmax(68px, 1fr)) 29px`;
    this.dots = [];
    this.heads = item.cols.map((c, j) => {
      const cell = h('div.th');
      this.grid.append(cell);
      const f = new MathField(cell, c.latex, {
        edit: () => { c.latex = f.latex; host.changed(); },
        enter: () => this.fields[j][0].focus('end'), down: () => this.fields[j][0].focus(), up: () => host.move(item.id, -1),
        left: () => this.heads[j - 1]?.focus('end'), right: () => this.heads[j + 1]?.focus('start'),
        erase: () => { if (j && item.cols.length > 2) { item.cols.splice(j, 1); this.build(); host.changed(); this.heads[j - 1].focus('end'); } },
        focus: () => host.select(item.id),
      }, `Heading of column ${j + 1}`);
      if (j) {
        const dot = h('button.dot', { title: 'Points and color', 'aria-label': `Style of column ${j + 1}`, onclick: () => popover(dot, this.columnPanel(j), { cls: 'padded' }) });
        cell.prepend(dot);
        this.dots[j] = dot;
      }
      return f;
    });
    this.grid.append(h('button.icon.add-col', { title: 'Add column', 'aria-label': 'Add column', html: icons.plus, onclick: () => this.addColumn() }));
    this.fields = item.cols.map(() => []);
    for (let i = 0; i < n; i++) this.addRow(i);
  }

  private addRow(i: number) {
    const { item, host } = this;
    item.cols.forEach((c, j) => {
      const cell = h('div.td');
      this.grid.append(cell);
      const go = (a: number, b: number, end: 'start' | 'end' = 'end') => this.fields[b]?.[a]?.focus(end);
      const f = new MathField(cell, c.cells[i] ?? '', {
        edit: () => {
          while (c.cells.length <= i) c.cells.push('');
          c.cells[i] = f.latex;
          if (i === this.fields[0].length - 1 && f.latex) this.addRow(i + 1);
          host.changed();
        },
        enter: () => go(i + 1, j), down: () => (i + 1 < this.fields[j].length ? go(i + 1, j) : host.move(item.id, 1)),
        up: () => (i ? go(i - 1, j) : this.heads[j].focus('end')),
        left: () => (j ? go(i, j - 1) : i ? go(i - 1, item.cols.length - 1) : undefined),
        right: () => (j + 1 < item.cols.length ? go(i, j + 1, 'start') : go(i + 1, 0, 'start')),
        erase: () => { if (item.cols.every((k) => !k.cells[i]?.trim()) && this.fields[0].length > 2) { item.cols.forEach((k) => k.cells.splice(i, 1)); this.build(); host.changed(); go(Math.max(0, i - 1), j); } },
        focus: () => host.select(item.id),
        paste: (t) => this.paste(t, i, j),
      }, `Row ${i + 1}, column ${j + 1}`);
      this.fields[j][i] = f;
    });
    this.grid.append(h('span'));
  }

  private paste(t: string, i: number, j: number): boolean {
    const grid = t.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
    if (grid.length < 2 && grid[0].length < 2) return false;
    grid.forEach((r, a) => r.forEach((v, b) => {
      while (this.item.cols.length <= j + b) this.pushColumn();
      const c = this.item.cols[j + b].cells;
      while (c.length <= i + a) c.push('');
      c[i + a] = textToLatex(v.trim());
    }));
    this.build();
    this.host.changed();
    this.fields[j][i].focus('end');
    return true;
  }
  private pushColumn() {
    const used = this.item.cols.map((c) => c.latex);
    let k = this.item.cols.length;
    while (used.includes(`y_{${k}}`)) k++;
    this.item.cols.push(newColumn(`y_{${k}}`, COLOR_NAMES[(this.item.cols.length - 1) % 6]));
  }
  private addColumn() { this.pushColumn(); this.build(); this.host.changed(); this.heads[this.heads.length - 1].focus('end'); }

  private columnPanel(j: number): HTMLElement {
    const c = this.item.cols[j], box = h('div.style-panel');
    const draw = () => box.replaceChildren(
      h('label.check', {}, h('input', { type: 'checkbox', checked: !c.hidden, onchange: (e: Event) => { c.hidden = !(e.target as HTMLInputElement).checked; this.host.changed(); } }), 'Show points'),
      h('label.check', {}, h('input', { type: 'checkbox', checked: c.line, onchange: (e: Event) => { c.line = (e.target as HTMLInputElement).checked; this.host.changed(); } }), 'Connect with lines'),
      h('div.swatches', { role: 'group', 'aria-label': 'Color' }, ...COLOR_NAMES.map((k) => h('button.swatch', { 'aria-label': k, 'aria-pressed': String(c.color === k), style: `--c:var(--curve-${k})`, onclick: () => { c.color = k; this.host.changed(); draw(); } }))));
    draw();
    return box;
  }

  reflow() { [...this.heads, ...this.fields.flat()].forEach((f) => f.reflow()); }
  update(r: Result | undefined, index: number) {
    this.num.textContent = String(index + 1);
    this.item.cols.forEach((c, j) => {
      const d = this.dots[j];
      if (d) { d.style.setProperty('--c', `var(--curve-${c.color})`); d.className = 'dot pt' + (c.hidden ? ' off' : ''); }
      const comp = r?.cols?.[j]?.computed;
      this.fields[j]?.forEach((f, i) => {
        const cell = f.el.parentElement!;
        cell.classList.toggle('computed', !!comp);
        cell.dataset.value = comp && i < comp.length && Number.isFinite(comp[i]) ? formatNumber(comp[i], 6) : '';
      });
    });
    this.error.textContent = r?.error ?? '';
  }
  focus(end?: 'start' | 'end') { end === 'end' ? this.fields[0][this.fields[0].length - 1].focus('end') : this.heads[0].focus('end'); }
}
