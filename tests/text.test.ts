import { describe, expect, it } from 'vitest';
import { latexToText } from '../src/math/totext';
import { textToLatex } from '../src/math/fromtext';

describe('copy as text', () => {
  it.each([
    ['\\frac{\\sqrt{x+1}}{2}', 'sqrt(x+1)/2'],
    ['\\frac{x+1}{2y}', '(x+1)/(2y)'],
    ['\\frac{1}{2}x', '(1/2)x'],
    ['\\frac{2x}{3}+1', '2x/3+1'],
    ['\\frac{1}{x\\left(x+1\\right)}', '1/(x(x+1))'],
    ['\\left(\\frac{1}{2}\\right)^{2}', '(1/2)^2'],
    ['x^{n+1}y', 'x^(n+1)*y'],
    ['x^{2}y', 'x^2y'],
    ['e^{-x^{2}}', 'e^(-x^2)'], ['\\mathbf{e}^{x}', 'euler^x'], ['2\\mathbf{e}x', '2euler*x'],
    ['2\\pi r', '2pi*r'],
    ['pi', 'p*i'],
    ['a\\sin\\left(x\\right)', 'a*sin(x)'],
    ['\\sin2x+1', 'sin(2x)+1'],
    ['\\sin^{2}\\left(x\\right)', 'sin(x)^2'],
    ['\\sin^{-1}\\left(x\\right)', 'arcsin(x)'],
    ['\\log_{2}\\left(8\\right)', 'log_2(8)'],
    ['\\sqrt[3]{x}', 'nthroot(x,3)'],
    ['\\left|x-1\\right|', 'abs(x-1)'],
    ['\\sum_{n=1}^{10}n^{2}', 'sum(n^2,n,1,10)'],
    ['\\int_{0}^{1}x^{2}dx', 'int(x^2,x,0,1)'],
    ['\\frac{d}{dx}x^{2}', 'd/dx x^2'],
    ['y\\le x_{1}', 'y<=x_1'],
    ['\\left\\{x>0:1,2\\right\\}', '{x>0:1,2}'],
    ['\\left[1,2...10\\right]', '[1,2...10]'],
    ['3\\cdot10^{-5}', '3*10^(-5)'],
    ['x+', 'x+'], ['+1', '+1'], ['^{2}', '^2'],
  ])('%s -> %s', (tex, text) => expect(latexToText(tex)).toBe(text));
});

describe('paste text', () => {
  it.each([
    ['sqrt(x+1)/2', '\\frac{\\sqrt{x+1}}{2}'],
    ['(x+1)/(x-1)', '\\frac{x+1}{x-1}'],
    ['1/2x', '\\frac{1}{2}x'],
    ['x**2 + 3*x', 'x^{2}+3\\cdot x'],
    ['1.5e-3', '1.5\\cdot10^{-3}'],
    ['y = sin(x)^2', 'y=\\sin\\left(x\\right)^{2}'],
    ['cbrt(x)', '\\sqrt[3]{x}'],
    ['|x-1|', '\\left|x-1\\right|'],
    ['x_max', 'x_{max}'],
    ['√(x²+1)', '\\sqrt{x^{2}+1}'],
    ['mean([1...5])', '\\operatorname{mean}\\left(\\left[1...5\\right]\\right)'],
    ['$\\frac{a}{b}$', '\\frac{a}{b}'],
    ['x^-1', 'x^{-1}'],
    ['x<=2', 'x\\le 2'],
  ])('%s -> %s', (text, tex) => expect(textToLatex(text)).toBe(tex));
});

describe('text survives a round trip', () => {
  it.each([
    'sqrt(x+1)/2', '(1/2)x', '2x/3+1', '1/(x(x+1))', 'x^(n+1)*y', 'e^(-x^2)', 'euler^(-x^2)', 'a*euler', '2pi*r', 'p*i', 'a*sin(x)', 'arcsin(x)',
    'log_2(8)', 'nthroot(x,3)', 'abs(x-1)', 'sum(n^2,n,1,10)', 'int(x^2,x,0,1)', 'd/dx x^2', 'y<=x_1', '{x>0:1,2}',
    '[1,2...10]', 'f(x)=1/f(x)', '(a/b)/c', 'a/(b/c)', 'sin(x)/cos(x)', '(x+1)(x-1)', 'x_1^2+x_2^2', '3*10^(-5)',
    'sqrt(1+sqrt(1+x))', 'L[1]', '-b/(2a)', '(-b+sqrt(b^2-4a*c))/(2a)', 'x!', "f'(x)", 'sin(x/2)*cos(x)',
  ])('%s', (s) => expect(latexToText(textToLatex(s))).toBe(s));
});
