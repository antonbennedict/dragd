import { PHYSICS } from './data';
import type { TireType } from './types';

const T = PHYSICS.tires;

export function tireParams(type: TireType) {
  return T[type];
}

/** Grip multiplier from tyre temperature: peak at the optimum, falls off either side. */
export function tempFactor(type: TireType, tempC: number): number {
  const p = T[type];
  const d = (tempC - p.tempOptC) / p.tempRangeC;
  return Math.max(T.minTempFactor, 1 - 0.3 * d * d);
}

/** Friction coefficient vs slip ratio (0 = rolling, 1 = spinning at twice road speed). */
export function muAtSlip(type: TireType, slip: number): number {
  const p = T[type];
  const s = Math.abs(slip);
  if (s <= p.slipPeak) return p.muPeak * (s / p.slipPeak);
  return p.muPeak * (1 - T.slideFalloff * Math.min(1, (s - p.slipPeak) / 0.6));
}
