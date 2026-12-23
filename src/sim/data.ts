import carsJson from '../../data/cars.json';
import physicsJson from '../../data/physics.json';
import calibrationJson from '../../data/calibration.json';
import type { CarSpec } from './types';

export type Physics = typeof physicsJson;
export const PHYSICS: Physics = physicsJson;

interface CalibrationEntry { [path: string]: number | number[] | string }
const CALIBRATION = calibrationJson as unknown as { cars: Record<string, CalibrationEntry> };

/** Car specs with calibration overrides applied to estimated fields. */
export function loadCars(): CarSpec[] {
  return (carsJson.cars as unknown as CarSpec[]).map((c) => applyCalibration(structuredClone(c)));
}

export function getCar(id: string): CarSpec {
  const car = loadCars().find((c) => c.id === id);
  if (!car) throw new Error(`Unknown car ${id}`);
  return car;
}

function applyCalibration(car: CarSpec): CarSpec {
  const entry = CALIBRATION.cars[car.id];
  if (!entry) return car;
  for (const [path, value] of Object.entries(entry)) {
    if (path.startsWith('_')) continue;
    if (!car.estimates.includes(path)) {
      throw new Error(`calibration.json overrides ${car.id}.${path}, which is not listed as an estimate`);
    }
    const keys = path.split('.');
    let obj = car as unknown as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) obj = obj[k] as Record<string, unknown>;
    obj[keys[keys.length - 1]!] = value;
  }
  return car;
}

export function tireRadiusM(size: string): number {
  const m = /^(\d+)\/(\d+)R(\d+)/.exec(size);
  if (!m) throw new Error(`Bad tire size ${size}`);
  const [w, ar, rim] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Rolling radius is ~97% of the unloaded radius.
  return ((rim * 25.4) / 2 + (w * ar) / 100) / 1000 * 0.97;
}
