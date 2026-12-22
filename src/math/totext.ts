/** LaTeX -> plain text, e.g. \frac{\sqrt{x+1}}{2} -> sqrt(x+1)/2 */
import { INVERSE, splitLetters } from './names';
import { bareArgEnd, derivativeVar, findDifferential, idName, parseLatex, type Node, type Row } from './nodes';

type Kind = 'op' | 'num' | 'letter' | 'name' | 'call' | 'frac' | 'pow' | 'group' | 'raw';
interface Piece { s: string; k: Kind }

export const latexToText = (latex: string) => rowToText(parseLatex(latex));

const isAtom = (r: Row) => r.length === 1 && (r[0].t === 'num' || r[0].t === 'id');
const exponent = (r: Row) => (isAtom(r) ? rowToText(r) : `(${rowToText(r)})`);
const subText = (r: Row) => (isAtom(r) ? '_' + rowToText(r) : `_(${rowToText(r)})`);

function numerator(r: Row): string {
  const s = rowToText(r);
  const plain = r.length > 0 && !(r.length === 1 && r[0].t === 'frac') &&
    r.every((n) => (n.t !== 'op' || n.v === '!') && n.t !== 'big');
  return plain ? s : `(${s})`;
}

function denominator(r: Row): string {
  const s = rowToText(r);
  const base = r.filter((n) => n.t !== 'sup' && !(n.t === 'op' && n.v === '!'));
  const [a, b] = base;
  const single = base.length === 1 && a !== undefined && a.t !== 'frac' && a.t !== 'op' && a.t !== 'big';
  const call = base.length === 2 && b.t === 'grp' && b.o === '(' &&
    (a.t === 'fn' || (a.t === 'id' && /^[fgh]$/.test(a.v)));
  // A bracketed single group already carries its own parentheses.
  return single || call ? s : `(${s})`;
}

function rowToText(row: Row): string {
  const out: Piece[] = [];
  const push = (s: string, k: Kind) => out.push({ s, k });
  /** Attach a postfix such as ^2 or ! to the previous piece. */
  const postfix = (s: string, k: Kind) => {
    const prev = out[out.length - 1];
    if (!prev || prev.k === 'op') return push(s, 'raw');
    prev.s = (prev.k === 'frac' ? `(${prev.s})` : prev.s) + s;
    prev.k = k;
  };

  for (let i = 0; i < row.length; i++) {
    const n: Node = row[i];
    switch (n.t) {
      case 'num': push(n.v, 'num'); break;
      case 'id': {
        const s = n.v === 'infty' ? 'infinity' : idName(n);
        push(s, s.length === 1 ? 'letter' : 'name');
        break;
      }
      case 'op':
        if (n.v === '!' || n.v === "'") postfix(n.v, 'group');
        else push(n.v, 'op');
        break;
      case 'sup': postfix('^' + exponent(n.b), isAtom(n.b) && n.b[0].t === 'num' ? 'group' : 'pow'); break;
      case 'sub': postfix(subText(n.b), 'name'); break;
      case 'sqrt':
        push(n.i?.length ? `nthroot(${rowToText(n.a)},${rowToText(n.i)})` : `sqrt(${rowToText(n.a)})`, 'call');
        break;
      case 'grp': {
        const s = rowToText(n.b);
        if (n.o === '|') push(`abs(${s})`, 'call');
        else if (n.o === '(') push(`(${s})`, 'group');
        else if (n.o === '[') out.length && out[out.length - 1].k !== 'op' ? postfix(`[${s}]`, 'group') : push(`[${s}]`, 'group');
        else push(`{${s}}`, 'group');
        break;
      }
      case 'frac': {
        const v = derivativeVar(n);
        if (v) push(`d/d${v}${row[i + 1]?.t === 'grp' ? '' : ' '}`, 'op');
        else push(`${numerator(n.n)}/${denominator(n.d)}`, 'frac');
        break;
      }
      case 'fn': {
        if (n.v === 'for' || n.v === 'with') { push(` ${n.v} `, 'op'); break; }
        let name = n.v, power = '';
        const sup = row[i + 1];
        if (sup?.t === 'sup') {
          i++;
          const e = exponent(sup.b);
          if (e === '(-1)' && INVERSE[name]) name = INVERSE[name];
          else power = '^' + e;
        }
        if (n.sub) name += subText(n.sub);
        const next = row[i + 1];
        if (next?.t === 'grp' && next.o === '(') {
          i++;
          push(`${name}(${rowToText(next.b)})${power}`, 'call');
        } else {
          const end = bareArgEnd(row, i + 1);
          const inner = row.slice(i + 1, end);
          push(inner.length ? `${name}(${rowToText(inner)})${power}` : name + power, 'call');
          i = end - 1;
        }
        break;
      }
      case 'big': {
        const lo = n.lo ?? [], hi = n.hi ?? [];
        if (n.v === 'int') {
          const d = findDifferential(row, i + 1);
          if (d > i + 1 && lo.length && hi.length) {
            push(`int(${rowToText(row.slice(i + 1, d))},${rowToText([row[d + 1]])},${rowToText(lo)},${rowToText(hi)})`, 'call');
            i = d + 1;
            break;
          }
        } else {
          const [v, eq] = lo;
          let end = i + 1;
          while (end < row.length) {
            const m = row[end];
            if (m.t === 'op' && !['*', '/', '!', "'"].includes(m.v)) break;
            end++;
          }
          if (v?.t === 'id' && eq?.t === 'op' && eq.v === '=' && lo.length > 2 && hi.length && end > i + 1) {
            push(`${n.v}(${rowToText(row.slice(i + 1, end))},${idName(v)},${rowToText(lo.slice(2))},${rowToText(hi)})`, 'call');
            i = end - 1;
            break;
          }
        }
        push(n.v + (lo.length ? subText(lo) : '') + (hi.length ? '^' + exponent(hi) : '') + ' ', 'op');
      }
    }
  }
  return join(out);
}

/** Join pieces, adding * only where juxtaposition would read back differently. */
function join(ps: Piece[]): string {
  // "p i" next to each other must not turn into pi.
  const spelled = new Set<number>();
  for (let i = 0; i < ps.length; i++) {
    let j = i;
    while (j < ps.length && ps[j].k === 'letter') j++;
    if (j - i > 1) {
      const run = ps.slice(i, j).map((p) => p.s);
      if (splitLetters(run.join('')).length !== run.length) for (let k = i; k < j - 1; k++) spelled.add(k);
    }
    if (j > i) i = j - 1;
  }
  let s = '';
  ps.forEach((b, i) => {
    const a = ps[i - 1], c = ps[i + 1];
    const touchesL = a && a.k !== 'op', touchesR = c && c.k !== 'op';
    const text = b.k === 'frac' && (touchesL || touchesR || a?.s === '/') ? `(${b.s})` : b.s;
    if (touchesL && b.k !== 'op' && b.k !== 'raw') {
      const letter = /^[a-zA-Z]/.test(text), digit = /^[\d.]/.test(text), paren = text[0] === '(';
      const star =
        digit ||
        (a.k === 'pow') ||
        (letter && (a.k === 'name' || (a.k === 'letter' && b.k !== 'letter') || spelled.has(i - 1))) ||
        (paren && a.k === 'call');
      if (star) s += '*';
    }
    s += text;
  });
  return s.trim();
}
