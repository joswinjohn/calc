/** Symbolic differentiation. Returns null when a rule is missing so callers can fall back to numerics. */
import { num, substitute, type Ast } from './ast';

const bin = (op: '+' | '-' | '*' | '/' | '^', a: Ast, b: Ast): Ast => {
  const az = a.k === 'num' ? a.v : NaN, bz = b.k === 'num' ? b.v : NaN;
  if (op === '+') { if (az === 0) return b; if (bz === 0) return a; }
  if (op === '-') { if (bz === 0) return a; if (az === 0) return { k: 'neg', a: b }; }
  if (op === '*') { if (az === 0 || bz === 0) return num(0); if (az === 1) return b; if (bz === 1) return a; }
  if (op === '/') { if (az === 0) return num(0); if (bz === 1) return a; }
  if (op === '^' && bz === 1) return a;
  return { k: 'bin', op, a, b };
};
const fn = (f: string, ...args: Ast[]): Ast => ({ k: 'fn', f, args });
const sq = (a: Ast) => bin('^', a, num(2));
const neg = (a: Ast): Ast => (a.k === 'num' ? num(-a.v) : { k: 'neg', a });
const one = num(1);

const RULES: Record<string, (u: Ast) => Ast> = {
  sin: (u) => fn('cos', u), cos: (u) => neg(fn('sin', u)), tan: (u) => sq(fn('sec', u)),
  sec: (u) => bin('*', fn('sec', u), fn('tan', u)), csc: (u) => neg(bin('*', fn('csc', u), fn('cot', u))),
  cot: (u) => neg(sq(fn('csc', u))),
  sinh: (u) => fn('cosh', u), cosh: (u) => fn('sinh', u), tanh: (u) => sq(fn('sech', u)),
  arcsin: (u) => bin('/', one, fn('sqrt', bin('-', one, sq(u)))),
  arccos: (u) => neg(bin('/', one, fn('sqrt', bin('-', one, sq(u))))),
  arctan: (u) => bin('/', one, bin('+', one, sq(u))),
  arcsinh: (u) => bin('/', one, fn('sqrt', bin('+', sq(u), one))),
  arctanh: (u) => bin('/', one, bin('-', one, sq(u))),
  exp: (u) => fn('exp', u), ln: (u) => bin('/', one, u),
  sqrt: (u) => bin('/', one, bin('*', num(2), fn('sqrt', u))),
  abs: (u) => bin('/', u, fn('abs', u)),
};
const FORWARD_TRIG = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot']);
const INVERSE_TRIG = new Set(['arcsin', 'arccos', 'arctan']);

/** `expand` inlines a user function call; `depends` says whether a named value varies with v. */
export function derive(a: Ast, v: string, ctx: { expand: (a: Extract<Ast, { k: 'app' }>) => Ast; value: (n: string) => Ast | null; deg: boolean; complex?: boolean; /** Differentiating with respect to a complex variable. */ holo?: boolean }): Ast | null {
  const d = (x: Ast): Ast => {
    switch (x.k) {
      case 'num': return num(0);
      case 'var': {
        if (x.n === v) return one;
        const def = ctx.value(x.n);
        return def ? d(def) : num(0);
      }
      case 'neg': return neg(d(x.a));
      case 'tuple': return { k: 'tuple', a: d(x.a), b: d(x.b) };
      case 'app': return d(ctx.expand(x));
      case 'deriv': { const inner = derive(x.body, x.n, ctx); if (!inner) throw 0; return d(inner); }
      case 'piece': return { ...x, cases: x.cases.map((c) => ({ cond: c.cond, val: d(c.val) })), other: x.other && d(x.other) };
      case 'fold': if (x.op === 'sum' && x.n !== v) return { ...x, body: d(x.body) }; throw 0;
      case 'int': {
        // Leibniz rule for limits that vary; the integrand must not depend on v itself.
        if (x.n !== v && !isZero(d(x.body))) throw 0;
        const at = (e: Ast) => bin('*', substitute(x.body, { [x.n]: e }), d(e));
        return bin('-', at(x.hi), at(x.lo));
      }
      case 'bin': {
        const { a, b } = x;
        if (x.op === '+' || x.op === '-') return bin(x.op, d(a), d(b));
        const da = d(a), db = d(b);
        if (x.op === '*') return bin('+', bin('*', da, b), bin('*', a, db));
        if (x.op === '/') return isZero(db) ? bin('/', da, b) : bin('/', bin('-', bin('*', da, b), bin('*', a, db)), sq(b));
        if (isZero(db)) return bin('*', bin('*', b, bin('^', a, b.k === 'num' ? num(b.v - 1) : lower(b))), da);
        const grow = bin('*', x, bin('*', db, fn('ln', a)));
        return isZero(da) ? grow : bin('+', grow, bin('*', bin('*', b, bin('^', a, lower(b))), da));
      }
      case 'fn': {
        const u = x.args[0];
        if (x.f === 'log' && isZero(d(x.args[1]))) return bin('/', d(u), bin('*', u, fn('ln', x.args[1])));
        if (x.f === 'nthroot' && isZero(d(x.args[1]))) return bin('/', bin('*', x, d(u)), bin('*', x.args[1], u));
        if (ctx.complex && ['abs', 'real', 'imag', 'conj', 'arg', 'sign'].includes(x.f)) {
          const du = d(u);
          if (isZero(du)) return num(0);
          if (ctx.holo || x.f === 'sign') throw 0;
          if (x.f === 'abs') return bin('/', fn('real', bin('*', fn('conj', u), du)), x);
          return x.f === 'arg' ? fn('imag', bin('/', du, u)) : fn(x.f, du);
        }
        const rule = RULES[x.f];
        if (!rule || x.args.length !== 1) { if (x.args.every((y) => isZero(d(y)))) return num(0); throw 0; }
        let out = bin('*', rule(u), d(u));
        if (ctx.deg && FORWARD_TRIG.has(x.f)) out = bin('*', out, num(Math.PI / 180));
        if (ctx.deg && INVERSE_TRIG.has(x.f)) out = bin('*', out, num(180 / Math.PI));
        return out;
      }
      default: throw 0;
    }
  };
  // p/q - 1 stays a ratio of integers so odd roots of negatives keep working.
  const lower = (b: Ast): Ast =>
    b.k === 'bin' && b.op === '/' ? { k: 'bin', op: '/', a: b.a.k === 'num' && b.b.k === 'num' ? num(b.a.v - b.b.v) : bin('-', b.a, b.b), b: b.b } : bin('-', b, one);
  try { return d(a); } catch (e) { if (e === 0) return null; throw e; }
}
const isZero = (a: Ast) => a.k === 'num' && a.v === 0;
