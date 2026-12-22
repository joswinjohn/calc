import type { Settings } from '../engine/types';
import type { Graph } from '../graph/graph';
import { h } from './dom';

export function settingsPanel(s: Settings, graph: Graph, changed: () => void): HTMLElement {
  const box = h('div.settings');
  const seg = <T,>(label: string, opts: [T, string][], get: () => T, set: (v: T) => void, off = false) => h('div.seg-row', {}, h('span', {}, label),
    h('div.segmented', { role: 'group', 'aria-label': label }, ...opts.map(([v, t]) => h('button', { disabled: off, 'aria-pressed': String(get() === v), onclick: () => { set(v); changed(); draw(); } }, t))));
  const check = (label: string, k: 'axes' | 'numbers' | 'minor') => h('label.check', {}, h('input', { type: 'checkbox', checked: s[k], onchange: (e: Event) => { s[k] = (e.target as HTMLInputElement).checked; changed(); } }), label);
  const draw = () => {
    const b = graph.box;
    const range = (name: string, lo: 'x0' | 'y0', hi: 'x1' | 'y1') => {
      const digits = 5, f = (v: number) => String(Number(v.toPrecision(digits)));
      const a = h('input.bound', { value: f(b[lo]), 'aria-label': `${name} minimum` }) as HTMLInputElement, z = h('input.bound', { value: f(b[hi]), 'aria-label': `${name} maximum` }) as HTMLInputElement;
      const apply = () => { const l = Number(a.value), u = Number(z.value); const ok = a.value.trim() !== '' && z.value.trim() !== '' && Number.isFinite(l) && Number.isFinite(u) && l < u; for (const i of [a, z]) i.classList.toggle('bad', !ok); if (ok) graph.setBox({ ...graph.box, [lo]: l, [hi]: u }); };
      a.onchange = z.onchange = apply;
      return h('div.range', {}, a, h('span', {}, `≤ ${name} ≤`), z);
    };
    const text = (label: string, k: 'xLabel' | 'yLabel') => h('label.field', {}, label, h('input', { value: s[k], placeholder: 'None', oninput: (e: Event) => { s[k] = (e.target as HTMLInputElement).value; changed(); } }));
    box.replaceChildren(
      seg('Angles', [[false, 'Radians'], [true, 'Degrees']], () => s.degrees && !s.complex, (v) => (s.degrees = v), s.complex),
      h('label.check', {}, h('input', { type: 'checkbox', checked: s.complex, onchange: (e: Event) => { s.complex = (e.target as HTMLInputElement).checked; changed(); draw(); } }),
        h('span', {}, 'Complex mode', h('small', {}, 'Use i for √−1. Angles are in radians.'))),
      seg<Settings['grid']>('Grid', [['cartesian', 'Square'], ['polar', 'Polar'], ['none', 'Off']], () => s.grid, (v) => (s.grid = v)),
      h('div.checks', {}, check('Minor gridlines', 'minor'), check('Axes', 'axes'), check('Axis numbers', 'numbers')),
      range('x', 'x0', 'x1'), range('y', 'y0', 'y1'),
      h('button.plain', { onclick: () => { graph.zoomSquare(); draw(); } }, 'Make units square'),
      text('x-axis label', 'xLabel'), text('y-axis label', 'yLabel'));
  };
  draw();
  return box;
}
