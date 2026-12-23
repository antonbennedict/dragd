import { describe, expect, it } from 'vitest';
import { applyWear, categoriesFor, compileBuild, PARTS, stockBuild, type CarBuild } from '../src/sim/build';
import { getCar, loadCars } from '../src/sim/data';
import { runDyno } from '../src/sim/dyno';
import { runPass } from '../src/sim/runner';
import { evaluateStress } from '../src/sim/stress';
import { stockTune } from '../src/sim/tune';

const WARN = PARTS.damage.warnAt;

/** Every part at its top level (where it applies). */
function maxBuild(carId: string, stage = 3): CarBuild {
  const b = stockBuild();
  for (const c of categoriesFor(getCar(carId))) b.parts[c.id] = c.levels.length - 1;
  b.maps[0]!.stage = stage;
  return b;
}

const et = (carId: string, b: CarBuild) => {
  const car = getCar(carId);
  const t = compileBuild(car, b).tune;
  return runPass(car, t, { warmTires: true, brakeBoostS: 1.5, nitrous: t.nitrousKw > 0 }).slip.quarterS!;
};

describe('parts compile into the simulation', () => {
  it('a stock build compiles to exactly the stock tune', () => {
    for (const car of loadCars()) expect(compileBuild(car, stockBuild()).tune).toEqual(stockTune(car));
  });

  it('every category level has a name and a price, and level 0 is free', () => {
    for (const c of PARTS.categories) {
      expect(c.levels[0]!.price).toBe(0);
      for (const l of c.levels) expect(l.name.length).toBeGreaterThan(2);
    }
  });

  it('each ECU stage is quicker than the one before (with its required parts)', () => {
    const car = 'fortuner_1kd';
    let prev = et(car, stockBuild());
    for (const stage of [1, 2, 3]) {
      const b = stockBuild();
      b.maps[0]!.stage = stage;
      b.parts = { intercooler: 1, downpipe: 1, turbo: 1, injectors: 1, pump: 1 };
      const t = et(car, b);
      expect(t, `stage ${stage}`).toBeLessThan(prev);
      prev = t;
    }
  });

  it('a car with no DPF has no DPF delete; manuals get a clutch, autos a converter', () => {
    const ids = (id: string) => categoriesFor(getCar(id)).map((c) => c.id);
    expect(ids('fortuner_1kd')).not.toContain('dpfDelete');
    expect(ids('fortuner_1gd')).toContain('dpfDelete');
    expect(ids('patrol_y61_zd30')).toContain('clutch');
    expect(ids('patrol_y61_zd30')).not.toContain('converter');
    expect(ids('fortuner_1kd')).toContain('converter');
  });
});

describe('easy-mode maps stay inside the hardware limits', () => {
  for (const car of loadCars()) {
    it(car.name, () => {
      for (const b of [maxBuild(car.id, 3), maxBuild(car.id, 2), maxBuild(car.id, 1)]) {
        const c = compileBuild(car, b);
        const stress = evaluateStress(car, c.tune, c.ratings, runDyno(car, c.tune, c.tune.nitrousKw > 0));
        for (const s of stress) expect(s.ratio, `${s.id}: ${s.reason}`).toBeLessThanOrEqual(WARN + 0.01);
      }
    });
  }
});

describe('late game', () => {
  it('a maxed easy-mode build is quick but not a 9-second car', () => {
    const times = loadCars().map((c) => ({ id: c.id, t: et(c.id, maxBuild(c.id)) }));
    const best = Math.min(...times.map((x) => x.t));
    expect(best, JSON.stringify(times)).toBeGreaterThan(9.8);
    expect(best, JSON.stringify(times)).toBeLessThan(11);
  });
});

describe('damage', () => {
  it('a pro map past the limits warns first, then wears the part, then it breaks and the car is slower', () => {
    const car = getCar('fortuner_1kd');
    const b = stockBuild();
    b.maps[0] = { name: 'Hot', mode: 'pro', stage: 0, pro: { boostTargetBar: 2.2, fuelScale: 1.6, timingDeg: 8, torqueLimiterNm: 2000 } };
    const c = compileBuild(car, b);
    const stress = evaluateStress(car, c.tune, c.ratings, runDyno(car, c.tune));
    const over = stress.filter((s) => s.level === 'danger');
    expect(over.length).toBeGreaterThan(0);
    const before = et('fortuner_1kd', b);
    let runs = 0;
    while (!over.some((s) => (b.health[s.id] ?? 1) <= 0) && runs < 20) {
      applyWear(b, stress);
      runs++;
    }
    expect(runs).toBeGreaterThan(1);
    const broken = compileBuild(car, b);
    expect(broken.broken.length).toBeGreaterThan(0);
    expect(et('fortuner_1kd', b)).toBeGreaterThan(before + 0.3);
  });

  it('nothing wears while every part is under its rating', () => {
    const car = getCar('fortuner_1kd');
    const b = maxBuild('fortuner_1kd');
    const c = compileBuild(car, b);
    expect(applyWear(b, evaluateStress(car, c.tune, c.ratings, runDyno(car, c.tune, true)))).toEqual([]);
  });
});
