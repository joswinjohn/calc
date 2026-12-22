/** Points of interest: intercepts, turning points and intersections. */
import type { Plot } from '../engine/types';
import type { Pt } from '../math/runtime';
import type { Box, Line } from './sample';

export interface Curve { plot: Plot; lines: Line[] }

/** Residual that is zero on the curve, used to polish intersections found on polylines. */
function residual(p: Plot): ((x: number, y: number) => number) | null {
  if (p.k === 'y') return (x, y) => y - p.f(x);
  if (p.k === 'x') return (x, y) => x - p.f(y);
  if (p.k === 'implicit') return p.f;
  return null;
}

function bisect(f: (u: number) => number, a: number, b: number): number {
  let fa = f(a);
  for (let i = 0; i < 60; i++) {
    const m = (a + b) / 2, v = f(m);
    if (v === 0) return m;
    if (v < 0 === fa < 0) { a = m; fa = v; } else b = m;
  }
  return (a + b) / 2;
}

function extremum(f: (u: number) => number, a: number, b: number, sign: number): number {
  const k = (Math.sqrt(5) - 1) / 2;
  let c = b - k * (b - a), d = a + k * (b - a);
  for (let i = 0; i < 50; i++) {
    if (sign * f(c) > sign * f(d)) b = d; else a = c;
    c = b - k * (b - a); d = a + k * (b - a);
  }
  return (a + b) / 2;
}

/** Golden-section search is only good to ~1e-8, so settle on a nearby round number when it is as good. */
function snap(v: number, unit: number, ok: (v: number) => boolean): number {
  for (const digits of [0, 1, 2, 3]) {
    const q = 10 ** (Math.ceil(Math.log10(unit)) - 2 + digits - 3);
    const r = Number((Math.round(v / q) * q).toPrecision(12));
    if (Math.abs(r - v) < 1e-5 * unit * 100 && ok(r)) return r;
  }
  return v;
}

export function featuresOf(c: Curve, unit: number): Pt[] {
  const { plot } = c;
  if (plot.k !== 'y' && plot.k !== 'x') return crossingsWithAxes(c);
  const f = plot.f, out: Pt[] = [];
  const add = (u: number) => { const v = f(u); if (Number.isFinite(v)) out.push(plot.k === 'y' ? { x: u, y: Math.abs(v) < 1e-10 * Math.max(1, unit) ? 0 : v } : { x: Math.abs(v) < 1e-10 * Math.max(1, unit) ? 0 : v, y: u }); };
  const I = plot.k === 'y' ? 0 : 1, J = 1 - I;
  for (const l of c.lines) {
    for (let i = 0; i + 3 < l.length; i += 2) {
      const u0 = l[i + I], v0 = l[i + J], u1 = l[i + 2 + I], v1 = l[i + 2 + J];
      if (v0 < 0 !== v1 < 0 && !(v0 === 0 && v1 === 0) && u1 > u0) add(snap(bisect(f, u0, u1), unit, (u) => Math.abs(f(u)) < 1e-12));
      if (i >= 2) {
        const up = l[i - 2 + I], vp = l[i - 2 + J];
        const s = v0 > vp && v0 >= v1 && !(v0 === v1 && l[i + 4 + J] === v1) ? 1 : v0 < vp && v0 <= v1 && !(v0 === v1 && l[i + 4 + J] === v1) ? -1 : 0;
        if (s && u1 > up) { const u = extremum(f, up, u1, s), best = f(u); add(snap(u, unit, (r) => s * f(r) >= s * best - 1e-13 * Math.max(1, Math.abs(best)))); }
      }
    }
  }
  // sqrt(x+1) reaches zero where it begins, without ever crossing the axis.
  for (const l of c.lines) for (const [end, out1] of [[l[I], -1], [l[l.length - 2 + I], 1]]) {
    let good = end, bad = end + out1 * 1e-3 * unit;
    if (!Number.isFinite(f(good)) || !Number.isNaN(f(bad))) continue;
    for (let i = 0; i < 60; i++) { const m = (good + bad) / 2; if (Number.isFinite(f(m))) good = m; else bad = m; }
    const u = snap(good, unit, (r) => Math.abs(f(r)) < 1e-12);
    if (Math.abs(f(u)) < 1e-6 * unit) out.push(plot.k === 'y' ? { x: u, y: 0 } : { x: 0, y: u });
  }
  if (c.lines.some((l) => l[I] <= 0 && l[l.length - 2 + I] >= 0)) add(0);
  return out;
}

