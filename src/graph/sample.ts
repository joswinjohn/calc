/** Turning functions into polylines. Lines are flat [x0,y0,x1,y1,…] arrays in graph units. */
import type { Pt } from '../math/runtime';

export type Line = number[];

/** Sample v=f(u) on [a,b]. `pu`,`pv` are graph units per pixel along each axis. */
export function sampleFunction(f: (u: number) => number, a: number, b: number, pu: number, pv: number, vLo: number, vHi: number): Line[] {
  const n = Math.max(2, Math.ceil((b - a) / pu));
  const lines: Line[] = [];
  let cur: Line = [];
  const end = () => { if (cur.length > 2) lines.push(cur); cur = []; };
  const span = vHi - vLo;

  const between = (u0: number, v0: number, u1: number, v1: number, depth: number) => {
    const offscreen = (v0 > vHi && v1 > vHi) || (v0 < vLo && v1 < vLo);
    const um = (u0 + u1) / 2, vm = f(um);
    if (!Number.isFinite(vm)) { gap(u0, v0, u1, v1); return; }
    const bend = Math.abs(vm - (v0 + v1) / 2);
    if (offscreen && (vm - vLo) * (vm - vHi) > 0 && bend < span) { cur.push(u1, v1); return; }
    if (depth > 0 && (bend > 0.25 * pv || Math.abs(v1 - v0) > 4 * pv)) {
      between(u0, v0, um, vm, depth - 1);
      if (cur.length === 0) cur.push(um, vm);
      between(um, vm, u1, v1, depth - 1);
      return;
    }
    if (depth === 0 && Math.abs(v1 - v0) > 2 * pv && jumps(u0, v0, u1, v1)) { end(); return; }
    cur.push(u1, v1);
  };

  /** Zoom into the steepest half until the step either shrinks (continuous) or refuses to (a jump). */
  const jumps = (u0: number, v0: number, u1: number, v1: number) => {
    const first = Math.abs(v1 - v0);
    const s0 = v0, s1 = v1;
    for (let i = 0; i < 24; i++) {
      const um = (u0 + u1) / 2, vm = f(um);
      if (!Number.isFinite(vm)) { extend(u0, v0, s0, s1, u1, v1); return true; }
      if (Math.abs(vm - v0) > Math.abs(v1 - vm)) { u1 = um; v1 = vm; } else { u0 = um; v0 = vm; }
    }
    if (Math.abs(v1 - v0) < 0.5 * first) return false;
    extend(u0, v0, s0, s1, u1, v1);
    return true;
  };
  /** Carry each side of a jump right up to it (off the screen for a pole). */
  const extend = (u0: number, v0: number, s0: number, s1: number, u1: number, v1: number) => {
    if (Math.abs(v0 - s0) < span * 50 || v0 * s0 > 0) cur.push(u0, clamp(v0));
    end();
    if (Math.abs(v1 - s1) < span * 50 || v1 * s1 > 0) cur.push(u1, clamp(v1));
  };
  const clamp = (v: number) => Math.max(vLo - 20 * span, Math.min(vHi + 20 * span, v));

  /** One side is undefined: walk to the edge of the domain. */
  const edge = (good: number, bad: number): [number, number] => {
    let v = f(good);
    for (let i = 0; i < 30; i++) {
      const m = (good + bad) / 2, w = f(m);
      if (Number.isFinite(w)) { good = m; v = w; } else bad = m;
    }
    return [good, clamp(v)];
  };
  const gap = (u0: number, _v0: number, u1: number, _v1: number) => {
    const m = (u0 + u1) / 2;
    cur.push(...edge(u0, m));
    end();
    cur.push(...edge(u1, m));
  };

  let u0 = a, v0 = f(a);
  if (Number.isFinite(v0)) cur.push(u0, v0);
  for (let i = 1; i <= n; i++) {
    const u1 = a + ((b - a) * i) / n, v1 = f(u1);
    const f0 = Number.isFinite(v0), f1 = Number.isFinite(v1);
    if (f0 && f1) {
      if (!cur.length) cur.push(u0, v0);
      between(u0, v0, u1, v1, 6);
      if (!cur.length || cur[cur.length - 2] !== u1) cur.push(u1, v1);
    } else if (f0) { cur.push(...edge(u0, u1)); end(); }
    else if (f1) { end(); cur.push(...edge(u1, u0), u1, v1); }
    u0 = u1; v0 = v1;
  }
  end();
  return lines;
}

