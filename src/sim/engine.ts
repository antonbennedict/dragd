import { PHYSICS } from './data';
import type { EngineSpec, Tune } from './types';

const P = PHYSICS.engine;
const STOICH = 14.5;

/** Published full-load torque curve (boost fully built), from the spec sheet numbers. */
export function stockTorqueAt(e: EngineSpec, rpm: number): number {
  const [t0, t1] = e.torqueRpm;
  const tPower = (e.powerKw * 60000) / (2 * Math.PI * e.powerRpm);
  if (rpm <= t0) return e.torqueNm;
  if (rpm <= t1) return e.torqueNm;
  if (rpm <= e.powerRpm) {
    const k = (rpm - t1) / Math.max(1, e.powerRpm - t1);
    return e.torqueNm + (Math.min(tPower, e.torqueNm) - e.torqueNm) * k;
  }
  const k = Math.min(1, (rpm - e.powerRpm) / Math.max(1, e.redlineRpm - e.powerRpm));
  return Math.min(tPower, e.torqueNm) * (1 - 0.3 * k);
}

/** Volumetric efficiency shape: flat mid-range, falls off at high rpm. Cams push the fall-off higher. */
function ve(rpm: number, e: EngineSpec, camHighRpm: number): number {
  const centre = 0.55 * e.redlineRpm + camHighRpm * 0.5;
  const d = (rpm - centre) / (0.75 * e.redlineRpm + camHighRpm);
  return Math.max(0.55, 0.9 - 0.45 * d * d);
}

/**
 * Wet nitrous adds a fixed charge of N2O and fuel per cycle, so it adds roughly constant torque.
 * The kit's kW rating is what it adds at the engine's peak-power rpm.
 */
export function nitrousTorqueNm(e: EngineSpec, tune: Tune): number {
  return (tune.nitrousKw * 1000) / ((e.powerRpm * 2 * Math.PI) / 60);
}

function combustion(afr: number): number {
  // Diesel burns lean happily. Past the smoke point (~AFR 17) extra fuel mostly turns into soot and heat,
  // so torque peaks there: a smoky tune looks wild but is not faster.
  if (afr >= 22) return 1;
  if (afr >= 17) return 0.93 + (afr - 17) * 0.014;
  if (afr >= 14) return 0.72 + (afr - 14) * 0.07;
  return Math.max(0.3, 0.72 - (14 - afr) * 0.12);
}

export interface EngineOutput {
  torqueNm: number;
  fuel: number;
  fuelNorm: number;
  afr: number;
  egtC: number;
  smoke: number;
  exhaustEnergy: number;
  limiter: boolean;
}

/**
 * Air- and fuel-limited diesel. Units: fuel and air are in "Nm of indicated torque" so the
 * stock calibration can be derived straight from the published torque curve.
 */
export class Engine {
  readonly litres: number;
  readonly inertia: number;
  private readonly airScale: number;
  private readonly stockFuelPeak: number;
  private readonly stockSteadyBoost: number;

  constructor(readonly spec: EngineSpec, readonly tune: Tune) {
    this.litres = spec.displacementCc / 1000;
    this.inertia = P.inertiaPerLitre * this.litres + 0.06;
    const pk = (spec.torqueRpm[0] + spec.torqueRpm[1]) / 2;
    this.stockSteadyBoost = P.stockBoostBar;
    this.stockFuelPeak = this.stockFuelAt(pk) ;
    // Air scale so stock full load at the torque peak runs stockAfrAtPeak with stock intercooler.
    const airAtPeak = ve(pk, spec, 0) * (1 + this.stockSteadyBoost * this.icFactor(P.stockIntercoolerEff));
    this.airScale = (P.stockAfrAtPeak / STOICH) * this.stockFuelPeak / airAtPeak;
  }

  friction(rpm: number): number {
    return P.frictionNmPerLitre * this.litres + (P.frictionNmPerLitrePer1000Rpm * this.litres * rpm) / 1000;
  }

  private icFactor(eff: number): number {
    // Hotter charge is less dense. Stock ~0.6 effectiveness.
    return 0.7 + 0.3 * eff;
  }

  /** Stock full-load fuel needed to make the published torque at the stock AFR. */
  private stockFuelAt(rpm: number): number {
    const t = stockTorqueAt(this.spec, Math.max(rpm, this.spec.torqueRpm[0]));
    return (t + this.friction(rpm)) / combustion(P.stockAfrAtPeak);
  }

  update(rpm: number, throttle: number, boostBar: number, nitrous: boolean): EngineOutput {
    const e = this.spec;
    const tu = this.tune;
    const limiter = rpm >= tu.revLimitRpm;
    const air = this.airScale * ve(rpm, e, tu.camHighRpm) * (1 + Math.max(0, boostBar) * this.icFactor(tu.intercoolerEff))
      * (nitrous ? 1.18 : 1) * (tu.waterMeth ? 1.04 : 1) * tu.airFlowScale;
    let fuel = throttle * this.stockFuelAt(rpm) * tu.fuelScale;
    // Hardware limits: injectors (with rail pressure) and pump.
    const injCap = this.stockFuelPeak * P.stockInjectorHeadroom * tu.injectorScale * Math.sqrt(tu.railPressureScale);
    const pumpCap = this.stockFuelPeak * P.stockPumpHeadroom * tu.pumpScale;
    fuel = Math.min(fuel, injCap, pumpCap);
    // Smoke limiter: the ECU caps fuel to the air available. This is where turbo lag bites.
    fuel = Math.min(fuel, (STOICH * air) / tu.smokeLimiterAfr);
    if (limiter) fuel = 0;
    const afr = fuel > 1e-6 ? (STOICH * air) / fuel : 99;
    const timing = 1 + 0.012 * Math.min(tu.timingDeg, 8) - 0.01 * Math.max(0, tu.timingDeg - 8);
    let torque = fuel * combustion(afr) * timing - this.friction(rpm);
    torque = Math.min(torque, tu.torqueLimiterNm);
    if (nitrous && rpm > 1500 && !limiter) torque += nitrousTorqueNm(e, tu);
    const fuelNorm = fuel / this.stockFuelPeak;
    const g = PHYSICS.egt;
    // EGT follows how rich the burn is (fuel per unit air) and how hard the engine is working.
    const loadShare = Math.min(1, fuelNorm) * (0.6 + 0.4 * rpm / e.redlineRpm);
    const egtC = g.baseC + (g.richnessC / Math.max(afr, 8)) * loadShare
      + g.timingPerDegC * tu.timingDeg - (tu.waterMeth ? g.waterMethC : 0) - (nitrous ? g.nitrousC : 0);
    // Light haze with enough air (AFR > ~21), thick black when fuel gets ahead of boost.
    const smoke = Math.max(0, Math.min(1, (21.5 - afr) / 6)) * Math.min(1, fuelNorm * 1.2);
    const exhaustEnergy = fuelNorm * (rpm / e.powerRpm) * tu.exhaustFlow * (nitrous ? 1.25 : 1);
    return { torqueNm: torque, fuel, fuelNorm, afr, egtC, smoke, exhaustEnergy, limiter };
  }
}
