/**
 * LaTeX -> layout tree. This layer is deliberately tolerant: it describes what is on the page
 * rather than what it means, so partial selections such as "+1" still convert cleanly.
 */
import { EULER, FUNCTIONS, GREEK } from './names';

export type Row = Node[];
export type Node =
  | { t: 'num'; v: string }
  | { t: 'id'; v: string; sub?: string }
  | { t: 'fn'; v: string; sub?: Row }
  | { t: 'op'; v: string }
  | { t: 'frac'; n: Row; d: Row }
  | { t: 'sqrt'; i?: Row; a: Row }
  | { t: 'grp'; o: '(' | '[' | '{' | '|'; b: Row }
  | { t: 'sup'; b: Row }
  | { t: 'sub'; b: Row }
  | { t: 'big'; v: 'sum' | 'prod' | 'int'; lo?: Row; hi?: Row };

const OPS: Record<string, string> = {
  cdot: '*', times: '*', ast: '*', div: '/', le: '<=', leq: '<=', ge: '>=', geq: '>=', lt: '<', gt: '>',
  ne: '!=', neq: '!=', sim: '~', ldots: '...', dots: '...', cdots: '...', prime: "'", to: '->', colon: ':',
  pm: '±',
};
const SKIP = new Set([' ', ',', ';', ':', '!', 'quad', 'qquad', 'displaystyle', 'textstyle', 'limits', 'nolimits']);
const UNICODE: Record<string, string> = { '−': '-', '·': '*', '⋅': '*', '×': '*', '÷': '/', '≤': '<=', '≥': '>=', '≠': '!=', '…': '...' };

const tokenize = (s: string) =>
  s.match(/\\[a-zA-Z]+|\\[^a-zA-Z]|\.\.\.|[^\s]/gu) ?? [];

export const idName = (n: { v: string; sub?: string }) => (n.sub ? `${n.v}_${n.sub}` : n.v);

