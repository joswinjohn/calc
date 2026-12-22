/** Numeric library used by compiled expressions. */
export interface Pt { x: number; y: number; /** Shown as x + yi. */ complex?: boolean }

const MAX_LIST = 10000;
const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

function gamma(z: number): number {
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  z -= 1;
  let x = 0.99999999999980993;
  LANCZOS.forEach((c, i) => (x += c / (z + i + 1)));
  const t = z + LANCZOS.length - 0.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}
function factorial(n: number): number {
  if (n < 0 && Number.isInteger(n)) return NaN;
  if (n > 170) return Infinity;
  if (!Number.isInteger(n)) return gamma(n + 1);
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
function gcd(a: number, b: number): number {
  a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b));
  while (b) [a, b] = [b, a % b];
  return a;
}
function nPr(n: number, r: number) {
  if (r < 0 || r > n) return 0;
  let o = 1;
  for (let i = 0; i < r; i++) o *= n - i;
  return o;
}
function nCr(n: number, r: number) {
  if (r < 0 || r > n) return 0;
  r = Math.min(r, n - r);
  let o = 1;
  for (let i = 1; i <= r; i++) o = (o * (n - r + i)) / i;
  return Math.round(o);
}
const root = (x: number, n: number) => (x < 0 && Math.abs(n % 2) === 1 ? -Math.pow(-x, 1 / n) : n === 3 ? Math.cbrt(x) : Math.pow(x, 1 / n));
const { sin, cos, tan, sinh, cosh, tanh, asin, acos, atan, asinh, acosh, atanh, sqrt, log } = Math;

/** Scalar functions; these spread over lists automatically. */
export const scalar: Record<string, (...a: number[]) => number> = {
  sin, cos, tan, sinh, cosh, tanh, sqrt, factorial, nCr, nPr, gcd, nthroot: root,
  sec: (x) => 1 / cos(x), csc: (x) => 1 / sin(x), cot: (x) => cos(x) / sin(x),
  sech: (x) => 1 / cosh(x), csch: (x) => 1 / sinh(x), coth: (x) => 1 / tanh(x),
  arcsin: asin, arccos: acos, arctan: (y, x) => (x === undefined ? atan(y) : Math.atan2(y, x)),
  arcsec: (x) => acos(1 / x), arccsc: (x) => asin(1 / x), arccot: (x) => Math.PI / 2 - atan(x),
  arcsinh: asinh, arccosh: acosh, arctanh: atanh,
  arcsech: (x) => acosh(1 / x), arccsch: (x) => asinh(1 / x), arccoth: (x) => atanh(1 / x),
  ln: log, log: (x, b) => (b === 10 ? Math.log10(x) : b === 2 ? Math.log2(x) : log(x) / log(b)),
  exp: Math.exp, floor: Math.floor, ceil: Math.ceil, abs: Math.abs, sign: Math.sign,
  round: (x, n = 0) => { const k = 10 ** n; return Math.round(x * k) / k; },
  mod: (a, b) => a - b * Math.floor(a / b), lcm: (a, b) => Math.abs(a * b) / gcd(a, b),
};
/** [min, max] argument counts for the functions above that don't take exactly one. */
export const arity: Record<string, [number, number]> = {
  nCr: [2, 2], nPr: [2, 2], gcd: [2, 2], lcm: [2, 2], nthroot: [2, 2], arctan: [1, 2], log: [2, 2], round: [1, 2], mod: [2, 2],
};

const total = (l: number[]) => l.reduce((a, b) => a + b, 0);
const mean = (l: number[]) => total(l) / l.length;
const sumSq = (l: number[]) => { const m = mean(l); return total(l.map((v) => (v - m) ** 2)); };
const cov = (a: number[], b: number[]) => { const p = mean(a), q = mean(b), n = Math.min(a.length, b.length); let s = 0; for (let i = 0; i < n; i++) s += (a[i] - p) * (b[i] - q); return s / (n - 1); };
const sorted = (l: number[]) => [...l].sort((a, b) => a - b);
function quantile(l: number[], q: number) {
  const s = sorted(l), i = (s.length - 1) * q, k = Math.floor(i);
  return q < 0 || q > 1 || !s.length ? NaN : s[k] + ((s[k + 1] ?? s[k]) - s[k]) * (i - k);
}
/** Functions of whole lists that return one number. */
export const aggregate: Record<string, (l: number[]) => number> = {
  total, mean, median: (l) => quantile(l, 0.5), var: (l) => sumSq(l) / (l.length - 1), varp: (l) => sumSq(l) / l.length,
  stdev: (l) => sqrt(sumSq(l) / (l.length - 1)), stdevp: (l) => sqrt(sumSq(l) / l.length),
  length: (l) => l.length, count: (l) => l.length,
  min: (l) => l.reduce((a, b) => (b < a || a !== a ? b : a), NaN), max: (l) => l.reduce((a, b) => (b > a || a !== a ? b : a), NaN),
  gcd: (l) => l.reduce(gcd, 0), lcm: (l) => l.reduce((a, b) => scalar.lcm(a, b), 1),
};