function crossingsWithAxes(c: Curve): Pt[] {
  const g = residual(c.plot), out: Pt[] = [];
  for (const l of c.lines) for (let i = 0; i + 3 < l.length; i += 2) {
    const [x0, y0, x1, y1] = [l[i], l[i + 1], l[i + 2], l[i + 3]];
    for (const axis of [0, 1]) {
      const a = axis ? x0 : y0, b = axis ? x1 : y1;
      if (a < 0 === b < 0 || a === b) continue;
      const t = a / (a - b);
      let w = axis ? y0 + (y1 - y0) * t : x0 + (x1 - x0) * t;
      if (g) {
        const h = (v: number) => (axis ? g(0, v) : g(v, 0));
        const r = Math.abs(axis ? y1 - y0 : x1 - x0) + 1e-3 * Math.abs(w) + 1e-9;
        if (h(w - r) < 0 !== h(w + r) < 0) w = bisect(h, w - r, w + r);
      }
      out.push(axis ? { x: 0, y: w } : { x: w, y: 0 });
    }
  }
  return out;
}

export function intersections(a: Curve, b: Curve, box: Box, px: number, py: number): Pt[] {
  // Bucket b's segments into coarse screen cells.
  const size = 24, W = Math.ceil((box.x1 - box.x0) / px / size) + 2;
  const cx = (x: number) => Math.floor((x - box.x0) / px / size), cy = (y: number) => Math.floor((y - box.y0) / py / size);
  const H = cy(box.y1) + 1, grid = new Map<number, number[][]>();
  const visit = (s: number[], f: (k: number) => void) => {
    const i0 = Math.max(0, cx(Math.min(s[0], s[2]))), i1 = Math.min(W, cx(Math.max(s[0], s[2])));
    const j0 = Math.max(0, cy(Math.min(s[1], s[3]))), j1 = Math.min(H, cy(Math.max(s[1], s[3])));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) f(j * (W + 1) + i);
  };
  const each = (c: Curve, f: (s: number[]) => void) => { for (const l of c.lines) for (let i = 0; i + 3 < l.length; i += 2) f([l[i], l[i + 1], l[i + 2], l[i + 3]]); };
  each(b, (s) => visit(s, (k) => { const g = grid.get(k); g ? g.push(s) : grid.set(k, [s]); }));
  const g1 = residual(a.plot), g2 = residual(b.plot), out: Pt[] = [];
  each(a, (s) => {
    if (out.length > 200) return;
    const seen = new Set<number[]>();
    visit(s, (k) => grid.get(k)?.forEach((q) => {
      if (seen.has(q)) return;
      seen.add(q);
      const dx = s[2] - s[0], dy = s[3] - s[1], ex = q[2] - q[0], ey = q[3] - q[1];
      const det = dx * ey - dy * ex;
      if (!det) return;
      const t = ((q[0] - s[0]) * ey - (q[1] - s[1]) * ex) / det, u = ((q[0] - s[0]) * dy - (q[1] - s[1]) * dx) / det;
      if (t < 0 || t > 1 || u < 0 || u > 1) return;
      const p = { x: s[0] + dx * t, y: s[1] + dy * t };
      out.push((g1 && g2 && newton(g1, g2, p, px, py)) || p);
    }));
  });
  return out;
}

type G = (x: number, y: number) => number;
function newton(f: G, g: G, p: Pt, px: number, py: number): Pt | null {
  let { x, y } = p;
  const hx = px * 1e-4, hy = py * 1e-4;
  for (let i = 0; i < 12; i++) {
    const a = f(x, y), b = g(x, y);
    const fx = (f(x + hx, y) - f(x - hx, y)) / (2 * hx), fy = (f(x, y + hy) - f(x, y - hy)) / (2 * hy);
    const gx = (g(x + hx, y) - g(x - hx, y)) / (2 * hx), gy = (g(x, y + hy) - g(x, y - hy)) / (2 * hy);
    const det = fx * gy - fy * gx;
    const dx = (a * gy - b * fy) / det, dy = (b * fx - a * gx) / det;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    x -= dx; y -= dy;
    if (Math.abs(dx) < 1e-14 * Math.abs(x) + 1e-300 && Math.abs(dy) < 1e-14 * Math.abs(y) + 1e-300) break;
  }
  return Math.abs(x - p.x) < 3 * px && Math.abs(y - p.y) < 3 * py ? { x, y } : null;
}

/** Drop repeats closer than a few pixels. */
export function dedupe(ps: Pt[], px: number, py: number): Pt[] {
  const out: Pt[] = [];
  for (const p of ps) if (!out.some((q) => Math.hypot((q.x - p.x) / px, (q.y - p.y) / py) < 3)) out.push(p);
  return out.slice(0, 300);
}
