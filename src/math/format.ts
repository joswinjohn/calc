import type { Value } from './compile';

/** Number -> [mantissa, exponent] text, switching to scientific notation for very large or small values. */
export function numberParts(v: number, digits = 10): { m: string; e?: number } {
  if (Number.isNaN(v)) return { m: 'undefined' };
  if (!Number.isFinite(v)) return { m: v > 0 ? '∞' : '-∞' };
  if (v === 0) return { m: '0' };
  const a = Math.abs(v);
  if (a >= 1e10 || a < 1e-4) {
    const [m, e] = v.toExponential(digits - 1).split('e');
    return { m: String(Number(m)), e: Number(e) };
  }
  return { m: String(Number(v.toPrecision(digits))) };
}
const SUP: Record<string, string> = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
export const superscript = (e: number) => [...String(e)].map((c) => SUP[c]).join('');

export function formatNumber(v: number, digits = 10): string {
  const { m, e } = numberParts(v, digits);
  const s = m.replace('-', '−');
  return e === undefined ? s : `${s}×10${superscript(e)}`;
}
export function numberLatex(v: number, digits = 10): string {
  const { m, e } = numberParts(v, digits);
  return e === undefined ? m : `${m}\\cdot10^{${e}}`;
}
export function formatValue(v: Value): string {
  const pt = (p: { x: number; y: number }) => `(${formatNumber(p.x, 6)}, ${formatNumber(p.y, 6)})`;
  const list = (items: string[], n: number) => `[${items.join(', ')}${n > items.length ? `, … ${n} items` : ''}]`;
  switch (v.ty) {
    case 'num': return formatNumber(v.v);
    case 'nums': return list(v.v.slice(0, 20).map((x: number) => formatNumber(x, 6)), v.v.length);
    case 'pts': return list(v.v.slice(0, 10).map(pt), v.v.length);
    case 'pt': return pt(v.v);
    case 'bool': return String(v.v);
    default: return '';
  }
}
