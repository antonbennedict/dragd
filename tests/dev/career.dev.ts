// Rival dial-ins: npm run report  (perfect-driver ET of every career racer, in order)
import { it } from 'vitest';
import { getCar } from '../../src/sim/data';
import { compileBuild } from '../../src/sim/build';
import { CAREER, racerBuild } from '../../src/sim/career';
import { runPass } from '../../src/sim/runner';
import { runDyno, kwToHp } from '../../src/sim/dyno';

it('career dial-ins', () => {
  for (const crew of CAREER.crews) {
    for (const r of [...crew.racers, crew.boss]) {
      const car = getCar(r.car);
      const t = compileBuild(car, racerBuild(r)).tune;
      const slip = runPass(car, t, { warmTires: true, brakeBoostS: 1.5, nitrous: t.nitrousKw > 0 }).slip;
      const d = runDyno(car, t, t.nitrousKw > 0);
      console.log(`${crew.id.padEnd(10)} ${r.id.padEnd(20)} ${r.car.padEnd(16)} ${slip.quarterS?.toFixed(2)} s  ${kwToHp(d.peakWheelKw).toFixed(0)} whp 60ft ${slip.sixtyFtS?.toFixed(2)} 1/8 ${slip.eighthS?.toFixed(2)} trap ${slip.quarterKmh?.toFixed(0)} kg ${(car.massKg + t.massDeltaKg).toFixed(0)}`);
    }
  }
});
