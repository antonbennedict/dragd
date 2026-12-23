import { PHYSICS } from './data';
import type { VehicleState } from './types';

const TR = PHYSICS.track;

export interface Timeslip {
  reactionS: number | null;
  redLight: boolean;
  sixtyFtS: number | null;
  eighthS: number | null;
  eighthKmh: number | null;
  quarterS: number | null;
  quarterKmh: number | null;
}

export function emptySlip(): Timeslip {
  return { reactionS: null, redLight: false, sixtyFtS: null, eighthS: null, eighthKmh: null, quarterS: null, quarterKmh: null };
}

/**
 * Track timers. ET starts when the car leaves the stage beam (after rollout), like a real strip.
 * Trap speed is the average over the last 20 m before each line, like the real speed traps.
 */
export class Timer {
  readonly slip: Timeslip = emptySlip();
  private startT: number | null = null;
  private prevX = 0;
  private prevT = 0;
  private trap: { x: number; t: number }[] = [];

  constructor(private greenT: number | null = null) {}

  setGreen(t: number) { this.greenT = t; }
  get started() { return this.startT !== null; }
  get finished() { return this.slip.quarterS !== null; }

  update(s: VehicleState) {
    const cross = (line: number) => this.prevX < line && s.x >= line;
    const at = (line: number) => this.prevT + ((line - this.prevX) / Math.max(1e-9, s.x - this.prevX)) * (s.t - this.prevT);
    if (this.startT === null && cross(TR.rolloutM)) {
      this.startT = at(TR.rolloutM);
      if (this.greenT === null || this.startT < this.greenT) this.slip.redLight = true;
      this.slip.reactionS = this.greenT === null ? null : this.startT - this.greenT;
    }
    this.trap.push({ x: s.x, t: s.t });
    while (this.trap.length > 2 && this.trap[0]!.x < s.x - 20) this.trap.shift();
    if (this.startT !== null) {
      const t0 = this.startT;
      const trapKmh = (line: number) => {
        const first = this.trap[0]!;
        const dt = at(line) - first.t;
        return dt > 0 ? ((line - first.x) / dt) * 3.6 : s.v * 3.6;
      };
      if (this.slip.sixtyFtS === null && cross(TR.sixtyFtM)) this.slip.sixtyFtS = at(TR.sixtyFtM) - t0;
      if (this.slip.eighthS === null && cross(TR.eighthM)) {
        this.slip.eighthS = at(TR.eighthM) - t0;
        this.slip.eighthKmh = trapKmh(TR.eighthM);
      }
      if (this.slip.quarterS === null && cross(TR.quarterM)) {
        this.slip.quarterS = at(TR.quarterM) - t0;
        this.slip.quarterKmh = trapKmh(TR.quarterM);
      }
    }
    this.prevX = s.x;
    this.prevT = s.t;
  }
}
