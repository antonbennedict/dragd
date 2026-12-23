import { PHYSICS } from './data';
import { AiDriver, rng, type DriverSkill } from './driver';
import { DT, tick } from './runner';
import { Timer, type Timeslip } from './timing';
import type { CarSpec, ShiftEvent, SimInput, Tune } from './types';
import { Vehicle } from './vehicle';

export type RacePhase = 'burnout' | 'staging' | 'tree' | 'racing' | 'done';

export type RaceEvent =
  | { type: 'phase'; phase: RacePhase }
  | { type: 'prestage'; lane: number }
  | { type: 'stage'; lane: number }
  | { type: 'amber'; index: number }
  | { type: 'green' }
  | { type: 'redlight'; lane: number }
  | { type: 'shift'; lane: number; shift: ShiftEvent }
  | { type: 'finish'; lane: number; slip: Timeslip };

export interface LaneSetup {
  car: CarSpec;
  tune: Tune;
  /** Omit for the player. */
  ai?: DriverSkill;
  name: string;
}

export interface Lane {
  setup: LaneSetup;
  vehicle: Vehicle;
  timer: Timer;
  ai: AiDriver | null;
  prestaged: boolean;
  staged: boolean;
  finished: boolean;
  lastShiftSeen: ShiftEvent | null;
  launchBoostBar: number;
  spinTimeS: number;
}

const TR = PHYSICS.track;
export const BURNOUT_X = -4;
const PRESTAGE_X = -0.18;
const AMBER_GAP = 0.5;

/**
 * Drag race controller: burnout → staging → tree → race → done. Fixed 120 Hz, no rendering.
 * One lane = Test and Tune, two lanes = race. Lane 0 is always the player.
 */
export class Race {
  phase: RacePhase = 'burnout';
  readonly lanes: Lane[];
  readonly events: RaceEvent[] = [];
  t = 0;
  treeStartT: number | null = null;
  greenT: number | null = null;
  ambersShown = 0;
  private readonly r: () => number;
  private treeDelay = 0;
  private doneAt: number | null = null;

  constructor(setups: LaneSetup[], seed = 1) {
    this.r = rng(seed);
    this.lanes = setups.map((setup, i) => {
      const vehicle = new Vehicle(setup.car, setup.tune);
      vehicle.state.x = BURNOUT_X;
      return {
        setup, vehicle, timer: new Timer(), ai: setup.ai ? new AiDriver(setup.ai, seed * 31 + i, vehicle) : null,
        prestaged: false, staged: false, finished: false, lastShiftSeen: null, launchBoostBar: 0, spinTimeS: 0,
      };
    });
  }

  get player(): Lane { return this.lanes[0]!; }
  get sinceGreen(): number | null { return this.greenT === null ? null : this.t - this.greenT; }
  /** Seconds relative to the scheduled green (negative before it), null until the tree is scheduled. */
  get clock(): number | null { return this.treeStartT === null ? null : this.t - (this.treeStartT + 3 * AMBER_GAP); }

  private setPhase(p: RacePhase) {
    this.phase = p;
    this.events.push({ type: 'phase', phase: p });
  }

  /** Player is done with the burnout (or skips it). */
  endBurnout() {
    if (this.phase === 'burnout') this.setPhase('staging');
  }

  /** Advance one fixed tick with the player's input. */
  update(playerInput: SimInput) {
    this.t += DT;
    const treeRunning = this.treeStartT !== null;
    for (const [i, lane] of this.lanes.entries()) {
      let input = lane.ai ? lane.ai.input(this.phase, this.clock, treeRunning) : { ...playerInput };
      if (this.phase === 'staging' && !lane.ai) {
        // Gentle creep: a full pedal stab in the beams would be a red light, so scale it.
        input = { ...input, throttle: input.throttle * 0.22, lineLock: false };
      }
      if (this.phase === 'burnout' && !lane.ai) input = { ...input, lineLock: input.brake > 0.5 || input.lineLock, brake: 0 };
      if (this.phase === 'done' && !lane.ai) input = { ...input, throttle: 0, brake: 0.5, nitrous: false };
      tick(lane.vehicle, input);
      this.trackLane(lane, i);
    }
    this.advancePhase();
  }

