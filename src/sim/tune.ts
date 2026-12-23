import { PHYSICS } from './data';
import { stockTorqueAt } from './engine';
import type { CarSpec, Tune } from './types';

/** Factory tune for a car: what a showroom car runs with. */
export function stockTune(car: CarSpec): Tune {
  const e = car.engine;
  return {
    boostTargetBar: PHYSICS.engine.stockBoostBar,
    fuelScale: 1,
    smokeLimiterAfr: PHYSICS.engine.stockSmokeAfr,
    torqueLimiterNm: e.torqueNm * 1.01,
    timingDeg: 0,
    railPressureScale: 1,
    revLimitRpm: e.redlineRpm,
    launchRpm: Math.round(e.idleRpm + 600),
    autoShiftRpm: car.gearbox.stockShiftRpm ?? e.redlineRpm - 150,
    turbo: { ...PHYSICS.turbo.stock },
    intercoolerEff: PHYSICS.engine.stockIntercoolerEff,
    injectorScale: 1,
    pumpScale: 1,
    exhaustFlow: 1,
    camHighRpm: 0,
    nitrousKw: 0,
    nitrousBottleKg: 0,
    waterMeth: false,
    massDeltaKg: 0,
    tireType: 'street',
    tireGripScale: 1,
    converterStallRpm: car.gearbox.stallRpm ?? PHYSICS.drivetrain.converter.stallRpm,
    clutchCapacityScale: 1,
    finalDrive: car.gearbox.finalDrive,
    gearRatios: [...car.gearbox.ratios],
    lsd: false,
    tractionBars: false,
    airFlowScale: 1,
    shiftTimeScale: 1,
    cgHeightScale: 1,
    wheelInertiaScale: 1,
  };
}

/** Best upshift rpm per gear: where the next gear gives more wheel torque, else the limiter. */
export function optimalShiftRpms(car: CarSpec, tune: Tune, torqueAt: (rpm: number) => number = (r) => stockTorqueAt(car.engine, r)): number[] {
  const g = tune.gearRatios;
  const out: number[] = [];
  for (let i = 0; i < g.length - 1; i++) {
    const r = g[i + 1]! / g[i]!;
    let best = tune.revLimitRpm - 50;
    for (let rpm = 1800; rpm < tune.revLimitRpm - 50; rpm += 25) {
      if (torqueAt(rpm * r) * g[i + 1]! > torqueAt(rpm) * g[i]!) { best = rpm; break; }
    }
    out.push(best);
  }
  return out;
}
