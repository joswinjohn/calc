/** Typed compiler: Ast -> JavaScript. Types are known up front, so scalar curves run as plain arithmetic. */
import { MathError, freeNames, mapAst, substitute, type Ast } from './ast';
import { derive } from './derive';
import { COMPLEX_ONLY, REAL_VALUED, WIDENS, Z, complexFns, toCx, type C } from './complex';
import { R, aggregate, arity, scalar } from './runtime';

/** 'cx' and 'cxs' only occur in complex mode; a 'cx' may hold a plain number at run time. */
export type Ty = 'num' | 'cx' | 'pt' | 'bool' | 'nums' | 'cxs' | 'pts' | 'bools' | 'poly';
export interface Value { ty: Ty; v: any }
interface Code { c: string; ty: Ty }
export type Locals = Record<string, Ty>;

export type Def =
  | { k: 'var'; ast: Ast }
  | { k: 'fn'; params: string[]; ast: Ast }
  | { k: 'val'; get: () => Value };

const isList = (t: Ty) => t === 'nums' || t === 'cxs' || t === 'pts' || t === 'bools';
const elem = (t: Ty): Ty => (t === 'nums' ? 'num' : t === 'cxs' ? 'cx' : t === 'pts' ? 'pt' : t === 'bools' ? 'bool' : t);
const listOf = (t: Ty): Ty => {
  if (t === 'num') return 'nums';
  if (t === 'cx') return 'cxs';
  if (t === 'pt') return 'pts';
  if (t === 'bool') return 'bools';
  throw new MathError("Lists can't be nested inside other lists.");
};
/** 'cx' when complex numbers appear among otherwise real values. */
const blend = (xs: Code[]): Ty | null => (xs.some((x) => elem(x.ty) === 'cx') && !xs.some((x) => isList(x.ty) && !isList(xs[0].ty)) ? 'cx' : null);
const CONSTANTS: Record<string, number> = { pi: Math.PI, euler: Math.E, infty: Infinity };
const TRIG = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot']);
const ARC = new Set(['arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot']);
const nice = (n: string) => n.replace(/_(.+)/, '_$1').replace('infty', 'infinity');

export class NeedsComplex extends MathError {}

/** Generated code for a known non-negative number, or a known integer. */
const POSITIVE = /^\(\d[\d.e+-]*\)$/, INTEGER = /^\((-?\d+|-\(\d+\))\)$/;

export class Env {
  defs = new Map<string, Def>();
  /** Names defined more than once. */
  clashes = new Set<string>();
  deg = false;
  complex = false;
  private cache = new Map<string, Value>();
  private busy = new Set<string>();
  private uid = 0;

  isFn = (n: string) => this.defs.get(n)?.k === 'fn';

  /** Unresolved names an expression ultimately depends on (x, y, t or undefined variables). */
  unresolved(a: Ast, hidden: string[] = [], seen = new Set<string>()): Set<string> {
    const out = new Set<string>();
    for (const raw of freeNames(a, new Set(), hidden)) {
      const n = raw.replace('()', '');
      const d = this.defs.get(n);
      if (!d) { if (!(n in CONSTANTS) && !(this.complex && n === 'i')) out.add(n); continue; }
      if (d.k === 'val' || seen.has(n)) continue;
      const next = new Set(seen).add(n);
      for (const m of this.unresolved(d.ast, d.k === 'fn' ? d.params : [], next)) out.add(m);
    }
    return out;
  }

  constant(name: string): Value {
    const hit = this.cache.get(name);
    if (hit) return hit;
    if (this.clashes.has(name)) throw new MathError(`'${nice(name)}' is defined more than once.`);
    if (this.busy.has(name)) throw new MathError(`'${nice(name)}' is defined in terms of itself.`);
    const d = this.defs.get(name)!;
    this.busy.add(name);
    try {
      const v = d.k === 'val' ? d.get() : this.evaluate((d as { ast: Ast }).ast);
      this.cache.set(name, v);
      return v;
    } finally { this.busy.delete(name); }
  }

