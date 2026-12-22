import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import type { ExprItem, Item, Settings, TableItem } from '../src/engine/types';
import { textToLatex } from '../src/math/fromtext';

const S = { degrees: false } as Settings;
const ex = (latex: string, i: number): ExprItem => ({ id: String(i), type: 'expr', latex, color: 'red', hidden: false, line: 'solid', width: 2, opacity: 1, fill: true });
const run = (lines: string[], s = S, extra: Item[] = []) => {
  const { results } = analyze([...lines.map((l, i) => ex(textToLatex(l), i)), ...extra], s);
  return results.get(String(lines.length - 1))!;
};
const val = (...lines: string[]) => { const r = run(lines); if (r.error) throw new Error(r.error); return r.value!.v; };

describe('values', () => {
  it.each<[string[], number]>([
    [['2+3*4^2'], 50], [['-2^2'], -4], [['2^3^2'], 512], [['8/4/2'], 1], [['sqrt(16)/2'], 2], [['5!'], 120], [['log_2(8)'], 3], [['log(1000)'], 3],
    [['sin(pi/2)^2'], 1], [['sin^2(pi/2)'], 1], [['arcsin(1)'], Math.PI / 2], [['sum(n^2,n,1,10)'], 385], [['prod(n,n,1,5)'], 120],
    [['int(x^2,x,0,3)'], 9], [['int(euler^(-x^2),x,-infinity,infinity)'], Math.sqrt(Math.PI)], [['int(1/sqrt(x),x,0,1)'], 2],
    [['mean([1,2,3,6])'], 3], [['total([1...100])'], 5050], [['length([0,0.5...3])'], 7], [['nCr(5,2)'], 10], [['mod(-1,5)'], 4],
    [['a=3', 'b=2a', 'b+1'], 7], [['f(x)=x^2', 'f(3)+1'], 10], [['f(x)=x^3', "f'(2)"], 12], [['f(x)=x^3', "f''(2)"], 12], [['a=2', 'a(3+1)'], 8],
    [['f(x,y)=x*y', 'f(3,4)'], 12], [['f(x)=x^2', 'g(x)=f(x+1)', 'g(2)'], 9], [['L=[3,1,2]', 'L[2]'], 1], [['L=[3,1,2]', 'total(L[L>1])'], 5],
    [['(-8)^(1/3)'], -2], [['cbrt(-8)'], -2], [['|−3|'], 3], [['{1>2:5,7}'], 7], [['max(3,7,2)'], 7], [['(3,4).x'], 3], [['distance((0,0),(3,4))'], 5],
    [['total([a^2 for a=[1...3]])'], 14], [['stdev([2,4,4,4,5,5,7,9])'], 2.138089935], [['gcd(12,18)'], 6], [['f(t)=t*sin(t)', "f'(0.5)"], Math.sin(0.5) + 0.5 * Math.cos(0.5)],
    [['f(x)=floor(x)+x^2', "f'(1.5)"], 3], [['1.5e-3*2'], 0.003], [['f(x)=x^(1/3)', "f'(-8)"], 1 / 12], [['f(x)=2^x', "f'(3)"], 8 * Math.LN2], [['2 sin(pi/6) cos(0)'], 1],
  ])('%j = %d', (l, v) => expect(val(...l)).toBeCloseTo(v, 7));
  it('spreads over lists', () => expect(val('[1,2,3]^2+1')).toEqual([2, 5, 10]));
  it('uses degrees', () => { const r = run(['sin(30)'], { ...S, degrees: true }); expect(r.value!.v).toBeCloseTo(0.5); });
});

describe('names', () => {
  it('keeps only pi and euler as constants', () => {
    expect(val('euler')).toBe(Math.E); expect(val('pi')).toBe(Math.PI); expect(val('ln(euler^2)')).toBe(2);
    expect(run(['e+1']).missing).toEqual(['e']); expect(run(['tau+1']).missing).toEqual(['tau']);
    expect(val('e=5', 'tau=2', 'e*tau')).toBe(10); expect(val('e(x)=x^2', 'e(3)')).toBe(9);
    expect(val('f(x)=euler^(2x)', "f'(0)")).toBe(2);
  });
});

describe('graphs', () => {
  it.each([
    ['y=x^2', 'y'], ['x^2', 'y'], ['f(x)=x', 'y'], ['x=y^2', 'x'], ['x=3', 'x'], ['r=2theta', 'polar'], ['r=3', 'polar'], ['(cos(t),sin(t))', 'param'],
    ['x^2+y^2=9', 'implicit'], ['y<x', 'region'], ['1<x<=y', 'region'], ['(1,2)', 'points'], ['[(1,2),(3,4)]', 'points'], ['polygon((0,0),(1,0),(0,1))', 'poly'],
    ['y=x{x>0}', 'y'], ['y^2=x^3-x', 'implicit'], ['y^2=x', 'x'], ['y=int(t^2,t,0,x)', 'y'], ['d/dx x^2', 'y'],
  ])('%s is drawn as %s', (l, k) => { const r = run([l]); expect(r.error).toBeUndefined(); expect(r.plots[0].k).toBe(k); });
  it('draws one curve per list element', () => expect(run(['y=[1,2,3]x']).plots).toHaveLength(3));
  it('restricts the domain', () => { const p = run(['y=x{x>0}']).plots[0] as any; expect(p.f(2)).toBe(2); expect(p.f(-2)).toBeNaN(); });
  it('knows which points drag', () => { const p = run(['a=1', '(a,2)']).plots[0] as any; expect(p.drag).toEqual([{ slider: 'a' }, 'literal']); });
  it('makes sliders', () => expect(run(['a=-2.5']).slider).toEqual({ name: 'a', value: -2.5 }));
});

describe('problems', () => {
  it('offers sliders for undefined names', () => expect(run(['y=m*x+b']).missing).toEqual(['m', 'b']));
  it('reports duplicates', () => expect(run(['a=1', 'a=2']).error).toMatch(/more than once/));
  it('reports cycles', () => expect(run(['a=b', 'b=a+1']).error).toMatch(/itself/));
  it('reports recursion', () => expect(run(['f(x)=f(x-1)']).error).toBeTruthy());
  it('does not hang on unfinished input', () => { for (const l of ['y=', '1+', 'sin', '(1,', 'f(x)=', 'sum(', '{x', '[1...', '^', "x'"]) expect(() => run([l])).not.toThrow(); });
});

describe('tables and regression', () => {
  const table: TableItem = { id: 't', type: 'table', cols: [
    { latex: 'x_{1}', cells: ['0', '1', '2', '3'], color: 'red', hidden: false, line: false },
    { latex: 'y_{1}', cells: ['1', '3', '5', '7'], color: 'red', hidden: false, line: false }] };
  it('fits a line', () => {
    const r = run(['y_1~m*x_1+b'], S, [table]);
    expect((r.plots[0] as any).f(10)).toBeCloseTo(21, 5); expect(r.fit!.r2).toBeCloseTo(1); expect(r.fit!.params.map((p) => +p.value.toFixed(6))).toEqual([2, 1]);
  });
  it('shares fitted values', () => expect(run(['y_1~m*x_1+b', 'm+b'], S, [table]).value!.v).toBeCloseTo(3));
  it('fits an exponential', () => {
    const r = run(['[1,2,4,8]~a*b^[0,1,2,3]']);
    expect(r.fit!.params.map((p) => +p.value.toFixed(5))).toEqual([1, 2]);
  });
});
