import '@fontsource-variable/source-sans-3';
import '@fontsource/stix-two-text/400.css';
import '@fontsource/stix-two-text/400-italic.css';
import '@edtr-io/mathquill/build/mathquill.css';
import './style.css';
import { analyze } from './engine/analyze';
import { COLOR_NAMES, type ColorName, type Doc, type ExprItem, type Item, type Plot, type Result } from './engine/types';
import { Graph, type Palette } from './graph/graph';
import { numberLatex } from './math/format';
import type { Pt } from './math/runtime';
import { parseLatex, idName } from './math/nodes';
import { History, blankDoc, decodeDoc, encodeDoc, newColumn, newExpr, readDoc, saves, uid } from './store';
import { constantsPanel } from './ui/constants-panel';
import { h, icons, isMac, menu, mod, popover, toast } from './ui/dom';
import { keypad } from './ui/keypad';
import { forgetField, lastField } from './ui/mathfield';
import { ExprRow, NoteRow, TableRow, nameLatex, type Host, type RowView } from './ui/rows';
import { settingsPanel } from './ui/settings-panel';

// ---- Layout ----
const list = h('div.list', { role: 'list', 'aria-label': 'Expressions' });
const tail = h('button.tail', { 'aria-label': 'Add an expression', onclick: () => appendExpr() });
const canvas = h('canvas', { 'aria-label': 'Graph', role: 'img' }) as HTMLCanvasElement;
const title = h('input.title', { placeholder: 'Untitled graph', 'aria-label': 'Graph title', maxLength: 200 }) as HTMLInputElement;
const btn = (icon: string, label: string, run: (e: MouseEvent) => void, cls = '') => h('button.icon' + cls, { title: label, 'aria-label': label.replace(/ \(.*/, ''), html: icon, onclick: run });

const addBtn = btn(icons.plus, 'Add a line', () => menu(addBtn, [
  { label: 'Expression', icon: icons.fx, run: () => insertAfter(selected, [newExpr('', nextColor())], true) },
  { label: 'Note', icon: icons.note, run: () => insertAfter(selected, [{ id: uid(), type: 'note', text: '' }], true) },
  { label: 'Table', icon: icons.table, run: addTable },
]));
const undoBtn = btn(icons.undo, `Undo (${mod}Z)`, () => restore(history.undo()));
const redoBtn = btn(icons.redo, `Redo (${isMac ? '⇧⌘Z' : 'Ctrl+Y'})`, () => restore(history.redo()));
const constBtn = h('button.const-btn', { title: `Search physical constants (${mod}K)`, onclick: () => openConstants() }, h('span.sym', { 'aria-hidden': 'true' }, 'ħ'), 'Constants');
const themeBtn = btn('', 'Switch theme', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true));
const settingsBtn = btn(icons.settings, 'Graph settings', () => popover(settingsBtn, settingsPanel(doc.settings, graph, () => changed()), { cls: 'padded' }));
const fileBtn = h('button.plain', { onclick: () => fileMenu() }, 'File');
const showList = btn(icons.right, 'Show expressions', () => collapse(false), '.show-list');
const padBtn = btn(icons.keypad, 'Show or hide the keypad', () => { document.body.classList.toggle('pad'); }, '.pad-btn');

document.querySelector('#app')!.append(
  h('header', {}, title, fileBtn, h('button.plain', { onclick: share }, 'Copy link'), themeBtn),
  h('main', {},
    h('aside', {},
      h('div.toolbar', {}, addBtn, constBtn, h('span.grow'), undoBtn, redoBtn, btn(icons.left, 'Hide expressions', () => collapse(true))),
      h('div.scroll', {}, list, tail)),
    h('div.paper', {}, canvas, showList,
      h('div.graph-tools', {}, settingsBtn, h('div.stack', {}, btn(icons.plus, 'Zoom in', () => graph.zoom(0.5)), btn(icons.minus, 'Zoom out', () => graph.zoom(2))), btn(icons.home, 'Default view', () => graph.home())),
      padBtn)),
  keypad(() => appendExpr()));

// ---- State ----
let doc: Doc;
let docId = '';
let selected: string | null = null;
let rows: RowView[] = [];
let results = new Map<string, Result>();
let pending = 0, saveTimer = 0;

