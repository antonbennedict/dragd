// Career progression: cheapest greedy upgrade path that beats each boss by 0.2 s (perfect driver, easy maps).
import { it } from 'vitest';
import { getCar } from '../../src/sim/data';
import { categoriesFor, compileBuild, PARTS, stockBuild, type CarBuild } from '../../src/sim/build';
import { CAREER, racerBuild } from '../../src/sim/career';
import { runPass } from '../../src/sim/runner';

const et = (id: string, b: CarBuild) => {
  const car = getCar(id);
  const t = compileBuild(car, b).tune;
  return runPass(car, t, { warmTires: true, brakeBoostS: 1.5, nitrous: t.nitrousKw > 0 }).slip.quarterS!;
};

it('progression', { timeout: 600000 }, () => {
  const builds: Record<string, { b: CarBuild; spent: number }> = {};
  for (const [i, crew] of CAREER.crews.entries()) {
    const tier = CAREER.tiers[i]!;
    const bosses = CAREER.crews.slice(0, i).map((c) => c.id);
    const boss = crew.boss;
    const bossEt = et(boss.car, racerBuild(boss));
    let best: { id: string; spent: number; et: number } | null = null;
    for (const [id, c] of Object.entries(CAREER.cars)) {
      if (c.unlockedBy && !bosses.includes(c.unlockedBy)) continue;
      const car = getCar(id);
      const st = builds[id] ?? { b: stockBuild(), spent: id === CAREER.starterCar ? 0 : c.price };
      const b = structuredClone(st.b);
      let spent = st.spent;
      let cur = et(id, b);
      for (let step = 0; step < 40 && cur > bossEt - 0.2; step++) {
        let pick: { gain: number; apply: () => void; price: number } | null = null;
        const stage = b.maps[0]!.stage;
        if (stage < tier.maxStage) {
          const s = PARTS.ecu.stages[stage + 1]!;
          const ok = Object.entries(s.requires ?? {}).every(([k, v]) => (b.parts[k] ?? 0) >= v);
          if (ok) {
            const nb = structuredClone(b); nb.maps[0]!.stage = stage + 1;
            const g = cur - et(id, nb);
            if (g > 0) pick = { gain: g / s.price, apply: () => { b.maps[0]!.stage = stage + 1; }, price: s.price };
          }
        }
        for (const cat of categoriesFor(car)) {
          const lvl = b.parts[cat.id] ?? 0;
          if (lvl >= Math.min(tier.maxPartLevel, cat.levels.length - 1)) continue;
          const L = cat.levels[lvl + 1]!;
          if (Object.entries(L.requires ?? {}).some(([k, v]) => (b.parts[k] ?? 0) < v)) continue;
          const nb = structuredClone(b); nb.parts[cat.id] = lvl + 1;
          // Stage 2/3 need parts that do nothing alone: credit them with the stage they enable.
          let g = cur - et(id, nb);
          const ns = PARTS.ecu.stages[b.maps[0]!.stage + 1];
          if (ns?.requires?.[cat.id] && b.maps[0]!.stage + 1 <= tier.maxStage) g = Math.max(g, 0.05);
          if (g > 0 && (!pick || g / L.price > pick.gain)) pick = { gain: g / L.price, apply: () => { b.parts[cat.id] = lvl + 1; }, price: L.price };
        }
        if (!pick) break;
        pick.apply();
        spent += pick.price;
        cur = et(id, b);
      }
      builds[id] = { b, spent };
      if (cur < bossEt - 0.2 && (!best || spent < best.spent)) best = { id, spent, et: cur };
    }
    console.log(`G ${crew.id.padEnd(10)} boss ${bossEt.toFixed(2)} | cheapest win: ${best ? `${best.id} ${best.et.toFixed(2)} s, total spent ${best.spent}` : 'NONE within tier'}`);
  }
});
