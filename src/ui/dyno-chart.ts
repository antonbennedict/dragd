import type { DynoResult } from '../sim/dyno';
import { kwToHp } from '../sim/dyno';

const AMBER = '#ffb020';
const AMBER_SOFT = 'rgba(255,176,32,0.55)';
const BEFORE = 'rgba(154,154,166,0.75)';
const GRID = '#2a2a31';
const TEXT = '#9a9aa6';

/**
 * Power and torque (wheel) with the previous pull underneath, plus boost, EGT and AFR strips.
 * `progress` 0..1 draws the new pull up to that point (animated pull).
 */
export function drawDyno(canvas: HTMLCanvasElement, before: DynoResult | null, after: DynoResult | null, progress: number, egtWarn: number) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const all = [before, after].filter((d): d is DynoResult => !!d);
  if (!all.length) return;
  const rpmMin = Math.min(...all.map((d) => d.points[0]!.rpm));
  const rpmMax = Math.max(...all.map((d) => d.points[d.points.length - 1]!.rpm));
  const hpMax = niceMax(Math.max(...all.map((d) => kwToHp(d.peakWheelKw))) * 1.1);
  const nmMax = niceMax(Math.max(...all.map((d) => d.peakWheelNm)) * 1.1);

  const padL = 34;
  const padR = 40;
  const mainH = h * 0.6;
  const stripH = (h - mainH - 18) / 3;
  const X = (rpm: number) => padL + ((rpm - rpmMin) / Math.max(1, rpmMax - rpmMin)) * (w - padL - padR);

  g.font = '600 11px "Barlow Condensed", system-ui, sans-serif';
  g.lineWidth = 1;
  // Main grid and axes.
  g.strokeStyle = GRID;
  g.fillStyle = TEXT;
  for (let i = 0; i <= 4; i++) {
    const y = 6 + (mainH - 12) * (1 - i / 4);
    g.beginPath();
    g.moveTo(padL, y);
    g.lineTo(w - padR, y);
    g.stroke();
    g.textAlign = 'right';
    g.fillText(`${Math.round((hpMax * i) / 4)}`, padL - 4, y + 4);
    g.textAlign = 'left';
    g.fillText(`${Math.round((nmMax * i) / 4)}`, w - padR + 4, y + 4);
  }
  g.textAlign = 'left';
  g.fillText('whp', padL + 4, 16);
  g.textAlign = 'right';
  g.fillText('Nm', w - padR - 4, 16);
  for (let r = Math.ceil(rpmMin / 1000) * 1000; r <= rpmMax; r += 1000) {
    g.textAlign = 'center';
    g.fillText(`${r / 1000}k`, X(r), mainH + 6);
  }
  const yHp = (hp: number) => 6 + (mainH - 12) * (1 - hp / hpMax);
  const yNm = (nm: number) => 6 + (mainH - 12) * (1 - nm / nmMax);

  const curve = (d: DynoResult, upTo: number, f: (p: DynoResult['points'][number]) => number, y: (v: number) => number, color: string, dash: number[], width: number) => {
    const n = Math.max(1, Math.floor(d.points.length * upTo));
    g.strokeStyle = color;
    g.lineWidth = width;
    g.setLineDash(dash);
    g.beginPath();
    d.points.slice(0, n).forEach((p, i) => (i ? g.lineTo(X(p.rpm), y(f(p))) : g.moveTo(X(p.rpm), y(f(p)))));
    g.stroke();
    g.setLineDash([]);
  };
  if (before) {
    curve(before, 1, (p) => kwToHp(p.wheelKw), yHp, BEFORE, [], 1.5);
    curve(before, 1, (p) => p.wheelNm, yNm, BEFORE, [5, 4], 1.5);
  }
  if (after) {
    curve(after, progress, (p) => kwToHp(p.wheelKw), yHp, AMBER, [], 2.5);
    curve(after, progress, (p) => p.wheelNm, yNm, AMBER_SOFT, [6, 4], 2);
  }

  // Strips: boost, EGT, AFR (new pull only; before in gray).
  const strips: { label: string; f: (p: DynoResult['points'][number]) => number; lo: number; hi: number; warn?: number; fmt: (v: number) => string }[] = [
    { label: 'BOOST bar', f: (p) => p.boostBar, lo: 0, hi: niceMax(Math.max(...all.map((d) => d.peakBoostBar)) * 1.15), fmt: (v) => v.toFixed(1) },
    { label: 'EGT °C', f: (p) => p.egtC, lo: 200, hi: 950, warn: egtWarn, fmt: (v) => `${Math.round(v)}` },
    { label: 'AFR', f: (p) => Math.min(30, p.afr), lo: 12, hi: 30, warn: 17, fmt: (v) => v.toFixed(1) },
  ];
  strips.forEach((s, i) => {
    const top = mainH + 16 + i * stripH;
    const Y = (v: number) => top + stripH - 3 - ((v - s.lo) / (s.hi - s.lo)) * (stripH - 6);
    g.strokeStyle = GRID;
    g.lineWidth = 1;
    g.strokeRect(padL, top, w - padL - padR, stripH - 2);
    if (s.warn !== undefined) {
      g.strokeStyle = 'rgba(239,68,68,0.6)';
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(padL, Y(s.warn));
      g.lineTo(w - padR, Y(s.warn));
      g.stroke();
      g.setLineDash([]);
    }
    g.fillStyle = TEXT;
    g.textAlign = 'right';
    g.fillText(s.label.split(' ')[0]!, padL - 4, top + stripH / 2 + 4);
    if (before) curve(before, 1, s.f, Y, BEFORE, [], 1);
    if (after) {
      curve(after, progress, s.f, Y, AMBER, [], 1.6);
      const n = Math.max(1, Math.floor(after.points.length * progress));
      const last = after.points[n - 1]!;
      g.fillStyle = AMBER;
      g.textAlign = 'left';
      g.fillText(s.fmt(s.f(last)), w - padR + 4, top + stripH / 2 + 4);
    }
  });
}

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, v))));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
