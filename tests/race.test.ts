import { describe, expect, it } from 'vitest';
import { getCar } from '../src/sim/data';
import { Race, type LaneSetup } from '../src/sim/race';
import { runPass, tick, DT } from '../src/sim/runner';
import { stockTune } from '../src/sim/tune';
import type { SimInput } from '../src/sim/types';
import { Vehicle } from '../src/sim/vehicle';
import type { DriverSkill } from '../src/sim/driver';

const IDLE: SimInput = { throttle: 0, brake: 0, shiftUp: false, shiftDown: false, nitrous: false, lineLock: false, autoShift: true };
const PRO: DriverSkill = { reactionMeanS: 0.42, reactionSdS: 0.03, shiftErrorRpm: 60, brakeBoost: true, burnoutQuality: 1, pedalSkill: 1, redLightChance: 0 };

function lanes(): LaneSetup[] {
  const a = getCar('fortuner_1kd');
  const b = getCar('montero_4n15');
  return [{ car: a, tune: stockTune(a), name: 'You' }, { car: b, tune: stockTune(b), ai: PRO, name: 'Rival' }];
}

/** Scripted player: short burnout, creep, brake-boost, leave on green. */
function playScripted(race: Race, opts: { leaveEarly?: boolean } = {}) {
  let n = 0;
  while (race.phase !== 'done' && n++ < 120 * 90) {
    let input: SimInput = { ...IDLE };
    if (race.phase === 'burnout') {
      if (race.t < 2) input = { ...IDLE, throttle: 0.8, brake: 1 };
      else race.endBurnout();
    } else if (race.phase === 'staging') {
      const x = race.player.vehicle.state.x;
      input = x >= -0.015 ? { ...IDLE, brake: 1 } : { ...IDLE, throttle: 1, brake: x > -0.5 && race.player.vehicle.state.v > 0.4 ? 0.4 : 0 };
    } else if (race.phase === 'tree') {
      input = opts.leaveEarly && race.ambersShown >= 2 ? { ...IDLE, throttle: 1 } : { ...IDLE, brake: 1, throttle: 1 };
    } else {
      input = { ...IDLE, throttle: 1 };
    }
    race.update(input);
  }
}

describe('race flow', () => {
  it('runs burnout → stage → tree → race → done and produces two timeslips', () => {
    const race = new Race(lanes(), 7);
    playScripted(race);
    expect(race.phase).toBe('done');
    const types = race.events.map((e) => e.type);
    expect(types).toContain('green');
    expect(types.filter((t) => t === 'amber')).toHaveLength(3);
    for (const l of race.lanes) {
      expect(l.timer.slip.redLight, l.setup.name).toBe(false);
      expect(l.timer.slip.quarterS, l.setup.name).not.toBeNull();
      expect(l.timer.slip.reactionS!).toBeGreaterThan(0);
    }
    expect(race.result().winner).not.toBeNull();
  });

  it('leaving before green is a red light and a loss', () => {
    const race = new Race(lanes(), 3);
    playScripted(race, { leaveEarly: true });
    expect(race.player.timer.slip.redLight).toBe(true);
    expect(race.result().winner).toBe(1);
  });

  it('is deterministic for the same seed and inputs', () => {
    const a = new Race(lanes(), 11);
    playScripted(a);
    const b = new Race(lanes(), 11);
    playScripted(b);
    expect(a.lanes[1]!.timer.slip).toEqual(b.lanes[1]!.timer.slip);
    expect(a.player.timer.slip).toEqual(b.player.timer.slip);
  });
});

describe('physics character', () => {
  it('turbo lag: boost at launch is well below boost three seconds later', () => {
    const car = getCar('fortuner_1gd');
    const v = new Vehicle(car, stockTune(car));
    tick(v, { ...IDLE, throttle: 1 });
    const early = v.state.boostBar;
    for (let t = 0; t < 3; t += DT) tick(v, { ...IDLE, throttle: 1 });
    expect(early).toBeLessThan(0.4);
    expect(v.state.boostBar).toBeGreaterThan(1.0);
  });

  it('smoke is thickest before the turbo spools and thins with boost', () => {
    const car = getCar('fortuner_1kd');
    const v = new Vehicle(car, { ...stockTune(car), smokeLimiterAfr: 14 });
    let maxEarly = 0;
    for (let t = 0; t < 0.4; t += DT) {
      tick(v, { ...IDLE, throttle: 1 });
      maxEarly = Math.max(maxEarly, v.state.smoke);
    }
    for (let t = 0; t < 4; t += DT) tick(v, { ...IDLE, throttle: 1 });
    expect(maxEarly).toBeGreaterThan(v.state.smoke + 0.2);
  });

  it('a smoky tune runs hotter and is not faster than a clean one', () => {
    const car = getCar('fortuner_1kd');
    const clean = { ...stockTune(car), fuelScale: 1.25, boostTargetBar: 1.6 };
    const smoky = { ...clean, fuelScale: 1.6, smokeLimiterAfr: 13 };
    const a = runPass(car, clean);
    const b = runPass(car, smoky);
    expect(b.vehicle.state.egtC).toBeGreaterThan(a.vehicle.state.egtC);
    expect(a.slip.quarterS!).toBeLessThan(b.slip.quarterS! + 0.15);
  });

  it('burnout heats the tyres; too long overheats them', () => {
    const car = getCar('fortuner_1kd');
    const v = new Vehicle(car, { ...stockTune(car), tireType: 'drag_radial' });
    const t0 = v.state.tireTempC;
    for (let t = 0; t < 2; t += DT) tick(v, { ...IDLE, throttle: 0.8, lineLock: true });
    expect(v.state.tireTempC).toBeGreaterThan(t0 + 15);
    for (let t = 0; t < 20; t += DT) tick(v, { ...IDLE, throttle: 0.8, lineLock: true });
    expect(v.state.warnings).toContain('TIRES OVERHEATED');
  });

  it('shifts are graded against the optimal rpm', () => {
    const car = getCar('fortuner_1gd');
    const v = new Vehicle(car, stockTune(car));
    for (let t = 0; t < 10 && v.state.shiftLog.length === 0; t += DT) {
      const up = v.state.engineRpm > v.optimalShift[0]! - 50;
      tick(v, { ...IDLE, throttle: 1, autoShift: false, shiftUp: up });
    }
    expect(['perfect', 'good']).toContain(v.state.shiftLog[0]!.grade);
  });
});
