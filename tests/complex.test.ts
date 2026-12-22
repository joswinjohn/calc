import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import type { ExprItem, Settings } from '../src/engine/types';
import { Z, complexFns as F, toCx, type C } from '../src/math/complex';
import { formatValue } from '../src/math/format';
import { textToLatex } from '../src/math/fromtext';
import { latexToText } from '../src/math/totext';
import { scalar } from '../src/math/runtime';

const ex = (l: string, i: number): ExprItem => ({ id: String(i), type: 'expr', latex: textToLatex(l), color: 'red', hidden: false, line: 'solid', width: 2, opacity: 1, fill: true });
const run = (lines: string[], complex = true, degrees = false) => analyze(lines.map(ex), { complex, degrees } as Settings).results.get(String(lines.length - 1))!;
const show = (...lines: string[]) => { const r = run(lines); return r.error ?? formatValue(r.value!); };
const near = (a: C, b: C, tol = 1e-9) => { const p = toCx(a), q = toCx(b); expect(Math.hypot(p.re - q.re, p.im - q.im)).toBeLessThan(tol * (1 + Math.hypot(q.re, q.im))); };

describe('values', () => {
  it.each<[string[], string]>([
    [['i^2'], '−1'], [['(2+3i)(1-i)'], '5 + i'], [['(1+2i)/(3-4i)'], '−0.2 + 0.4i'], [['sqrt(-4)'], '2i'], [['sqrt(4)'], '2'], [['euler^(i*pi)'], '−1'],
    [['euler^(i*pi/2)'], 'i'], [['ln(-1)'], '3.141592654i'], [['i^i'], '0.2078795764'], [['|3+4i|'], '5'], [['conj(2-5i)'], '2 + 5i'], [['real(2-5i)'], '2'],
    [['imag(2-5i)'], '−5'], [['arg(-1)'], '3.141592654'], [['arg(1+i)'], '0.7853981634'], [['(1+i)^10'], '32i'], [['(-8)^(1/3)'], '1 + 1.732050808i'], [['nthroot(-8,3)'], '−2'],
    [['z=2+3i', 'z*conj(z)'], '13'], [['f(z)=z^2+1', 'f(i)'], '0'], [['f(z)=z^2', 'f(1+i)'], '2i'], [['sum(i^n,n,1,3)'], '−1'], [['sum(i,i,1,4)'], '10'], [['prod(1+i*n,n,1,2)'], '−1 + 3i'],
    [['int(euler^(i*t),t,0,pi)'], '2i'], [['total([1+i,2-3i])'], '3 − 2i'], [['mean([1+i,3+3i])'], '2 + 2i'], [['[1,i]*i'], '[i, −1]'], [['length([1,i,2])'], '3'], [['[3,i,2][2]'], 'i'],
    [['sort([2+i,1,2-i])'], '[1, 2 − i, 2 + i]'], [['max(1+i,2)'], 'undefined'], [['floor(1+0i)'], '1'], [['{i^2=-1:5,7}'], '5'], [['{3+0i>2:1+i,2}'], '1 + i'],
    [['f(z)=z^3', "f'(1+i)"], '6i'], [['arcsin(2)'], '1.570796327 − 1.316957897i'], [['(1,2)*2'], '(2, 4)'], [['1e-20i'], '1×10⁻²⁰i'], [['\\Re(3+i)'], '3'],
  ])('%j shows %s', (l, s) => expect(show(...l)).toBe(s));
  it('uses the Wirtinger derivative away from the real line', () => { near(toCx(run(['f(z)=|z|', "f'(3+4i)"]).value!.v), { re: 0.3, im: -0.4 }, 1e-8); near(run(['f(z)=conj(z)', "f'(1+i)"]).value!.v, 0, 1e-8); });
  it('works in radians', () => expect(formatValue(run(['sin(pi/2)'], true, true).value!)).toBe('1'));
  it('fits data', () => expect(run(['[1,2,4,8]~a*b^[0,1,2,3]']).fit!.params[1].value).toBeCloseTo(2));
  it('round-trips as text', () => { for (const s of ['3+2i', 'euler^(i*pi)', 'real(z)', 'arg(1+i)', 'p*i']) expect(latexToText(textToLatex(s))).toBe(s); });
});

