/** Wraps a MathQuill field with this app's clipboard behaviour: text by default, TeX on request. */
import './jquery';
import '@edtr-io/mathquill/build/mathquill.js';
import { EULER, EULER_TEX, FUNCTIONS } from '../math/names';
import { stripTexDelimiters, textToLatex } from '../math/fromtext';
import { latexToText } from '../math/totext';
import { menu, mod, toast } from './dom';

const MQ = (window as any).MathQuill.getInterface(2);
MQ.config({
  spaceBehavesLikeTab: true,
  leftRightIntoCmdGoes: 'up',
  restrictMismatchedBrackets: true,
  sumStartsWithNEquals: true,
  supSubsRequireOperand: true,
  charsThatBreakOutOfSupSub: '+-=<>~',
  autoSubscriptNumerals: true,
  autoCommands: 'alpha beta gamma delta epsilon theta lambda mu sigma phi omega tau rho hbar pi Delta Omega sqrt nthroot sum prod int infinity infty',
  autoOperatorNames: [...FUNCTIONS].join(' '),
});

// Euler's number is a single bold e; it is stored and copied as \mathbf{e}.
MQ.registerEmbed(EULER, () => ({ htmlString: '<span class="euler">e</span>', text: () => EULER, latex: () => EULER_TEX }));
const toField = (latex: string) => latex.replaceAll(EULER_TEX, `\\embed{${EULER}}`);

/** Commands that carry styling or raw markup have no place in an equation. */
export const cleanLatex = (s: string) =>
  s.replace(/\\(class|style|htmlId|html|href|url|embed|textcolor|color|editable|MathQuillMathField)(\[[^\]]*\])?(\{[^{}]*\})?/g, '').replace(/[\r\n]+/g, ' ').slice(0, 5000);

export interface FieldEvents {
  edit?(): void; enter?(): void; up?(): void; down?(): void; left?(): void; right?(): void;
  /** Backspace in an empty field. */
  erase?(): void;
  focus?(): void; blur?(): void;
  /** Lets the owner take over multi-line or tabular pastes. Return true when handled. */
  paste?(text: string): boolean;
}

/** The field that last had the caret, so buttons and panels know where to type. */
export let lastField: MathField | null = null;
export const forgetField = () => { lastField = null; };

async function writeClipboard(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    if (!ok) return toast("The browser blocked copying. Use the keyboard shortcut instead.");
  }
  toast(done);
}

export class MathField {
  readonly el: HTMLElement;
  private mq: any;
  private quiet = true;

