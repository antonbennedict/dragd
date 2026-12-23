import type { RacePhase } from './race';
import type { SimInput } from './types';
import type { Vehicle } from './vehicle';

/** How a rival drives. No rubber banding: these are the only knobs, and they never change mid-race. */
export interface DriverSkill {
  reactionMeanS: number;
  reactionSdS: number;
  /** Standard deviation of upshift rpm around the optimal point. */
  shiftErrorRpm: number;
  /** Whether they hold the brake and build boost on the line. */
  brakeBoost: boolean;
  /** Burnout target as a fraction of the tyre's optimal temperature (1 = perfect). */
  burnoutQuality: number;
  /** Feathers the throttle when the tyres spin (0 = never, 1 = perfectly). */
  pedalSkill: number;
  /** Chance of leaving too early on any given run. */
  redLightChance: number;
}

/** Small seeded RNG so races are reproducible in tests. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function gauss(r: () => number) {
  const u = Math.max(1e-9, r()); const v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export class AiDriver {
  private readonly reaction: number;
  private nextShiftRpm: number;
  private shiftedGear = 0;
  private readonly r: () => number;

  constructor(readonly skill: DriverSkill, seed: number, private readonly vehicle: Vehicle) {
    this.r = rng(seed);
    // Brake release time relative to green. The car needs ~0.18 s to roll out of the beam,
    // so a driver aiming for a 0.45 s light lets go ~0.27 s after green. Early leavers anticipate too much.
    const early = this.r() < skill.redLightChance;
    this.reaction = early ? -0.25 - this.r() * 0.1 : skill.reactionMeanS - 0.18 + gauss(this.r) * skill.reactionSdS;
    this.nextShiftRpm = this.pickShiftRpm(1);
  }

  private pickShiftRpm(gear: number) {
    const opt = this.vehicle.optimalShift[gear - 1] ?? this.vehicle.tune.revLimitRpm;
    return Math.min(this.vehicle.tune.revLimitRpm - 30, opt + gauss(this.r) * this.skill.shiftErrorRpm);
  }

  /** clock = seconds since green (negative before it), null until the tree is scheduled. */
  input(phase: RacePhase, clock: number | null, treeRunning: boolean): SimInput {
    const s = this.vehicle.state;
    const base: SimInput = { throttle: 0, brake: 0, shiftUp: false, shiftDown: false, nitrous: false, lineLock: false, autoShift: false };
    switch (phase) {
      case 'burnout': {
        const target = 30 + (this.vehicle.tune.tireType === 'street' ? 15 : 40) * this.skill.burnoutQuality;
        return s.tireTempC < target ? { ...base, throttle: 0.85, lineLock: true } : { ...base, brake: 1 };
      }
      case 'staging':
        if (s.x >= -0.015) return { ...base, brake: 1 };
        return { ...base, throttle: s.v < (s.x < -0.6 ? 1.5 : 0.35) ? 0.3 : 0, brake: s.x > -0.6 && s.v > 0.5 ? 0.3 : 0 };
      case 'tree':
      case 'racing': {
        const waiting = clock === null || clock < this.reaction;
        if (waiting) return { ...base, brake: 1, throttle: this.skill.brakeBoost && treeRunning ? 1 : 0 };
        let throttle = 1;
        if (s.slip > 0.35) throttle = 1 - 0.45 * this.skill.pedalSkill;
        const input: SimInput = { ...base, throttle, nitrous: s.gear >= 2 };
        if (s.gear !== this.shiftedGear && s.engineRpm >= this.nextShiftRpm && s.shiftTimer === 0) {
          input.shiftUp = true;
          this.shiftedGear = s.gear;
          this.nextShiftRpm = this.pickShiftRpm(s.gear + 1);
        }
        return input;
      }
      default:
        return { ...base, brake: 0.4 };
    }
  }
}
