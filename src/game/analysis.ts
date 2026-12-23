import { runDyno } from '../sim/dyno';
import type { Lane } from '../sim/race';

/**
 * Explain a result in plain words: where the time went (light, launch, mid-track, top end), and why.
 * Pure function so it can be unit tested.
 */
export function explainResult(you: Lane, rival: Lane | null, won: boolean): string[] {
  const a = you.timer.slip;
  const out: string[] = [];
  if (a.redLight) {
    out.push('<b>Red light.</b> You left before the green. Wait for green; your reaction time starts counting there.');
    return out;
  }
  if (!rival) return describeSolo(you);
  const b = rival.timer.slip;
  if (b.redLight) {
    out.push(`<b>${rival.setup.name} red-lit.</b> They left early, so the win is yours.`);
    return out;
  }
  if (a.quarterS === null || b.quarterS === null || a.reactionS === null || b.reactionS === null) return out;
  const parts: [string, number][] = [
    ['reaction', a.reactionS - b.reactionS],
    ['launch (first 60 ft)', (a.sixtyFtS ?? 0) - (b.sixtyFtS ?? 0)],
    ['mid-track (60 ft to 1/8)', ((a.eighthS ?? 0) - (a.sixtyFtS ?? 0)) - ((b.eighthS ?? 0) - (b.sixtyFtS ?? 0))],
    ['top end (1/8 to 1/4)', (a.quarterS - (a.eighthS ?? 0)) - (b.quarterS - (b.eighthS ?? 0))],
  ];
  const total = a.reactionS + a.quarterS - (b.reactionS + b.quarterS);
  out.push(won
    ? `<b>You won by ${Math.abs(total).toFixed(3)} s.</b>`
    : `<b>You lost by ${Math.abs(total).toFixed(3)} s.</b>`);
  const worst = [...parts].sort((x, y) => y[1] - x[1])[0]!;
  if (!won && worst[1] > 0.005) out.push(`Most of it went in the <b>${worst[0]}</b>: ${worst[1].toFixed(3)} s slower.`);
  // Causes, most actionable first.
  if (a.reactionS > 0.6) out.push(`Your light was ${a.reactionS.toFixed(3)} s. Let go of the brake right as the third amber goes out.`);
  if (you.spinTimeS > 0.35) out.push(`The tyres spun for ${you.spinTimeS.toFixed(1)} s off the line. Ease the throttle at launch or heat the tyres more in the burnout.`);
  if (you.launchBoostBar < 0.4 && rival.launchBoostBar > 0.6) out.push(`You launched with ${you.launchBoostBar.toFixed(1)} bar of boost against their ${rival.launchBoostBar.toFixed(1)}. Hold brake and gas on the tree to build boost first.`);
  const bad = you.vehicle.state.shiftLog.filter((s) => s.grade === 'early' || s.grade === 'late');
  if (bad.length) out.push(`${bad.length} shift${bad.length > 1 ? 's were' : ' was'} off the power band (${bad.map((s) => `${s.grade} at ${s.rpm} rpm`).join(', ')}). Best shift point is shown as the green mark on the tach.`);
  const driverErrors = out.length > (worst[1] > 0.005 && !won ? 2 : 1);
  if (!won && !driverErrors && worst[0] !== 'reaction') {
    // Peak wheel power as built (with nitrous if fitted), per kilogram: the honest measure of the cars.
    const kw = (l: Lane) => runDyno(l.vehicle.car, l.vehicle.tune, l.vehicle.tune.nitrousKw > 0).peakWheelKw;
    const pw = (l: Lane) => (kw(l) * 1000) / l.vehicle.mass;
    if (pw(rival) > pw(you) * 1.02) {
      out.push(`You drove it clean. Their car makes ${Math.round(kw(rival) * 1.341)} whp against your ${Math.round(kw(you) * 1.341)} (${pw(rival).toFixed(0)} vs ${pw(you).toFixed(0)} W/kg), so it pulls harder from 60 ft on. That gap needs parts: check the Dyno and Parts in the garage.`);
    } else if (worst[0].startsWith('launch')) {
      out.push(`You drove it clean and your car has the power, but they leave harder. Grip is the gap: drag radials or slicks, traction bars, and a hotter burnout.`);
    } else {
      out.push(`You drove it clean with the same power for the weight. Their gearing and shift timing suit the strip better: try a stall converter, gear ratios or the final drive.`);
    }
  }
  return out;
}

function describeSolo(you: Lane): string[] {
  const out: string[] = [];
  const s = you.timer.slip;
  if (s.sixtyFtS !== null) out.push(`60 ft in <b>${s.sixtyFtS.toFixed(3)} s</b>${you.spinTimeS > 0.35 ? `, with ${you.spinTimeS.toFixed(1)} s of wheelspin` : ''}.`);
  const bad = you.vehicle.state.shiftLog.filter((x) => x.grade === 'early' || x.grade === 'late');
  if (bad.length) out.push(`${bad.length} shift${bad.length > 1 ? 's' : ''} off the power band.`);
  else if (you.vehicle.state.shiftLog.length) out.push('Every shift landed in the power band.');
  return out;
}