export function sampleParametric(f: (t: number) => Pt, lo: number, hi: number, px: number, py: number, base = 1500): Line[] {
  const lines: Line[] = [];
  let cur: Line = [];
  const end = () => { if (cur.length > 2) lines.push(cur); cur = []; };
  const ok = (p: Pt) => Number.isFinite(p.x) && Number.isFinite(p.y);
  const len = (a: Pt, b: Pt) => Math.hypot((a.x - b.x) / px, (a.y - b.y) / py);
  const go = (t0: number, p0: Pt, t1: number, p1: Pt, depth: number) => {
    const d = len(p0, p1);
    if (d > 3 && depth > 0) {
      const tm = (t0 + t1) / 2, pm = f(tm);
      if (!ok(pm)) { end(); cur.push(p1.x, p1.y); return; }
      const bend = len(pm, { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 });
      if (bend > 0.2 || (d > 100 && depth > 4)) { go(t0, p0, tm, pm, depth - 1); go(tm, pm, t1, p1, depth - 1); return; }
    }
    if (depth === 0 && d > 20) end();
    cur.push(p1.x, p1.y);
  };
  let t0 = lo, p0 = f(lo);
  if (ok(p0)) cur.push(p0.x, p0.y);
  for (let i = 1; i <= base; i++) {
    const t1 = lo + ((hi - lo) * i) / base, p1 = f(t1);
    if (ok(p1)) { if (ok(p0)) go(t0, p0, t1, p1, 10); else { end(); cur.push(p1.x, p1.y); } } else end();
    t0 = t1; p0 = p1;
  }
  end();
  return lines;
}

export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Point where g changes sign on the segment a-b, or null when the sign flips across a pole or jump. */
function crossing(g: (x: number, y: number) => number, ax: number, ay: number, av: number, bx: number, by: number, bv: number): [number, number] | null {
  const top = Math.max(Math.abs(av), Math.abs(bv));
  let lo = 0, hi = 1, l = av, h = bv;
  for (let i = 0; i < 12; i++) {
    let t = lo + ((hi - lo) * l) / (l - h);
    if (i % 3 === 2 || !(t > lo && t < hi)) t = (lo + hi) / 2;
    const v = g(ax + (bx - ax) * t, ay + (by - ay) * t);
    if (v !== v) return null;
    if (v === 0) { lo = hi = t; break; }
    if (v < 0 === l < 0) { lo = t; l = v; } else { hi = t; h = v; }
    if (Math.abs(hi - lo) < 1e-4) break;
  }
  if (lo !== hi && Math.min(Math.abs(l), Math.abs(h)) > 0.5 * top && top > 0) return null;
  const t = (lo + hi) / 2;
  return [ax + (bx - ax) * t, ay + (by - ay) * t];
}

/**
 * Marching squares for g(x,y)=0 and, optionally, the area where g<0.
 * `cw`,`ch` are the cell size in graph units.
 */