const graph = new Graph(canvas, {
  view: (v) => { if (doc) { doc.view = v; save(); } },
  select: (id) => { if (id) { select(id); rows.find((r) => r.item.id === id)?.el.scrollIntoView({ block: 'nearest' }); } else { select(null); (document.activeElement as HTMLElement | null)?.blur(); } },
  dragPoint: movePoint,
  dragEnd: () => history.commit(),
  savePoint,
});
const history = new History(() => JSON.stringify({ items: doc.items, settings: doc.settings, title: doc.title }), () => {
  (undoBtn as HTMLButtonElement).disabled = !history.canUndo;
  (redoBtn as HTMLButtonElement).disabled = !history.canRedo;
});

const host: Host = {
  changed, select, remove, insertAfter, replace,
  move: (id, by) => rows[rows.findIndex((r) => r.item.id === id) + by]?.focus(by < 0 ? 'end' : 'start'),
  addSliders: (id, names) => { insertAfter(id, names.map((n) => newExpr(`${nameLatex(n)}=1`, nextColor()))); toast(names.length > 1 ? 'Sliders added' : 'Slider added'); },
  enableComplex: () => { doc.settings.complex = true; changed(); toast('Complex mode is on. Change it in graph settings.'); },
  startDrag,
};

const view = (item: Item): RowView => (item.type === 'expr' ? new ExprRow(item, host) : item.type === 'note' ? new NoteRow(item, host) : new TableRow(item, host));

function openDoc(d: Doc, id: string) {
  doc = d; docId = id;
  title.value = d.title;
  saves.setCurrent(id);
  rebuild();
  graph.setView(d.view, false);
  history.reset();
}
function rebuild() {
  rows.forEach((r) => r.dispose?.());
  forgetField();
  rows = doc.items.map(view);
  list.replaceChildren(...rows.map((r) => r.el));
  rows.forEach((r) => r.reflow?.());
  if (selected && !doc.items.some((i) => i.id === selected)) selected = null;
  refresh();
}
function refresh() {
  cancelAnimationFrame(pending);
  pending = 0;
  document.body.classList.toggle('complex', doc.settings.complex);
  results = analyze(doc.items, doc.settings).results;
  rows.forEach((r, i) => { r.update(results.get(r.item.id), i); r.el.classList.toggle('selected', r.item.id === selected); });
  graph.setScene({ items: doc.items, results, settings: doc.settings, selected });
}
/** Recalculate at most once per frame however fast changes arrive. */
function changed(quick = false) {
  pending ||= requestAnimationFrame(refresh);
  history.touch(quick ? 800 : 500);
  save();
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 400);
}
function saveNow() {
  clearTimeout(saveTimer);
  const empty = !doc.title && doc.items.every((i) => (i.type === 'expr' ? !i.latex : i.type === 'note' && !i.text));
  // Blank graphs aren't worth listing, but clearing a saved one must stick.
  if (empty && !saves.load(docId)) return;
  if (!saves.save(docId, doc)) toast("This graph is too large to save in the browser. Use File, then Save to file.");
}
addEventListener('pagehide', saveNow);

function select(id: string | null) {
  if (id === selected) return;
  selected = id;
  rows.forEach((r) => r.el.classList.toggle('selected', r.item.id === id));
  graph.setScene({ items: doc.items, results, settings: doc.settings, selected });
}
const nextColor = (): ColorName => {
  const last = [...doc.items].reverse().find((i): i is ExprItem => i.type === 'expr' && !!i.latex);
  return last ? COLOR_NAMES[(COLOR_NAMES.indexOf(last.color) + 1) % COLOR_NAMES.length] : 'red';
};

