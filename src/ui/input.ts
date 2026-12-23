import type { SimInput } from '../sim/types';

/**
 * Collects touch and keyboard into a SimInput. Hold buttons use pointer capture so a thumb
 * sliding slightly off the button does not drop the throttle. Taps are queued for exactly one tick.
 */
export class Controls {
  gas = false;
  brake = false;
  nitrous = false;
  autoShift = false;
  private upQueued = 0;
  private downQueued = 0;
  private keys = new Set<string>();
  onShiftTap: (() => void) | null = null;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyE' || e.code === 'Space' || e.code === 'ArrowRight') { this.upQueued++; this.onShiftTap?.(); }
      if (e.code === 'KeyQ' || e.code === 'ArrowLeft') this.downQueued++;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
  }

  reset() {
    this.gas = this.brake = this.nitrous = false;
    this.upQueued = this.downQueued = 0;
    this.keys.clear();
  }

  /** Bind a hold button (gas, brake, nitrous). */
  bindHold(el: HTMLElement, set: (on: boolean) => void) {
    const on = (e: PointerEvent) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('held');
      set(true);
    };
    const off = (e: PointerEvent) => {
      e.preventDefault();
      el.classList.remove('held');
      set(false);
    };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', () => { el.classList.remove('held'); set(false); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindTap(el: HTMLElement, which: 'up' | 'down') {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.classList.add('held');
      if (which === 'up') { this.upQueued++; this.onShiftTap?.(); } else this.downQueued++;
    });
    const clear = () => el.classList.remove('held');
    el.addEventListener('pointerup', clear);
    el.addEventListener('pointercancel', clear);
  }

  /** Read the controls for one sim tick. */
  read(): SimInput {
    const k = this.keys;
    const up = this.upQueued > 0;
    const down = this.downQueued > 0;
    if (up) this.upQueued--;
    if (down) this.downQueued--;
    return {
      throttle: this.gas || k.has('KeyW') || k.has('ArrowUp') ? 1 : 0,
      brake: this.brake || k.has('KeyS') || k.has('ArrowDown') ? 1 : 0,
      shiftUp: up,
      shiftDown: down,
      nitrous: this.nitrous || k.has('KeyN') || k.has('ShiftLeft'),
      lineLock: false,
      autoShift: this.autoShift,
    };
  }
}