export function parseLatex(latex: string): Row {
  const toks = tokenize(latex);
  let p = 0;

  /** One TeX argument: a {block} or a single token. */
  function arg(): Row {
    if (toks[p] === '{') {
      p++;
      const r = row((t) => t === '}');
      p++;
      return r;
    }
    const out: Row = [];
    if (p < toks.length) one(out);
    return out;
  }

  function rawArg(): string {
    if (toks[p] !== '{') return toks[p++] ?? '';
    let s = '';
    for (p++; p < toks.length && toks[p] !== '}'; p++) s += toks[p];
    p++;
    return s;
  }

  function delim(): string {
    const t = toks[p++] ?? '';
    return ({ '\\{': '{', '\\}': '}', '\\lbrace': '{', '\\rbrace': '}', '\\vert': '|', '\\lvert': '|', '\\rvert': '|', '\\lbrack': '[', '\\rbrack': ']' } as Record<string, string>)[t] ?? t;
  }

  function group(out: Row, open: string, closes: (t: string) => boolean) {
    const b = row(closes);
    out.push({ t: 'grp', o: (['(', '[', '{', '|'].includes(open) ? open : '(') as '(', b });
  }

  function one(out: Row) {
    const t = toks[p++];
    const last = out[out.length - 1];
    if (t === '^') {
      const b = arg();
      if (last?.t === 'big' && !last.hi) last.hi = b;
      else if (b.length && b.every((n) => n.t === 'op' && n.v === "'")) out.push(...b);
      else out.push({ t: 'sup', b });
      return;
    }
    if (t === '_') {
      const b = arg();
      if (last?.t === 'big' && !last.lo) last.lo = b;
      else if (last?.t === 'fn') last.sub = b;
      else if (last?.t === 'id' && !last.sub) last.sub = b.map((n) => ('v' in n ? n.v : '')).join('') || undefined;
      else out.push({ t: 'sub', b });
      return;
    }
    if (t === '{') {
      out.push(...row((x) => x === '}'));
      p++;
      return;
    }
    if (t === '(' || t === '[') {
      const c = t === '(' ? ')' : ']';
      group(out, t, (x) => x === c);
      p++;
      return;
    }
    if (t === '\\{' || t === '\\lbrace') {
      group(out, '{', (x) => x === '\\}' || x === '\\rbrace');
      p++;
      return;
    }
    if (/^\d$/.test(t) || (t === '.' && (/^\d$/.test(toks[p] ?? '') || last?.t === 'num'))) {
      if (last?.t === 'num') last.v += t;
      else out.push({ t: 'num', v: t });
      return;
    }
    if (/^[a-zA-Z]$/.test(t)) {
      out.push({ t: 'id', v: t });
      return;
    }
    if (t[0] !== '\\' || t.length === 1) {
      if (t !== '$') out.push({ t: 'op', v: UNICODE[t] ?? t });
      return;
    }
    const c = t.slice(1);
    if (SKIP.has(c)) return;
    if (c === 'left') {
      const o = delim();
      group(out, o, (x) => x === '\\right');
      p++;
      delim();
      return;
    }
    if (c === 'frac' || c === 'dfrac' || c === 'tfrac') {
      const n = arg();
      out.push({ t: 'frac', n, d: arg() });
      return;
    }
    if (c === 'sqrt') {
      let i: Row | undefined;
      if (toks[p] === '[') {
        p++;
        i = row((x) => x === ']');
        p++;
      }
      out.push({ t: 'sqrt', i, a: arg() });
      return;
    }
    if (c === 'operatorname' || c === 'mathrm' || c === 'text') {
      if (toks[p] === '*') p++;
      const raw = rawArg(), name = raw === 'Re' ? 'real' : raw === 'Im' ? 'imag' : raw;
      if (FUNCTIONS.has(name)) out.push({ t: 'fn', v: name });
      else for (const ch of name) out.push(/[a-zA-Z]/.test(ch) ? { t: 'id', v: ch } : { t: 'op', v: ch });
      return;
    }
    if (c === 'mathbf') {
      const name = rawArg();
      if (name === 'e') out.push({ t: 'id', v: EULER });
      else for (const ch of name) out.push(/[a-zA-Z]/.test(ch) ? { t: 'id', v: ch } : { t: 'op', v: ch });
      return;
    }
    if (c === 'sum' || c === 'prod' || c === 'int') {
      out.push({ t: 'big', v: c });
      return;
    }
    if (c === 'Re' || c === 'Im') out.push({ t: 'fn', v: c === 'Re' ? 'real' : 'imag' });
    else if (c in OPS) out.push({ t: 'op', v: OPS[c] });
    else if (FUNCTIONS.has(c)) out.push({ t: 'fn', v: c });
    else if (GREEK.has(c)) out.push({ t: 'id', v: c });
    else out.push({ t: 'op', v: c });
  }

  function row(stop: (t: string) => boolean): Row {
    const out: Row = [];
    while (p < toks.length && !stop(toks[p])) one(out);
    return out;
  }

  return row(() => false);
}

/** d/dx written as a fraction: returns the variable name. */
export function derivativeVar(n: Node): string | null {
  if (n.t !== 'frac' || n.n.length !== 1 || n.d.length !== 2) return null;
  const [a] = n.n;
  const [b, v] = n.d;
  return a.t === 'id' && idName(a) === 'd' && b.t === 'id' && idName(b) === 'd' && v.t === 'id' ? idName(v) : null;
}

/** Position of the "d" in the closing "dx" of an integral starting at `from`, or -1. */
export function findDifferential(row: Row, from: number): number {
  let depth = 0;
  for (let i = from; i < row.length; i++) {
    const n = row[i];
    if (n.t === 'big' && n.v === 'int') depth++;
    if (n.t === 'id' && idName(n) === 'd' && row[i + 1]?.t === 'id' && depth-- === 0) return i;
  }
  return -1;
}

/** A function written without parentheses (sin 2x) takes the factors up to the next operator or function. */
export function bareArgEnd(row: Row, from: number): number {
  let i = from;
  while (i < row.length) {
    const n = row[i];
    if (n.t === 'fn' || n.t === 'big' || (n.t === 'op' && n.v !== '!' && n.v !== "'")) break;
    i++;
  }
  return i;
}