function insertAfter(id: string | null, items: Item[], focus = false) {
  if (!items.length) items = [newExpr('', nextColor())];
  const at = id ? doc.items.findIndex((i) => i.id === id) + 1 : 0;
  const i = at || doc.items.length;
  const added = items.map(view);
  doc.items.splice(i, 0, ...items);
  rows.splice(i, 0, ...added);
  added.forEach((r, k) => { list.insertBefore(r.el, list.children[i + k] ?? null); r.reflow?.(); });
  changed();
  if (focus) { added[0].focus('start'); added[0].el.scrollIntoView({ block: 'nearest' }); }
}
function replace(id: string, items: Item[]) {
  const full = items.map((i) => (i.type === 'table' ? { ...i, id: uid() } : newExpr((i as ExprItem).latex, nextColor())));
  full.forEach((i, k) => i.type === 'expr' && (i.color = COLOR_NAMES[(COLOR_NAMES.indexOf(i.color) + k) % 6]));
  insertAfter(id, full);
  remove(id);
  rows.find((r) => r.item.id === full[full.length - 1].id)?.focus('end');
}
function remove(id: string) {
  const i = doc.items.findIndex((x) => x.id === id);
  if (i < 0) return;
  const had = rows[i].el.contains(document.activeElement);
  rows[i].dispose?.();
  if (rows[i].el.contains(lastField?.el ?? null)) forgetField();
  rows[i].el.remove();
  rows.splice(i, 1);
  doc.items.splice(i, 1);
  if (!rows.length) insertAfter(null, [newExpr()], had);
  else if (had) rows[Math.min(i, rows.length - 1)].focus('end');
  changed();
}
function appendExpr() {
  const last = rows[rows.length - 1];
  if (last?.item.type === 'expr' && !last.item.latex) last.focus('end');
  else insertAfter(last?.item.id ?? null, [], true);
}
function addTable() {
  const names = new Set(doc.items.flatMap((i) => (i.type === 'table' ? i.cols.map((c) => c.latex) : [])));
  let n = 1;
  while (names.has(`x_{${n}}`) || names.has(`y_{${n}}`)) n++;
  insertAfter(selected, [{ id: uid(), type: 'table', cols: [newColumn(`x_{${n}}`, 'red'), newColumn(`y_{${n}}`, nextColor())] }]);
  const at = doc.items.findIndex((i) => i.id === selected);
  rows[at < 0 ? rows.length - 1 : at + 1]?.focus('end');
}

function startDrag(id: string, e: PointerEvent) {
  const row = rows.find((r) => r.item.id === id)!;
  const y0 = e.clientY;
  let on = false;
  const move = (ev: PointerEvent) => {
    if (!on && Math.abs(ev.clientY - y0) < 5) return;
    on = true;
    row.el.classList.add('dragging');
    const over = rows.find((r) => r !== row && (() => { const b = r.el.getBoundingClientRect(); return ev.clientY > b.top && ev.clientY < b.bottom; })());
    if (!over) return;
    const a = rows.indexOf(row), b = rows.indexOf(over), box = over.el.getBoundingClientRect();
    if (a < b ? ev.clientY < box.top + box.height / 2 : ev.clientY > box.top + box.height / 2) return;
    rows.splice(a, 1); rows.splice(b, 0, row);
    doc.items = rows.map((r) => r.item);
    list.insertBefore(row.el, rows[b + 1]?.el ?? null);
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); row.el.classList.remove('dragging'); on ? changed() : row.focus('end'); };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  e.preventDefault();
}

/** Keep a point found on the graph as its own line, below the line it came from. */
function savePoint(p: Pt) {
  const x = numberLatex(p.x), y = numberLatex(p.y);
  const item = newExpr(p.complex ? `${x}${y.startsWith('-') ? '' : '+'}${y}i` : `\\left(${x},${y}\\right)`, nextColor());
  insertAfter(selected, [item]);
  select(item.id);
  if (document.body.classList.contains('collapsed')) return toast('Point added to the list');
  const row = rows.find((r) => r.item.id === item.id)!;
  row.focus('end');
  row.el.scrollIntoView({ block: 'nearest' });
}

