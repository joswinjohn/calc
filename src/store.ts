/** Document model, saving, sharing and undo. */
import { COLOR_NAMES, type ColorName, type Column, type Doc, type ExprItem, type Item, type Settings, type TableItem, type View } from './engine/types';
import { EULER_TEX } from './math/names';
import { cleanLatex } from './ui/mathfield';

let n = 0;
export const uid = () => Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 5);

export const newExpr = (latex = '', color: ColorName = 'red'): ExprItem => ({ id: uid(), type: 'expr', latex, color, hidden: false, line: 'solid', width: 2.5, opacity: 1, fill: true });
export const newColumn = (latex: string, color: ColorName, cells: string[] = []): Column => ({ latex, cells, color, hidden: false, line: false });
export const defaultSettings = (): Settings => ({ degrees: false, complex: false, grid: 'cartesian', axes: true, numbers: true, minor: true, xLabel: '', yLabel: '' });
export const blankDoc = (view: View): Doc => ({ v: DOC_VERSION, title: '', items: [newExpr()], settings: defaultSettings(), view });

const DOC_VERSION = 2;
/** Before version 2 a plain e was Euler's number and tau was 2pi. */
export const upgradeLatex = (s: string) =>
  s.replace(/\\(?:operatorname|mathrm|mathbf)\{[^}]*\}|_\{[^}]*\}|_.|(\\tau(?![a-zA-Z])|\\[a-zA-Z]+|e)(?!_)/g, (m, name) =>
    name === 'e' ? EULER_TEX : name === '\\tau' ? '\\left(2\\pi\\right)' : m);

/** Rebuild a document from untrusted JSON, keeping only what we recognise. */
export function readDoc(raw: any, view: View): Doc {
  const old = !(raw?.v >= 2), tex = (v: unknown) => { const s = cleanLatex(str(v)); return old ? upgradeLatex(s) : s; };
  const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
  const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  const color = (v: unknown): ColorName => (COLOR_NAMES.includes(v as ColorName) ? (v as ColorName) : 'red');
  const items: Item[] = (Array.isArray(raw?.items) ? raw.items : []).slice(0, 500).map((i: any): Item => {
    const id = uid();
    if (i?.type === 'note') return { id, type: 'note', text: str(i.text) };
    if (i?.type === 'table') return { id, type: 'table', cols: (Array.isArray(i.cols) ? i.cols : []).slice(0, 30).map((c: any) => ({ latex: tex(c?.latex), cells: (Array.isArray(c?.cells) ? c.cells : []).slice(0, 2000).map(tex), color: color(c?.color), hidden: !!c?.hidden, line: !!c?.line })) } satisfies TableItem;
    const trio = (o: any, k: string[]) => (o && typeof o === 'object' ? Object.fromEntries(k.map((p) => [p, (k.length === 2 && k[1] === 'max' ? tex(o[p]) : str(o[p])).slice(0, 200)])) : undefined);
    return {
      ...newExpr(tex(i?.latex), color(i?.color)), id, hidden: !!i?.hidden,
      line: ['solid', 'dashed', 'dotted'].includes(i?.line) ? i.line : 'solid', width: num(i?.width, 2.5, 0.5, 20), opacity: num(i?.opacity, 1, 0, 1), fill: i?.fill !== false,
      slider: trio(i?.slider, ['min', 'max', 'step']) as ExprItem['slider'], domain: trio(i?.domain, ['min', 'max']) as ExprItem['domain'],
      label: str(i?.label) || undefined, showLabel: !!i?.showLabel, constant: trio(i?.constant, ['name', 'unit']) as ExprItem['constant'],
    };
  });
  const s = raw?.settings ?? {}, v = raw?.view ?? {}, d = defaultSettings();
  return {
    v: DOC_VERSION, title: str(raw?.title).slice(0, 200), items: items.length ? items : [newExpr()],
    settings: { degrees: !!s.degrees, complex: !!s.complex, grid: ['cartesian', 'polar', 'none'].includes(s.grid) ? s.grid : d.grid, axes: s.axes !== false, numbers: s.numbers !== false, minor: s.minor !== false, xLabel: str(s.xLabel), yLabel: str(s.yLabel) },
    view: { cx: num(v.cx, view.cx, -1e15, 1e15), cy: num(v.cy, view.cy, -1e15, 1e15), ux: num(v.ux, view.ux, 1e-13, 1e13), uy: num(v.uy, view.uy, 1e-13, 1e13) },
  };
}

// ---- Local saves ----
const get = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const put = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export interface SavedInfo { id: string; title: string; at: number }
export const saves = {
  current: (): string | null => get('calc:current'),
  setCurrent: (id: string) => put('calc:current', id),
  list: (): SavedInfo[] => (get('calc:index') ?? []).sort((a: SavedInfo, b: SavedInfo) => b.at - a.at),
  load: (id: string) => get('calc:doc:' + id),
  save(id: string, doc: Doc) {
    const ok = put('calc:doc:' + id, doc);
    put('calc:index', [{ id, title: doc.title, at: Date.now() }, ...this.list().filter((s) => s.id !== id)]);
    return ok;
  },
  remove(id: string) { localStorage.removeItem('calc:doc:' + id); put('calc:index', this.list().filter((s) => s.id !== id)); },
};

// ---- Share links: the whole graph travels in the URL fragment, which is never sent to a server ----
async function pipe(data: BlobPart, s: CompressionStream | DecompressionStream) { return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(s as any)).arrayBuffer()); }
export async function encodeDoc(doc: Doc): Promise<string> {
  const slim = { ...doc, items: doc.items.map(({ id: _, ...i }) => i) };
  const bytes = await pipe(JSON.stringify(slim), new CompressionStream('deflate-raw'));
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function decodeDoc(s: string): Promise<unknown> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(new TextDecoder().decode(await pipe(Uint8Array.from(bin, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'))));
}

export class History {
  private past: string[] = [];
  private future: string[] = [];
  private now = '';
  private timer = 0;
  constructor(private snap: () => string, private changed: () => void) {}
  reset() { this.past = []; this.future = []; this.now = this.snap(); clearTimeout(this.timer); this.changed(); }
  /** Group quick edits into one step. */
  touch(delay = 500) { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.commit(), delay); }
  commit() {
    clearTimeout(this.timer);
    const s = this.snap();
    if (s === this.now) return;
    this.past.push(this.now);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.now = s;
    this.changed();
  }
  undo(): string | null { this.commit(); const s = this.past.pop(); if (s === undefined) return null; this.future.push(this.now); this.now = s; this.changed(); return s; }
  redo(): string | null { this.commit(); const s = this.future.pop(); if (s === undefined) return null; this.past.push(this.now); this.now = s; this.changed(); return s; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}
