// Ad-hoc report: npx vitest run tools/dev/build-report.test.ts
import { it } from 'vitest';
import { getCar } from '../../src/sim/data';
import { compileBuild, stockBuild, type CarBuild } from '../../src/sim/build';
import { runDyno, kwToHp } from '../../src/sim/dyno';
import { evaluateStress } from '../../src/sim/stress';
import { runPass } from '../../src/sim/runner';
import ref from '../../data/builds/reference_1kd.json';

function report(label: string, carId: string, b: CarBuild, pass = { warmTires: true, brakeBoostS: 1.5, nitrous: true }) {
  const car = getCar(carId);
  const c = compileBuild(car, b);
  const d = runDyno(car, c.tune, c.tune.nitrousKw > 0);
  const d0 = runDyno(car, c.tune, false);
  const st = evaluateStress(car, c.tune, c.ratings, d);
  const et = runPass(car, c.tune, { ...pass, nitrous: pass.nitrous && c.tune.nitrousKw > 0 }).slip;
  console.log(`${label.padEnd(18)} ${kwToHp(d0.peakWheelKw).toFixed(0)} whp ${d0.peakWheelNm.toFixed(0)} wNm | n2o ${kwToHp(d.peakWheelKw).toFixed(0)} whp ${d.peakWheelNm.toFixed(0)} wNm | boost ${d0.peakBoostBar.toFixed(2)} egt ${d0.peakEgtC.toFixed(0)} afr ${d0.minAfr.toFixed(1)} | ET ${et.quarterS?.toFixed(2)} @ ${et.quarterKmh?.toFixed(0)} | ${st.map((s) => s.id + ':' + s.ratio.toFixed(2)).join(' ')} | b${c.tune.boostTargetBar.toFixed(2)} f${c.tune.fuelScale.toFixed(2)} lim${c.tune.torqueLimiterNm.toFixed(0)} ${c.notes.join(' ')}`);
}

it('report', () => {
  const car = process.env.CAR ?? 'fortuner_1kd';
  const s = stockBuild();
  report('stock', car, s);
  for (const st of [1, 2, 3]) {
    const b = stockBuild();
    b.maps[0]!.stage = st;
    if (st >= 2) b.parts = { intercooler: 1, downpipe: 1 };
    if (st >= 3) b.parts = { ...b.parts, turbo: 1, injectors: 1, pump: 1 };
    report(`stage ${st}`, car, b);
  }
  report('reference', 'fortuner_1kd', ref.build as unknown as CarBuild, ref.pass);
  const max = stockBuild();
  max.parts = { intake: 3, turbo: 4, intercooler: 3, chargePipes: 2, manifold: 2, injectors: 4, pump: 4, liftPump: 2, downpipe: 1, exhaust: 2, egrDelete: 1, dpfDelete: 1, headStuds: 2, pistons: 2, rods: 2, camshaft: 2, valveSprings: 2, waterMeth: 1, nitrous: 4, converter: 3, clutch: 3, gearbox: 3, gearRatios: 1, finalDrive: 1, lsd: 1, suspension: 2, tractionBars: 1, tires: 2, brakes: 1, cage: 1, seats: 3, hood: 1, wheels: 1, battery: 1 };
  max.maps[0]!.stage = 3; max.parts.headStuds = 3;
  report('max stage3', car, max);
});
