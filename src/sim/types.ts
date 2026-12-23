// Pure data types shared by the simulation. No rendering, audio or DOM imports allowed in src/sim.

export type Drivetrain = '4x2' | '4x4' | '4x4_fulltime' | 'awd_front_biased';

export interface EngineSpec {
  code: string;
  layout: string;
  displacementCc: number;
  cylinders: number;
  aspiration: string;
  powerKw: number;
  powerRpm: number;
  torqueNm: number;
  torqueRpm: [number, number];
  idleRpm: number;
  redlineRpm: number;
}

export interface GearboxSpec {
  type: 'auto' | 'manual';
  ratios: number[];
  reverse: number;
  finalDrive: number;
  /** Torque converter stall speed (autos). Estimate. */
  stallRpm?: number;
  /** Where the factory gearbox upshifts at full throttle. Estimate. */
  stockShiftRpm?: number;
}

export interface CarSpec {
  id: string;
  name: string;
  years: string;
  role: string;
  engine: EngineSpec;
  gearbox: GearboxSpec;
  massKg: number;
  drivetrain: Drivetrain;
  /** Diesel particulate filter fitted at the factory (market-dependent, estimate). */
  hasDpf?: boolean;
  tire: string;
  estimates: string[];
  notes: string;
  sources: string[];
  calibrationQuarterMileS?: number;
}

export type TireType = 'street' | 'drag_radial' | 'slick';

export interface TurboSpec {
  maxBoostBar: number;
  /** Exhaust energy (0..~1.3, stock full load near peak power ≈ 1) needed for full boost. Bigger turbo = higher. */
  flowForFull: number;
  /** Rising time constant at full exhaust energy. Bigger turbo = slower. */
  spoolTimeS: number;
}

/** Everything the parts and ECU compile into. The sim only ever reads a Tune, never a parts list. */
export interface Tune {
  boostTargetBar: number;
  fuelScale: number;
  smokeLimiterAfr: number;
  torqueLimiterNm: number;
  timingDeg: number;
  railPressureScale: number;
  revLimitRpm: number;
  launchRpm: number;
  autoShiftRpm: number;
  turbo: TurboSpec;
  intercoolerEff: number;
  injectorScale: number;
  pumpScale: number;
  exhaustFlow: number;
  camHighRpm: number;
  nitrousKw: number;
  nitrousBottleKg: number;
  waterMeth: boolean;
  massDeltaKg: number;
  tireType: TireType;
  tireGripScale: number;
  converterStallRpm: number;
  clutchCapacityScale: number;
  finalDrive: number;
  gearRatios: number[];
  lsd: boolean;
  tractionBars: boolean;
  /** Intake, charge pipes, manifold: multiplies the air the engine breathes. */
  airFlowScale: number;
  /** Valve body / shift kit: multiplies shift time. */
  shiftTimeScale: number;
  /** Lowering: multiplies the centre-of-gravity height (less weight transfer, less squat). */
  cgHeightScale: number;
  /** Light wheels: multiplies wheel inertia. */
  wheelInertiaScale: number;
}

/** Driver controls for one tick. Same shape for the player and the AI. */
export interface SimInput {
  throttle: number;
  brake: number;
  shiftUp: boolean;
  shiftDown: boolean;
  nitrous: boolean;
  /** Burnout line-lock: front brakes held, driven wheels free. */
  lineLock: boolean;
  /** When true the gearbox shifts itself at tune.autoShiftRpm. */
  autoShift: boolean;
}

export type ShiftGrade = 'perfect' | 'good' | 'early' | 'late';

export interface ShiftEvent {
  fromGear: number;
  rpm: number;
  optimalRpm: number;
  grade: ShiftGrade;
  t: number;
}

export interface VehicleState {
  t: number;
  x: number;
  v: number;
  a: number;
  engineRpm: number;
  wheelOmega: number;
  gear: number;
  shiftTimer: number;
  shiftPendingGear: number;
  boostBar: number;
  turboSpeed: number;
  afr: number;
  egtC: number;
  fuelNorm: number;
  engineTorqueNm: number;
  load: number;
  slip: number;
  tireTempC: number;
  tireGrip: number;
  smoke: number;
  tireSmoke: number;
  nitrousKgLeft: number;
  nitrousActive: boolean;
  limiter: boolean;
  converterLocked: boolean;
  clutchEngage: number;
  pitch: number;
  pitchRate: number;
  warnings: string[];
  lastShift: ShiftEvent | null;
  shiftLog: ShiftEvent[];
}
