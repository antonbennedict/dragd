import { PHYSICS } from './data';
import { Engine } from './engine';
import { stepBoost } from './turbo';
import type { CarSpec, Tune } from './types';

export interface DynoPoint {
  rpm: number;
  crankNm: number;
  wheelNm: number;
  wheelKw: number;
  boostBar: number;
  egtC: number;
  afr: number;
  smoke: number;
}

export interface DynoResult {
  points: DynoPoint[];
  peakWheelKw: number;
  peakWheelNm: number;
  peakKwRpm: number;
  peakNmRpm: number;
  /** Highest crank torque: what the internals, converter and gearbox have to hold. */
  peakCrankNm: number;
  peakBoostBar: number;
  peakEgtC: number;
  minAfr: number;
  nitrous: boolean;
}

/**
 * Chassis-dyno pull in one gear at full throttle, swept at a real pull rate so turbo lag shows at the bottom.
 * "Wheel" figures are crank × drivetrain efficiency, like a hub dyno reading.
 */
export function runDyno(car: CarSpec, tune: Tune, nitrous = false): DynoResult {
  const engine = new Engine(car.engine, tune);
  const eff = PHYSICS.drivetrain.efficiency[car.drivetrain];
  const start = Math.max(1000, car.engine.idleRpm + 250);
  const end = tune.revLimitRpm - 60;
  const step = 100;
  // Pull rate ~400 rpm/s, like a 3rd-gear dyno run.
  const dtPerStep = step / 400;
  const sub = 6;
  let boost = 0;
  // Settle at the start rpm a moment, like holding the car on the rollers before the pull.
  for (let i = 0; i < 20; i++) {
    const o = engine.update(start, 1, boost, false);
    boost = stepBoost(boost, tune.turbo, tune.boostTargetBar, o.exhaustEnergy, 1, 0.05);
  }
  const points: DynoPoint[] = [];
  for (let rpm = start; rpm <= end; rpm += step) {
    let o = engine.update(rpm, 1, boost, nitrous);
    for (let i = 0; i < sub; i++) {
      o = engine.update(rpm, 1, boost, nitrous);
      boost = stepBoost(boost, tune.turbo, tune.boostTargetBar, o.exhaustEnergy, 1, dtPerStep / sub);
    }
    const crank = Math.max(0, o.torqueNm);
    const wheelNm = crank * eff;
    points.push({
      rpm, crankNm: crank, wheelNm, wheelKw: (wheelNm * rpm * 2 * Math.PI) / 60000,
      boostBar: boost, egtC: o.egtC, afr: o.afr, smoke: o.smoke,
    });
  }
  let pk = points[0]!;
  let pn = points[0]!;
  for (const p of points) {
    if (p.wheelKw > pk.wheelKw) pk = p;
    if (p.wheelNm > pn.wheelNm) pn = p;
  }
  return {
    points,
    peakWheelKw: pk.wheelKw,
    peakWheelNm: pn.wheelNm,
    peakKwRpm: pk.rpm,
    peakNmRpm: pn.rpm,
    peakCrankNm: Math.max(...points.map((p) => p.crankNm)),
    peakBoostBar: Math.max(...points.map((p) => p.boostBar)),
    peakEgtC: Math.max(...points.map((p) => p.egtC)),
    minAfr: Math.min(...points.map((p) => p.afr)),
    nitrous,
  };
}

export const kwToHp = (kw: number) => kw * 1.341;
