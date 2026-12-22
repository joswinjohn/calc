/** Layout tree -> meaning. */
import { INVERSE } from './names';
import { bareArgEnd, derivativeVar, findDifferential, idName, parseLatex, type Row } from './nodes';

export class MathError extends Error {}

export type Cmp = '<' | '>' | '<=' | '>=' | '=' | '!=';
export type Ast =
  | { k: 'num'; v: number }
  | { k: 'var'; n: string }
  | { k: 'app'; f: string; args: Ast[]; primes: number }
  | { k: 'fn'; f: string; args: Ast[] }
  | { k: 'neg'; a: Ast }
  | { k: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Ast; b: Ast }
  | { k: 'list'; items: Ast[] }
  | { k: 'range'; head: Ast[]; end: Ast }
  | { k: 'for'; body: Ast; binds: { n: string; list: Ast }[] }
  | { k: 'tuple'; a: Ast; b: Ast }
  | { k: 'cmp'; ops: Cmp[]; sides: Ast[] }
  | { k: 'piece'; cases: { cond: Ast; val: Ast }[]; other?: Ast }
  | { k: 'fold'; op: 'sum' | 'prod'; n: string; lo: Ast; hi: Ast; body: Ast }
  | { k: 'int'; n: string; lo: Ast; hi: Ast; body: Ast }
  | { k: 'deriv'; n: string; body: Ast }
  | { k: 'index'; a: Ast; i: Ast }
  | { k: 'member'; a: Ast; m: 'x' | 'y' };

export interface Statement { sides: Ast[]; ops: (Cmp | '~')[]; raw: Row }

const RELATIONS = new Set(['<', '>', '<=', '>=', '=', '!=', '~']);
export const num = (v: number): Ast => ({ k: 'num', v });

function split(row: Row, sep: string): Row[] {
  const out: Row[] = [[]];
  for (const n of row) n.t === 'op' && n.v === sep ? out.push([]) : out[out.length - 1].push(n);
  return out;
}

/** If the row reads f(a,b)=…, return the function's name and parameters. */
export function functionHead(row: Row): { name: string; params: string[]; body: Row } | null {
  const [f, g, eq] = row;
  if (f?.t !== 'id' || g?.t !== 'grp' || g.o !== '(' || eq?.t !== 'op' || eq.v !== '=') return null;
  const name = idName(f);
  if (['x', 'y', 'euler', 'pi', 'r', 'theta'].includes(name)) return null;
  const params: string[] = [];
  for (const part of split(g.b, ',')) {
    if (part.length !== 1 || part[0].t !== 'id') return null;
    params.push(idName(part[0]));
  }
  return { name, params, body: row.slice(3) };
}

export function parseStatement(latex: string, isFn: (n: string) => boolean): Statement {
  const row = parseLatex(latex);
  const sides: Row[] = [[]];
  const ops: (Cmp | '~')[] = [];
  for (const n of row) {
    if (n.t === 'op' && RELATIONS.has(n.v)) { ops.push(n.v as Cmp); sides.push([]); }
    else sides[sides.length - 1].push(n);
  }
  return { sides: sides.map((s) => parseRow(s, isFn)), ops, raw: row };
}

