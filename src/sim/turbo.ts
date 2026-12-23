import { PHYSICS } from './data';
import type { TurboSpec } from './types';

/**
 * Boost builds toward what the exhaust energy can drive (capped by the ECU target).
 * Spool is slower when the exhaust energy is low, which gives real lag off the line.
 */
export function stepBoost(boost: number, spec: TurboSpec, targetBar: number, exhaustEnergy: number, throttle: number, dt: number): number {
  const t = PHYSICS.turbo;
  const drive = Math.max(0, exhaustEnergy) / spec.flowForFull;
  const potential = spec.maxBoostBar * Math.min(1, Math.pow(drive, t.riseExponent));
  const target = Math.min(potential, targetBar) * (throttle > 0.05 ? 1 : 0.05);
  if (target > boost) {
    const tau = spec.spoolTimeS / Math.max(0.15, Math.min(1.5, drive));
    return boost + (target - boost) * Math.min(1, dt / tau);
  }
  return boost + (target - boost) * Math.min(1, dt / t.fallTimeS);
}