export function contour(g: (x: number, y: number) => number, box: Box, cw: number, ch: number, want: { line: boolean; area?: (poly: number[]) => void }): Line[] {
  // Start off-grid so curves lying exactly on round coordinates don't hit corners.
  const ox = box.x0 - 0.371 * cw, oy = box.y0 - 0.293 * ch;
  const nx = Math.ceil((box.x1 - ox) / cw), ny = Math.ceil((box.y1 - oy) / ch);
  const segs: number[] = [];
  let prev = new Float64Array(nx + 1), next = new Float64Array(nx + 1);
  const fillRow = (row: Float64Array, y: number) => { for (let i = 0; i <= nx; i++) row[i] = g(ox + i * cw, y); };
  fillRow(prev, oy);

  const cell = (x: number, y: number, w: number, h: number, a: number, b: number, c: number, d: number, depth: number) => {
    // Corners: a (x,y)  b (x+w,y)  c (x+w,y+h)  d (x,y+h)
    const bad = (a !== a ? 1 : 0) + (b !== b ? 1 : 0) + (c !== c ? 1 : 0) + (d !== d ? 1 : 0);
    if (bad === 4) return;
    if (bad) {
      if (!depth) return;
      const xm = x + w / 2, ym = y + h / 2;
      const ab = g(xm, y), bc = g(x + w, ym), cd = g(xm, y + h), da = g(x, ym), m = g(xm, ym);
      cell(x, y, w / 2, h / 2, a, ab, m, da, depth - 1); cell(xm, y, w / 2, h / 2, ab, b, bc, m, depth - 1);
      cell(xm, ym, w / 2, h / 2, m, bc, c, cd, depth - 1); cell(x, ym, w / 2, h / 2, da, m, cd, d, depth - 1);
      return;
    }
    const code = (a < 0 ? 1 : 0) | (b < 0 ? 2 : 0) | (c < 0 ? 4 : 0) | (d < 0 ? 8 : 0);
    if (code === 0) return;
    if (code === 15) { want.area?.([x, y, x + w, y, x + w, y + h, x, y + h]); return; }
    const X = [x, x + w, x + w, x], Y = [y, y, y + h, y + h], V = [a, b, c, d];
    const hit: ([number, number] | null)[] = [];
    let broken = false;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3;
      if (V[i] < 0 === V[j] < 0) { hit.push(null); continue; }
      const p = crossing(g, X[i], Y[i], V[i], X[j], Y[j], V[j]);
      if (!p) broken = true;
      hit.push(p ?? [(X[i] + X[j]) / 2, (Y[i] + Y[j]) / 2]);
    }
    const saddle = code === 5 || code === 10;
    const joined = saddle && g(x + w / 2, y + h / 2) < 0;
    if (want.area) {
      if (saddle && !joined) {
        for (let i = 0; i < 4; i++) if (V[i] < 0) want.area([X[i], Y[i], ...hit[i]!, ...hit[(i + 3) & 3]!]);
      } else {
        const poly: number[] = [];
        for (let i = 0; i < 4; i++) { if (V[i] < 0) poly.push(X[i], Y[i]); if (hit[i]) poly.push(...hit[i]!); }
        want.area(poly);
      }
    }
    if (!want.line || broken) return;
    if (saddle) {
      // Pair crossings around the corners that are cut off.
      const first = (V[0] < 0) === joined ? 0 : 3;
      for (const k of first ? [[3, 0], [1, 2]] : [[0, 1], [2, 3]]) segs.push(...hit[k[0]]!, ...hit[k[1]]!);
    } else {
      const ps = hit.filter((p) => p) as [number, number][];
      segs.push(...ps[0], ...ps[1]);
    }
  };

  for (let j = 0; j < ny; j++) {
    const y = oy + j * ch;
    fillRow(next, y + ch);
    let run = -1;
    for (let i = 0; i <= nx; i++) {
      const a = prev[i], b = prev[i + 1], c = next[i + 1], d = next[i];
      const full = i < nx && a < 0 && b < 0 && c < 0 && d < 0;
      if (full) { if (run < 0) run = i; continue; }
      if (run >= 0) { want.area?.([ox + run * cw, y, ox + i * cw, y, ox + i * cw, y + ch, ox + run * cw, y + ch]); run = -1; }
      if (i < nx) cell(ox + i * cw, y, cw, ch, a, b, c, d, 3);
    }
    [prev, next] = [next, prev];
  }
  return want.line ? stitch(segs, cw, ch) : [];
}

/** Join loose segments end to end so dashes and hit-testing work on whole curves. */
function stitch(segs: number[], cw: number, ch: number): Line[] {
  const n = segs.length / 4;
  const key = (i: number) => Math.round((segs[i] / cw) * 256) + ',' + Math.round((segs[i + 1] / ch) * 256);
  const at = new Map<string, number[]>();
  for (let s = 0; s < n; s++) for (const e of [s * 4, s * 4 + 2]) {
    const k = key(e), l = at.get(k);
    l ? l.push(e) : at.set(k, [e]);
  }
  const used = new Uint8Array(n);
  const follow = (e: number): number[] => {
    const out: number[] = [];
    for (;;) {
      const nxt = at.get(key(e))!.find((o) => !used[o >> 2]);
      if (nxt === undefined) return out;
      used[nxt >> 2] = 1;
      e = nxt ^ 2;
      out.push(segs[e], segs[e + 1]);
    }
  };
  const lines: Line[] = [];
  for (let s = 0; s < n; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const fwd = follow(s * 4 + 2), back = follow(s * 4);
    const head: number[] = [];
    for (let i = back.length - 2; i >= 0; i -= 2) head.push(back[i], back[i + 1]);
    lines.push([...head, segs[s * 4], segs[s * 4 + 1], segs[s * 4 + 2], segs[s * 4 + 3], ...fwd]);
  }
  return lines;
}
