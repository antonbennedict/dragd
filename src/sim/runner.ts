import { PHYSICS } from './data';
import { tireParams } from './tire';
import { Timer, type Timeslip } from './timing';
import type { CarSpec, SimInput, Tune } from './types';
import { Vehicle } from './vehicle';

export const DT = 1 / PHYSICS.sim.hz;
export const SUBSTEPS = PHYSICS.sim.substeps;

/** Advance a vehicle by one fixed 120 Hz tick (internally substepped). */
export function tick(v: Vehicle, input: SimInput) {
  const h = DT / SUBSTEPS;
  for (let i = 0; i < SUBSTEPS; i++) v.step(input, h);
}

export interface PassOptions {
  /** Hold the brake and build boost before green (brake boosting). */
  brakeBoostS?: number;
  nitrous?: boolean;
  autoShift?: boolean;
  /** Start with tyres at their working temperature (after a burnout). */
  warmTires?: boolean;
  maxS?: number;
}

/** Headless test-and-tune pass with a perfect driver. Used by calibration tests and the dyno/estimator. */
export function runPass(car: CarSpec, tune: Tune, opts: PassOptions = {}): { slip: Timeslip; vehicle: Vehicle } {
  const v = new Vehicle(car, tune);
  if (opts.warmTires) v.state.tireTempC = tireParams(tune.tireType).tempOptC;
  const timer = new Timer();
  const hold = opts.brakeBoostS ?? 0;
  for (let t = 0; t < hold; t += DT) {
    tick(v, { throttle: 1, brake: 1, shiftUp: false, shiftDown: false, nitrous: false, lineLock: false, autoShift: true });
  }
  timer.setGreen(v.state.t);
  const maxT = v.state.t + (opts.maxS ?? 40);
  while (!timer.finished && v.state.t < maxT) {
    // A good driver feathers the pedal when the tyres go up in smoke.
    const throttle = v.state.slip > 0.35 ? 0.55 : 1;
    tick(v, { throttle, brake: 0, shiftUp: false, shiftDown: false, nitrous: !!opts.nitrous, lineLock: false, autoShift: opts.autoShift ?? true });
    timer.update(v.state);
  }
  return { slip: timer.slip, vehicle: v };
}
