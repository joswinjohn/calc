/**
 * Complex arithmetic. A value typed "complex" may be a plain number at run time: every function here
 * accepts either, and returns a plain number when the result is known to be real.
 */
import { scalar } from './runtime';

export interface Cx { re: number; im: number }
export type C = number | Cx;

const cx = (re: number, im: number): Cx => ({ re, im });
export const toCx = (a: C): Cx => (typeof a === 'number' ? { re: a, im: 0 } : a);
const I = cx(0, 1);

/** The real number a complex value stands for, or NaN when it has a genuine imaginary part. */
export const toReal = (a: C): number =>
  typeof a === 'number' ? a : Math.abs(a.im) <= 1e-12 * Math.abs(a.re) || Math.abs(a.im) < 1e-15 ? a.re : NaN;
/** The value as a real if it lies exactly on the real axis. */
const axis = (a: C): number | null => (typeof a === 'number' ? a : a.im === 0 ? a.re : null);

const add = (a: C, b: C): C => { if (typeof a === 'number' && typeof b === 'number') return a + b; const p = toCx(a), q = toCx(b); return cx(p.re + q.re, p.im + q.im); };
const neg = (a: C): C => (typeof a === 'number' ? -a : cx(-a.re, -a.im));
const sub = (a: C, b: C): C => { if (typeof a === 'number' && typeof b === 'number') return a - b; const p = toCx(a), q = toCx(b); return cx(p.re - q.re, p.im - q.im); };
const mul = (a: C, b: C): C => {
  if (typeof a === 'number') return typeof b === 'number' ? a * b : cx(a * b.re, a * b.im);
  if (typeof b === 'number') return cx(a.re * b, a.im * b);
  return cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
};
const div = (a: C, b: C): C => {
  if (typeof b === 'number') return typeof a === 'number' ? a / b : cx(a.re / b, a.im / b);
  const p = toCx(a);
  // Smith's method avoids overflow in |b|².
  if (Math.abs(b.re) >= Math.abs(b.im)) { const r = b.im / b.re, d = b.re + b.im * r; return cx((p.re + p.im * r) / d, (p.im - p.re * r) / d); }
  const r = b.re / b.im, d = b.re * r + b.im;
  return cx((p.re * r + p.im) / d, (p.im * r - p.re) / d);
};
const conj = (a: C): C => (typeof a === 'number' ? a : cx(a.re, -a.im));
const abs = (a: C) => (typeof a === 'number' ? Math.abs(a) : Math.hypot(a.re, a.im));
const arg = (a: C) => { const p = toCx(a); return Math.atan2(p.im === 0 ? 0 : p.im, p.re); };

const sqrt = (a: C): C => {
  const r = axis(a);
  if (r !== null) return r < 0 ? cx(0, Math.sqrt(-r)) : Math.sqrt(r);
  const { re, im } = a as Cx, m = Math.sqrt((Math.hypot(re, im) + Math.abs(re)) / 2), o = Math.abs(im) / (2 * m);
  return re >= 0 ? cx(m, im < 0 ? -o : o) : cx(o, im < 0 ? -m : m);
};
const exp = (a: C): C => { if (typeof a === 'number') return Math.exp(a); const m = Math.exp(a.re); return cx(m * Math.cos(a.im), m * Math.sin(a.im)); };
const ln = (a: C): C => { const r = axis(a); return r !== null && !(r < 0) ? Math.log(r) : cx(Math.log(abs(a)), arg(a)); };
const log = (a: C, b: C): C => { const p = axis(a), q = axis(b); return p !== null && q !== null && p >= 0 && q > 0 ? scalar.log(p, q) : div(ln(a), ln(b)); };