  evaluate(a: Ast): Value {
    const { fn, ty } = this.compile(a, {});
    const v = fn();
    // Settle on real types whenever the values turn out to be real.
    if (ty === 'cx') { const z = toCx(v); return z.im === 0 ? { ty: 'num', v: z.re } : { ty, v: z }; }
    if (ty === 'cxs') { const zs = (v as C[]).map(toCx); return zs.every((z) => z.im === 0) ? { ty: 'nums', v: zs.map((z) => z.re) } : { ty, v: zs }; }
    return { ty, v };
  }

  compile(a: Ast, locals: Locals): { fn: (...args: any[]) => any; ty: Ty } {
    const names = Object.keys(locals);
    const vars = names.map((_, i) => `a${i}`);
    const scope = new Map(names.map((n, i) => [n, { c: vars[i], ty: locals[n] }] as const));
    const code = this.gen(a, scope);
    const V: Record<string, any> = {};
    for (const [n, v] of this.cache) V[n] = v.v;
    return { fn: new Function('R', 'V', 'Z', `"use strict";return (${vars})=>${code.c.startsWith('{') ? `(${code.c})` : code.c}`)(R, V, Z), ty: code.ty };
  }

  private fresh = () => `v${this.uid++}`;

  /** Spread an operation over any list arguments. */
  private lift(args: Code[], ty: Ty, f: (c: string[]) => string): Code {
    if (!args.some((a) => isList(a.ty))) return { c: f(args.map((a) => a.c)), ty };
    const ps = args.map(this.fresh);
    return { c: `R.map([${args.map((a) => a.c)}],[${args.map((a) => isList(a.ty))}],(${ps})=>(${f(ps)}))`, ty: listOf(ty) };
  }