const X = [0.991455371120813, 0.949107912342759, 0.864864423359769, 0.741531185599394, 0.586087235467691, 0.405845151377397, 0.207784955007898, 0];
const K = [0.022935322010529, 0.063092092629979, 0.104790010322250, 0.140653259715525, 0.169004726639267, 0.190350578064785, 0.204432940075298, 0.209482141084728];
const G = [0, 0.129484966168870, 0, 0.279705391489277, 0, 0.381830050505119, 0, 0.417959183673469];

function kronrod(f: (x: number) => number, a: number, b: number): [number, number] {
  const c = (a + b) / 2, h = (b - a) / 2;
  let k = 0, g = 0;
  for (let i = 0; i < 8; i++) {
    const v = i === 7 ? f(c) : f(c - h * X[i]) + f(c + h * X[i]);
    k += K[i] * v; g += G[i] * v;
  }
  return [k * h, Math.abs((k - g) * h)];
}
function integrate(lo: number, hi: number, f: (x: number) => number): number {
  if (lo !== lo || hi !== hi) return NaN;
  if (lo === hi) return 0;
  if (lo > hi) return -integrate(hi, lo, f);
  if (!isFinite(lo) || !isFinite(hi)) {
    // Map an infinite range onto (-1,1) or (0,1).
    if (!isFinite(lo) && !isFinite(hi)) return integrate(-1, 1, (t) => (f(t / (1 - t * t)) * (1 + t * t)) / (1 - t * t) ** 2);
    return integrate(0, 1, (t) => (isFinite(lo) ? f(lo + t / (1 - t)) : f(hi - t / (1 - t))) / (1 - t) ** 2);
  }
  let budget = 400;
  const go = (a: number, b: number, tol: number, depth: number): number => {
    const [v, e] = kronrod(f, a, b);
    if (v !== v || e <= Math.max(tol, 1e-13 * Math.abs(v)) || depth > 40 || --budget < 0) return v;
    const m = (a + b) / 2;
    return go(a, m, tol / 2, depth + 1) + go(m, b, tol / 2, depth + 1);
  };
  return go(lo, hi, 1e-11 * Math.max(1, Math.abs(kronrod(f, lo, hi)[0])), 0);
}

export const R = {
  ...scalar,
  pow: (a: number, b: number) => Math.pow(a, b),
  /** a^(p/q) with integer p and odd q is real for negative a. */
  rpow(a: number, p: number, q: number) {
    return a < 0 && q % 2 && Number.isInteger(p) ? Math.pow(-a, p / q) * (p % 2 ? -1 : 1) : Math.pow(a, p / q);
  },
  padd: (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y }),
  psub: (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y }),
  pmul: (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k }),
  dist: (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y),
  /** Apply f element by element, holding non-list arguments fixed. */
  map(args: unknown[], lists: boolean[], f: (...a: any[]) => unknown) {
    let n = Infinity;
    args.forEach((a, i) => lists[i] && (n = Math.min(n, (a as unknown[]).length)));
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = f(...args.map((a, k) => (lists[k] ? (a as unknown[])[i] : a)));
    return out;
  },
  range(head: number[], end: number) {
    const a = head[0], step = head.length > 1 ? head[1] - a : end >= a ? 1 : -1;
    const n = Math.floor((end - a) / step + 1e-9) + 1;
    const out: number[] = [];
    for (let i = 0; i < Math.min(n, MAX_LIST); i++) out.push(a + i * step);
    return out;
  },
  sum(lo: number, hi: number, f: (n: number) => number) { let s = 0; if (hi - lo > 1e6) return NaN; for (let i = lo; i <= hi; i++) s += f(i); return lo !== lo || hi !== hi ? NaN : s; },
  prod(lo: number, hi: number, f: (n: number) => number) { let s = 1; if (hi - lo > 1e6) return NaN; for (let i = lo; i <= hi; i++) s *= f(i); return lo !== lo || hi !== hi ? NaN : s; },
  int: integrate,
  diff(f: (x: number) => number, x: number) {
    const h = 1e-3 * Math.max(1, Math.abs(x));
    return (8 * (f(x + h) - f(x - h)) - (f(x + 2 * h) - f(x - 2 * h))) / (12 * h);
  },
  at: (l: unknown[], i: number, empty: unknown) => l[Math.floor(i) - 1] ?? empty,
  filter: (l: unknown[], keep: boolean[]) => l.filter((_, i) => keep[i]),
  agg: aggregate,
  sort: sorted,
  unique: (l: number[]) => [...new Set(l)],
  join: (...ls: unknown[]) => ls.flat(1),
  quantile, cov, corr: (a: number[], b: number[]) => cov(a, b) / sqrt(cov(a, a) * cov(b, b)),
  comp(lists: unknown[][], f: (...a: any[]) => unknown) {
    let combos: unknown[][] = [[]];
    for (const l of [...lists].reverse()) combos = l.flatMap((v) => combos.map((c) => [v, ...c])).slice(0, MAX_LIST);
    return combos.map((c) => f(...c));
  },
};