export function parseRow(row: Row, isFn: (n: string) => boolean): Ast {
  let p = 0;
  const sub = (r: Row) => parseRow(r, isFn);
  const op = (v: string) => { const n = row[p]; return n?.t === 'op' && n.v === v; };

  function sum(): Ast {
    let a = product();
    while (op('+') || op('-')) {
      const o = (row[p++] as { v: '+' | '-' }).v;
      a = { k: 'bin', op: o, a, b: product() };
    }
    return a;
  }

  function product(): Ast {
    if (op('-')) { p++; return { k: 'neg', a: product() }; }
    if (op('+')) { p++; return product(); }
    let a = factor();
    for (;;) {
      if (op('*') || op('/')) {
        const o = (row[p++] as { v: '*' | '/' }).v;
        const neg = op('-') && ++p;
        const b = factor();
        a = { k: 'bin', op: o, a, b: neg ? { k: 'neg', a: b } : b };
      } else if (p < row.length && row[p].t !== 'op') a = { k: 'bin', op: '*', a, b: factor() };
      else return a;
    }
  }

  function factor(): Ast {
    let a = atom();
    for (;;) {
      const n = row[p];
      if (n?.t === 'sup') { p++; a = { k: 'bin', op: '^', a, b: sub(n.b) }; }
      else if (op('!')) { p++; a = { k: 'fn', f: 'factorial', args: [a] }; }
      else if (n?.t === 'grp' && n.o === '[') { p++; a = { k: 'index', a, i: condOrRow(n.b) }; }
      else if (op('.')) {
        const m = row[p + 1];
        if (m?.t !== 'id' || (m.v !== 'x' && m.v !== 'y')) throw new MathError("Use '.x' or '.y' to read a coordinate.");
        p += 2;
        a = { k: 'member', a, m: m.v };
      } else return a;
    }
  }

  function atom(): Ast {
    const n = row[p++];
    if (!n) throw new MathError(row.length ? 'Something is missing at the end.' : 'You have an empty spot to fill in.');
    switch (n.t) {
      case 'num': {
        const v = Number(n.v);
        if (Number.isNaN(v)) throw new MathError(`'${n.v}' has too many decimal points.`);
        return num(v);
      }
      case 'id': {
        const name = idName(n);
        let primes = 0;
        while (op("'")) { primes++; p++; }
        const g = row[p];
        if (g?.t === 'grp' && g.o === '(' && isFn(name)) {
          p++;
          return { k: 'app', f: name, args: split(g.b, ',').map(sub), primes };
        }
        if (primes) throw new MathError(`'${name}' isn't a function, so it has no derivative to show.`);
        if (isFn(name)) throw new MathError(`Function '${name}' needs an argument, like ${name}(x).`);
        return { k: 'var', n: name };
      }
      case 'sqrt': return n.i?.length ? { k: 'fn', f: 'nthroot', args: [sub(n.a), sub(n.i)] } : { k: 'fn', f: 'sqrt', args: [sub(n.a)] };
      case 'frac': {
        const v = derivativeVar(n);
        if (v) return { k: 'deriv', n: v, body: product() };
        return { k: 'bin', op: '/', a: sub(n.n), b: sub(n.d) };
      }
      case 'grp': return group(n.o, n.b);
      case 'fn': return call(n);
      case 'big': return big(n);
      case 'op': throw new MathError(n.v === ',' ? "Put parentheses around points, like (1,2)." : `Unexpected '${n.v}' here.`);
      default: throw new MathError('An exponent or subscript needs something in front of it.');
    }
  }

  function call(n: Extract<Row[number], { t: 'fn' }>): Ast {
    let f = n.v, power: Ast | undefined;
    const s = row[p];
    if (s?.t === 'sup') {
      p++;
      const e = sub(s.b);
      if (e.k === 'neg' && e.a.k === 'num' && e.a.v === 1 && INVERSE[f]) f = INVERSE[f];
      else power = e;
    }
    let args: Ast[];
    const g = row[p];
    if (g?.t === 'grp' && g.o === '(') {
      p++;
      args = g.b.length ? split(g.b, ',').map(sub) : [];
    } else {
      const end = bareArgEnd(row, p);
      if (end === p) throw new MathError(`Function '${f}' needs an argument, like ${f}(x).`);
      args = [sub(row.slice(p, end))];
      p = end;
    }
    if (f === 'log') args.push(n.sub ? sub(n.sub) : args.length < 2 ? num(10) : args.pop()!);
    const out: Ast = { k: 'fn', f, args };
    return power ? { k: 'bin', op: '^', a: out, b: power } : out;
  }

  function big(n: Extract<Row[number], { t: 'big' }>): Ast {
    if (!n.lo?.length || !n.hi?.length) throw new MathError('Fill in both the lower and upper limits.');
    if (n.v === 'int') {
      const d = findDifferential(row, p);
      if (d < 0) throw new MathError("Finish the integral with a differential, like 'dx'.");
      const v = row[d + 1] as { v: string; sub?: string; t: 'id' };
      const body = d === p ? num(1) : sub(row.slice(p, d));
      p = d + 2;
      return { k: 'int', n: idName(v), lo: sub(n.lo), hi: sub(n.hi), body };
    }
    const [v, eq] = n.lo;
    if (v?.t !== 'id' || eq?.t !== 'op' || eq.v !== '=') throw new MathError("Set a lower limit, like 'n=1'.");
    return { k: 'fold', op: n.v, n: idName(v), lo: sub(n.lo.slice(2)), hi: sub(n.hi), body: product() };
  }

  function condOrRow(r: Row): Ast {
    return r.some((n) => n.t === 'op' && RELATIONS.has(n.v)) ? condition(r) : r.some((n) => n.t === 'op' && (n.v === ',' || n.v === '...')) ? group('[', r) : sub(r);
  }

  function condition(r: Row): Ast {
    const sides: Row[] = [[]];
    const ops: Cmp[] = [];
    for (const n of r) {
      if (n.t === 'op' && RELATIONS.has(n.v)) { ops.push(n.v as Cmp); sides.push([]); }
      else sides[sides.length - 1].push(n);
    }
    if (!ops.length) throw new MathError('A condition needs a comparison, like {x>0}.');
    return { k: 'cmp', ops, sides: sides.map(sub) };
  }

  function group(o: string, b: Row): Ast {
    if (o === '|') return { k: 'fn', f: 'abs', args: [sub(b)] };
    if (o === '(') {
      const parts = split(b, ',');
      if (parts.length === 1) return sub(b);
      if (parts.length === 2) return { k: 'tuple', a: sub(parts[0]), b: sub(parts[1]) };
      throw new MathError('Points have two coordinates, like (1,2).');
    }
    if (o === '{') {
      const cases: { cond: Ast; val: Ast }[] = [];
      let other: Ast | undefined;
      for (const part of split(b, ',')) {
        const halves = split(part, ':');
        const isCond = halves[0].some((n) => n.t === 'op' && RELATIONS.has(n.v));
        if (other) throw new MathError('The otherwise value has to come last in a piecewise expression.');
        if (halves.length > 2) throw new MathError('Separate the cases of a piecewise expression with commas.');
        if (isCond) cases.push({ cond: condition(halves[0]), val: halves[1] ? sub(halves[1]) : num(1) });
        else other = sub(halves[0]);
      }
      if (!cases.length) throw new MathError('A condition needs a comparison, like {x>0}.');
      return { k: 'piece', cases, other };
    }
    if (!b.length) return { k: 'list', items: [] };
    const at = b.findIndex((n) => n.t === 'fn' && n.v === 'for');
    if (at > 0) {
      const binds = split(b.slice(at + 1), ',').map((r) => {
        const [v, eq] = r;
        if (v?.t !== 'id' || eq?.t !== 'op' || eq.v !== '=') throw new MathError("Finish the list with something like 'for a=[1...5]'.");
        return { n: idName(v), list: sub(r.slice(2)) };
      });
      return { k: 'for', body: sub(b.slice(0, at)), binds };
    }
    const dots = split(b, '...');
    if (dots.length === 2) {
      const head = split(dots[0], ',').filter((r) => r.length).map(sub);
      const tail = split(dots[1], ',').filter((r) => r.length);
      if (!head.length || tail.length !== 1) throw new MathError('Write ranges like [1...10] or [0,0.5...3].');
      return { k: 'range', head, end: sub(tail[0]) };
    }
    return { k: 'list', items: split(b, ',').map(sub) };
  }

  const out = sum();
  if (p < row.length) {
    const n = row[p];
    if (n.t === 'op' && n.v === ',') throw new MathError('Put parentheses around points, like (1,2).');
    throw new MathError(n.t === 'op' ? `Unexpected '${n.v}' here.` : "This doesn't read as a complete expression.");
  }
  return out;
}

