import { PHYSICS, tireRadiusM } from './data';
import { Engine, stockTorqueAt } from './engine';
import { stepBoost } from './turbo';
import { muAtSlip, tempFactor, tireParams } from './tire';
import { optimalShiftRpms } from './tune';
import type { CarSpec, ShiftEvent, ShiftGrade, SimInput, Tune, VehicleState } from './types';

const TAU = Math.PI * 2;
const toRad = (rpm: number) => (rpm * TAU) / 60;
const toRpm = (w: number) => (w * 60) / TAU;
const D = PHYSICS.drivetrain;
const C = PHYSICS.chassis;

export const NEUTRAL_INPUT: SimInput = {
  throttle: 0, brake: 0, shiftUp: false, shiftDown: false, nitrous: false, lineLock: false, autoShift: true,
};

/**
 * One car. Fixed-step, deterministic, no rendering. The player and every rival use this class.
 * Positions are metres from the start line (front tyre at the stage beam = 0).
 */
export class Vehicle {
  readonly engine: Engine;
  readonly radius: number;
  readonly mass: number;
  readonly wheelbase: number;
  readonly optimalShift: number[];
  readonly state: VehicleState;
  private wE: number;
  private readonly drivenInertia: number;
  private readonly converterK: number;
  private readonly isAuto: boolean;
  private readonly efficiency: number;
  private readonly drivenLoad: [number, number];
  private limiterTime = 0;
  private prevShiftUp = false;
  private prevShiftDown = false;
  private locked = false;

  constructor(readonly car: CarSpec, readonly tune: Tune, wheelbaseM?: number) {
    this.engine = new Engine(car.engine, tune);
    this.radius = tireRadiusM(car.tire);
    this.mass = car.massKg + tune.massDeltaKg + 75 + tireParams(tune.tireType).massKg;
    this.wheelbase = wheelbaseM ?? C.defaultWheelbaseM;
    this.isAuto = car.gearbox.type === 'auto';
    this.efficiency = D.efficiency[car.drivetrain];
    this.drivenLoad = D.drivenLoadRear[car.drivetrain] as [number, number];
    const drivenWheels = car.drivetrain === '4x2' ? 2 : 4;
    this.drivenInertia = D.wheelInertiaEach * tune.wheelInertiaScale * drivenWheels;
    const stall = tune.converterStallRpm;
    // K-factor chosen so the converter holds the engine at the stall speed with ~75% of stock torque.
    this.converterK = stall / Math.sqrt(stockTorqueAt(car.engine, stall) * 0.75);
    this.optimalShift = optimalShiftRpms(car, tune);
    this.wE = toRad(car.engine.idleRpm);
    this.state = {
      t: 0, x: 0, v: 0, a: 0, engineRpm: car.engine.idleRpm, wheelOmega: 0, gear: 1, shiftTimer: 0, shiftPendingGear: 1,
      boostBar: 0, turboSpeed: 0, afr: 40, egtC: 200, fuelNorm: 0, engineTorqueNm: 0, load: 0, slip: 0,
      tireTempC: PHYSICS.world.ambientC, tireGrip: 1, smoke: 0, tireSmoke: 0, nitrousKgLeft: tune.nitrousBottleKg,
      nitrousActive: false, limiter: false, converterLocked: false, clutchEngage: 1, pitch: 0, pitchRate: 0,
      warnings: [], lastShift: null, shiftLog: [],
    };
  }

  get gearCount(): number { return this.tune.gearRatios.length; }

  private get shiftTime(): number {
    return (this.isAuto ? D.shiftTimeS.auto : D.shiftTimeS.manual) * this.tune.shiftTimeScale;
  }

  private ratio(gear: number): number {
    return this.tune.gearRatios[gear - 1]! * this.tune.finalDrive;
  }

  /** Autos shift on gearbox input (turbine) speed, so converter flare at launch can't trigger a shift. */
  private shiftSpeedRpm(): number {
    return this.isAuto ? toRpm(this.state.wheelOmega * this.ratio(this.state.gear)) : this.state.engineRpm;
  }

