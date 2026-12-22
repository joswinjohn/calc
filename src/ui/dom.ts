type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Small element builder: h('button.icon', { onclick }, 'text') */
export function h<K extends string>(spec: K, props: Props = {}, ...kids: Child[]): HTMLElement {
  const [tag, ...cls] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'html') el.innerHTML = v as string;
    else if (k in el && k !== 'list' && !k.startsWith('aria')) (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...(kids.filter((c) => c || c === '') as (Node | string)[]));
  return el;
}

const svg = (body: string, size = 20) => `<svg width="${size * 0.9}" height="${size * 0.9}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const icons = {
  plus: svg('<path d="M10 4v12M4 10h12"/>'), minus: svg('<path d="M4 10h12"/>'), close: svg('<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>', 16),
  undo: svg('<path d="M7 5L3.5 8.5 7 12"/><path d="M4 8.5h8a4 4 0 010 8H8"/>'), redo: svg('<path d="M13 5l3.5 3.5L13 12"/><path d="M16 8.5H8a4 4 0 000 8h4"/>'),
  home: svg('<path d="M3.5 9.5L10 4l6.5 5.5M5.5 8.5V16h9V8.5"/>'),
  settings: svg('<path d="M4 6h7M15 6h1M4 14h1M9 14h7"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>'),
  sun: svg('<circle cx="10" cy="10" r="3.2"/><path d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7L6 6M14 14l1.3 1.3M4.7 15.3L6 14M14 6l1.3-1.3"/>'),
  moon: svg('<path d="M16 11.8A6.5 6.5 0 018.2 4 6.5 6.5 0 1016 11.8z"/>'),
  play: svg('<path d="M7 5l8 5-8 5z" fill="currentColor"/>', 16), pause: svg('<path d="M7.5 5.5v9M12.5 5.5v9"/>', 16),
  warn: svg('<path d="M10 3.8l7 12.4H3z"/><path d="M10 8.6v3.6M10 14.2v.1"/>'), left: svg('<path d="M11 5l-5 5 5 5M16 5l-5 5 5 5"/>'), right: svg('<path d="M9 5l5 5-5 5M4 5l5 5-5 5"/>'),
  style: svg('<path d="M4 16l1-3.6L13.2 4.2a1.6 1.6 0 012.4 2.4L7.5 14.9z"/>', 16), search: svg('<circle cx="9" cy="9" r="5"/><path d="M13 13l3.5 3.5"/>', 18),
  keypad: svg('<rect x="2.5" y="5" width="15" height="10" rx="1.5"/><path d="M5.5 8h0M8.5 8h0M11.5 8h0M14.5 8h0M6.5 12h7"/>'),
  addPoint: svg('<path d="M10 4H4.5v12h11v-5.5M7.5 13h5M16 4l-6 6M10 6v4h4"/>', 18),
  note: svg('<path d="M5 4h10v12H5zM8 8h4M8 11h4"/>'), table: svg('<path d="M3.5 5h13v10h-13zM3.5 8.5h13M10 5v10"/>'), fx: svg('<path d="M3 13.5c2 0 2-8 5-8M4 9h4M11 9l5 6M16 9l-5 6"/>'),
};

let live: HTMLElement | undefined;
export function toast(msg: string) {
  live ??= document.body.appendChild(h('div.toast', { role: 'status' }));
  live.textContent = msg;
  live.classList.add('on');
  clearTimeout(Number(live.dataset.t));
  live.dataset.t = String(setTimeout(() => live!.classList.remove('on'), 2000));
}

/** A floating panel anchored to an element or point. Closes on Escape or an outside press. */
export function popover(anchor: Element | { x: number; y: number }, content: HTMLElement, opts: { cls?: string; onclose?: () => void; keepFocus?: boolean } = {}): () => void {
  const el = h('div.popover' + (opts.cls ? '.' + opts.cls : ''), {}, content);
  document.body.append(el);
  const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const w = el.offsetWidth, hh = el.offsetHeight, gap = anchor instanceof Element ? 6 : 0;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
  el.style.top = Math.max(8, r.bottom + gap + hh > innerHeight - 8 ? (r.top - gap - hh > 8 ? r.top - gap - hh : innerHeight - hh - 8) : r.bottom + gap) + 'px';
  if (opts.keepFocus) el.addEventListener('mousedown', (e) => e.preventDefault());
  const close = () => {
    if (!el.isConnected) return;
    el.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
    opts.onclose?.();
  };
  const outside = (e: Event) => { if (!el.contains(e.target as Node) && !(anchor instanceof Element && anchor.contains(e.target as Node))) close(); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', key, true);
  return close;
}

export interface MenuItem { label: string; hint?: string; icon?: string; run: () => void; off?: boolean }
export function menu(anchor: Element | { x: number; y: number }, items: (MenuItem | null)[], keepFocus = false): () => void {
  const box = h('div.menu', { role: 'menu' });
  let close = () => {};
  for (const it of items) {
    if (!it) { box.append(h('hr')); continue; }
    box.append(h('button', { role: 'menuitem', disabled: it.off, onclick: () => { close(); it.run(); } },
      it.icon ? h('span.mi', { html: it.icon }) : null, h('span', {}, it.label), it.hint ? h('kbd', {}, it.hint) : null));
  }
  close = popover(anchor, box, { cls: 'menu-pop', keepFocus });
  if (!keepFocus) {
    const bs = [...box.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    bs[0]?.focus();
    box.addEventListener('keydown', (e) => {
      const i = bs.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown') bs[(i + 1) % bs.length].focus();
      else if (e.key === 'ArrowUp') bs[(i - 1 + bs.length) % bs.length].focus();
      else return;
      e.preventDefault();
    });
  }
  return close;
}
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export const mod = isMac ? '⌘' : 'Ctrl+';
