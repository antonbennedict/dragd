type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

/** Tiny DOM helper: h('div.class#id', {attrs}, ...children). */
export function h(tag: string, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElement {
  const [name, ...rest] = tag.split(/(?=[.#])/);
  const el = document.createElement(name || 'div');
  for (const part of rest) {
    if (part.startsWith('.')) el.classList.add(part.slice(1));
    else if (part.startsWith('#')) el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v as EventListener);
    else if (k === 'html') el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Inline SVG icons (no emoji as icons). Stroke style, currentColor. */
/** Line icon (Lucide-style: 24 grid, 2 px stroke, round caps). Decorative by default: pair with visible text or an aria-label. */
const ic = (paths: string, size = 22) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const ICON = {
  flag: ic('<path d="M4 22V4"/><path d="M4 4h13l-2 4 2 4H4"/>'),
  trophy: ic('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'),
  wrench: ic('<path d="M14.7 6.3a4 4 0 0 0-5.3 5.3L3 18l3 3 6.4-6.4a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z"/>'),
  bolt: ic('<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>'),
  timer: ic('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>'),
  calendar: ic('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  car: ic('<path d="M3 13l2-5a2 2 0 0 1 1.9-1.4h10.2A2 2 0 0 1 19 8l2 5v4a1 1 0 0 1-1 1h-1M5 18H4a1 1 0 0 1-1-1v-4h18"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/>'),
  gear: ic('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'),
  close: ic('<path d="M6 6l12 12M18 6 6 18"/>'),
  lock: ic('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 16),
  check: ic('<path d="M5 12l5 5 9-10"/>', 16),
  play: ic('<path d="M7 4v16l13-8L7 4Z"/>'),
  chart: ic('<path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 5-7"/>'),
  paint: ic('<path d="M19 11H5a2 2 0 0 0-2 2v1h18v-1a2 2 0 0 0-2-2Z"/><path d="M7 11V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v6M12 14v7"/>'),
  chip: ic('<rect x="6" y="6" width="12" height="12" rx="1"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>'),
  heart: ic('<path d="M3 12h4l2-5 4 10 2-5h6"/>'),
  parts: ic('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4v5M12 15v5M4 12h5M15 12h5"/>'),
  info: ic('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>', 18),
  pedal: ic('<rect x="7" y="3" width="10" height="16" rx="2"/><path d="M9 7h6M9 11h6M9 15h6M12 19v2"/>', 24),
  up: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  bottle: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="10" height="14" rx="3"/><path d="M10 7V4h4v3M9 3h6"/></svg>',
};

export function fmt(n: number | null | undefined, digits = 3): string {
  return n === null || n === undefined || !Number.isFinite(n) ? '-' : n.toFixed(digits);
}

/** Instrument-panel readout: amber backlit digits with unit and label, cells split by hairlines. */
export function ledDash(items: { v: string; unit?: string; label: string }[], cls = ''): HTMLElement {
  return h(`div.led${cls}`, { role: 'group' }, ...items.map((it) =>
    h('div.ledcell', { 'aria-label': `${it.label} ${it.v}${it.unit ? ' ' + it.unit : ''}` },
      h('div.ledval', {}, h('span.ledv.num', {}, it.v), it.unit ? h('span.ledu', {}, it.unit) : null),
      h('div.ledl', {}, it.label))));
}

/** Cash in the same backlit style, for the top bar. */
export function ledCash(text: string): HTMLElement {
  return h('div.ledcash', { 'aria-label': `Cash ${text}` }, h('span.lcur', {}, '₱'), h('span.num', {}, text.replace(/^₱/, '')));
}

/** Slanted plate button (the game's own primary/secondary style). */
export function plate(label: string | Node, onclick: () => void, cls = '', attrs: Record<string, string | boolean> = {}): HTMLElement {
  return h(`button.plate${cls}`, { onclick, ...attrs }, h('span.pl', {}, label));
}
