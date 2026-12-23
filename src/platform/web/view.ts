/**
 * The game is always drawn landscape. Held upright, the page is rotated a quarter turn (html.rot),
 * so screen coordinates must be turned back into game coordinates.
 */
export const isRotated = () => document.documentElement.classList.contains('rot');

/** Size of the landscape game view in CSS px. */
export function viewSize(): { w: number; h: number } {
  return isRotated() ? { w: window.innerHeight, h: window.innerWidth } : { w: window.innerWidth, h: window.innerHeight };
}

/** A pointer position in game coordinates (x right, y down across the landscape view). */
export function toView(clientX: number, clientY: number): { x: number; y: number } {
  return isRotated() ? { x: clientY, y: window.innerWidth - clientX } : { x: clientX, y: clientY };
}

/** An element's box in game coordinates. */
export function viewRect(el: Element): { left: number; top: number; width: number; height: number } {
  const r = el.getBoundingClientRect();
  return isRotated()
    ? { left: r.top, top: window.innerWidth - r.right, width: r.height, height: r.width }
    : { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** Rotate the page when the phone is upright; called at start and on every resize. */
export function applyOrientation() {
  document.documentElement.classList.toggle('rot', window.innerHeight > window.innerWidth);
}