const pow = (a: C, b: C): C => {
  const p = axis(a), q = axis(b);
  if (p !== null && q !== null && (p >= 0 || Number.isInteger(q))) return Math.pow(p, q);
  if (q !== null && Number.isInteger(q) && Math.abs(q) <= 1024) {
    let n = Math.abs(q), base = a, out: C = 1;
    for (; n; n = Math.floor(n / 2)) { if (n % 2) out = mul(out, base); base = mul(base, base); }
    return q < 0 ? div(1, out) : out;
  }
  if (p === 0) return toCx(b).re > 0 ? 0 : NaN;
  return exp(mul(b, ln(a)));
};
/** Odd roots of real numbers stay real; everything else is the principal root. */
const nthroot = (a: C, n: C): C => {
  const p = axis(a), q = axis(n);
  return p !== null && q !== null && (p >= 0 || Math.abs(q % 2) === 1) ? scalar.nthroot(p, q) : pow(a, div(1, n));
};

const sin = (a: C): C => { if (typeof a === 'number') return Math.sin(a); return cx(Math.sin(a.re) * Math.cosh(a.im), Math.cos(a.re) * Math.sinh(a.im)); };
const cos = (a: C): C => { if (typeof a === 'number') return Math.cos(a); return cx(Math.cos(a.re) * Math.cosh(a.im), -Math.sin(a.re) * Math.sinh(a.im)); };
const tan = (a: C): C => {
  if (typeof a === 'number') return Math.tan(a);
  if (Math.abs(a.im) > 300) return cx(0, Math.sign(a.im));
  const d = Math.cos(2 * a.re) + Math.cosh(2 * a.im);
  return cx(Math.sin(2 * a.re) / d, Math.sinh(2 * a.im) / d);
};
// sinh z = -i sin(iz), cosh z = cos(iz), tanh z = -i tan(iz)
const timesI = (a: C): C => { const p = toCx(a); return cx(-p.im, p.re); };
const overI = (a: C): C => { const p = toCx(a); return cx(p.im, -p.re); };
const sinh = (a: C): C => (typeof a === 'number' ? Math.sinh(a) : overI(sin(timesI(a))));
const cosh = (a: C): C => (typeof a === 'number' ? Math.cosh(a) : cos(timesI(a)));
const tanh = (a: C): C => (typeof a === 'number' ? Math.tanh(a) : overI(tan(timesI(a))));

// Kahan's formulas for the inverses; real inputs inside the usual domain stay real.
const within = (a: C, ok: (r: number) => boolean) => { const r = axis(a); return r !== null && ok(r) ? r : null; };
const arcsin = (a: C): C => {
  const r = within(a, (v) => !(Math.abs(v) > 1));
  if (r !== null) return Math.asin(r);
  const p = toCx(sqrt(sub(1, a))), q = toCx(sqrt(add(1, a)));
  return cx(Math.atan2(toCx(a).re, toCx(mul(p, q)).re), Math.asinh(toCx(mul(conj(p), q)).im));
};
const arccos = (a: C): C => {
  const r = within(a, (v) => !(Math.abs(v) > 1));
  if (r !== null) return Math.acos(r);
  const p = toCx(sqrt(sub(1, a))), q = toCx(sqrt(add(1, a)));
  return cx(2 * Math.atan2(p.re, q.re), Math.asinh(toCx(mul(conj(q), p)).im));
};
const arctan = (a: C): C => { const r = axis(a); if (r !== null) return Math.atan(r); const w = timesI(a); return mul(cx(0, 0.5), sub(ln(sub(1, w)), ln(add(1, w)))); };
const arcsinh = (a: C): C => { const r = axis(a); return r !== null ? Math.asinh(r) : overI(arcsin(timesI(a))); };
const arccosh = (a: C): C => {
  const r = within(a, (v) => !(v < 1));
  if (r !== null) return Math.acosh(r);
  const p = toCx(sqrt(sub(a, 1))), q = toCx(sqrt(add(a, 1)));
  return cx(Math.asinh(toCx(mul(conj(p), q)).re), 2 * Math.atan2(p.im, q.re));
};
const arctanh = (a: C): C => { const r = within(a, (v) => !(Math.abs(v) > 1)); return r !== null ? Math.atanh(r) : mul(0.5, sub(ln(add(1, a)), ln(sub(1, a)))); };
const inv = (f: (a: C) => C) => (a: C) => div(1, f(a));
const ofInv = (f: (a: C) => C) => (a: C) => f(div(1, a));