/** A dragged point writes back to its sliders or its own coordinates. */
function movePoint(id: string, x: number, y: number) {
  const row = rows.find((r) => r.item.id === id);
  const plot = results.get(id)?.plots[0] as Extract<Plot, { k: 'points' }> | undefined;
  if (!(row instanceof ExprRow) || !plot?.drag) return;
  const unit = [doc.view.ux, doc.view.uy], at = [x, y];
  const lit: (string | null)[] = [null, null];
  plot.drag.forEach((d, i) => {
    if (!d) return;
    const digits = Math.max(0, Math.min(12, Math.ceil(-Math.log10(unit[i]))));
    // Settle on whole gridlines when close to them.
    const big = 10 ** Math.ceil(Math.log10(unit[i] * 20)), near = Math.round(at[i] / big) * big;
    const v = Math.abs(near - at[i]) < 4 * unit[i] ? near : at[i];
    if (d === 'literal') lit[i] = String(Number(v.toFixed(digits)));
    else rows.find((r): r is ExprRow => r instanceof ExprRow && results.get(r.item.id)?.slider?.name === d.slider)?.setValue(v);
  });
  if (plot.complex && (lit[0] !== null || lit[1] !== null)) {
    const part = (i: number) => lit[i] ?? nameLatex((plot.drag![i] as { slider: string }).slider);
    const im = part(1), head = /^[^=]*=/.exec(row.item.latex)?.[0] ?? '';
    row.item.latex = `${head}${part(0)}${im.startsWith('-') ? '' : '+'}${im}i`;
    row.field.latex = row.item.latex;
  } else if (lit[0] !== null || lit[1] !== null) {
    const m = /^(.*?\\left\()([^,]*),([^,]*)(\\right\))$/.exec(row.item.latex) ?? /^(.*?\()([^,]*),([^,]*)(\))$/.exec(row.item.latex);
    if (m) { row.item.latex = `${m[1]}${lit[0] ?? m[2]},${lit[1] ?? m[3]}${m[4]}`; row.field.latex = row.item.latex; }
  }
  if (selected !== id) select(id);
  changed(true);
}

// ---- Constants ----
let closeConstants: (() => void) | null = null;
function openConstants() {
  if (closeConstants) return closeConstants();
  const panel = constantsPanel({
    insert: (latex) => {
      closeConstants?.();
      if (!lastField || !lastField.el.isConnected) appendExpr();
      lastField!.focus();
      lastField!.write(latex);
    },
    define: (c, v, latex) => {
      closeConstants?.();
      const taken = new Set(doc.items.flatMap((i) => { const r = i.type === 'expr' ? parseLatex(i.latex) : []; return r[0]?.t === 'id' ? [idName(r[0])] : []; }));
      const n = parseLatex(c.symbol)[0] as { v: string; sub?: string; t: 'id' };
      let sym = c.symbol;
      for (let k = 2; taken.has(idName(parseLatex(sym)[0] as typeof n)); k++) sym = nameLatex(`${n.v}_${n.sub ?? ''}${k}`);
      const item = { ...newExpr(`${sym}=${latex}`, nextColor()), constant: { name: c.name, unit: v.unit } };
      const cur = doc.items.find((i) => i.id === selected);
      insertAfter(selected, [item]);
      if (cur?.type === 'expr' && !cur.latex) remove(cur.id);
      select(item.id);
      rows.find((r) => r.item.id === item.id)?.el.scrollIntoView({ block: 'nearest' });
    },
  });
  closeConstants = popover(constBtn, panel.el, { cls: 'const-pop', onclose: () => (closeConstants = null) });
  panel.focus();
}

