/** Plain text -> LaTeX, e.g. sqrt(x+1)/2 -> \frac{\sqrt{x+1}}{2} */
import { ALIASES, EULER, EULER_TEX, FUNCTIONS, GREEK, SPECIAL, fnTex, splitLetters } from './names';

interface Tok { t: 'num' | 'word' | 'sub' | 'op' | 'end'; v: string }
/** `inner` is set when the factor is just a parenthesised group, so a/(b+c) can drop the parentheses. */
interface Factor { tex: string; inner?: string }

const SUPERS = '⁰¹²³⁴⁵⁶⁷⁸⁹', SUBS = '₀₁₂₃₄₅₆₇₈₉';
const GREEK_CHARS: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', η: 'eta', θ: 'theta', κ: 'kappa', λ: 'lambda',
  μ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
  Δ: 'Delta', Σ: 'Sigma', Ω: 'Omega', ħ: 'hbar', '∞': 'infty', ℯ: 'euler', '∑': 'sum', '∏': 'prod', '∫': 'int',
};
const OP_TEX: Record<string, string> = {
  '*': '\\cdot ', '<=': '\\le ', '>=': '\\ge ', '!=': '\\ne ', '~': '\\sim ', '==': '=',
};

function normalize(s: string): string {
  return s
    .replace(new RegExp(`⁻?[${SUPERS}]+`, 'g'), (m) => '^(' + [...m].map((c) => (c === '⁻' ? '-' : SUPERS.indexOf(c))).join('') + ')')
    .replace(new RegExp(`[${SUBS}]+`, 'g'), (m) => '_' + [...m].map((c) => SUBS.indexOf(c)).join(''))
    .replace(/[−–]/g, '-').replace(/[×·⋅∙]/g, '*').replace(/÷/g, '/').replace(/≤/g, '<=').replace(/≥/g, '>=')
    .replace(/≠/g, '!=').replace(/…/g, '...').replace(/√/g, ' sqrt ').replace(/\*\*/g, '^')
    .replace(/[^\x00-\x7f]/gu, (c) => (GREEK_CHARS[c] ? ` ${GREEK_CHARS[c]} ` : c));
}

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  const re = /(\d+\.?\d*(?!\.\.)|\.\d+)(?:[eE]([+-]?\d+)(?![\d.]))?|([a-zA-Z]+)|_([a-zA-Z0-9]+)|(\.\.\.|<=|>=|!=|==|->|[^\s])/gu;
  // "1...5" is a range: keep its dots away from the number.
  for (const m of normalize(text).replace(/(\d)\.\.\./g, '$1 ...').matchAll(re)) {
    if (m[1] !== undefined) {
      out.push({ t: 'num', v: m[2] === undefined ? m[1] : `${m[1]}\\cdot10^{${Number(m[2])}}` });
    } else if (m[3]) for (const w of splitLetters(m[3])) out.push({ t: 'word', v: ALIASES[w] ?? w });
    else if (m[4]) out.push({ t: 'sub', v: m[4] });
    else out.push({ t: 'op', v: m[5] });
  }
  return out;
}

