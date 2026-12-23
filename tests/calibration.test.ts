import { describe, expect, it } from 'vitest';
import { getCar, loadCars, PHYSICS } from '../src/sim/data';
import { runPass } from '../src/sim/runner';
import { stockTune } from '../src/sim/tune';
import type { Tune } from '../src/sim/types';
import ref from '../data/builds/reference_1kd.json';
import { compileBuild, type CarBuild } from '../src/sim/build';
import { kwToHp, runDyno } from '../src/sim/dyno';
import { evaluateStress } from '../src/sim/stress';
import remap from '../data/builds/remap_only.json';

describe('stock quarter mile within 4% of real-world times', () => {
  for (const car of loadCars().filter((c) => c.calibrationQuarterMileS)) {
    it(`${car.name}: ${car.calibrationQuarterMileS} s`, () => {
      const { slip } = runPass(car, stockTune(car));
      const target = car.calibrationQuarterMileS!;
      expect(slip.redLight).toBe(false);
      expect(slip.quarterS).not.toBeNull();
      const err = Math.abs(slip.quarterS! - target) / target;
      expect(err, `ET ${slip.quarterS!.toFixed(2)} vs ${target}`).toBeLessThan(0.04);
    });
  }
});

describe('tuned reference: real 1KD build ran 12.9 s', () => {
  const car = getCar(ref.car);
  const build = ref.build as unknown as CarBuild;
  const c = compileBuild(car, build);
  it('lands between 12.6 and 13.2 s with a sane EGT', () => {
    const { slip, vehicle } = runPass(car, c.tune, ref.pass);
    expect(slip.quarterS!).toBeGreaterThan(12.6);
    expect(slip.quarterS!).toBeLessThan(13.2);
    expect(vehicle.state.egtC).toBeLessThan(PHYSICS.egt.damageC);
  });
  it('makes close to the real 373 whp and nothing is past its limit', () => {
    const d = runDyno(car, c.tune, true);
    expect(kwToHp(d.peakWheelKw)).toBeGreaterThan(340);
    expect(kwToHp(d.peakWheelKw)).toBeLessThan(410);
    for (const s of evaluateStress(car, c.tune, c.ratings, d)) expect(s.ratio, `${s.id}: ${s.reason}`).toBeLessThanOrEqual(1);
  });
});

describe('a remap alone is never a 10-second car', () => {
  for (const car of loadCars()) {
    it(car.name, () => {
      const stock = runPass(car, stockTune(car)).slip.quarterS!;
      const tune: Tune = { ...stockTune(car), ...(remap.tune as Partial<Tune>), torqueLimiterNm: 9999 };
      const tuned = runPass(car, tune, { warmTires: true }).slip.quarterS!;
      expect(tuned).toBeLessThan(stock);
      expect(tuned, `remap ET ${tuned.toFixed(2)}`).toBeGreaterThan(13.5);
      expect(stock - tuned, `gain ${(stock - tuned).toFixed(2)} s`).toBeLessThan(2.2);
    });
  }
});
