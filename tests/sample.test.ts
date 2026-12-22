import { expect, it } from 'vitest';
import { contour, sampleFunction, sampleParametric } from '../src/graph/sample';
import { dedupe, featuresOf, intersections, type Curve } from '../src/graph/poi';
const box = { x0: -10, x1: 10, y0: -7, y1: 7 }, u = 0.02;
const y = (f: (x: number) => number): Curve => ({ plot: { k: 'y', f }, lines: sampleFunction(f, -10, 10, u, u, -7, 7) });

it('breaks at poles and jumps', () => {
  expect(y((x) => 1 / x).lines).toHaveLength(2);
  expect(y(Math.tan).lines).toHaveLength(7);
  expect(y(Math.floor).lines.length).toBeGreaterThanOrEqual(14);
  expect(y((x) => x ** 3).lines).toHaveLength(1);
  expect(y((x) => 50 * Math.atan(1000 * x)).lines).toHaveLength(1);
});
it('reaches the edge of the domain', () => { const [l] = y(Math.sqrt).lines; expect(l[0]).toBeCloseTo(0, 6); });
it('finds intercepts and turning points', () => {
  const p = dedupe(featuresOf(y((x) => x * x - 4), 2), u, u);
  expect(p).toEqual(expect.arrayContaining([{ x: 2, y: 0 }, { x: -2, y: 0 }, { x: 0, y: -4 }]));
  expect(p).toHaveLength(3);
});
it('finds zeros where a curve begins or ends', () => {
  const at = (f: (x: number) => number) => dedupe(featuresOf(y(f), 2), u, u);
  expect(at((x) => Math.sqrt(x + 1) / 2)).toEqual([{ x: -1, y: 0 }, { x: 0, y: 0.5 }]);
  const [p] = at((x) => Math.sqrt(x - Math.SQRT2)); expect(p.y).toBe(0); expect(p.x).toBeCloseTo(Math.SQRT2, 12);
  expect(at((x) => Math.sqrt(4 - x * x))).toHaveLength(3);
  expect(at((x) => Math.sqrt(x - 1) + 1)).toEqual([]);
  expect(at((x) => Math.log(x))).toEqual([{ x: 1, y: 0 }]);
});
it('draws a circle as one closed loop', () => {
  const f = (x: number, y: number) => x * x + y * y - 9, l = contour(f, box, 0.08, 0.08, { line: true });
  expect(l).toHaveLength(1);
  for (let i = 0; i < l[0].length; i += 2) expect(Math.hypot(l[0][i], l[0][i + 1])).toBeCloseTo(3, 3);
  const hits = dedupe(intersections({ plot: { k: 'implicit', f }, lines: l }, y((x) => x), box, u, u), u, u);
  expect(hits).toHaveLength(2);
  expect(Math.abs(hits[0].x)).toBeCloseTo(3 / Math.SQRT2, 10);
});
it('ignores poles in implicit equations', () => expect(contour((x, y) => y - 1 / x, box, 0.08, 0.08, { line: true }).every((l) => { for (let i = 0; i < l.length; i += 2) if (Math.abs(l[i]) < 0.1) return false; return true; })).toBe(true));
it('fills the right area', () => {
  let a = 0;
  contour((x, y) => x * x + y * y - 9, box, 0.08, 0.08, { line: false, area: (p) => { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } a += s / 2; } });
  expect(a).toBeCloseTo(9 * Math.PI, 1);
});
it('samples a parametric circle', () => expect(sampleParametric((t) => ({ x: Math.cos(t), y: Math.sin(t) }), 0, 6.283, u, u)).toHaveLength(1));
