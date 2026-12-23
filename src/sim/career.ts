import careerJson from '../../data/career.json';
import { stockBuild, type CarBuild, type ProKey } from './build';
import type { DriverSkill } from './driver';

export interface RacerDef {
  id: string;
  name: string;
  car: string;
  paint: string;
  number: number;
  build: { parts: Record<string, number>; stage?: number; pro?: Partial<Record<ProKey, number>> };
  skill: DriverSkill;
  lines: { before: string; win: string; lose: string };
  unlockText?: string;
}

export interface CrewDef {
  id: string;
  name: string;
  blurb: string;
  win: number;
  racers: RacerDef[];
  boss: RacerDef;
}

export interface TierDef {
  maxPartLevel: number;
  maxStage: number;
  pro: boolean;
}

export interface CareerDef {
  starterCar: string;
  tiers: TierDef[];
  cars: Record<string, { price: number; unlockedBy: string | null }>;
  crews: CrewDef[];
}

export const CAREER = careerJson as unknown as CareerDef;

/** A rival's build as a CarBuild, compiled exactly like the player's. */
export function racerBuild(r: RacerDef): CarBuild {
  const b = stockBuild();
  b.parts = { ...r.build.parts };
  b.maps[0] = r.build.pro
    ? { name: 'Race', mode: 'pro', stage: 0, pro: { ...r.build.pro } }
    : { name: 'Race', mode: 'easy', stage: r.build.stage ?? 0, pro: {} };
  return b;
}

/** Career progress kept in the save. */
export interface CareerProgress {
  /** Racer id → wins against them. */
  wins: Record<string, number>;
  /** Crew ids whose boss is beaten. */
  bosses: string[];
}

export function emptyProgress(): CareerProgress {
  return { wins: {}, bosses: [] };
}

export function tier(p: CareerProgress): TierDef {
  return CAREER.tiers[Math.min(p.bosses.length, CAREER.tiers.length - 1)]!;
}

/** A crew is open once the previous crew's boss is beaten. */
export function crewOpen(p: CareerProgress, crewIndex: number): boolean {
  return crewIndex === 0 || p.bosses.includes(CAREER.crews[crewIndex - 1]!.id);
}

/** The boss races you once you have beaten every racer in the crew at least once. */
export function bossOpen(p: CareerProgress, crew: CrewDef): boolean {
  return crew.racers.every((r) => (p.wins[r.id] ?? 0) > 0);
}

export function carUnlocked(p: CareerProgress, carId: string): boolean {
  const c = CAREER.cars[carId];
  return !!c && (c.unlockedBy === null || p.bosses.includes(c.unlockedBy));
}

export function findRacer(id: string): { crew: CrewDef; racer: RacerDef; boss: boolean; index: number } | null {
  for (const [index, crew] of CAREER.crews.entries()) {
    const r = crew.racers.find((x) => x.id === id);
    if (r) return { crew, racer: r, boss: false, index };
    if (crew.boss.id === id) return { crew, racer: crew.boss, boss: true, index };
  }
  return null;
}

export interface Economy {
  startCash?: number;
  loss: number;
  perfectShift: number;
  personalBest: number;
  repeatFactor: number;
  bossFactor: number;
  daily: number;
}

/** Cash for a career race. First win pays in full, rematches less; a clean loss still pays a little. */
export function racePrize(e: Economy, crew: CrewDef, boss: boolean, won: boolean, previousWins: number): number {
  const base = crew.win * (boss ? e.bossFactor : 1);
  if (!won) return Math.round(base * e.loss);
  return Math.round(previousWins > 0 ? base * e.repeatFactor : base);
}

// ---------- daily challenge ----------

export type DailyKind = 'sixty' | 'reaction' | 'perfect' | 'trap' | 'et';

export interface DailyChallenge {
  date: string;
  kind: DailyKind;
  /** Target in the unit of the kind (s, s, count, km/h, s). */
  target: number;
  text: string;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Same challenge for everyone on a given day, scaled to the player's car: `est` is the car's estimated run
 * (perfect driver) so the target is reachable with good driving but not free.
 */
export function dailyChallenge(date: string, est: { sixtyS: number; quarterS: number; trapKmh: number; gears: number }): DailyChallenge {
  const kinds: DailyKind[] = ['sixty', 'reaction', 'perfect', 'trap', 'et'];
  const kind = kinds[hash(date) % kinds.length]!;
  switch (kind) {
    case 'sixty': {
      const t = Math.ceil((est.sixtyS + 0.06) * 100) / 100;
      return { date, kind, target: t, text: `Run a 60 ft of ${t.toFixed(2)} s or quicker.` };
    }
    case 'reaction':
      return { date, kind, target: 0.15, text: 'Cut a light of 0.150 s or better without red-lighting.' };
    case 'perfect': {
      const n = Math.max(1, est.gears - 1);
      return { date, kind, target: n, text: `Make every shift perfect (${n} of ${n}) and finish the run.` };
    }
    case 'trap': {
      const t = Math.floor(est.trapKmh - 1);
      return { date, kind, target: t, text: `Trap ${t} km/h or more at the 1/4 mile.` };
    }
    default: {
      const t = Math.ceil((est.quarterS + 0.15) * 100) / 100;
      return { date, kind, target: t, text: `Run the 1/4 mile in ${t.toFixed(2)} s or quicker.` };
    }
  }
}

export function dailyMet(c: DailyChallenge, run: { redLight: boolean; reactionS: number | null; sixtyS: number | null; quarterS: number | null; trapKmh: number | null; perfect: number; shifts: number }): boolean {
  if (run.redLight || run.quarterS === null) return false;
  switch (c.kind) {
    case 'sixty': return run.sixtyS !== null && run.sixtyS <= c.target;
    case 'reaction': return run.reactionS !== null && run.reactionS <= c.target;
    case 'perfect': return run.shifts >= c.target && run.perfect === run.shifts;
    case 'trap': return run.trapKmh !== null && run.trapKmh >= c.target;
    default: return run.quarterS <= c.target;
  }
}