/** True when the clipboard already holds TeX rather than typed-out math. */
export const looksLikeLatex = (s: string) => /\\[a-zA-Z{]|\^\{|_\{/.test(s);

export function stripTexDelimiters(s: string): string {
  return s.trim().replace(/^(\$\$?|\\\[|\\\()\s*/, '').replace(/\s*(\$\$?|\\\]|\\\))$/, '');
}

const paren = (s: string) => `\\left(${s}\\right)`;

export function textToLatex(text: string): string {
  if (looksLikeLatex(text)) return stripTexDelimiters(text);
  const toks = tokenize(text);
  let p = 0;
  const peek = (k = 0): Tok => toks[p + k] ?? { t: 'end', v: '' };
  const isOp = (v: string, k = 0) => peek(k).t === 'op' && peek(k).v === v;
  const eat = (v: string) => (isOp(v) ? (p++, true) : false);

  function seq(stops: string[]): string {
    let out = '';
    while (p < toks.length) {
      const t = peek();
      if (t.t === 'op' && stops.includes(t.v)) break;
      if (startsFactor()) out += chain(stops);
      else {
        p++;
        out += OP_TEX[t.v] ?? (t.t === 'sub' ? `_{${t.v}}` : t.v);
      }
    }
    return out.trim();
  }

  function startsFactor(k = 0): boolean {
    const t = peek(k);
    return t.t === 'num' || t.t === 'word' || (t.t === 'op' && ['(', '[', '{', '|'].includes(t.v));
  }

  /** Factors side by side, with "/" folding everything to its left into the numerator. */
  function chain(stops: string[]): string {
    let acc: Factor = { tex: '' };
    let count = 0;
    while (p < toks.length) {
      if (count && isOp('/')) {
        p++;
        const den = startsFactor() || isOp('-') || isOp('+') ? signed() : { tex: '' };
        acc = { tex: `\\frac{${acc.inner ?? acc.tex}}{${den.inner ?? den.tex}}` };
        continue;
      }
      if (!startsFactor() || (isOp('|') && stops.includes('|'))) break;
      const f = factor();
      acc = count ? { tex: acc.tex + f.tex } : f;
      count++;
    }
    return acc.tex;
  }

  function signed(): Factor {
    if (isOp('-') || isOp('+')) {
      const s = toks[p++].v;
      return { tex: s + (startsFactor() || isOp('-') ? signed().tex : '') };
    }
    return startsFactor() ? factor(true) : { tex: '' };
  }

  function sup(): string {
    const e = signed();
    return `^{${e.inner ?? e.tex}}`;
  }

  function factor(tight = false): Factor {
    let f = atom(tight);
    for (;;) {
      if (eat('^')) f = { tex: f.tex + sup() };
      else if (isOp('!') || isOp("'")) f = { tex: f.tex + toks[p++].v };
      else if (isOp('[') && f.tex) f = { tex: f.tex + bracket('[', ']') };
      else return f;
    }
  }

  function bracket(o: string, c: string): string {
    p++;
    const s = seq([c]);
    eat(c);
    return o === '{' ? `\\left\\{${s}\\right\\}` : `\\left${o}${s}\\right${c}`;
  }

  function args(): string[] {
    const out: string[] = [];
    p++;
    while (p < toks.length && !isOp(')')) {
      out.push(seq([',', ')']));
      if (!eat(',')) break;
    }
    eat(')');
    return out;
  }

  /** Subscript after a name: _1, _abc, _(…) or _{…}. */
  function sub(): string {
    if (peek().t === 'sub') return `_{${toks[p++].v}}`;
    if (isOp('_') && (isOp('(', 1) || isOp('{', 1))) {
      const close = isOp('(', 1) ? ')' : '}';
      p += 2;
      const s = seq([close]);
      eat(close);
      return `_{${s}}`;
    }
    return '';
  }

  function atom(tight: boolean): Factor {
    const t = peek();
    if (t.t === 'num') { p++; return { tex: t.v }; }
    if (t.t === 'op') {
      if (t.v === '(') {
        p++;
        const inner = seq([')']);
        eat(')');
        return { tex: paren(inner), inner };
      }
      if (t.v === '|') {
        p++;
        const inner = seq(['|']);
        eat('|');
        return { tex: `\\left|${inner}\\right|` };
      }
      return { tex: bracket(t.v, t.v === '[' ? ']' : '}') };
    }
    p++;
    const w = t.v;
    if (w === 'd' && isOp('/') && peek(1).t === 'word' && peek(1).v === 'd' && peek(2).t === 'word') {
      const v = peek(2).v;
      p += 3;
      return { tex: `\\frac{d}{d${GREEK.has(v) ? '\\' + v : v}${sub()}}` };
    }
    if (w === EULER) return { tex: EULER_TEX };
    if (SPECIAL.has(w)) return { tex: special(w) };
    if (FUNCTIONS.has(w)) return { tex: fnCall(w, tight) };
    return { tex: (GREEK.has(w) ? `\\${w} ` : w) + sub() + callOf(w) };
  }

  /** f(x) binds its argument so that 1/f(x) keeps it in the denominator. */
  function callOf(w: string): string {
    if (!/^[fghA-Z]$/.test(w) || !isOp('(')) return '';
    return bracketParen();
  }

  function bracketParen(): string {
    p++;
    const s = seq([')']);
    eat(')');
    return paren(s);
  }

  function fnCall(w: string, tight: boolean): string {
    if (w === 'for' || w === 'with') return fnTex(w);
    if (w === 'abs' && isOp('(')) return `\\left|${args().join(',')}\\right|`;
    let head = fnTex(w);
    const s = sub();
    head += s;
    if (isOp('^')) { p++; head += sup(); }
    if (isOp('(')) {
      const a = args();
      if (w === 'log' && a.length === 2 && !s) return `${head}_{${a[1]}}${paren(a[0])}`;
      return head + paren(a.join(','));
    }
    if (!startsFactor()) return head + ' ';
    // sin 2x: take the factors that follow, up to the next function.
    let body = '';
    do body += factor().tex;
    while (!tight && startsFactor() && !FUNCTIONS.has(peek().v));
    return `${head} ${body}`;
  }

  function special(w: string): string {
    if (w === 'sqrt' || w === 'cbrt') {
      const f = startsFactor() ? atom(true) : { tex: '' };
      return `\\sqrt${w === 'cbrt' ? '[3]' : ''}{${(f as Factor).inner ?? f.tex}}`;
    }
    if (w === 'nthroot' || w === 'root') {
      const [a = '', n = ''] = isOp('(') ? args() : [];
      return n ? `\\sqrt[${n}]{${a}}` : `\\sqrt{${a}}`;
    }
    const kind = w.startsWith('int') ? 'int' : w.startsWith('prod') ? 'prod' : 'sum';
    if (isOp('(')) {
      const [body = '', v = '', lo = '', hi = ''] = args();
      return kind === 'int'
        ? `\\int_{${lo}}^{${hi}}${body}d${v}`
        : `\\${kind}_{${v}=${lo}}^{${hi}}${/[+-]/.test(body.replace(/\{[^}]*\}|\\left.*?\\right./g, '')) ? paren(body) : body}`;
    }
    const lo = sub();
    let hi = '';
    if (eat('^')) hi = sup();
    return `\\${kind}${lo}${hi} `;
  }

  return seq([]);
}