  private gen(a: Ast, s: Map<string, Code>): Code {
    const g = (x: Ast) => this.gen(x, s);
    const needNum = (x: Code, what: string) => {
      if (elem(x.ty) === 'cx') return this.lift([x], 'num', ([c]) => `Z.toReal(${c})`);
      if (elem(x.ty) !== 'num') throw new MathError(`${what} needs a number here, not a ${x.ty === 'poly' ? 'polygon' : elem(x.ty) === 'pt' ? 'point' : 'condition'}.`);
      return x;
    };
    const numList = (x: Code, what: string) => {
      if (x.ty === 'cxs') return needNum(x, what);
      if (x.ty !== 'nums') throw new MathError(`${what} needs a list of numbers, like [1,2,3].`);
      return x;
    };
    const bind = (names: [string, Ty][]) => {
      const inner = new Map(s), ps: string[] = [];
      for (const [n, ty] of names) { const c = this.fresh(); ps.push(c); inner.set(n, { c, ty }); }
      return { inner, ps };
    };

    switch (a.k) {
      case 'num': return { c: `(${a.v})`, ty: 'num' };
      case 'var': {
        const l = s.get(a.n);
        if (l) return l;
        const d = this.defs.get(a.n);
        if (d?.k === 'fn') throw new MathError(`Function '${nice(a.n)}' needs an argument, like ${nice(a.n)}(x).`);
        if (d) {
          if (d.k === 'var' && !this.clashes.has(a.n) && this.unresolved(d.ast).size) {
            // Depends on x or similar: expand in place.
            if (this.busy.has(a.n)) throw new MathError(`'${nice(a.n)}' is defined in terms of itself.`);
            this.busy.add(a.n);
            try { return this.gen(d.ast, s); } finally { this.busy.delete(a.n); }
          }
          const v = this.constant(a.n);
          return v.ty === 'num' ? { c: `(${v.v})`, ty: 'num' } : { c: `V[${JSON.stringify(a.n)}]`, ty: v.ty };
        }
        if (this.complex && a.n === 'i') return { c: 'Z.I', ty: 'cx' };
        if (a.n in CONSTANTS) return { c: `(${CONSTANTS[a.n]})`, ty: 'num' };
        throw new MathError(`'${nice(a.n)}' isn't defined.`);
      }
      case 'neg': { const x = g(a.a); if (elem(x.ty) === 'cx') return this.lift([x], 'cx', ([c]) => `Z.neg(${c})`); return elem(x.ty) === 'pt' ? this.lift([x], 'pt', ([c]) => `R.pmul(${c},-1)`) : this.lift([needNum(x, 'Negation')], 'num', ([c]) => `(-${c})`); }
      case 'bin': return this.binary(a, g, needNum);
      case 'tuple': return this.lift([needNum(g(a.a), 'A point'), needNum(g(a.b), 'A point')], 'pt', ([x, y]) => `({x:${x},y:${y}})`);
      case 'member': {
        const x = g(a.a);
        if (elem(x.ty) !== 'pt') throw new MathError(`Only points have a .${a.m} coordinate.`);
        return this.lift([x], 'num', ([c]) => `${c}.${a.m}`);
      }
      case 'list': {
        const items = a.items.map(g);
        const ty = blend(items) ?? items[0]?.ty ?? 'num';
        if (items.some((i) => i.ty !== ty && !(ty === 'cx' && i.ty === 'num'))) throw new MathError("Lists can't mix numbers and points.");
        return { c: `[${items.map((i) => i.c)}]`, ty: listOf(ty) };
      }
      case 'range': return { c: `R.range([${a.head.slice(0, 2).map((h) => needNum(g(h), 'A range').c)}],${needNum(g(a.end), 'A range').c})`, ty: 'nums' };
      case 'for': {
        const lists = a.binds.map((b) => { const l = g(b.list); if (!isList(l.ty)) throw new MathError(`'${nice(b.n)}' needs a list, like [1...5].`); return l; });
        const { inner, ps } = bind(a.binds.map((b, i) => [b.n, elem(lists[i].ty)]));
        const body = this.gen(a.body, inner);
        return { c: `R.comp([${lists.map((l) => l.c)}],(${ps})=>(${body.c}))`, ty: listOf(body.ty) };
      }
      case 'cmp': {
        const raw = a.sides.map(g);
        if (raw.some((x) => elem(x.ty) === 'cx') && a.ops.every((o) => o === '=' || o === '!=')) {
          raw.forEach((x) => elem(x.ty) !== 'cx' && needNum(x, 'A comparison'));
          return this.lift(raw, 'bool', (c) => '(' + a.ops.map((o, i) => `${o === '=' ? '' : '!'}Z.eq(${c[i]},${c[i + 1]})`).join('&&') + ')');
        }
        const sides = raw.map((x) => needNum(x, 'A comparison'));
        return this.lift(sides, 'bool', (c) => '(' + a.ops.map((o, i) => `${c[i]}${o === '=' ? '===' : o === '!=' ? '!==' : o}${c[i + 1]}`).join('&&') + ')');
      }
      case 'piece': {
        const conds = a.cases.map((c) => g(c.cond)), vals = a.cases.map((c) => g(c.val));
        const last = a.other && g(a.other);
        const ty = blend(last ? [...vals, last] : vals) ?? elem(vals[0].ty);
        const other = last ? last : { c: ty === 'pt' ? '({x:NaN,y:NaN})' : 'NaN', ty };
        if ([...vals, other].some((v) => elem(v.ty) !== ty && !(ty === 'cx' && elem(v.ty) === 'num'))) throw new MathError("The cases of a piecewise expression can't mix numbers and points.");
        const n = conds.length;
        return this.lift([...conds, ...vals, other], ty, (c) => '(' + conds.map((_, i) => `${c[i]}?${c[n + i]}:`).join('') + c[2 * n] + ')');
      }
      case 'fold': case 'int': {
        const lo = g(a.lo), hi = g(a.hi);
        const { inner, ps } = bind([[a.n, 'num']]);
        const body = this.gen(a.body, inner);
        const what = a.k === 'int' ? 'An integral' : 'A sum or product';
        if (body.ty === 'cx') {
          return this.lift([needNum(lo, what), needNum(hi, what)], 'cx', ([l, h]) => (a.k === 'int' ? `Z.int(R.int,${l},${h},${ps}=>(${body.c}))` : `Z.${a.op}(${l},${h},${ps}=>(${body.c}))`));
        }
        if (body.ty !== 'num') throw new MathError(`${what} needs a number inside it.`);
        return this.lift([needNum(lo, what), needNum(hi, what)], 'num', ([l, h]) => `R.${a.k === 'int' ? 'int' : a.op}(${l},${h},${ps}=>(${body.c}))`);
      }
      case 'deriv': return this.derivative(a.body, a.n, { k: 'var', n: a.n }, s);
      case 'index': {
        const l = g(a.a), i = g(a.i);
        if (!isList(l.ty)) throw new MathError('Only lists can be indexed with square brackets.');
        if (i.ty === 'bools') return { c: `R.filter(${l.c},${i.c})`, ty: l.ty };
        const empty = l.ty === 'pts' ? '{x:NaN,y:NaN}' : 'NaN';
        if (i.ty === 'nums') { const v = this.fresh(); return { c: `${i.c}.map(${v}=>R.at(${l.c},${v},${empty}))`, ty: l.ty }; }
        return { c: `R.at(${l.c},${needNum(i, 'An index').c},${empty})`, ty: elem(l.ty) };
      }
      case 'app': {
        const d = this.defs.get(a.f);
        if (d?.k !== 'fn') throw new MathError(`Function '${nice(a.f)}' isn't defined.`);
        if (this.clashes.has(a.f)) throw new MathError(`'${nice(a.f)}' is defined more than once.`);
        if (d.params.length !== a.args.length) throw new MathError(`Function '${nice(a.f)}' takes ${d.params.length} argument${d.params.length > 1 ? 's' : ''}, not ${a.args.length}.`);
        if (a.primes) {
          if (d.params.length !== 1) throw new MathError('Prime notation works on functions of one variable.');
          let body: Ast = d.ast;
          for (let i = 1; i < a.primes; i++) body = { k: 'deriv', n: d.params[0], body };
          return this.derivative(body, d.params[0], a.args[0], s);
        }
        const args = a.args.map(g);
        const scope = new Map(s), ps = args.map(this.fresh);
        d.params.forEach((p, i) => scope.set(p, { c: ps[i], ty: args[i].ty }));
        const key = a.f + '()';
        if (this.busy.has(key)) throw new MathError(`'${nice(a.f)}' is defined in terms of itself.`);
        this.busy.add(key);
        try {
          const body = this.gen(d.ast, scope);
          return { c: `((${ps})=>(${body.c}))(${args.map((x) => x.c)})`, ty: body.ty };
        } finally { this.busy.delete(key); }
      }
      case 'fn': return this.builtin(a, g, needNum, numList);
    }
  }