// ---- File, sharing, theme ----
function fresh() { openDoc(blankDoc(graph.defaultView()), uid()); rows[0].focus(); }
function download(blob: Blob, ext: string) {
  const a = h('a', { href: URL.createObjectURL(blob), download: (doc.title.trim().replace(/[^\w -]+/g, '') || 'graph') + ext }) as HTMLAnchorElement;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function fileMenu() {
  menu(fileBtn, [
    { label: 'New graph', run: () => { saveNow(); fresh(); } },
    { label: 'Open recent…', run: openRecent },
    { label: 'Open from file…', run: () => {
      const i = h('input', { type: 'file', accept: '.json,application/json' }) as HTMLInputElement;
      i.onchange = async () => { try { saveNow(); openDoc(readDoc(JSON.parse(await i.files![0].text()), graph.defaultView()), uid()); save(); } catch { toast("That file isn't a saved graph."); } };
      i.click();
    } },
    null,
    { label: 'Save to file', run: () => download(new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' }), '.json') },
    { label: 'Save image', run: async () => { const b = await graph.toBlob(); if (b) download(b, '.png'); } },
  ]);
}
function openRecent() {
  saveNow();
  const box = h('div.recent');
  const draw = () => {
    const all = saves.list();
    box.replaceChildren(h('h3', {}, 'Recent graphs'), ...(all.length ? all.map((s) => h('div.saved', {},
      h('button', { disabled: s.id === docId, onclick: () => { const d = saves.load(s.id); if (!d) return toast('That graph is no longer stored in this browser.'); close(); openDoc(readDoc(d, graph.defaultView()), s.id); } },
        h('span', {}, s.title || 'Untitled graph'), h('small', {}, s.id === docId ? 'Open now' : new Date(s.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))),
      s.id !== docId ? h('button.icon', { title: 'Delete', 'aria-label': `Delete ${s.title || 'Untitled graph'}`, html: icons.close, onclick: () => { saves.remove(s.id); draw(); } }) : null))
      : [h('p.empty', {}, 'Graphs save themselves in this browser as you work, and appear here.')]));
  };
  draw();
  const close = popover(fileBtn, box, { cls: 'padded' });
}
async function share() {
  const url = `${location.origin}${location.pathname}#g=${await encodeDoc(doc)}`;
  try { await navigator.clipboard.writeText(url); toast('Link copied. It contains the whole graph.'); }
  catch { location.hash = url.split('#')[1]; toast('The link is in the address bar.'); }
}
async function fromHash(): Promise<boolean> {
  const m = /^#g=(.+)$/.exec(location.hash);
  if (!m) return false;
  window.history.replaceState(null, '', location.pathname + location.search);
  try { openDoc(readDoc(await decodeDoc(m[1]), graph.defaultView()), uid()); save(); return true; }
  catch { toast("That link is damaged, so the graph couldn't be opened."); return false; }
}
addEventListener('hashchange', () => { saveNow(); void fromHash(); });

function setTheme(t: string, keep = false) {
  const root = document.documentElement;
  root.dataset.theme = t;
  if (keep) try { localStorage.setItem('calc:theme', t); } catch { /* private mode */ }
  const css = getComputedStyle(root), v = (n: string) => css.getPropertyValue(n).trim();
  const palette: Palette = {
    paper: v('--paper'), minor: v('--grid-minor'), major: v('--grid-major'), axis: v('--axis'), text: v('--axis-text'), poi: v('--poi'), chip: v('--raised'), chipText: v('--ink'), chipLine: v('--line'),
    curves: Object.fromEntries(COLOR_NAMES.map((c) => [c, v(`--curve-${c}`)])) as Record<ColorName, string>,
  };
  graph.setPalette(palette);
  const to = t === 'dark' ? 'light' : 'dark';
  themeBtn.innerHTML = t === 'dark' ? icons.sun : icons.moon;
  themeBtn.title = `Switch to ${to} mode`;
  themeBtn.setAttribute('aria-label', themeBtn.title);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { let set = null; try { set = localStorage.getItem('calc:theme'); } catch { /* private mode */ } if (!set) setTheme(e.matches ? 'dark' : 'light'); });

function collapse(on: boolean) { document.body.classList.toggle('collapsed', on); }
function restore(s: string | null) {
  if (!s) return;
  const at = rows.findIndex((r) => r.item.id === selected);
  Object.assign(doc, JSON.parse(s));
  title.value = doc.title;
  rebuild();
  save();
  if (at >= 0) rows[Math.min(at, rows.length - 1)].focus('end');
}

title.addEventListener('input', () => { doc.title = title.value; history.touch(); save(); });
title.addEventListener('keydown', (e) => { if (e.key === 'Enter') title.blur(); });
document.addEventListener('keydown', (e) => {
  if (!(isMac ? e.metaKey : e.ctrlKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); e.stopPropagation(); restore(e.shiftKey ? history.redo() : history.undo()); }
  else if (k === 'y' && !isMac) { e.preventDefault(); restore(history.redo()); }
  else if (k === 'k') { e.preventDefault(); openConstants(); }
}, true);

// ---- Start ----
setTheme(document.documentElement.dataset.theme || 'light');
void (async () => {
  if (await fromHash()) return;
  const id = saves.current(), d = id && saves.load(id);
  if (id && d) openDoc(readDoc(d, graph.defaultView()), id); else fresh();
})();
// Typeset widths depend on the math font.
void document.fonts.ready.then(() => { rows.forEach((r) => r.reflow?.()); graph.draw(); });