  constructor(parent: HTMLElement, latex: string, private ev: FieldEvents, label: string) {
    this.el = document.createElement('span');
    this.el.className = 'mathfield';
    parent.append(this.el);
    const span = document.createElement('span');
    this.el.append(span);
    this.mq = MQ.MathField(span, {
      handlers: {
        edit: () => { if (!this.quiet) ev.edit?.(); },
        enter: () => ev.enter?.(),
        upOutOf: () => ev.up?.(), downOutOf: () => ev.down?.(),
        moveOutOf: (dir: number) => (dir === MQ.L ? ev.left : ev.right)?.(),
        deleteOutOf: (dir: number) => { if (dir === MQ.L && !this.latex) ev.erase?.(); },
      },
    });
    // MathQuill keeps operators inside subscripts; typing y_1+2 should leave the subscript at the "+".
    const ctrl = this.mq.__controller, typed = ctrl.typedText;
    ctrl.typedText = (ch: string) => {
      const { cursor } = ctrl, block = cursor.parent;
      if (!/[a-z0-9]/i.test(ch) && block?.parent?.sub === block && cursor[MQ.L] && !cursor[MQ.R] && !cursor.selection) cursor.insRightOf(block.parent);
      typed.call(ctrl, ch);
      if (ch === 'r') this.correctEuler();
    };
    this.latex = latex;
    const ta = this.textarea;
    ta.setAttribute('aria-label', label);
    ta.addEventListener('focus', () => { lastField = this; this.el.classList.add('focused'); ev.focus?.(); });
    ta.addEventListener('blur', () => { this.el.classList.remove('focused'); ev.blur?.(); });

    // Capture phase, so MathQuill's own TeX-only clipboard handlers never see these.
    this.el.addEventListener('copy', (e) => this.onCopy(e, false), true);
    this.el.addEventListener('cut', (e) => this.onCopy(e, true), true);
    this.el.addEventListener('paste', (e) => {
      const t = e.clipboardData?.getData('text/plain');
      e.preventDefault(); e.stopPropagation();
      if (t) this.paste(t);
    }, true);
    // Keep the selection alive under a right-click (or Ctrl-click on a Mac).
    this.el.addEventListener('mousedown', (e) => {
      if (e.button !== 2 && !(e.button === 0 && e.ctrlKey)) return;
      e.preventDefault(); e.stopPropagation();
    }, true);
    this.el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.contextMenu(e.clientX, e.clientY); });
    this.quiet = false;
  }

  private get textarea() { return this.el.querySelector('textarea')!; }
  get latex(): string { return this.mq.latex(); }
  /** Setting never fires `edit`. */
  set latex(v: string) { const q = this.quiet; this.quiet = true; this.mq.latex(toField(cleanLatex(v))); this.quiet = q; }
  get selection(): string { return this.mq.__controller.cursor.selection?.join('latex') ?? ''; }

  focus(end?: 'start' | 'end') { this.mq.focus(); if (end) end === 'start' ? this.mq.moveToLeftEnd() : this.mq.moveToRightEnd(); }
  blur() { this.mq.blur(); }
  /** Resize brackets and roots; needed once the field is on the page. */
  reflow() { const q = this.quiet; this.quiet = true; this.mq.reflow(); this.quiet = q; }
  write(latex: string) { this.mq.write(toField(cleanLatex(latex))); }
  cmd(c: string) { this.mq.cmd(c); }
  type(t: string) { this.mq.typedText(t); }
  key(k: string) { this.mq.keystroke(k); }
  selectAll() { this.mq.focus(); this.mq.select(); }

  paste(text: string) {
    if (this.ev.paste?.(text)) return;
    this.write(textToLatex(stripTexDelimiters(text)));
  }

  /** Typing the letters e-u-l-e-r turns them into Euler's number. */
  private correctEuler() {
    const { cursor } = this.mq.__controller;
    let node = cursor[MQ.L];
    for (const ch of [...EULER].reverse()) {
      if (node?.ctrlSeq !== ch) return;
      node = node[MQ.L];
    }
    const q = this.quiet;
    this.quiet = true;
    for (const _ of EULER) this.key('Backspace');
    this.quiet = q;
    this.write(EULER_TEX);
  }

  private onCopy(e: ClipboardEvent, cut: boolean) {
    const sel = this.selection;
    e.stopPropagation();
    if (!sel) return;
    e.preventDefault();
    e.clipboardData!.setData('text/plain', latexToText(sel));
    if (cut) this.key('Backspace');
  }

  private contextMenu(x: number, y: number) {
    const sel = this.selection, tex = (sel || this.latex).trim(), whole = sel ? '' : ' line';
    if (!sel) this.mq.focus();
    menu({ x, y }, [
      { label: `Copy${whole}`, hint: sel ? mod + 'C' : undefined, off: !tex, run: () => writeClipboard(latexToText(tex), 'Copied') },
      { label: `Copy${whole} as TeX`, off: !tex, run: () => writeClipboard(tex, 'Copied as TeX') },
      null,
      { label: 'Cut', hint: mod + 'X', off: !sel, run: async () => { await writeClipboard(latexToText(sel), 'Cut'); this.focus(); this.key('Backspace'); } },
      { label: 'Paste', hint: mod + 'V', run: async () => {
        try { const t = await navigator.clipboard.readText(); this.focus(); if (t) this.paste(t); }
        catch { toast(`The browser blocked reading the clipboard. Press ${mod}V instead.`); }
      } },
      null,
      { label: 'Select all', hint: mod + 'A', off: !this.latex, run: () => this.selectAll() },
    ], true);
  }
}

/** Read-only typeset math. */
export function staticMath(latex: string): HTMLElement {
  const el = document.createElement('span');
  el.textContent = toField(latex);
  MQ.StaticMath(el);
  el.querySelector('textarea')?.setAttribute('tabindex', '-1');
  return el;
}