  private derivative(body: Ast, v: string, at: Ast, s: Map<string, Code>): Code {
    const arg = this.gen(at, s);
    const at_ = elem(arg.ty), holo = at_ === 'cx';
    if (at_ !== 'num' && !holo) throw new MathError('Derivatives need a number to evaluate at.');
    const p = this.fresh();
    const inner = new Map(s).set(v, { c: p, ty: at_ });
    // Surface real errors (such as undefined names) before trying the symbolic form.
    const plain = this.gen(body, inner);
    const sym = derive(body, v, {
      deg: this.deg, complex: this.complex, holo,
      expand: (x) => this.expand(x, holo),
      value: (n) => { const d = this.defs.get(n); return d?.k === 'var' && this.unresolved(d.ast).has(v) ? d.ast : null; },
    });
    const out = sym && this.gen(sym, inner);
    if (!out && plain.ty !== 'num' && plain.ty !== 'cx') throw new MathError("This expression can't be differentiated.");
    return this.lift([arg], out ? out.ty : holo ? 'cx' : plain.ty, ([x]) => (out ? `(${p}=>(${out.c}))(${x})` : `${holo ? 'Z.wirtinger' : plain.ty === 'cx' ? 'Z.diff' : 'R.diff'}(${p}=>(${plain.c}),${x})`));
  }

  private expand(x: Extract<Ast, { k: 'app' }>, holo: boolean): Ast {
    const d = this.defs.get(x.f);
    if (d?.k !== 'fn') throw new MathError(`Function '${nice(x.f)}' isn't defined.`);
    let body: Ast = d.ast;
    for (let i = 0; i < x.primes; i++) {
      const n = derive(body, d.params[0], { deg: this.deg, complex: this.complex, holo, expand: (y) => this.expand(y, holo), value: () => null });
      if (!n) throw 0; // no symbolic form: use the numeric derivative
      body = n;
    }
    const strip = (y: Ast): Ast => (y.k === 'app' ? this.expand({ ...y, args: y.args.map(strip) }, holo) : mapAst(y, strip));
    return substitute(strip(body), Object.fromEntries(d.params.map((p, i) => [p, x.args[i]])));
  }