/** Functions with a complex form, by calculator name. */
export const complexFns: Record<string, (...a: any[]) => C> = {
  sqrt, nthroot, exp, ln, log, sin, cos, tan, sinh, cosh, tanh, arcsin, arccos, arctan, arcsinh, arccosh, arctanh,
  sec: inv(cos), csc: inv(sin), cot: (a) => div(cos(a), sin(a)), sech: inv(cosh), csch: inv(sinh), coth: inv(tanh),
  arcsec: ofInv(arccos), arccsc: ofInv(arcsin), arccot: (a) => sub(Math.PI / 2, arctan(a)),
  arcsech: ofInv(arccosh), arccsch: ofInv(arcsinh), arccoth: ofInv(arctanh),
  conj, sign: (a) => { const m = abs(a); return m ? div(a, m) : 0; },
  abs, arg, real: (a: C) => toCx(a).re, imag: (a: C) => toCx(a).im,
};
/** Always real, whatever goes in. */
export const REAL_VALUED = new Set(['abs', 'arg', 'real', 'imag']);
/** May leave the real line even for real input. */
export const WIDENS = new Set(['sqrt', 'nthroot', 'ln', 'log', 'arcsin', 'arccos', 'arccosh', 'arctanh', 'arcsec', 'arccsc', 'arcsech', 'arccoth']);
/** Only exist in complex mode. */
export const COMPLEX_ONLY = new Set(['real', 'imag', 'conj', 'arg']);

const total = (l: C[]) => l.reduce(add, 0);
const split = (f: (x: number) => C) => [(x: number) => toCx(f(x)).re, (x: number) => toCx(f(x)).im] as const;
const fold = (lo: number, hi: number, start: C, op: (a: C, b: C) => C, f: (n: number) => C): C => {
  if (lo !== lo || hi !== hi || hi - lo > 1e6) return NaN;
  let s = start;
  for (let i = lo; i <= hi; i++) s = op(s, f(i));
  return s;
};
/** Fourth-order central difference along the direction `dir`. */
const slope = (f: (z: C) => C, z: Cx, dir: Cx): C => {
  const h = 1e-3 * Math.max(1, abs(z)), at = (k: number) => f(cx(z.re + k * h * dir.re, z.im + k * h * dir.im));
  return div(sub(mul(8, sub(at(1), at(-1))), sub(at(2), at(-2))), 12 * h);
};

export const Z = {
  I, toReal, add, sub, mul, div, neg, pow, fn: complexFns,
  eq: (a: C, b: C) => { const p = toCx(a), q = toCx(b); return p.re === q.re && p.im === q.im; },
  sum: (lo: number, hi: number, f: (n: number) => C) => fold(lo, hi, 0, add, f),
  prod: (lo: number, hi: number, f: (n: number) => C) => fold(lo, hi, 1, mul, f),
  int: (integrate: (a: number, b: number, f: (x: number) => number) => number, lo: number, hi: number, f: (x: number) => C) => { const [u, v] = split(f); return cx(integrate(lo, hi, u), integrate(lo, hi, v)); },
  /** Derivative along the real axis. */
  diff: (f: (x: number) => C, x: number) => slope((z) => f(toCx(z).re), cx(x, 0), cx(1, 0)),
  /** Wirtinger derivative ½(∂x − i∂y), which also covers functions like |z| that aren't holomorphic. */
  wirtinger: (f: (z: C) => C, z: C) => mul(0.5, sub(slope(f, toCx(z), cx(1, 0)), mul(I, slope(f, toCx(z), I)))),
  total, mean: (l: C[]) => div(total(l), l.length),
  sort: (l: C[]) => [...l].sort((a, b) => { const p = toCx(a), q = toCx(b); return p.re - q.re || p.im - q.im; }),
  unique: (l: C[]) => l.filter((a, i) => { const p = toCx(a); return l.findIndex((b) => { const q = toCx(b); return p.re === q.re && p.im === q.im; }) === i; }),
};
