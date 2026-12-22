/** Works out what every line in the list means: definitions, sliders, values, graphs, errors. */
import { MathError, freeNames, functionHead, num, parseRow, parseStatement, substitute, type Ast, type Statement } from '../math/ast';
import { Env, NeedsComplex, type Locals, type Value } from '../math/compile';
import { idName, parseLatex } from '../math/nodes';
import { toCx, toReal, type C } from '../math/complex';
import type { Pt } from '../math/runtime';
import { fit } from './regression';
import type { DragAxis, ExprItem, Item, Plot, Result, Settings, TableItem } from './types';

const RESERVED = new Set(['x', 'y', 'r', 'theta', 'euler', 'pi', 'infty']);
const MAX_CURVES = 100;

const literal = (a: Ast): number | null =>
  a.k === 'num' ? a.v : a.k === 'neg' && a.a.k === 'num' ? -a.a.v : null;

export function analyze(items: Item[], settings: Settings): { results: Map<string, Result>; env: Env } {
  const env = new Env();
  env.complex = settings.complex;
  env.deg = settings.degrees && !settings.complex;
  const results = new Map<string, Result>();
  const exprs = items.filter((i): i is ExprItem => i.type === 'expr' && i.latex.trim() !== '');
  const tables = items.filter((i): i is TableItem => i.type === 'table');

  // Function names first: whether a(b) is a call or a product depends on them.
  const fnNames = new Set<string>();
  const heads = new Map<string, ReturnType<typeof functionHead>>();
  for (const it of exprs) {
    const h = functionHead(parseLatex(it.latex));
    heads.set(it.id, h);
    if (h) fnNames.add(h.name);
  }
  const isFn = (n: string) => fnNames.has(n);
  const define = (name: string, d: Parameters<typeof env.defs.set>[1]) => {
    if (env.defs.has(name)) env.clashes.add(name);
    env.defs.set(name, d);
  };

  const stmts = new Map<string, Statement>();
  const owner = new Map<string, string>();
  for (const it of exprs) {
    try {
      const h = heads.get(it.id);
      if (h) {
        define(h.name, { k: 'fn', params: h.params, ast: parseRow(h.body, isFn) });
        owner.set(it.id, h.name);
        continue;
      }
      const st = parseStatement(it.latex, isFn);
      stmts.set(it.id, st);
      const [lhs, rhs] = st.sides;
      if (st.ops.length === 1 && st.ops[0] === '=' && lhs.k === 'var' && !RESERVED.has(lhs.n) && !(env.complex && lhs.n === 'i')) {
        define(lhs.n, { k: 'var', ast: rhs });
        owner.set(it.id, lhs.n);
      }
    } catch (e) { results.set(it.id, fail(e)); }
  }

  for (const t of tables) defineTable(t);

  // A regression's unknowns become values other lines can use.
  const fits = new Map<string, () => NonNullable<Result['fit']>>();
  for (const [id, st] of stmts) {
    if (!st.ops.includes('~')) continue;
    if (st.ops.length > 1) { results.set(id, { plots: [], error: 'Use a single ~ in a regression, like y_1~mx_1+b.' }); continue; }
    const [lhs, rhs] = st.sides;
    const names = [...new Set([...env.unresolved(lhs), ...env.unresolved(rhs)])].filter((n) => !['x', 'y'].includes(n));
    let done: NonNullable<Result['fit']> | null = null;
    const run = () => (done ??= regress(lhs, rhs, names));
    fits.set(id, run);
    names.forEach((n, i) => define(n, { k: 'val', get: () => ({ ty: 'num', v: run().params[i].value }) }));
  }

  for (const it of exprs) {
    if (results.has(it.id)) continue;
    try { results.set(it.id, describe(it)); } catch (e) { results.set(it.id, fail(e)); }
  }
  for (const t of tables) results.set(t.id, describeTable(t));
  return { results, env };

  function fail(e: unknown): Result {
    if (e instanceof NeedsComplex) return { plots: [], error: e.message, wantsComplex: true };
    if (e instanceof MathError) return { plots: [], error: e.message };
    if (e instanceof RangeError) return { plots: [], error: 'This expression is nested too deeply to evaluate.' };
    console.error(e);
    return { plots: [], error: "This expression couldn't be evaluated." };
  }

  function regress(lhs: Ast, rhs: Ast, names: string[]) {
    const ys = env.evaluate(lhs);
    if (ys.ty !== 'nums') throw new MathError('The left side of a regression should be a list, like y_1.');
    if (!names.length) throw new MathError('Add at least one unknown to fit, like m or b.');
    // Each unknown is a plain number while fitting, so it shadows its own pending definition.
    const locals: Locals = Object.fromEntries(names.map((n) => [n, 'num']));
    const m = env.compile(rhs, locals);
    const one = m.ty === 'num' || m.ty === 'cx', cplx = m.ty === 'cx' || m.ty === 'cxs';
    if (!one && m.ty !== 'nums' && m.ty !== 'cxs') throw new MathError('The right side of a regression should use a list, like x_1.');
    const model = (p: number[]) => { let v = m.fn(...p); if (cplx) v = one ? toReal(v) : v.map(toReal); return one ? ys.v.map(() => v) : v; };
    const n = Math.min(ys.v.length, model(names.map(() => 1)).length);
    const out = fit(model, ys.v.slice(0, n), names.length);
    if (!out) throw new MathError("Couldn't find a fit for this data.");
    return { params: names.map((name, i) => ({ name, value: out.p[i] })), r2: out.r2 };
  }

  /** Raises "undefined" for names that are neither defined nor allowed as plot variables. */
  function check(a: Ast[], allowed: string[], hidden: string[] = []): Set<string> {
    const free = new Set(a.flatMap((x) => [...env.unresolved(x, hidden)]));
    const bad = [...free].filter((n) => !allowed.includes(n));
    if (bad.length) throw new Missing(bad.filter((n) => !RESERVED.has(n)), bad);
    return free;
  }

  function describe(it: ExprItem): Result {
    try { return describeInner(it); } catch (e) {
      if (e instanceof Missing) return { plots: [], error: e.message, missing: e.names, wantsComplex: !env.complex && e.names.includes('i') };
      throw e;
    }
  }

  function describeInner(it: ExprItem): Result {
    const own = owner.get(it.id);
    if (own && env.clashes.has(own)) throw new MathError(`'${own}' is defined more than once.`);
    const def = own ? env.defs.get(own) : undefined;

    if (def?.k === 'fn') {
      check([def.ast], ['x', 'y'], def.params);
      if (def.params.length !== 1) {
        env.compile(def.ast, Object.fromEntries([...def.params, 'x', 'y'].map((p) => [p, 'num'])));
        return { plots: [] };
      }
      const v = def.params[0];
      if (env.unresolved(def.ast, def.params).size) return { plots: [] };
      try { return { plots: curves(def.ast, v, 'y') }; } catch (e) {
        // Fine as a definition even when it can't be drawn, e.g. a function of a list.
        env.compile(def.ast, { [v]: 'nums' });
        return { plots: [] };
      }
    }

    const st = stmts.get(it.id)!;
    const run = fits.get(it.id);
    if (run) return { fit: run(), plots: fitted(stmts.get(it.id)!.sides[1]) };

    if (def?.k === 'var') {
      const n = literal(def.ast);
      if (n !== null) return { plots: [], slider: it.constant ? undefined : { name: own!, value: n }, value: it.constant && { ty: 'num', v: n } };
      const free = check([def.ast], ['x', 'y', 't']);
      if (free.size) { if (free.size === 1 && free.has('x')) return { plots: curves(def.ast, 'x', 'y') }; return { plots: [] }; }
      const value = written(env.constant(own!), def.ast);
      return { value, plots: shapes(value, def.ast) };
    }

    const { sides, ops } = st;
    if (env.complex && ops[0] === '=' && sides[0].k === 'var' && sides[0].n === 'i') throw new MathError("In complex mode 'i' is the imaginary unit, so it can't be redefined.");
    if (!ops.length) return bare(it, sides[0]);
    if (ops.some((o) => o === '!=')) throw new MathError("≠ can only be used inside a condition, like {x≠0}.");
    const [lhs, rhs] = sides;

    if (ops.length === 1 && ops[0] === '=') {
      for (const [a, b] of [[lhs, rhs], [rhs, lhs]] as const) {
        if (a.k !== 'var') continue;
        const free = env.unresolved(b);
        if (a.n === 'y' && !free.has('y')) { check([b], ['x']); return { plots: curves(b, 'x', 'y') }; }
        if (a.n === 'x' && !free.has('x')) { check([b], ['y']); return { plots: curves(b, 'y', 'x') }; }
        if (a.n === 'r' && !free.has('r')) {
          check([b], ['theta']);
          const [lo, hi] = domain(it, 0, env.deg ? 2160 : 12 * Math.PI);
          const k = env.deg ? Math.PI / 180 : 1;
          return { domain: 'theta', plots: each(b, ['theta'], 'num').map((f) => ({ k: 'polar', f: (t: number) => f(t / k), lo: lo * k, hi: hi * k })) };
        }
      }
      check(sides, ['x', 'y']);
      const fs = each({ k: 'bin', op: '-', a: lhs, b: rhs }, ['x', 'y'], 'num');
      if (!check(sides, ['x', 'y']).size) return { plots: [], error: `This equation doesn't involve x or y, so there's nothing to graph.` };
      return { plots: fs.map((f) => ({ k: 'implicit', f })) };
    }

    if (ops.includes('=')) throw new MathError("Equations and inequalities can't be chained together.");
    if (!check(sides, ['x', 'y']).size) throw new MathError("This inequality doesn't involve x or y, so there's nothing to graph.");
    const parts = ops.map((o, i) => {
      const less = o[0] === '<';
      const fs = each({ k: 'bin', op: '-', a: sides[less ? i : i + 1], b: sides[less ? i + 1 : i] }, ['x', 'y'], 'num');
      return { fs, strict: o.length === 1 };
    });
    const n = Math.max(...parts.map((p) => p.fs.length));
    return { plots: Array.from({ length: n }, (_, i) => ({ k: 'region', parts: parts.map((p) => ({ f: p.fs[Math.min(i, p.fs.length - 1)], strict: p.strict })) })) };
  }

  /** Draw a fitted model by letting x stand in for its one data list. */
  function fitted(model: Ast): Plot[] {
    const lists = [...freeNames(model)].filter((n) => { try { return env.defs.has(n) && env.constant(n).ty === 'nums'; } catch { return false; } });
    if (lists.length !== 1) return [];
    try { return curves(substitute(model, { [lists[0]]: { k: 'var', n: 'x' } }), 'x', 'y'); } catch { return []; }
  }

  function bare(it: ExprItem, a: Ast): Result {
    const free = check([a], ['x', 't']);
    if (!free.size) {
      const value = written(env.evaluate(a), a);
      return { value, plots: shapes(value, a) };
    }
    if (free.has('t')) {
      const [lo, hi] = domain(it, 0, 1);
      if (free.has('x')) throw new Missing(['t'], ['t']);
      const { ty } = env.compile(a, { t: 'num' });
      if (ty !== 'pt' && ty !== 'pts' && ty !== 'cx' && ty !== 'cxs') throw new Missing(['t'], ['t']);
      return { domain: 't', plots: each(a, ['t'], 'pt').map((f) => ({ k: 'param', f: f as unknown as (t: number) => Pt, lo, hi })) };
    }
    return { plots: curves(a, 'x', 'y') };
  }

  function domain(it: ExprItem, lo: number, hi: number): [number, number] {
    const read = (s: string | undefined, d: number) => {
      if (!s?.trim()) return d;
      const v = env.evaluate(parseRow(parseLatex(s), isFn));
      if (v.ty !== 'num' || !Number.isFinite(v.v)) throw new MathError('The ends of the domain need to be numbers.');
      return v.v as number;
    };
    return [read(it.domain?.min, lo), read(it.domain?.max, hi)];
  }

  function curves(a: Ast, v: string, k: 'x' | 'y'): Plot[] {
    return each(a, [v], 'num').map((f) => ({ k, f }));
  }

  /** One plain function per curve; a list-valued expression gives a family. */
  function each(a: Ast, vars: string[], want: 'num' | 'pt'): ((...v: number[]) => number)[] {
    const { fn, ty } = env.compile(a, Object.fromEntries(vars.map((v) => [v, 'num'])));
    if (ty === 'cx' || ty === 'cxs') {
      // Real graphs show the stretches where the value is real; parametric curves trace the complex plane.
      const as = (want === 'num' ? toReal : (z: C) => { const { re, im } = toCx(z); return { x: re, y: im }; }) as (z: C) => number;
      if (ty === 'cx') return [(...v) => as(fn(...v))];
      const n = Math.min(fn(...vars.map(() => 1)).length, MAX_CURVES);
      return Array.from({ length: n }, (_, i) => (...v: number[]) => as(fn(...v)[i]));
    }
    if (ty === want) return [fn];
    if (ty === (want === 'num' ? 'nums' : 'pts')) {
      const n = Math.min(fn(...vars.map(() => 1)).length, MAX_CURVES);
      return Array.from({ length: n }, (_, i) => (...v: number[]) => fn(...v)[i]);
    }
    throw new MathError(want === 'num' ? "Points can't be graphed this way. Try writing just the point, like (1,2)." : 'Parametric curves are written as points, like (cos(t),sin(t)).');
  }

  /** Real and imaginary parts of something written as a+bi (b may be a name) or a-2i. */
  function complexParts(a: Ast): [Ast, Ast] | null {
    if (!env.complex || a.k !== 'bin' || (a.op !== '+' && a.op !== '-')) return null;
    const unit = (x: Ast) => x.k === 'var' && x.n === 'i';
    const b = unit(a.b) ? num(1) : a.b.k === 'bin' && a.b.op === '*' && unit(a.b.b) ? a.b.a : null;
    return b && (a.op === '+' || b.k === 'num') ? [a.a, b] : null;
  }
  /** Something written as a+bi stays a point in the plane even when b is 0. */
  function written(v: Value, a: Ast): Value { return v.ty === 'num' && complexParts(a) ? { ty: 'cx', v: { re: v.v, im: 0 } } : v; }

  function shapes(v: Value, a: Ast): Plot[] {
    if (v.ty === 'poly') return [{ k: 'poly', pts: v.v }];
    if (v.ty === 'pts') return [{ k: 'points', pts: v.v }];
    const plane = (z: C) => { const { re, im } = toCx(z); return { x: re, y: im, complex: true }; };
    if (v.ty === 'cxs') return [{ k: 'points', pts: v.v.map(plane) }];
    if (v.ty !== 'pt' && v.ty !== 'cx') return [];
    const axis = (c: Ast): DragAxis => {
      if (literal(c) !== null) return 'literal';
      if (c.k !== 'var') return null;
      const d = env.defs.get(c.n);
      return d?.k === 'var' && literal(d.ast) !== null ? { slider: c.n } : null;
    };
    if (v.ty === 'cx') {
      const parts = complexParts(a), re = parts && axis(parts[0]), im = parts && axis(parts[1]);
      return [{ k: 'points', pts: [plane(v.v)], complex: true, drag: re && im ? [re, im] : undefined }];
    }
    return [{ k: 'points', pts: [v.v], drag: a.k === 'tuple' ? [axis(a.a), axis(a.b)] : undefined }];
  }

  function columnValues(cells: string[]): number[] {
    return cells.map((c) => {
      if (!c.trim()) return NaN;
      const v = env.evaluate(parseRow(parseLatex(c), isFn));
      if (v.ty !== 'num') throw new MathError('Table cells hold single numbers.');
      return v.v;
    });
  }
  function trimmed(t: TableItem, cells: string[]) {
    let n = 0;
    for (const c of t.cols) c.cells.forEach((v, i) => v.trim() && (n = Math.max(n, i + 1)));
    return Array.from({ length: n }, (_, i) => cells[i] ?? '');
  }
  function columnName(latex: string): string | null {
    const r = parseLatex(latex);
    return r.length === 1 && r[0].t === 'id' && !fnNames.has(idName(r[0])) ? idName(r[0]) : null;
  }
  function defineTable(t: TableItem) {
    for (const c of t.cols) {
      const name = columnName(c.latex);
      if (!name || RESERVED.has(name)) continue;
      define(name, { k: 'val', get: () => ({ ty: 'nums', v: columnValues(trimmed(t, c.cells)) }) });
    }
  }
  function describeTable(t: TableItem): Result {
    const values: (number[] | null)[] = [];
    const cols = t.cols.map((c) => {
      try {
        const name = columnName(c.latex);
        if (name && env.clashes.has(name)) throw new MathError(`'${name}' is defined more than once.`);
        if (!c.latex.trim() || name) { values.push(columnValues(trimmed(t, c.cells))); return {}; }
        const v = env.evaluate(parseRow(parseLatex(c.latex), isFn));
        if (v.ty !== 'nums') throw new MathError('Column headings can be a name like x_1, or an expression that uses one.');
        values.push(v.v);
        return { computed: v.v as number[] };
      } catch (e) { values.push(null); return { error: e instanceof MathError ? e.message : fail(e).error }; }
    });
    const plots: Plot[] = [];
    const xs = values[0];
    if (xs) t.cols.forEach((c, i) => {
      const ys = values[i];
      if (!i || !ys || c.hidden) return;
      const pts = xs.map((x, j) => ({ x, y: ys[j] })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
      plots.push({ k: 'points', pts, join: c.line, color: c.color });
    });
    return { plots, cols, error: cols.find((c) => c.error)?.error };
  }
}

class Missing extends MathError {
  constructor(public names: string[], all: string[]) {
    const q = all.map((n) => `'${n}'`);
    super(`${q.length > 1 ? q.slice(0, -1).join(', ') + ' and ' + q[q.length - 1] + " aren't" : q[0] + " isn't"} defined.`);
  }
}
