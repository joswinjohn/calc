/** The graph paper: drawing, panning, zooming, tracing and dragging points. */
import type { ColorName, ExprItem, Item, Plot, Result, Settings, View } from '../engine/types';
import type { Pt } from '../math/runtime';
import { formatComplex, formatNumber } from '../math/format';
import { h, icons } from '../ui/dom';
import { contour, sampleFunction, sampleParametric, type Box, type Line } from './sample';
import { dedupe, featuresOf, intersections, type Curve } from './poi';

export interface Palette {
  paper: string; minor: string; major: string; axis: string; text: string; poi: string;
  chip: string; chipText: string; chipLine: string; curves: Record<ColorName, string>;
}
export interface Scene { items: Item[]; results: Map<string, Result>; settings: Settings; selected: string | null }
export interface GraphEvents {
  view(v: View): void;
  select(id: string | null): void;
  dragPoint(id: string, x: number, y: number): void;
  dragEnd(): void;
  /** The label of a clicked point was pressed: keep the point as a line of its own. */
  savePoint(p: Pt): void;
}

const FONT = "'Source Sans 3 Variable', system-ui, sans-serif";
/** The equation font, as --math in style.css. */
const MATH = "'Symbola Math', 'Times New Roman', 'STIX Two Text', serif";
interface Drawn { id: string; curve: Curve; color: string }
interface Dot { id: string; p: Pt; drag: boolean; /** Both coordinates are plain numbers in the list already. */ typed: boolean }
interface Pin { p: Pt; el: HTMLButtonElement }

export class Graph {
  view: View = { cx: 0, cy: 0, ux: 0.02, uy: 0.02 };
  private ctx: CanvasRenderingContext2D;
  private w = 0; private h = 0;
  private scene: Scene = { items: [], results: new Map(), settings: {} as Settings, selected: null };
  private palette!: Palette;
  private raf = 0;
  private drawn: Drawn[] = [];
  private dots: Dot[] = [];
  private pois: Pt[] = [];
  private pinned: Pin[] = [];
  /** The same label without the button, for hovering and tracing. */
  private tip = h('div.pin.tip', { hidden: true }, h('span'));
  private pinBox = h('div.pins', {}, this.tip);
  private exporting = false;
  private hover: Pt | null = null;
  private trace: { p: Pt; color: string } | null = null;

  constructor(private canvas: HTMLCanvasElement, private on: GraphEvents) {
    this.ctx = canvas.getContext('2d')!;
    canvas.after(this.pinBox);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    this.bindPointer();
    // A canvas doesn't wait for fonts by itself.
    void document.fonts.load(`16px ${MATH}`).then(() => this.draw(), () => {});
  }

  setPalette(p: Palette) { this.palette = p; this.draw(); }
  setScene(s: Scene) {
    // New results may have moved the points that labels refer to.
    if (s.selected !== this.scene.selected || s.results !== this.scene.results) this.unpin();
    if (s.selected !== this.scene.selected) this.trace = null;
    this.scene = s;
    this.draw();
  }
  setView(v: View, notify = true) {
    const ok = [v.cx, v.cy, v.ux, v.uy].every(Number.isFinite) && v.ux > 1e-13 && v.uy > 1e-13 && v.ux < 1e13 && v.uy < 1e13;
    if (!ok) return;
    this.view = v;
    if (notify) this.on.view(v);
    this.draw();
  }
  get box(): Box {
    const { cx, cy, ux, uy } = this.view;
    return { x0: cx - (this.w / 2) * ux, x1: cx + (this.w / 2) * ux, y0: cy - (this.h / 2) * uy, y1: cy + (this.h / 2) * uy };
  }
  setBox(b: Box) { this.setView({ cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, ux: (b.x1 - b.x0) / this.w, uy: (b.y1 - b.y0) / this.h }); }
  home() { const u = 20 / Math.min(this.w, this.h * 1.4); this.animateTo({ cx: 0, cy: 0, ux: u, uy: u }); }
  defaultView(): View { const u = 20 / Math.min(this.w || 900, (this.h || 700) * 1.4); return { cx: 0, cy: 0, ux: u, uy: u }; }
  zoomSquare() { this.setView({ ...this.view, uy: this.view.ux }); }
  zoom(k: number) { this.animateTo({ ...this.view, ux: this.view.ux * k, uy: this.view.uy * k }); }