  private startShift(to: number) {
    const s = this.state;
    if (to > s.gear) {
      const opt = this.optimalShift[s.gear - 1] ?? this.tune.revLimitRpm;
      const d = s.engineRpm - opt;
      let grade: ShiftGrade = Math.abs(d) <= 150 ? 'perfect' : Math.abs(d) <= 400 ? 'good' : d < 0 ? 'early' : 'late';
      if (this.limiterTime > 0.12) grade = 'late';
      const ev: ShiftEvent = { fromGear: s.gear, rpm: Math.round(s.engineRpm), optimalRpm: opt, grade, t: s.t };
      s.lastShift = ev;
      s.shiftLog.push(ev);
    }
    s.shiftPendingGear = to;
    s.shiftTimer = this.shiftTime;
    this.locked = false;
  }

  step(input: SimInput, dt: number): void {
    const s = this.state;
    const tu = this.tune;
    const e = this.car.engine;
    s.t += dt;

    // ---- gear selection ----
    const upEdge = input.shiftUp && !this.prevShiftUp;
    const downEdge = input.shiftDown && !this.prevShiftDown;
    this.prevShiftUp = input.shiftUp;
    this.prevShiftDown = input.shiftDown;
    if (s.shiftTimer > 0) {
      const half = this.shiftTime / 2;
      const before = s.shiftTimer;
      s.shiftTimer = Math.max(0, s.shiftTimer - dt);
      if (before > half && s.shiftTimer <= half) s.gear = s.shiftPendingGear;
    } else if (s.gear < this.gearCount && (upEdge || (input.autoShift && this.shiftSpeedRpm() >= tu.autoShiftRpm && s.v > 1))) {
      this.startShift(s.gear + 1);
    } else if (downEdge && s.gear > 1) {
      const rpmAfter = toRpm(s.wheelOmega * this.ratio(s.gear - 1));
      if (rpmAfter < tu.revLimitRpm) this.startShift(s.gear - 1);
    }
    const shifting = s.shiftTimer > 0;

    // ---- engine ----
    const idleRpm = e.idleRpm;
    const rpm = toRpm(this.wE);
    const idleThrottle = Math.max(0, Math.min(0.3, (idleRpm - rpm) / 250));
    let throttle = Math.max(input.throttle, idleThrottle);
    if (shifting) throttle *= this.isAuto ? D.shiftTorqueFactor.auto : D.shiftTorqueFactor.manual;
    const wantNitrous = input.nitrous && s.nitrousKgLeft > 0 && input.throttle > 0.9 && !shifting && tu.nitrousKw > 0;
    const out = this.engine.update(rpm, throttle, s.boostBar, wantNitrous);
    if (out.limiter) this.limiterTime += dt; else this.limiterTime = Math.max(0, this.limiterTime - dt * 2);
    s.boostBar = stepBoost(s.boostBar, tu.turbo, tu.boostTargetBar, out.exhaustEnergy, throttle, dt);
    if (wantNitrous) s.nitrousKgLeft = Math.max(0, s.nitrousKgLeft - tu.nitrousKw * 0.0006 * dt);

    // ---- loads and grip ----
    const g = PHYSICS.world.gravity;
    const transfer = (this.mass * s.a * C.cgHeightM * tu.cgHeightScale) / this.wheelbase * (tu.tractionBars ? 1.08 : 1);
    const fzFront = Math.max(0, this.mass * g * C.frontStaticFraction - transfer);
    const fzRear = Math.max(0, this.mass * g * (1 - C.frontStaticFraction) + transfer);
    const diff = this.car.drivetrain === '4x2' && !tu.lsd ? 0.92 : 1;
    // Burnouts are done in rear-drive (4x4s select 2H) with the fronts held by the line-lock.
    const fz = input.lineLock ? fzRear * diff : (this.drivenLoad[0] * fzFront + this.drivenLoad[1] * fzRear) * diff;
    const tf = tempFactor(tu.tireType, s.tireTempC);
    const grip = tf * tu.tireGripScale;
    const tp = tireParams(tu.tireType);
    const r = this.radius;

    // ---- driveline ----
    const G = this.ratio(s.gear);
    const brakeHold = !input.lineLock && input.brake > 0.3 && Math.abs(s.v) < 0.4;
    let driveTorqueWheel: number; // torque delivered to the driven axle by the driveline
    let rigid = false;
    if (this.isAuto) {
      const wT = s.wheelOmega * G;
      const sr = this.wE > 1 ? wT / this.wE : 0;
      const cc = D.converter;
      // Lockup clutch applies by gear and road speed once a shift has finished (TCU logic), not only at low slip.
      const turbineRpm = toRpm(wT);
      if (s.gear >= cc.lockupFromGear && !shifting && turbineRpm > cc.lockupMinRpm && input.throttle > 0.05) this.locked = true;
      if (shifting || s.gear < cc.lockupFromGear || turbineRpm < cc.lockupMinRpm * 0.8) this.locked = false;
      if (this.locked) {
        rigid = true;
        driveTorqueWheel = 0;
      } else {
        const rpmE = toRpm(this.wE);
        let tPump: number;
        let tTurb: number;
        if (sr <= 1) {
          const cap = sr < cc.couplingSpeedRatio ? 1 : Math.max(0, (1 - sr) / (1 - cc.couplingSpeedRatio));
          tPump = (rpmE / this.converterK) ** 2 * cap;
          const tr = sr < cc.couplingSpeedRatio ? cc.stallTorqueRatio - (cc.stallTorqueRatio - 1) * (sr / cc.couplingSpeedRatio) : 1;
          tTurb = tPump * tr;
        } else {
          tPump = -((toRpm(wT) / this.converterK) ** 2) * Math.min(1, (sr - 1) / 0.1);
          tTurb = tPump;
        }
        this.wE += (dt * (out.torqueNm - tPump)) / this.engine.inertia;
        driveTorqueWheel = tTurb * G * this.efficiency;
      }
    } else {
      // Manual: the clutch slips while held for launch or during shifts, then locks.
      // A driver clutches in to stop, to shift, and slips it to light up the tyres in a burnout.
      const burnoutClutch = toRpm(this.wE) < 2200 ? 0.1 : 0.62;
      const target = (input.brake > 0.3 && s.v < 4) || shifting ? 0 : input.lineLock ? burnoutClutch : 1;
      s.clutchEngage += Math.sign(target - s.clutchEngage) * Math.min(Math.abs(target - s.clutchEngage), dt / D.clutch.engageTimeS);
      const cap = D.clutch.capacityFactor * e.torqueNm * tu.clutchCapacityScale * s.clutchEngage;
      const wT = s.wheelOmega * G;
      const dw = this.wE - wT;
      if (input.lineLock) this.locked = false;
      if (this.locked && (s.clutchEngage < 0.99 || Math.abs(out.torqueNm) > cap)) this.locked = false;
      if (!this.locked && s.clutchEngage >= 0.99 && Math.abs(dw) < 3) this.locked = true;
      if (this.locked) {
        rigid = true;
        driveTorqueWheel = 0;
      } else {
        const tc = cap * Math.max(-1, Math.min(1, dw / 2));
        this.wE += (dt * (out.torqueNm - tc)) / this.engine.inertia;
        // 2-step launch limiter while holding on the brake.
        if (brakeHold && toRpm(this.wE) > tu.launchRpm) this.wE = toRad(tu.launchRpm);
        driveTorqueWheel = tc * G * this.efficiency;
      }
    }
    s.converterLocked = this.locked;

    // ---- driven wheels (semi-implicit tyre force for stability) ----
    const wheelInertia = input.lineLock ? D.wheelInertiaEach * tu.wheelInertiaScale * 2 : this.drivenInertia;
    const inertia = rigid ? wheelInertia + (this.engine.inertia + D.transInertia) * G * G : wheelInertia + D.transInertia * G * G;
    const torqueIn = rigid ? out.torqueNm * G * this.efficiency : driveTorqueWheel;
    const brakeTorque = input.lineLock ? 0 : input.brake * this.mass * g * 0.9 * r * (this.drivenLoad[1] > 0 ? 0.5 : 0.6);
    const vden = Math.max(Math.abs(s.v), 1.5);
    const slip0 = (s.wheelOmega * r - s.v) / vden;
    const mu0 = muAtSlip(tu.tireType, slip0) * grip;
    const f0 = Math.sign(slip0) * mu0 * fz;
    const slope = Math.abs(slip0) < tp.slipPeak ? (tp.muPeak * grip * fz) / tp.slipPeak * r / vden : 0;
    let w = s.wheelOmega;
    if (brakeHold) {
      w = 0;
    } else if (input.lineLock) {
      // Body held by the front brakes; driven wheels spin freely against the road.
      w += (dt * (torqueIn - f0 * r)) / inertia / (1 + (dt * r * slope) / inertia);
    } else {
      const bt = Math.sign(w) * Math.min(Math.abs(w) * inertia / dt, brakeTorque);
      w += (dt * (torqueIn - f0 * r - bt)) / inertia / (1 + (dt * r * slope) / inertia);
    }
    w = Math.max(w, -0.5);
    s.wheelOmega = w;
    if (rigid) this.wE = w * G;
    // Keep the engine running: a real driver would clutch in / the converter slips at idle.
    if (this.wE < toRad(idleRpm * 0.75)) { this.wE = toRad(idleRpm * 0.75); this.locked = false; }

    const slip = (w * r - s.v) / vden;
    const fTire = Math.sign(slip) * muAtSlip(tu.tireType, slip) * grip * fz;

    // ---- body ----
    const aero = 0.5 * PHYSICS.world.airDensity * C.cdA * s.v * Math.abs(s.v);
    const roll = s.v > 0.05 ? C.rollingResistance * this.mass * g : 0;
    const undrivenBrake = brakeHold || input.lineLock ? 0 : input.brake * this.mass * g * 0.45 * (s.v > 0.05 ? 1 : 0);
    let a = (fTire - aero - roll - undrivenBrake) / this.mass;
    if (brakeHold || input.lineLock) { a = 0; s.v = 0; }
    s.v = Math.max(0, s.v + a * dt);
    if (s.v === 0 && a < 0) a = 0;
    s.a = a;
    s.x += s.v * dt;

    // ---- tyre temperature ----
    const slipPowerKw = Math.abs(fTire * (w * r - s.v)) / 1000;
    s.tireTempC += (slipPowerKw * PHYSICS.tires.heatPerKw - (s.tireTempC - PHYSICS.world.ambientC) * PHYSICS.tires.coolPerS) * dt;

    // ---- pitch (render reads this; physical squat from load transfer) ----
    const target = a * C.pitchGain * (tu.tractionBars ? 0.7 : 1) * tu.cgHeightScale;
    s.pitchRate += (C.pitchStiffness * (target - s.pitch) - C.pitchDamping * s.pitchRate) * dt;
    s.pitch += s.pitchRate * dt;

    // ---- outputs ----
    s.engineRpm = toRpm(this.wE);
    s.engineTorqueNm = out.torqueNm;
    s.afr = out.afr;
    s.fuelNorm = out.fuelNorm;
    s.load = throttle;
    s.egtC += (out.egtC - s.egtC) * Math.min(1, dt / 0.8);
    s.smoke = out.smoke;
    s.slip = slip;
    s.tireGrip = grip;
    s.tireSmoke = Math.max(0, Math.min(1, (Math.abs(w * r - s.v) - 1.5) / 6));
    s.turboSpeed = s.boostBar / Math.max(0.1, tu.turbo.maxBoostBar);
    s.nitrousActive = wantNitrous;
    s.limiter = out.limiter;
    const warnings: string[] = [];
    if (s.egtC > PHYSICS.egt.warnC) warnings.push('EGT HIGH');
    if (s.tireTempC > tp.tempOptC + tp.tempRangeC * 0.8) warnings.push('TIRES OVERHEATED');
    s.warnings = warnings;
  }
}