describe('graphs', () => {
  it('plots numbers as points and keeps them on the real axis', () => {
    for (const [l, y] of [['3+2i', 2], ['3-2i', -2], ['3+0i', 0], ['z=3+i', 1]] as const) expect(run([l]).plots[0]).toMatchObject({ k: 'points', pts: [{ x: 3, y }], drag: ['literal', 'literal'] });
    expect(run(['a=1', 'b=2', 'a+b*i']).plots[0]).toMatchObject({ drag: [{ slider: 'a' }, { slider: 'b' }] });
    expect((run(['1+2+3i']).plots[0] as any).drag).toBeUndefined();
    expect(run(['3']).plots).toEqual([]);
    expect((run(['[euler^(2pi*i*k/5) for k=[0...4]]']).plots[0] as any).pts).toHaveLength(5);
  });
  it('draws real curves where they are real', () => { const f = (run(['y=sqrt(x)']).plots[0] as any).f; expect(f(4)).toBe(2); expect(f(-4)).toBeNaN(); expect((run(['y=real(euler^(i*x))']).plots[0] as any).f(1)).toBeCloseTo(Math.cos(1)); });
  it('traces curves in the plane', () => { const p = run(['euler^(i*t)']).plots[0] as any; expect(p.k).toBe('param'); expect(p.f(1).y).toBeCloseTo(Math.sin(1)); });
  it('draws loci', () => { const p = run(['|x+i*y-1|=2']).plots[0] as any; expect(p.k).toBe('implicit'); expect(p.f(3, 0)).toBeCloseTo(0); });
});

describe('mode off', () => {
  it('offers to turn it on', () => { expect(run(['3+2i'], false).wantsComplex).toBe(true); expect(run(['real(3)'], false).wantsComplex).toBe(true); });
  it('leaves i as an ordinary name', () => expect(formatValue(run(['i=4', 'i+1'], false).value!)).toBe('5'));
  it('leaves sqrt(-1) undefined', () => expect(formatValue(run(['sqrt(-1)'], false).value!)).toBe('undefined'));
  it('reserves i when on', () => expect(run(['i=4']).error).toMatch(/imaginary unit/));
});

describe('functions', () => {
  const zs: C[] = Array.from({ length: 60 }, (_, k) => ({ re: Math.sin(k * 7.1) * 3, im: Math.cos(k * 3.3) * 3 }));
  zs.push({ re: -2, im: 0 }, { re: 2, im: 0 }, { re: 0, im: 2 }, { re: 0, im: -0.5 });
  it.each(['sin', 'cos', 'tan', 'sinh', 'cosh', 'tanh', 'sec', 'csc', 'cot', 'sech', 'csch', 'coth'])('%s undoes its inverse', (f) => { for (const z of zs) near(F[f](F['arc' + f](z)), z, 1e-8); });
  it('exp undoes ln, squares undo sqrt', () => { for (const z of zs) { near(F.exp(F.ln(z)), z); near(Z.mul(F.sqrt(z), F.sqrt(z)), z); near(Z.pow(F.nthroot(z, 5), 5), z); near(Z.mul(Z.div(1, z), z), 1); } });
  it('obeys sin² + cos² = 1', () => { for (const z of zs) near(Z.add(Z.pow(F.sin(z), 2), Z.pow(F.cos(z), 2)), 1, 1e-6); });
  it('matches the real versions on the real line', () => {
    for (const f of Object.keys(F)) for (const x of [0.3, 0.9, 1.7, -0.4]) { const more = f === 'log' || f === 'nthroot' ? [3] : [], want = scalar[f]?.(x, ...more); if (Number.isFinite(want)) near(F[f]({ re: x, im: 0 }, ...more), want); }
  });
});