  private binary(a: Extract<Ast, { k: 'bin' }>, g: (a: Ast) => Code, needNum: (c: Code, w: string) => Code): Code {
    const x = g(a.a);
    if (this.complex) {
      const y = g(a.b), tx = elem(x.ty), ty = elem(y.ty), both = [tx, ty].every((t) => t === 'num' || t === 'cx');
      const leaves = a.op === '^' && !POSITIVE.test(x.c) && !INTEGER.test(y.c);
      if (both && (tx === 'cx' || ty === 'cx' || leaves)) {
        const f = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '^': 'pow' }[a.op];
        return this.lift([x, y], 'cx', ([p, q]) => `Z.${f}(${p},${q})`);
      }
      if (both && a.op === '^') return this.lift([x, y], 'num', ([p, q]) => `Math.pow(${p},${q})`);
    }
    if (a.op === '^') {
      needNum(x, 'An exponent');
      const e = a.b.k === 'neg' ? a.b.a : a.b;
      if (e.k === 'bin' && e.op === '/' && e.b.k === 'num' && e.b.v % 2 === 1) {
        const sign = a.b.k === 'neg' ? '-' : '';
        return this.lift([x, needNum(g(e.a), 'An exponent')], 'num', ([b, p]) => `R.rpow(${b},${sign}${p},${(e.b as { v: number }).v})`);
      }
      if (a.b.k === 'num' && a.b.v === 2 && /^\w+$/.test(x.c) && x.ty === 'num') return { c: `(${x.c}*${x.c})`, ty: 'num' };
      return this.lift([x, needNum(g(a.b), 'An exponent')], 'num', ([b, p]) => `Math.pow(${b},${p})`);
    }
    const y = g(a.b), xp = elem(x.ty) === 'pt', yp = elem(y.ty) === 'pt';
    if (!xp && !yp) {
      const word = { '+': 'Addition', '-': 'Subtraction', '*': 'Multiplication', '/': 'Division' }[a.op];
      return this.lift([needNum(x, word), needNum(y, word)], 'num', ([p, q]) => `(${p}${a.op}${q})`);
    }
    if ((a.op === '+' || a.op === '-') && xp && yp) return this.lift([x, y], 'pt', ([p, q]) => `R.p${a.op === '+' ? 'add' : 'sub'}(${p},${q})`);
    if (a.op === '*' && xp !== yp) return this.lift(xp ? [x, needNum(y, 'Scaling')] : [y, needNum(x, 'Scaling')], 'pt', ([p, q]) => `R.pmul(${p},${q})`);
    if (a.op === '/' && !yp) return this.lift([x, needNum(y, 'Scaling')], 'pt', ([p, q]) => `R.pmul(${p},1/${q})`);
    throw new MathError("Points can be added together or scaled by a number, but not combined this way.");
  }

  private builtin(a: Extract<Ast, { k: 'fn' }>, g: (a: Ast) => Code, needNum: (c: Code, w: string) => Code, numList: (c: Code, w: string) => Code): Code {
    const { f } = a, args = a.args.map(g), n = args.length;
    const count = (lo: number, hi: number) => {
      if (n < lo || n > hi) throw new MathError(`Function '${f}' takes ${lo === hi ? lo : `${lo} or ${hi}`} argument${hi > 1 ? 's' : ''}, not ${n}.`);
    };
    if (COMPLEX_ONLY.has(f) && !this.complex) throw new NeedsComplex(`Function '${f}' works in complex mode.`);
    if (this.complex && args.length) {
      const some = args.some((x) => elem(x.ty) === 'cx');
      if (args.every((x) => ['num', 'cx'].includes(elem(x.ty))) && f in complexFns && !(f === 'arctan' && n === 2)) {
        const leaves = WIDENS.has(f) && !(['sqrt', 'ln', 'log', 'nthroot'].includes(f) && args.every((x) => POSITIVE.test(x.c)));
        if (some || leaves || COMPLEX_ONLY.has(f)) {
          count(...(arity[f] ?? [1, 1]));
          return this.lift(args, REAL_VALUED.has(f) ? 'num' : 'cx', (c) => `Z.fn.${f}(${c})`);
        }
      }
      if (some && args[0].ty === 'cxs' && n === 1 && ['total', 'mean', 'sort', 'unique'].includes(f)) {
        return { c: `Z.${f}(${args[0].c})`, ty: f === 'total' || f === 'mean' ? 'cx' : 'cxs' };
      }
      // Everything else is defined for real numbers only.
      if (some && !['join', 'length', 'count'].includes(f)) args.forEach((x, k) => { if (elem(x.ty) === 'cx') args[k] = needNum(x, f); });
    }
    if (f === 'distance' || f === 'midpoint') {
      count(2, 2);
      if (args.some((x) => elem(x.ty) !== 'pt')) throw new MathError(`Function '${f}' needs two points.`);
      return f === 'distance' ? this.lift(args, 'num', ([p, q]) => `R.dist(${p},${q})`) : this.lift(args, 'pt', ([p, q]) => `R.pmul(R.padd(${p},${q}),0.5)`);
    }
    if (f === 'polygon') {
      if (args.some((x) => elem(x.ty) !== 'pt')) throw new MathError('Polygons are made of points, like polygon((0,0),(1,0),(0,1)).');
      return { c: `R.join(${args.map((x) => x.c)})`, ty: 'poly' };
    }
    if (f === 'join') {
      const ty = blend(args) ?? elem(args[0]?.ty ?? 'num');
      if (args.some((x) => elem(x.ty) !== ty && !(ty === 'cx' && elem(x.ty) === 'num'))) throw new MathError("Lists can't mix numbers and points.");
      return { c: `R.join(${args.map((x) => x.c)})`, ty: listOf(ty) };
    }
    if (f === 'length' || f === 'count') { count(1, 1); if (!isList(args[0].ty)) throw new MathError(`Function '${f}' needs a list, like [1,2,3].`); return { c: `${args[0].c}.length`, ty: 'num' }; }
    if (f === 'mean' || f === 'total') if (n === 1 && args[0].ty === 'pts') {
      const v = this.fresh();
      return { c: `(${v}=>({x:R.agg.${f}(${v}.map(p=>p.x)),y:R.agg.${f}(${v}.map(p=>p.y))}))(${args[0].c})`, ty: 'pt' };
    }
    if (f === 'sort' || f === 'unique') { count(1, 1); return { c: `R.${f}(${numList(args[0], `Function '${f}'`).c})`, ty: 'nums' }; }
    if (f === 'quantile') { count(2, 2); return { c: `R.quantile(${numList(args[0], 'Quantile').c},${needNum(args[1], 'Quantile').c})`, ty: 'num' }; }
    if (f === 'corr' || f === 'cov') { count(2, 2); return { c: `R.${f}(${args.map((x) => numList(x, `Function '${f}'`).c)})`, ty: 'num' }; }
    if (f in aggregate && (n !== 2 || !(f === 'gcd' || f === 'lcm') || args.some((x) => x.ty !== 'num'))) {
      if (!n) throw new MathError(`Function '${f}' needs at least one argument.`);
      if (n === 1) return { c: `R.agg.${f}(${needNum(args[0], `Function '${f}'`).ty === 'nums' ? args[0].c : `[${args[0].c}]`})`, ty: 'num' };
      return this.lift(args.map((x) => needNum(x, `Function '${f}'`)), 'num', (c) => ((f === 'min' || f === 'max') ? `Math.${f}(${c})` : `R.agg.${f}([${c}])`));
    }
    if (!(f in scalar)) throw new MathError(`Function '${f}' isn't supported.`);
    count(...(arity[f] ?? [1, 1]));
    args.forEach((x) => needNum(x, `Function '${f}'`));
    const deg = this.deg;
    return this.lift(args, 'num', (c) => {
      if (deg && TRIG.has(f)) return `R.${f}(${c[0]}*${Math.PI / 180})`;
      if (deg && ARC.has(f)) return `(R.${f}(${c})*${180 / Math.PI})`;
      if (['sin', 'cos', 'tan', 'exp', 'abs', 'floor', 'ceil', 'sqrt'].includes(f)) return `Math.${f}(${c})`;
      return `R.${f}(${c})`;
    });
  }
}
