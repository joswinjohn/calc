import { h } from './dom';
import { MathField, lastField, staticMath } from './mathfield';

type Key = [label: string, act: string | ((f: MathField) => void), cls?: string, title?: string];
const w = (latex: string, back = 0) => (f: MathField) => { f.write(latex); for (let i = 0; i < back; i++) f.key('Left'); };
const call = (name: string): Key => [`\\operatorname{${name}}`, (f) => f.type(name + '('), 'word'];

const MAIN: Key[] = [
  ['x', 'x'], ['y', 'y'], ['a^2', (f) => { f.cmd('^'); f.type('2'); f.key('Right'); }, '', 'Square'], ['a^b', (f) => f.cmd('^'), '', 'Power'], ['7', '7', 'n'], ['8', '8', 'n'], ['9', '9', 'n'], ['\\div', (f) => f.type('/'), 'o', 'Divide'],
  ['(', '('], [')', ')'], ['<', '<'], ['>', '>'], ['4', '4', 'n'], ['5', '5', 'n'], ['6', '6', 'n'], ['\\times', '*', 'o', 'Multiply'],
  ['|a|', w('\\left|\\right|', 1), '', 'Absolute value'], [',', ','], ['\\le', w('\\le ')], ['\\ge', w('\\ge ')], ['1', '1', 'n'], ['2', '2', 'n'], ['3', '3', 'n'], ['-', '-', 'o', 'Subtract'],
  ['\\sqrt{\\ }', (f) => f.cmd('\\sqrt'), '', 'Square root'], ['\\pi', w('\\pi ')], ['\\theta', w('\\theta ')], ['\\mathbf{e}', w('\\mathbf{e}'), '', "Euler's number"], ['0', '0', 'n'], ['.', '.', 'n', 'Decimal point'], ['=', '=', 'n'], ['+', '+', 'o', 'Add'],
];
const FUNCS: Key[] = [
  ...['sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan', 'ln', 'log'].map(call),
  ['\\sqrt[n]{\\ }', w('\\sqrt[]{}', 1), '', 'nth root'], ['\\frac{d}{dx}', w('\\frac{d}{dx}'), '', 'Derivative'], ['\\int', (f) => f.cmd('\\int'), '', 'Integral'], ['\\sum', (f) => f.cmd('\\sum'), '', 'Sum'],
  ['a_n', (f) => f.cmd('_'), '', 'Subscript'], ['\\left[a\\right]', w('\\left[\\right]', 1), '', 'List'], ['\\left\\{a\\right\\}', w('\\left\\{\\right\\}', 1), '', 'Condition or piecewise'], ['n!', '!', '', 'Factorial'],
  ...['mean', 'median', 'stdev', 'total', 'min', 'max', 'floor', 'round'].map(call),
  // Shown in complex mode only.
  ['i', 'i', 'cx', 'Imaginary unit'], ...['real', 'imag', 'conj', 'arg'].map((n): Key => { const [l, a] = call(n); return [l, a, 'word.cx']; }),
];

export function keypad(ensure: () => void): HTMLElement {
  const keys = h('div.keys');
  let page = 'main';
  const pad = h('div.keypad', { 'aria-label': 'Math keypad' });
  // Buttons must not steal the caret.
  pad.addEventListener('mousedown', (e) => e.preventDefault());
  const press = (run: (f: MathField) => void) => () => { if (!lastField) ensure(); if (lastField) { lastField.focus(); run(lastField); } };
  const draw = () => {
    const face = (l: string) => { const s = staticMath(l); s.setAttribute('aria-hidden', 'true'); return s; };
    keys.className = 'keys ' + page;
    keys.replaceChildren(...(page === 'main' ? MAIN : FUNCS).map(([l, act, cls, title]) => h('button.key' + (cls ? '.' + cls : ''), { title, 'aria-label': title ?? l.replace(/\\operatorname|[\\{}]/g, ''), onclick: press((f) => (typeof act === 'string' ? f.type(act) : act(f))) }, face(l))));
  };
  const side = h('div.side', {},
    h('button.key', { onclick: (e: Event) => { page = page === 'main' ? 'funcs' : 'main'; (e.currentTarget as HTMLElement).textContent = page === 'main' ? 'Functions' : 'Numbers'; draw(); } }, 'Functions'),
    h('div.pair', {}, h('button.key', { 'aria-label': 'Move left', onclick: press((f) => f.key('Left')) }, '←'), h('button.key', { 'aria-label': 'Move right', onclick: press((f) => f.key('Right')) }, '→')),
    h('button.key', { 'aria-label': 'Delete', onclick: press((f) => f.key('Backspace')) }, '⌫'),
    h('button.key.go', { 'aria-label': 'New line', onclick: press((f) => f.key('Enter')) }, 'Enter'));
  draw();
  pad.append(keys, side);
  return pad;
}