  private trackLane(lane: Lane, i: number) {
    const s = lane.vehicle.state;
    if (!lane.prestaged && s.x >= PRESTAGE_X) { lane.prestaged = true; this.events.push({ type: 'prestage', lane: i }); }
    if (!lane.staged && s.x >= -0.02) { lane.staged = true; this.events.push({ type: 'stage', lane: i }); }
    if (this.phase === 'tree' || this.phase === 'racing' || this.phase === 'done') {
      const wasStarted = lane.timer.started;
      lane.timer.update(s);
      if (!wasStarted && lane.timer.started) {
        lane.launchBoostBar = s.boostBar;
        if (lane.timer.slip.redLight) this.events.push({ type: 'redlight', lane: i });
      }
      if (lane.timer.started && !lane.finished && s.x < TR.sixtyFtM && s.slip > 0.4) lane.spinTimeS += DT;
    }
    if (s.lastShift && s.lastShift !== lane.lastShiftSeen) {
      lane.lastShiftSeen = s.lastShift;
      if (this.phase === 'racing' || this.phase === 'done') this.events.push({ type: 'shift', lane: i, shift: s.lastShift });
    }
    if (!lane.finished && lane.timer.finished) {
      lane.finished = true;
      this.events.push({ type: 'finish', lane: i, slip: lane.timer.slip });
    }
  }

  private advancePhase() {
    if (this.phase === 'burnout') {
      // The AI finishes its burnout on its own; the player taps "Stage" when ready.
      return;
    }
    if (this.phase === 'staging' && this.lanes.every((l) => l.staged)) {
      this.setPhase('tree');
      this.treeDelay = 0.6 + this.r() * 0.9;
      this.treeStartT = this.t + this.treeDelay;
      return;
    }
    if (this.phase === 'tree' && this.treeStartT !== null) {
      const since = this.t - this.treeStartT;
      while (this.ambersShown < 3 && since >= this.ambersShown * AMBER_GAP) {
        this.events.push({ type: 'amber', index: this.ambersShown });
        this.ambersShown++;
      }
      if (since >= 3 * AMBER_GAP) {
        this.greenT = this.treeStartT + 3 * AMBER_GAP;
        for (const l of this.lanes) l.timer.setGreen(this.greenT);
        this.events.push({ type: 'green' });
        this.setPhase('racing');
      }
      return;
    }
    if (this.phase === 'racing') {
      const player = this.player;
      const allDone = this.lanes.every((l) => l.finished || l.timer.slip.redLight && l.vehicle.state.x > TR.quarterM);
      const playerDone = player.finished;
      if (playerDone && this.doneAt === null) this.doneAt = this.t;
      if (allDone || (this.doneAt !== null && this.t - this.doneAt > 6) || (this.sinceGreen ?? 0) > 60) {
        this.setPhase('done');
      }
    }
  }

  /** Who won: red light loses, then first to the quarter (package race, reaction counts). */
  result(): { winner: number | null; margins: number[] } {
    const finishT = this.lanes.map((l) => {
      const s = l.timer.slip;
      if (s.redLight || s.quarterS === null || s.reactionS === null) return Infinity;
      return s.reactionS + s.quarterS;
    });
    const red = this.lanes.map((l) => l.timer.slip.redLight);
    let winner: number | null = null;
    if (red[0] && !red[1]) winner = this.lanes.length > 1 ? 1 : null;
    else if (!red[0] && red[1]) winner = 0;
    else if (this.lanes.length > 1) {
      const a = finishT[0]!; const b = finishT[1]!;
      if (a === Infinity && b === Infinity && red[0] && red[1]) {
        // Both red: first to leave loses.
        const ra = this.lanes[0]!.timer.slip.reactionS ?? 0; const rb = this.lanes[1]!.timer.slip.reactionS ?? 0;
        winner = ra < rb ? 1 : 0;
      } else winner = a <= b ? 0 : 1;
    }
    return { winner, margins: finishT };
  }
}