  private animateTo(to: View) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return this.setView(to);
    const from = this.view, t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / 180), e = 1 - (1 - t) ** 3;
      const mix = (a: number, b: number) => a + (b - a) * e, geo = (a: number, b: number) => a * (b / a) ** e;
      this.setView(t === 1 ? to : { cx: mix(from.cx, to.cx), cy: mix(from.cy, to.cy), ux: geo(from.ux, to.ux), uy: geo(from.uy, to.uy) });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private resize() {
    const r = this.canvas.parentElement!.getBoundingClientRect(), d = devicePixelRatio || 1;
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * d); this.canvas.height = Math.round(this.h * d);
    if (this.palette) { cancelAnimationFrame(this.raf); this.raf = 0; this.render(); }
  }
  draw() { if (!this.raf && this.palette) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }

  private sx = (x: number) => this.w / 2 + (x - this.view.cx) / this.view.ux;
  private sy = (y: number) => this.h / 2 - (y - this.view.cy) / this.view.uy;
  private gx = (x: number) => this.view.cx + (x - this.w / 2) * this.view.ux;
  private gy = (y: number) => this.view.cy - (y - this.h / 2) * this.view.uy;

  // ---- Drawing ----

  render() {
    const { ctx, palette: c, scene } = this, d = devicePixelRatio || 1;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = c.paper;
    ctx.fillRect(0, 0, this.w, this.h);
    this.grid();
    this.drawn = []; this.dots = [];
    const late: (() => void)[] = [];
    for (const it of scene.items) {
      const r = scene.results.get(it.id);
      if (!r || it.type === 'note' || (it.type === 'expr' && it.hidden)) continue;
      for (const p of r.plots) this.plot(it, p, late);
    }
    late.forEach((f) => f());
    this.features();
  }

  private plot(it: Exclude<Item, { type: 'note' }>, p: Plot, late: (() => void)[]) {
    const { ctx, view: { ux, uy }, box } = this;
    const expr = it.type === 'expr' ? it : null;
    const color = this.palette.curves[p.k === 'points' && p.color ? p.color : expr?.color ?? 'red'];
    const width = (expr?.width ?? 2.5) + (it.id === this.scene.selected && expr ? 1 : 0);
    const stroke = (lines: Line[], dash = expr?.line ?? 'solid') => {
      ctx.save();
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = dash === 'dashed' ? 'butt' : 'round';
      ctx.globalAlpha = expr?.opacity ?? 1;
      ctx.setLineDash(dash === 'dashed' ? [width * 4, width * 3] : dash === 'dotted' ? [0, width * 2.5] : []);
      ctx.beginPath();
      for (const l of lines) this.path(l);
      ctx.stroke();
      ctx.restore();
    };
    const keep = (lines: Line[]) => { this.drawn.push({ id: it.id, curve: { plot: p, lines }, color }); return lines; };

    switch (p.k) {
      case 'y': stroke(keep(sampleFunction(p.f, box.x0, box.x1, ux, uy, box.y0, box.y1))); break;
      case 'x': stroke(keep(sampleFunction(p.f, box.y0, box.y1, uy, ux, box.x0, box.x1).map((l) => { const o = l.slice(); for (let i = 0; i < l.length; i += 2) { o[i] = l[i + 1]; o[i + 1] = l[i]; } return o; }))); break;
      case 'polar': stroke(keep(sampleParametric((t) => { const r = p.f(t); return { x: r * Math.cos(t), y: r * Math.sin(t) }; }, p.lo, p.hi, ux, uy, 2500))); break;
      case 'param': stroke(keep(sampleParametric(p.f, p.lo, p.hi, ux, uy))); break;
      case 'implicit': stroke(keep(contour(p.f, box, 4 * ux, 4 * uy, { line: true }))); break;
      case 'region': {
        const f = p.parts.length === 1 ? p.parts[0].f : (x: number, y: number) => { let m = -Infinity; for (const q of p.parts) { const v = q.f(x, y); if (v !== v) return NaN; if (v > m) m = v; } return m; };
        if (expr?.fill !== false) {
          ctx.save();
          ctx.fillStyle = color; ctx.globalAlpha = 0.2 * (expr?.opacity ?? 1);
          ctx.beginPath();
          contour(f, box, 4 * ux, 4 * uy, { line: false, area: (poly) => { this.path(poly); ctx.closePath(); } });
          ctx.fill();
          ctx.restore();
        }
        for (const q of p.parts) {
          const others = p.parts.filter((o) => o !== q);
          let lines = contour(q.f, box, 4 * ux, 4 * uy, { line: true });
          if (others.length) lines = lines.flatMap((l) => clip(l, (x, y) => others.every((o) => o.f(x, y) <= 0)));
          keep(lines);
          stroke(lines, q.strict ? 'dashed' : expr?.line);
        }
        break;
      }
      case 'poly': {
        const l = p.pts.flatMap((q) => [q.x, q.y]);
        if (p.pts.length) l.push(l[0], l[1]);
        if (expr?.fill !== false) {
          ctx.save(); ctx.fillStyle = color; ctx.globalAlpha = 0.25 * (expr?.opacity ?? 1);
          ctx.beginPath(); this.path(l); ctx.fill(); ctx.restore();
        }
        stroke(keep([l]));
        break;
      }
      case 'points': {
        if (p.join) stroke([p.pts.flatMap((q) => [q.x, q.y])]);
        late.push(() => {
          const drag = !!p.drag && (!!p.drag[0] || !!p.drag[1]);
          const typed = p.drag?.[0] === 'literal' && p.drag[1] === 'literal';
          p.pts.forEach((q) => {
            if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return;
            this.dots.push({ id: it.id, p: q, drag, typed });
            const x = this.sx(q.x), y = this.sy(q.y);
            if (drag) { ctx.globalAlpha = 0.25; this.disc(x, y, 11, color); ctx.globalAlpha = 1; }
            this.disc(x, y, 2.4 + (expr?.width ?? 2.5) * 0.9, color);
            if (expr?.showLabel) this.label(expr.label?.trim() || (q.complex ? formatComplex({ re: q.x, im: q.y }, 4) : `(${formatNumber(q.x, 4)}, ${formatNumber(q.y, 4)})`), x + 10, y - 14, color);
          });
        });
      }
    }
  }

  private path(l: number[]) {
    // Keep coordinates in a range the canvas rasteriser handles well.
    const lim = (v: number) => (v > 1e5 ? 1e5 : v < -1e5 ? -1e5 : v);
    this.ctx.moveTo(lim(this.sx(l[0])), lim(this.sy(l[1])));
    for (let i = 2; i < l.length; i += 2) this.ctx.lineTo(lim(this.sx(l[i])), lim(this.sy(l[i + 1])));
  }
  private disc(x: number, y: number, r: number, color: string) {
    this.ctx.fillStyle = color; this.ctx.beginPath(); this.ctx.arc(x, y, r, 0, 7); this.ctx.fill();
  }
  private label(s: string, x: number, y: number, color: string) {
    const { ctx } = this;
    ctx.font = `600 13px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.strokeStyle = this.palette.paper; ctx.lineWidth = 4; ctx.strokeText(s, x, y);
    ctx.fillStyle = color; ctx.fillText(s, x, y);
  }

  private grid() {
    const { ctx, palette: c, box, w, h, view: { ux, uy } } = this, s = this.scene.settings;
    const major = (u: number) => {
      const raw = 85 * u, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
      const k = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
      return { step: k * p, div: k === 2 ? 4 : 5 };
    };
    const X = major(ux), Y = major(uy);
    const crisp = (v: number) => Math.round(v) + 0.5;
    const rules = (step: number, vertical: boolean) => {
      const [a, b] = vertical ? [box.x0, box.x1] : [box.y0, box.y1];
      for (let i = Math.ceil(a / step); i * step <= b; i++) {
        if (vertical) { const x = crisp(this.sx(i * step)); ctx.moveTo(x, 0); ctx.lineTo(x, h); }
        else { const y = crisp(this.sy(i * step)); ctx.moveTo(0, y); ctx.lineTo(w, y); }
      }
    };
    const pen = (color: string, width: number, f: () => void) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); f(); ctx.stroke(); };
    ctx.setLineDash([]);
    if (s.grid === 'cartesian') {
      if (s.minor) pen(c.minor, 1, () => { rules(X.step / X.div, true); rules(Y.step / Y.div, false); });
      pen(c.major, 1, () => { rules(X.step, true); rules(Y.step, false); });
    } else if (s.grid === 'polar') {
      const far = Math.hypot(Math.max(Math.abs(box.x0), Math.abs(box.x1)), Math.max(Math.abs(box.y0), Math.abs(box.y1)));
      const nx = Math.max(box.x0, Math.min(0, box.x1)), ny = Math.max(box.y0, Math.min(0, box.y1));
      const near = Math.hypot(nx, ny), ox = this.sx(0), oy = this.sy(0);
      const rings = (step: number) => { for (let i = Math.max(1, Math.floor(near / step)); i * step <= far; i++) { const rx = (i * step) / ux, ry = (i * step) / uy; ctx.moveTo(ox + rx, oy); ctx.ellipse(ox, oy, rx, ry, 0, 0, 2 * Math.PI); } };
      if (s.minor) pen(c.minor, 1, () => rings(X.step / X.div));
      pen(c.major, 1, () => {
        rings(X.step);
        for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12; ctx.moveTo(ox, oy); ctx.lineTo(ox + (far * Math.cos(a)) / ux, oy - (far * Math.sin(a)) / uy); }
      });
    }
    const ax = this.sx(0), ay = this.sy(0);
    if (s.axes) pen(c.axis, 1.5, () => {
      if (ax >= 0 && ax <= w) { ctx.moveTo(crisp(ax), 0); ctx.lineTo(crisp(ax), h); }
      if (ay >= 0 && ay <= h) { ctx.moveTo(0, crisp(ay)); ctx.lineTo(w, crisp(ay)); }
    });
    if (s.numbers) {
      ctx.font = `12px ${FONT}`; ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = c.paper;
      const text = (t: string, x: number, y: number, dim: boolean) => { ctx.globalAlpha = dim ? 0.65 : 1; ctx.strokeText(t, x, y); ctx.fillStyle = c.text; ctx.fillText(t, x, y); ctx.globalAlpha = 1; };
      const num = (i: number, step: number) => formatNumber(Number((i * step).toPrecision(10)), 8);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const ly = Math.max(5, Math.min(h - 20, ay + 6)), pinY = ly !== ay + 6;
      for (let i = Math.ceil(box.x0 / X.step); i * X.step <= box.x1; i++) {
        const t = num(i, X.step), x = this.sx(i * X.step), half = ctx.measureText(t).width / 2 + 3;
        if (i && x > half && x < w - half) text(t, x, ly, pinY);
      }
      ctx.textBaseline = 'middle';
      const left = ax - 6 < 30, right = ax - 6 > w;
      ctx.textAlign = left ? 'left' : 'right';
      const lx = left ? Math.max(6, ax + 6) : right ? w - 6 : ax - 6;
      for (let i = Math.ceil(box.y0 / Y.step); i * Y.step <= box.y1; i++) if (i) text(num(i, Y.step), lx, this.sy(i * Y.step), ax < 0 || right);
      if (ax > 14 && ax < w && ay > 0 && ay < h - 14) { ctx.textAlign = 'right'; ctx.textBaseline = 'top'; text('0', ax - 6, ay + 6, false); }
    }
    ctx.lineWidth = 4; ctx.strokeStyle = c.paper; ctx.fillStyle = c.text; ctx.font = `600 13px ${FONT}`;
    if (s.xLabel) { ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; const y = Math.max(24, Math.min(h - 26, ay - 6)); ctx.strokeText(s.xLabel, w - 64, y); ctx.fillText(s.xLabel, w - 64, y); }
    if (s.yLabel) { ctx.save(); ctx.translate(Math.max(24, Math.min(w - 30, ax + 20)), 14); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.strokeText(s.yLabel, 0, 0); ctx.fillText(s.yLabel, 0, 0); ctx.restore(); }
  }

  private features() {
    const { box, view: { ux, uy }, ctx } = this;
    const mine = this.drawn.filter((d) => d.id === this.scene.selected);
    this.pois = [];
    if (mine.length && mine.length <= 12) {
      const cross = mine.flatMap((m) => this.drawn.flatMap((o) => (o === m ? [] : intersections(m.curve, o.curve, box, ux, uy))));
      const own = this.scene.settings.axes ? mine.flatMap((m) => featuresOf(m.curve, ux * 100)) : [];
      const visible = (ps: Pt[]) => dedupe(ps, ux, uy).filter((p) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1);
      // Dozens of crossings would bury the curve; zooming in brings them back.
      const near = visible(cross);
      this.pois = visible(near.length > 40 ? own : [...own, ...near]);
    }
    for (const p of this.pois) { this.disc(this.sx(p.x), this.sy(p.y), 5, this.palette.paper); this.disc(this.sx(p.x), this.sy(p.y), 3.8, this.palette.poi); }
    if (this.trace) this.disc(this.sx(this.trace.p.x), this.sy(this.trace.p.y), 5.5, this.trace.color);
    this.placePins();
    if (this.exporting) this.pinned.forEach((q) => this.paintLabel(q.p));
  }
  /** Labels are page elements, so a saved image needs them painted in. */
  private paintLabel(p: Pt) {
    const { ctx, palette: c } = this, s = this.coords(p);
    ctx.font = `19px ${MATH}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(s).width + 20, { x, y } = this.labelSpot(p, w, 34);
    ctx.fillStyle = c.chip; ctx.strokeStyle = c.chipLine; ctx.lineWidth = 1; ctx.setLineDash([]);
    ctx.beginPath(); ctx.roundRect(x, y, w, 34, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = c.chipText; ctx.fillText(s, x + 10, y + 18);
  }

  /** Three decimals beyond the screen's own resolution is as much as a trace can mean. */
  private round(v: number, u: number) {
    return Math.abs(v) < u * 1e-6 ? 0 : Number(v.toPrecision(Math.min(10, Math.max(4, Math.ceil(Math.log10(Math.abs(v) / u + 1)) + 1))));
  }
  private coords(p: Pt): string {
    const { ux, uy } = this.view;
    return p.complex ? formatComplex({ re: p.x, im: p.y }, 6) : `(${formatNumber(this.round(p.x, ux))}, ${formatNumber(this.round(p.y, uy))})`;
  }

  // ---- Labels of clicked points ----

  private pinAt = (p: Pt) => this.pinned.find((q) => Math.hypot(this.sx(q.p.x) - this.sx(p.x), this.sy(q.p.y) - this.sy(p.y)) < 1);
  private unpin(only?: Pin) {
    for (const q of this.pinned) if (!only || q === only) q.el.remove();
    this.pinned = only ? this.pinned.filter((q) => q !== only) : [];
  }
  private togglePin(p: Pt) {
    const old = this.pinAt(p);
    if (old) return this.unpin(old);
    // Solved coordinates carry a little rounding noise; drop it, but keep real digits the label has no room for.
    const tidy = (v: number, u: number) => { const r = this.round(v, u); return Math.abs(r - v) < u * 1e-5 ? r : v; };
    const kept = { ...p, x: tidy(p.x, this.view.ux), y: tidy(p.y, this.view.uy) };
    const el = h('button.pin', { title: 'Add this point to the list', html: `<span></span>${icons.addPoint}`, onclick: () => this.on.savePoint(kept) }) as HTMLButtonElement;
    this.pinBox.append(el);
    this.pinned.push({ p, el });
    this.placePins();
  }
  private placePins() {
    for (const { p, el } of this.pinned) if (this.placeLabel(el, p)) el.setAttribute('aria-label', `Add point ${this.coords(p)} to the list`);
    const p = this.trace?.p ?? (this.hover && !this.pinAt(this.hover) ? this.hover : null);
    if (p) this.placeLabel(this.tip, p); else this.tip.hidden = true;
  }
  /** Returns whether the text changed. */
  private placeLabel(el: HTMLElement, p: Pt): boolean {
    const x = this.sx(p.x), y = this.sy(p.y), s = this.coords(p), text = el.firstElementChild!, fresh = text.textContent !== s;
    if (fresh) text.textContent = s;
    el.hidden = x < 0 || x > this.w || y < 0 || y > this.h;
    if (!el.hidden) {
      const at = this.labelSpot(p, el.offsetWidth, el.offsetHeight);
      el.style.left = `${at.x}px`; el.style.top = `${at.y}px`;
    }
    return fresh;
  }
  /** Above and right of the point, kept inside the graph. */
  private labelSpot(p: Pt, w: number, h: number) {
    const y = this.sy(p.y), top = y - h - 10;
    return { x: Math.min(this.w - w - 6, Math.max(6, this.sx(p.x) + 8)), y: top < 6 ? y + 12 : top };
  }

  toBlob(): Promise<Blob | null> {
    this.exporting = true; this.render(); this.exporting = false;
    const blob = new Promise<Blob | null>((r) => this.canvas.toBlob(r));
    this.draw();
    return blob;
  }

  // ---- Interaction ----

  private nearest(x: number, y: number, within: number, only?: string): { d: Drawn; p: Pt } | null {
    let best = within, hit: { d: Drawn; p: Pt } | null = null;
    for (const d of this.drawn) {
      if (only && d.id !== only) continue;
      for (const l of d.curve.lines) for (let i = 0; i + 3 < l.length; i += 2) {
        const x0 = this.sx(l[i]), y0 = this.sy(l[i + 1]), dx = this.sx(l[i + 2]) - x0, dy = this.sy(l[i + 3]) - y0;
        const len = dx * dx + dy * dy, t = len ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len)) : 0;
        const dist = Math.hypot(x0 + dx * t - x, y0 + dy * t - y);
        if (dist < best) { best = dist; hit = { d, p: { x: l[i] + (l[i + 2] - l[i]) * t, y: l[i + 1] + (l[i + 3] - l[i + 1]) * t } }; }
      }
    }
    return hit;
  }
  private onCurve(d: Drawn, x: number, y: number): Pt | null {
    const near = this.pois.find((p) => Math.hypot(this.sx(p.x) - x, this.sy(p.y) - y) < 9);
    if (near) return near;
    const p = d.curve.plot;
    if (p.k === 'y') { const gx = this.gx(x), v = p.f(gx); return Number.isFinite(v) ? { x: gx, y: v } : null; }
    if (p.k === 'x') { const gy = this.gy(y), v = p.f(gy); return Number.isFinite(v) ? { x: v, y: gy } : null; }
    return this.nearest(x, y, Infinity, d.id)?.p ?? null;
  }
  private dotAt = (x: number, y: number, r: number) => [...this.dots].reverse().find((d) => Math.hypot(this.sx(d.p.x) - x, this.sy(d.p.y) - y) < r);
  private poiAt(x: number, y: number, r = 10): Pt | null {
    let best = r, hit: Pt | null = null;
    for (const p of this.pois) { const d = Math.hypot(this.sx(p.x) - x, this.sy(p.y) - y); if (d < best) { best = d; hit = p; } }
    return hit;
  }

  private bindPointer() {
    const el = this.canvas;
    const at = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const pts = new Map<number, { x: number; y: number }>();
    let mode: { k: 'pan' } | { k: 'dot'; dot: Dot } | { k: 'trace'; d: Drawn } | { k: 'pinch'; dist: number } | null = null;
    let moved = false;

    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      el.setPointerCapture(e.pointerId);
      const p = at(e);
      pts.set(e.pointerId, p);
      moved = false;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        this.trace = null;
        mode = { k: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) };
        return;
      }
      const reach = e.pointerType === 'mouse' ? 8 : 18;
      const dot = this.dotAt(p.x, p.y, reach + 4);
      if (dot?.drag) { mode = { k: 'dot', dot }; el.style.cursor = 'grabbing'; return; }
      if (this.poiAt(p.x, p.y, reach + 2)) { mode = { k: 'pan' }; return; }
      const hit = this.nearest(p.x, p.y, reach);
      if (hit) {
        this.on.select(hit.d.id);
        mode = { k: 'trace', d: hit.d };
        const q = this.onCurve(hit.d, p.x, p.y);
        if (q) this.trace = { p: q, color: hit.d.color };
        this.draw();
        return;
      }
      mode = { k: 'pan' };
      el.style.cursor = 'grabbing';
    });

    el.addEventListener('pointermove', (e) => {
      const p = at(e), last = pts.get(e.pointerId);
      if (!last || !mode) {
        if (e.pointerType !== 'mouse') return;
        const poi = this.poiAt(p.x, p.y), dot = this.dotAt(p.x, p.y, 10);
        const h = poi ?? dot?.p ?? null;
        el.style.cursor = dot?.drag ? 'grab' : h || this.nearest(p.x, p.y, 7) ? 'pointer' : '';
        if (h !== this.hover) { this.hover = h; this.draw(); }
        return;
      }
      // A click is allowed to wobble a little before it counts as a drag.
      if (Math.hypot(p.x - last.x, p.y - last.y) < (moved || mode.k === 'pinch' ? 0.01 : e.pointerType === 'mouse' ? 3 : 6)) return;
      moved = true;
      if (mode.k === 'pinch') {
        const other = [...pts].find(([id]) => id !== e.pointerId)?.[1];
        const before = other && { x: (last.x + other.x) / 2, y: (last.y + other.y) / 2 };
        pts.set(e.pointerId, p);
        if (!other || !before) return;
        const dist = Math.hypot(p.x - other.x, p.y - other.y), mid = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 };
        this.pan(mid.x - before.x, mid.y - before.y);
        this.zoomAt(mid.x, mid.y, mode.dist / dist);
        mode.dist = dist;
        return;
      }
      pts.set(e.pointerId, p);
      if (mode.k === 'pan') this.pan(p.x - last.x, p.y - last.y);
      else if (mode.k === 'dot') this.on.dragPoint(mode.dot.id, this.gx(p.x), this.gy(p.y));
      else {
        const q = this.onCurve(mode.d, p.x, p.y);
        this.trace = q && { p: q, color: mode.d.color };
        this.draw();
      }
    });

    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId)) return;
      const p = at(e), reach = e.pointerType === 'mouse' ? 10 : 20, click = !moved && e.type === 'pointerup';
      if (mode?.k === 'dot') {
        this.on.dragEnd();
        if (click) { this.on.select(mode.dot.id); if (!mode.dot.typed) this.togglePin(mode.dot.p); }
      }
      if ((mode?.k === 'pan' || mode?.k === 'trace') && click) {
        // Pressing a curve may only just have selected it, so make sure its points are known.
        if (mode.k === 'trace') this.render();
        // A point with its own line wins over a curve passing through it.
        const dot = this.dotAt(p.x, p.y, reach), poi = dot ? null : this.poiAt(p.x, p.y, reach);
        if (dot) { this.on.select(dot.id); if (!dot.typed) this.togglePin(dot.p); }
        else if (poi) this.togglePin(poi);
        else if (mode.k === 'pan') { this.unpin(); this.on.select(null); }
      }
      this.trace = null;
      mode = pts.size === 1 ? { k: 'pan' } : null;
      el.style.cursor = '';
      this.draw();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.draw(); } });
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = at(e), k = Math.exp(Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 20 : 1))) * (e.ctrlKey ? 0.01 : 0.0025));
      this.zoomAt(p.x, p.y, k);
    };
    for (const t of [el, this.pinBox]) t.addEventListener('wheel', wheel, { passive: false });
  }

  private pan(dx: number, dy: number) { const v = this.view; this.setView({ ...v, cx: v.cx - dx * v.ux, cy: v.cy + dy * v.uy }); }
  private zoomAt(x: number, y: number, k: number) {
    // Stick to the origin when zooming close to it, so the axes stay put.
    if (Math.hypot(this.sx(0) - x, this.sy(0) - y) < 40) { x = this.sx(0); y = this.sy(0); }
    const v = this.view, gx = this.gx(x), gy = this.gy(y);
    this.setView({ ux: v.ux * k, uy: v.uy * k, cx: gx - (x - this.w / 2) * v.ux * k, cy: gy + (y - this.h / 2) * v.uy * k });
  }
}

/** Keep only the stretches of a line whose segments satisfy the test. */
function clip(l: Line, ok: (x: number, y: number) => boolean): Line[] {
  const out: Line[] = [];
  let cur: Line = [];
  for (let i = 0; i + 3 < l.length; i += 2) {
    if (ok((l[i] + l[i + 2]) / 2, (l[i + 1] + l[i + 3]) / 2)) { if (!cur.length) cur.push(l[i], l[i + 1]); cur.push(l[i + 2], l[i + 3]); }
    else if (cur.length) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}
export type { ExprItem };
