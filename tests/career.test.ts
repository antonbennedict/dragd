import { describe, expect, it } from 'vitest';
import economy from '../data/economy.json';
import { categoriesFor, compileBuild, PARTS, stockBuild, type CarBuild } from '../src/sim/build';
import { CAREER, dailyChallenge, dailyMet, racePrize, racerBuild, tier, type RacerDef } from '../src/sim/career';
import { getCar, loadCars } from '../src/sim/data';
import { runPass } from '../src/sim/runner';

const et = (carId: string, b: CarBuild) => {
  const car = getCar(carId);
  const t = compileBuild(car, b).tune;
  return runPass(car, t, { warmTires: true, brakeBoostS: 1.5, nitrous: t.nitrousKw > 0 }).slip.quarterS!;
};
const dial = (r: RacerDef) => et(r.car, racerBuild(r));

/** Best the player can field once `bossesBeaten` bosses are down: every part at the tier cap, top easy stage. */
function bestPlayer(bossesBeaten: number): number {
  const t = tier({ wins: {}, bosses: CAREER.crews.slice(0, bossesBeaten).map((c) => c.id) });
  let best = 99;
  for (const [id, c] of Object.entries(CAREER.cars)) {
    if (c.unlockedBy && !CAREER.crews.slice(0, bossesBeaten).some((x) => x.id === c.unlockedBy)) continue;
    const b = stockBuild();
    for (const cat of categoriesFor(getCar(id))) b.parts[cat.id] = Math.min(cat.levels.length - 1, t.maxPartLevel);
    b.maps[0]!.stage = t.maxStage;
    best = Math.min(best, et(id, b));
  }
  return best;
}

describe('career data', () => {
  it('5 crews of 4 racers and a boss, unique ids, real cars and parts', () => {
    expect(CAREER.crews).toHaveLength(5);
    const ids = new Set<string>();
    const cars = new Set(loadCars().map((c) => c.id));
    const cats = new Set(PARTS.categories.map((c) => c.id));
    for (const crew of CAREER.crews) {
      expect(crew.racers).toHaveLength(4);
      for (const r of [...crew.racers, crew.boss]) {
        expect(ids.has(r.id), r.id).toBe(false);
        ids.add(r.id);
        expect(cars.has(r.car), r.car).toBe(true);
        for (const p of Object.keys(r.build.parts)) expect(cats.has(p), `${r.id}: ${p}`).toBe(true);
        expect(r.lines.before && r.lines.win && r.lines.lose).toBeTruthy();
      }
    }
    for (const id of Object.keys(CAREER.cars)) expect(cars.has(id), id).toBe(true);
  });
});

describe('career difficulty', () => {
  const dials = CAREER.crews.map((c) => ({ crew: c.id, racers: c.racers.map(dial), boss: dial(c.boss) }));

  it('within each crew the racers get quicker and the boss is quickest', () => {
    for (const d of dials) {
      for (let i = 1; i < d.racers.length; i++) expect(d.racers[i]!, `${d.crew} #${i}`).toBeLessThan(d.racers[i - 1]! + 0.05);
      expect(d.boss, d.crew).toBeLessThan(Math.min(...d.racers));
    }
  });

  it('each boss before the last can be beaten with the parts unlocked by then (easy maps, clean run)', () => {
    for (let i = 0; i < 4; i++) expect(bestPlayer(i), CAREER.crews[i]!.id).toBeLessThan(dials[i]!.boss);
  });

  it('the King of Diesel boss runs in the 9s; nothing on easy maps does', () => {
    expect(dials[4]!.boss).toBeLessThan(10);
    expect(bestPlayer(4)).toBeGreaterThan(9.95);
  });
});

describe('economy', () => {
  it('first meaningful upgrade within 3 races: Stage 1 is affordable and worth half a second', () => {
    const street = CAREER.crews[0]!;
    // Worst case of three races: one win, two losses.
    const cash = economy.startCash + racePrize(economy, street, false, true, 0) + 2 * racePrize(economy, street, false, false, 0);
    expect(cash).toBeGreaterThanOrEqual(PARTS.ecu.stages[1]!.price);
    const b = stockBuild();
    b.maps[0]!.stage = 1;
    expect(et(CAREER.starterCar, stockBuild()) - et(CAREER.starterCar, b)).toBeGreaterThan(0.5);
  });

  it('rematches pay less than the first win, bosses pay double', () => {
    const c = CAREER.crews[1]!;
    expect(racePrize(economy, c, false, true, 1)).toBeLessThan(racePrize(economy, c, false, true, 0));
    expect(racePrize(economy, c, true, true, 0)).toBe(c.win * 2);
    expect(racePrize(economy, c, false, false, 0)).toBeGreaterThan(0);
  });
});

describe('daily challenge', () => {
  const est = { sixtyS: 2.2, quarterS: 17, trapKmh: 128, gears: 4 };
  it('is the same all day and changes between days', () => {
    expect(dailyChallenge('2026-12-24', est)).toEqual(dailyChallenge('2026-12-24', est));
    const kinds = new Set(Array.from({ length: 20 }, (_, i) => dailyChallenge(`2026-12-${String(i + 1).padStart(2, '0')}`, est).kind));
    expect(kinds.size).toBeGreaterThan(2);
  });
  it('a red light never counts', () => {
    const c = dailyChallenge('2026-12-24', est);
    expect(dailyMet(c, { redLight: true, reactionS: 0.01, sixtyS: 1, quarterS: 10, trapKmh: 300, perfect: 3, shifts: 3 })).toBe(false);
    expect(dailyMet(c, { redLight: false, reactionS: 0.01, sixtyS: 1, quarterS: 10, trapKmh: 300, perfect: 3, shifts: 3 })).toBe(true);
  });
});
