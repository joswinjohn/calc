/** Searchable list of physical constants, with one entry per commonly used unit. */
import { constantLatex, searchConstants, type Constant, type Variant } from '../data/constants';
import { superscript } from '../math/format';
import { h, icons } from './dom';
import { staticMath } from './mathfield';

const pretty = (v: string) => { const [m, e] = v.split('e'); return e === undefined ? m : `${m} × 10${superscript(Number(e))}`; };

export function constantsPanel(on: { insert(latex: string): void; define(c: Constant, v: Variant, latex: string): void }): { el: HTMLElement; focus(): void } {
  const list = h('div.const-list', { role: 'list' });
  const input = h('input.const-search', { type: 'search', placeholder: 'Search, for example “gas constant atm”', 'aria-label': 'Search constants by name, symbol or unit', autocomplete: 'off', spellcheck: false }) as HTMLInputElement;
  const draw = () => {
    const found = searchConstants(input.value), grouped = !input.value.trim();
    list.replaceChildren();
    if (!found.length) { list.append(h('p.empty', {}, 'No constant matches. Try a shorter name, a symbol such as k_B, or a unit such as eV.')); return; }
    let group = '';
    for (const c of found) {
      if (grouped && c.group !== group) list.append(h('h3', {}, (group = c.group)));
      const item = h('section.const', { role: 'listitem' }, h('h4', {}, staticMath(c.symbol), h('span', {}, c.name)));
      for (const v of c.variants) {
        const latex = constantLatex(v.value);
        item.append(h('div.variant', {},
          h('button.insert', { title: 'Insert this value where the cursor is', onclick: () => on.insert(latex) }, h('span.val', {}, pretty(v.value)), h('span.unit', {}, v.unit)),
          h('button.define', { title: `Add a new line that sets this as a variable`, 'aria-label': `Add ${c.name} in ${v.unit} as a new line`, onclick: () => on.define(c, v, latex) }, staticMath(c.symbol + '='))));
      }
      list.append(item);
    }
    list.scrollTop = 0;
  };
  input.addEventListener('input', draw);
  const el = h('div.constants', {}, h('div.search-row', {}, h('span', { html: icons.search }), input), list,
    h('p.source', {}, 'Click a value to insert it at the cursor, or the symbol to add it as a new line. SI values: CODATA 2022.'));
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && !(e.key === 'Enter' && e.target === input)) return;
    const bs = [...list.querySelectorAll<HTMLElement>('.insert')], i = bs.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Enter') { bs[0]?.click(); e.preventDefault(); return; }
    e.preventDefault();
    const n = i + (e.key === 'ArrowDown' ? 1 : -1);
    n < 0 ? input.focus() : bs[n]?.focus();
  });
  draw();
  return { el, focus: () => input.focus() };
}
