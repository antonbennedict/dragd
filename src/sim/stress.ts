import partsJson from '../../data/parts.json';
import { PHYSICS } from './data';
import type { DynoResult } from './dyno';
import type { CarSpec, Tune } from './types';

export type ComponentId = 'turbo' | 'injectors' | 'headGasket' | 'engine' | 'driveline' | 'transmission';

/** What the fitted hardware can take. Torque ratings are multiples of the car's stock torque. */
export interface Ratings {
  headIndex: number;
  pistonX: number;
  rodsX: number;
  pistonEgtC: number;
  turboEgtC: number;
  injectorRail: number;
  revMarginRpm: number;
  converterX: number;
  transX: number;
}

export type StressCause = 'boost' | 'heat' | 'rail' | 'torque' | 'revs';

export interface StressItem {
  id: ComponentId;
  /** Load / rating. Under warnAt is fine, warnAt..1 is close, over 1 wears the part every run. */
  ratio: number;
  level: 'ok' | 'warn' | 'danger';
  cause: StressCause;
  reason: string;
}

const WARN = (partsJson as { damage: { warnAt: number } }).damage.warnAt;

function item(id: ComponentId, parts: [number, StressCause, string][]): StressItem {
  let best = parts[0]!;
  for (const p of parts) if (p[0] > best[0]) best = p;
  const ratio = best[0];
  return { id, ratio, cause: best[1], reason: best[2], level: ratio > 1 ? 'danger' : ratio > WARN ? 'warn' : 'ok' };
}

const pct = (r: number) => `${Math.round(r * 100)}% of its limit`;

/**
 * How hard the map pushes each component, from a dyno pull (with nitrous when fitted).
 * Pure: the garage shows it as warnings and the race applies wear from it.
 */
export function evaluateStress(car: CarSpec, tune: Tune, r: Ratings, dyno: DynoResult): StressItem[] {
  const stockNm = car.engine.torqueNm;
  const crank = dyno.peakCrankNm;
  const egt = dyno.peakEgtC;
  const turboBoost = tune.boostTargetBar / (tune.turbo.maxBoostBar * 1.12);
  const headLoad = (dyno.peakBoostBar * (1 + 0.03 * Math.max(0, tune.timingDeg)) + tune.nitrousKw / 200) / r.headIndex;
  const internals = crank / (Math.min(r.pistonX, r.rodsX) * stockNm);
  // Factory redline is half the springs' capacity; the full margin above it is 100%.
  const revs = 0.5 + (0.5 * (tune.revLimitRpm - car.engine.redlineRpm)) / r.revMarginRpm;
  const auto = car.gearbox.type === 'auto';
  const drive = auto ? crank / (r.converterX * stockNm) : crank / (PHYSICS.drivetrain.clutch.capacityFactor * tune.clutchCapacityScale * stockNm);
  return [
    item('turbo', [
      [turboBoost, 'boost', `Boost target is ${pct(turboBoost)} for this turbo: it overspeeds.`],
      [egt / r.turboEgtC, 'heat', `Exhaust gas ${Math.round(egt)} °C at the turbine.`],
    ]),
    item('injectors', [[tune.railPressureScale / r.injectorRail, 'rail', `Rail pressure is ${pct(tune.railPressureScale / r.injectorRail)} for these injectors.`]]),
    item('headGasket', [[headLoad, 'boost', `Cylinder pressure (boost, timing, nitrous) is ${pct(headLoad)} for the head.`]]),
    item('engine', [
      [internals, 'torque', `${Math.round(crank)} Nm at the crank is ${pct(internals)} for the pistons and rods.`],
      [egt / r.pistonEgtC, 'heat', `${Math.round(egt)} °C exhaust gas: piston crowns get too hot.`],
      [revs, 'revs', `Rev limit ${tune.revLimitRpm} rpm is ${pct(revs)} for the valve springs.`],
    ]),
    item('driveline', [[drive, 'torque', `${Math.round(crank)} Nm is ${pct(drive)} for the ${auto ? 'torque converter' : 'clutch'}.`]]),
    item('transmission', [[crank / (r.transX * stockNm), 'torque', `${Math.round(crank)} Nm is ${pct(crank / (r.transX * stockNm))} for the transmission.`]]),
  ];
}