/** Visit direct children, returning a rebuilt node. */
export function mapAst(a: Ast, f: (a: Ast) => Ast): Ast {
  switch (a.k) {
    case 'num': case 'var': return a;
    case 'app': case 'fn': return { ...a, args: a.args.map(f) };
    case 'neg': return { ...a, a: f(a.a) };
    case 'bin': case 'tuple': return { ...a, a: f(a.a), b: f(a.b) };
    case 'list': return { ...a, items: a.items.map(f) };
    case 'range': return { ...a, head: a.head.map(f), end: f(a.end) };
    case 'for': return { ...a, body: f(a.body), binds: a.binds.map((b) => ({ n: b.n, list: f(b.list) })) };
    case 'cmp': return { ...a, sides: a.sides.map(f) };
    case 'piece': return { ...a, cases: a.cases.map((c) => ({ cond: f(c.cond), val: f(c.val) })), other: a.other && f(a.other) };
    case 'fold': case 'int': return { ...a, lo: f(a.lo), hi: f(a.hi), body: f(a.body) };
    case 'deriv': return { ...a, body: f(a.body) };
    case 'index': return { ...a, a: f(a.a), i: f(a.i) };
    case 'member': return { ...a, a: f(a.a) };
  }
}

const bound = (a: Ast): string[] =>
  a.k === 'fold' || a.k === 'int' ? [a.n] : a.k === 'for' ? a.binds.map((b) => b.n) : [];

/** Names used but not bound inside the expression. Functions are included as "f()". */
export function freeNames(a: Ast, into = new Set<string>(), hidden: string[] = []): Set<string> {
  if (a.k === 'var' && !hidden.includes(a.n)) into.add(a.n);
  if (a.k === 'app') into.add(a.f + '()');
  if (a.k === 'deriv' && !hidden.includes(a.n)) into.add(a.n);
  const inner = [...hidden, ...bound(a)];
  mapAst(a, (c) => (freeNames(c, into, (a.k === 'fold' || a.k === 'int') && c !== a.body ? hidden : inner), c));
  return into;
}

export function substitute(a: Ast, map: Record<string, Ast>): Ast {
  if (a.k === 'var') return Object.hasOwn(map, a.n) ? map[a.n] : a;
  const b = bound(a);
  if (b.length) map = Object.fromEntries(Object.entries(map).filter(([k]) => !b.includes(k)));
  return mapAst(a, (c) => substitute(c, map));
}
