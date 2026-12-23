import * as THREE from 'three';
import rivalsJson from '../../data/rivals.json';
import modelsJson from '../../data/models.json';
import type { PaintSpec } from '../render/materials';
import { GameAudio } from '../audio/audio';
import type { KeyValueStore, Lifecycle } from '../platform/types';
import { buildBlockout, loadCarModel, type CarVisual } from '../render/car-rig';
import { CameraDirector, GarageCamera, SceneRenderer } from '../render/scene';
import { defaultLivery, type Livery } from '../render/livery';
import economyJson from '../../data/economy.json';
import { applyWear, compileBuild, PARTS } from '../sim/build';
import { runDyno } from '../sim/dyno';
import { evaluateStress } from '../sim/stress';
import { GarageController } from './garage';
import { garageScreen } from '../ui/garage';
import { Smoke } from '../render/smoke';
import { setSharp } from '../render/post';
import { buildTrack, LANE_Z, type Track } from '../render/track';
import { loadCars, PHYSICS, tireRadiusM } from '../sim/data';
import type { DriverSkill } from '../sim/driver';
import { Race, type LaneSetup } from '../sim/race';
import { DT } from '../sim/runner';
import { tireParams } from '../sim/tire';
import { stockTune } from '../sim/tune';
import type { CarSpec, Tune } from '../sim/types';
import { explainResult } from './analysis';
import { SaveManager, type Quality } from './save';
import { h } from '../ui/dom';
import { Hud } from '../ui/hud';
import { Controls } from '../ui/input';
import { menuScreen, slipScreen, type RivalInfo } from '../ui/screens';

interface RivalDef extends RivalInfo {
  tune: Partial<Tune>;
  skill: DriverSkill;
  lineWin: string;
  lineLose: string;
}

const RIVALS = rivalsJson.rivals as unknown as RivalDef[];
const MODELS = modelsJson.cars as unknown as Record<string, { paint?: PaintSpec; supports?: string[] }>;
const DEFAULT_PAINT: PaintSpec = { color: '#a9adb2', finish: 'metallic' };
const paintFor = (id: string): PaintSpec => MODELS[id]?.paint ?? DEFAULT_PAINT;
const SMOKE_MAX: Record<Quality, number> = { low: 350, medium: 700, high: 1200 };

function describeBuild(car: CarSpec, t: Partial<Tune>): string[] {
  const out: string[] = [];
  if (t.fuelScale && t.fuelScale > 1) out.push(`remap +${Math.round((t.fuelScale - 1) * 100)}% fuel`);
  if (t.boostTargetBar) out.push(`${t.boostTargetBar.toFixed(2)} bar boost`);
  if (t.smokeLimiterAfr && t.smokeLimiterAfr < PHYSICS.engine.stockSmokeAfr) out.push('smoke limiter relaxed');
  if (t.intercoolerEff && t.intercoolerEff > 0.7) out.push('front-mount intercooler');
  if (t.exhaustFlow && t.exhaustFlow > 1) out.push('free-flow exhaust');
  if (t.turbo) out.push('upgraded turbo');
  if (t.nitrousKw) out.push(`${t.nitrousKw} kW nitrous`);
  void car;
  return out;
}

/** Owns screens, the race loop, rendering and audio. */
export class Game {
  readonly cars = loadCars();
  readonly save: SaveManager;
  readonly audio: GameAudio;
  readonly controls = new Controls();
  private readonly ui: HTMLElement;
  private renderer!: SceneRenderer;
  private director!: CameraDirector;
  private track!: Track;
  private smoke!: Smoke;
  private visuals: CarVisual[] = [];
  race: Race | null = null;
  private hud: Hud | null = null;
  private rival: RivalDef | null = null;
  private acc = 0;
  private last = 0;
  private prevX: number[] = [];
  private wheelAngle: number[][] = [];
  private screen: 'menu' | 'race' | 'slip' | 'garage' = 'menu';
  private garageCam!: GarageCamera;
  private garageView: ReturnType<typeof garageScreen> | null = null;
  private wear: { name: string; after: number }[] = [];
  private payout: { label: string; amount: number }[] = [];
  private dev: HTMLElement | null = null;
  private realModels = new Set<string>();
  private eventCursor = 0;
  private slipShownAt: number | null = null;
  private paused = false;
  private menuVisual: CarVisual | null = null;
  private tips: THREE.Vector3[] = [];
  private playerSound: ReturnType<typeof compileBuild>['sound'] | undefined;
  private lastCamX = 0;

  constructor(store: KeyValueStore, lifecycle: Lifecycle, audio: GameAudio) {
    this.save = new SaveManager(store);
    this.audio = audio;
    this.ui = document.getElementById('ui')!;
    lifecycle.onHidden(() => {
      this.paused = true;
      this.controls.reset();
      this.audio.suspend();
      void this.save.save();
    });
    lifecycle.onVisible(() => {
      this.paused = false;
      this.last = performance.now();
      void this.audio.resume();
    });
    // iOS may leave the context "interrupted" after a call; any tap resumes it.
    window.addEventListener('pointerdown', () => void this.audio.resume(), { capture: true });
  }

  async init(progress: (p: number, label: string) => void) {
    progress(0.1, 'Loading save');
    await this.save.load();
    progress(0.25, 'Building the strip');
    const canvas = document.getElementById('scene') as HTMLCanvasElement;
    this.renderer = new SceneRenderer(canvas, this.save.data.settings.quality);
    this.renderer.onQualityDrop = (q) => {
      this.save.data.settings.quality = q;
      void this.save.save();
    };
    this.director = new CameraDirector(this.renderer.camera);
    this.garageCam = new GarageCamera(this.renderer.camera);
    this.track = buildTrack(this.renderer.quality);
    this.renderer.scene.add(this.track.group);
    this.smoke = new Smoke(SMOKE_MAX[this.renderer.quality]);
    setSharp(this.smoke.mesh);
    this.renderer.scene.add(this.smoke.mesh);
    progress(0.45, 'Checking car models');
    await Promise.all(this.cars.map(async (c) => {
      try {
        const r = await fetch(`cars/${c.id}/race.glb`, { method: 'HEAD' });
        if (r.ok && (r.headers.get('content-type') ?? '').indexOf('html') < 0) this.realModels.add(c.id);
      } catch { /* offline or missing: placeholder */ }
    }));
    progress(0.7, 'Loading your car');
    await this.showMenuCar();
    progress(1, 'Ready');
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  private car(id: string): CarSpec {
    return this.cars.find((c) => c.id === id) ?? this.cars[0]!;
  }

  /** The player's saved build and looks for a car. */
  private carSave(id: string) {
    return this.save.car(id, paintFor(id));
  }

  private async visualFor(car: CarSpec, livery: Livery, tint?: number): Promise<CarVisual> {
    const front = car.drivetrain !== '4x2';
    if (this.realModels.has(car.id)) {
      try {
        return await loadCarModel(`cars/${car.id}/race.glb`, front, true, livery, MODELS[car.id]?.supports ?? []);
      } catch (e) {
        console.warn('Model failed, using placeholder', e);
      }
    }
    const v = buildBlockout(4.8, tireRadiusM(car.tire), 2.75, front, true, tint);
    if (tint === undefined) v.applyLivery(livery, new Set());
    return v;
  }

  /** Player car visual with its saved looks and fitted visual parts. */
  private async playerVisual(car: CarSpec): Promise<CarVisual> {
    const cs = this.carSave(car.id);
    const v = await this.visualFor(car, cs.livery);
    v.applyLivery(cs.livery, compileBuild(car, cs.build).visuals);
    return v;
  }

  private menuLoad = 0;
  private async showMenuCar() {
    // Only the latest request wins if the player taps around while a model loads.
    const token = ++this.menuLoad;
    const next = await this.playerVisual(this.car(this.save.data.settings.carId));
    if (token !== this.menuLoad) {
      next.dispose();
      return;
    }
    this.menuVisual?.dispose();
    if (this.menuVisual) this.renderer.scene.remove(this.menuVisual.root);
    this.menuVisual = next;
    setSharp(next.root);
    this.renderer.scene.add(next.root);
    next.update(-6, LANE_Z.player, 0, 0, 0, 0);
  }

  showMenu() {
    this.leaveGarage();
    this.screen = 'menu';
    if (this.renderer) this.renderer.blurPx = 0;
    this.audio.stopEngines();
    this.clearRace();
    void this.showMenuCar();
    this.director.set('menu');
    const rivals: RivalInfo[] = RIVALS;
    this.ui.replaceChildren(menuScreen(this.cars, this.realModels, rivals, this.save.data, {
      onRace: (id) => void this.startRace(id),
      onGarage: () => void this.showGarage(),
      onCar: () => { void this.save.save(); void this.showMenuCar(); },
      onSettings: (patch) => {
        Object.assign(this.save.data.settings, patch);
        if (patch.quality) this.renderer.setQuality(patch.quality);
        this.updateDev();
        void this.save.save();
      },
      onExport: () => this.exportSave(),
      onImport: (f) => void this.importSave(f),
    }));
    this.updateDev();
  }

  /** Garage: studio stage, orbit camera, the car on the turntable. */
  async showGarage() {
    this.audio.stopEngines();
    this.clearRace();
    const car = this.car(this.save.data.settings.carId);
    this.carSave(car.id);
    await this.showMenuCar();
    if (!this.menuVisual) return;
    const vis = this.menuVisual;
    this.track.group.visible = false;
    this.renderer.setStage('garage');
    this.screen = 'garage';
    // Car centred on the turntable.
    vis.update(vis.frontTyreX, 0, 0, 0, 0, 0);
    vis.setGarage(true);
    const ctrl = new GarageController(car, this.save, vis, this.garageCam, this.audio, () => void this.save.save());
    this.garageView = garageScreen(ctrl, () => this.showMenu());
    this.ui.replaceChildren(this.garageView.el);
    this.updateDev();
  }

  private leaveGarage() {
    if (!this.garageView) return;
    this.garageView.dispose();
    this.garageView = null;
    this.audio.stopEngines();
    this.track.group.visible = true;
    this.renderer.setStage('track');
    this.renderer.setCenterOffset(0);
    this.menuVisual?.dispose();
    if (this.menuVisual) this.renderer.scene.remove(this.menuVisual.root);
    this.menuVisual = null;
  }

  private exportSave() {
    const blob = new Blob([this.save.exportJson()], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `drag-diesel-save-${new Date().toISOString().slice(0, 10)}.json` }) as HTMLAnchorElement;
    document.body.append(a);
    a.click();
    a.remove();
    this.save.data.lastExportAt = Date.now();
    void this.save.save();
  }

  private async importSave(file: File) {
    try {
      this.save.importJson(await file.text());
      await this.save.save();
      this.showMenu();
    } catch (e) {
      alert(`Could not import: ${(e as Error).message}`);
    }
  }

  private clearRace() {
    for (const v of this.visuals) {
      this.renderer.scene.remove(v.root);
      v.dispose();
    }
    this.visuals = [];
    this.race = null;
    this.hud = null;
    this.smoke?.clear();
    this.track?.boards.forEach((b) => b.draw(null, null));
    this.track?.tree.set({ prestage: [false, false], stage: [false, false], ambers: 0, green: [false, false], red: [false, false] });
  }

  async startRace(rivalId: string | null) {
    this.clearRace();
    if (this.menuVisual) {
      this.renderer.scene.remove(this.menuVisual.root);
      this.menuVisual.dispose();
      this.menuVisual = null;
    }
    this.leaveGarage();
    const s = this.save.data.settings;
    const playerCar = this.car(s.carId);
    const compiled = compileBuild(playerCar, this.carSave(playerCar.id).build);
    const playerTune: Tune = compiled.tune;
    this.playerSound = compiled.sound;
    const lanes: LaneSetup[] = [{ car: playerCar, tune: playerTune, name: 'You' }];
    this.rival = rivalId ? RIVALS.find((r) => r.id === rivalId) ?? null : null;
    if (this.rival) {
      const rc = this.car(this.rival.car);
      lanes.push({ car: rc, tune: { ...stockTune(rc), ...this.rival.tune }, ai: this.rival.skill, name: this.rival.name });
    }
    this.race = new Race(lanes, (Date.now() & 0xffff) + 1);
    this.eventCursor = 0;
    this.slipShownAt = null;
    this.visuals = await Promise.all(lanes.map((l, i) => (i === 0 ? this.playerVisual(l.car) : this.visualFor(l.car, defaultLivery(paintFor(l.car.id)), 0x6f6f78))));
    for (const v of this.visuals) {
      setSharp(v.root);
      this.renderer.scene.add(v.root);
    }
    this.prevX = this.race.lanes.map((l) => l.vehicle.state.x);
    this.wheelAngle = this.race.lanes.map(() => [0, 0]);
    this.audio.setEngines(lanes.map((l) => l.car.engine.cylinders));
    this.controls.reset();
    this.controls.autoShift = s.shiftMode === 'auto';
    const v0 = this.race.player.vehicle;
    const tp = tireParams(playerTune.tireType);
    this.hud = new Hud({
      redline: playerTune.revLimitRpm,
      optimalShift: v0.optimalShift,
      hasNitrous: playerTune.nitrousKw > 0,
      nitrousKg: playerTune.nitrousBottleKg,
      tireOptC: tp.tempOptC,
      tireRangeC: tp.tempRangeC,
      manual: s.shiftMode === 'manual',
      solo: !this.rival,
      onQuit: () => this.showMenu(),
      onStage: () => this.race?.endBurnout(),
    }, this.controls);
    this.ui.replaceChildren(this.hud.el);
    this.hud.setPhase('burnout', false);
    this.director.set('burnout');
    this.screen = 'race';
    this.updateDev();
    this.last = performance.now();
    this.acc = 0;
  }

  private handleEvents() {
    const race = this.race!;
    for (; this.eventCursor < race.events.length; this.eventCursor++) {
      const e = race.events[this.eventCursor]!;
      switch (e.type) {
        case 'phase':
          this.hud?.setPhase(e.phase, race.player.staged);
          if (e.phase === 'staging') this.director.set('stage');
          if (e.phase === 'racing') this.director.set('launch');
          break;
        case 'stage':
          if (e.lane === 0) this.hud?.setPhase(race.phase, true);
          break;
        case 'amber':
          this.audio.beep(880, 0.09);
          break;
        case 'green':
          this.audio.beep(1320, 0.25, 0.22);
          this.audio.crowdSwell(1);
          break;
        case 'redlight':
          if (e.lane === 0) this.audio.beep(220, 0.5, 0.25);
          break;
        case 'shift': {
          if (e.lane === 0) this.hud?.flashGrade(e.shift.grade);
          // A puff of black on every shift as the fuel comes back in ahead of the boost.
          const tip = this.tips[e.lane];
          if (tip) this.smoke.burst(tip, 7, 0.55, race.lanes[e.lane]!.vehicle.state.v, this.visuals[e.lane]?.exhaustDir);
          break;
        }
        case 'finish': {
          const won = race.lanes.length > 1 ? race.result().winner === e.lane && race.lanes.every((l) => l.finished || l.timer.slip.redLight) : false;
          this.track.boards[e.lane]!.draw(e.slip.quarterS, e.slip.quarterKmh, won || (e.lane === 0 && !race.lanes[1]?.finished));
          if (e.lane === 0) {
            this.director.set('finish');
            this.audio.crowdSwell(0.8);
          }
          break;
        }
      }
    }
  }

  private finishRace() {
    const race = this.race!;
    const you = race.player;
    const rivalLane = race.lanes[1] ?? null;
    const { winner } = race.result();
    const won = rivalLane ? winner === 0 : null;
    const best = this.save.data.best[you.setup.car.id] ?? null;
    const newBest = this.save.recordRun(you.setup.car.id, you.timer.slip);
    this.settleRun(won, newBest);
    void this.save.save();
    if (rivalLane) {
      const other = race.lanes[1]!;
      this.track.boards[1]!.draw(other.timer.slip.quarterS, other.timer.slip.quarterKmh, winner === 1);
      this.track.boards[0]!.draw(you.timer.slip.quarterS, you.timer.slip.quarterKmh, winner === 0);
    }
    this.screen = 'slip';
    this.ui.replaceChildren(slipScreen({
      title: rivalLane ? (won ? 'You win' : 'You lose') : 'Test and Tune',
      won,
      you: { name: 'You', car: you.setup.car.name, slip: you.timer.slip },
      rival: rivalLane && this.rival ? {
        name: this.rival.name, car: rivalLane.setup.car.name, slip: rivalLane.timer.slip,
        build: describeBuild(rivalLane.setup.car, this.rival.tune), quote: won ? this.rival.lineLose : this.rival.lineWin,
      } : null,
      best,
      newBest,
      why: explainResult(you, rivalLane, !!won),
      payout: this.payout,
      wear: this.wear,
      money: (n) => `${PARTS.currency}${Math.round(n).toLocaleString('en-US')}`,
      onAgain: () => void this.startRace(this.rival?.id ?? null),
      onMenu: () => this.showMenu(),
    }));
  }

  /**
   * Cash for the run and wear on parts that ran past their limits. Wear comes from the same stress figures
   * the garage shows, so a part only wears after the player has been warned.
   */
  private settleRun(won: boolean | null, newBest: boolean) {
    const race = this.race!;
    const you = race.player;
    const E = economyJson;
    this.payout = [];
    this.wear = [];
    if (!you.timer.started) return;
    if (won === true) this.payout.push({ label: 'Win', amount: E.win });
    else if (won === false && !you.timer.slip.redLight) this.payout.push({ label: 'Race', amount: E.loss });
    const perfect = you.vehicle.state.shiftLog.filter((sh) => sh.grade === 'perfect').length;
    if (perfect) this.payout.push({ label: `${perfect} perfect shift${perfect > 1 ? 's' : ''}`, amount: perfect * E.perfectShift });
    if (newBest) this.payout.push({ label: 'Personal best', amount: E.personalBest });
    for (const p of this.payout) this.save.earn(p.amount);
    const car = you.setup.car;
    const cs = this.carSave(car.id);
    const c = compileBuild(car, cs.build);
    const stress = evaluateStress(car, c.tune, c.ratings, runDyno(car, c.tune, c.tune.nitrousKw > 0));
    this.wear = applyWear(cs.build, stress).map((w) => ({ name: PARTS.damage.components[w.id].name, after: w.after }));
  }

  private frame(now: number) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.paused) return;
    const race = this.race;
    if (race && this.screen !== 'menu') {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= DT && steps < 24) {
        this.prevX = race.lanes.map((l) => l.vehicle.state.x);
        race.update(this.controls.read());
        this.acc -= DT;
        steps++;
      }
      if (steps === 24) this.acc = 0;
      this.handleEvents();
      const alpha = this.acc / DT;
      this.drawRace(dt, alpha);
      if (race.phase === 'done' && this.screen === 'race') {
        this.slipShownAt ??= now;
        if (now - this.slipShownAt > 1600) this.finishRace();
      }
    } else if (this.screen === 'garage' && this.garageView && this.menuVisual) {
      this.garageCam.update(dt);
      this.garageView.update(dt);
      const v = this.menuVisual;
      v.update(v.frontTyreX, 0, 0, 0, 0, Math.sin(now * 0.07) * 0.0012);
      v.updateLights(this.renderer.camera, false, 0.3);
      // Centre the car in the gap between the two panels.
      const r = this.garageView.el.querySelector('.orbit')?.getBoundingClientRect();
      if (r && r.width > 0) this.renderer.setCenterOffset(r.left + r.width / 2 - window.innerWidth / 2);
    } else if (this.menuVisual) {
      this.director.update(dt, { x: -6, z: LANE_Z.player, v: 0 }, null);
      this.menuVisual.update(-6, LANE_Z.player, 0, 0, 0, Math.sin(now * 0.07) * 0.0012);
      this.menuVisual.updateLights(this.renderer.camera, false);
    }
    this.smoke.update(dt);
    this.renderer.render(now);
    if (this.dev) this.drawDev();
  }

  private drawRace(dt: number, alpha: number) {
    const race = this.race!;
    const tree = {
      prestage: race.lanes.map((l) => l.prestaged),
      stage: race.lanes.map((l) => l.staged),
      ambers: race.ambersShown,
      green: race.lanes.map((l) => race.greenT !== null && !l.timer.slip.redLight),
      red: race.lanes.map((l) => l.timer.slip.redLight),
    };
    const pad = <T,>(a: T[], fill: T): [T, T] => [a[0] ?? fill, a[1] ?? fill];
    this.track.tree.set({ prestage: pad(tree.prestage, false), stage: pad(tree.stage, false), ambers: tree.ambers, green: pad(tree.green, false), red: pad(tree.red, false) });
    this.hud?.setTree(tree);
    const audioParams = [];
    const player = race.player.vehicle.state;
    for (const [i, lane] of race.lanes.entries()) {
      const s = lane.vehicle.state;
      const vis = this.visuals[i];
      if (!vis) continue;
      const x = this.prevX[i]! + (s.x - this.prevX[i]!) * alpha;
      const z = i === 0 ? LANE_Z.player : LANE_Z.rival;
      const r = lane.vehicle.radius;
      const wa = this.wheelAngle[i]!;
      wa[0] = (wa[0]! + s.wheelOmega * dt) % (Math.PI * 2);
      wa[1] = (wa[1]! + (s.v / r) * dt) % (Math.PI * 2);
      const idleShake = s.v < 0.5 ? Math.sin(performance.now() * 0.001 * (s.engineRpm / 60) * Math.PI) * 0.0025 * (1.2 - s.load) : 0;
      vis.update(x - vis.frontTyreX, z, wa[0]!, wa[1]!, s.pitch, idleShake);
      vis.updateLights(this.renderer.camera, s.v > 0.3 && s.load < 0.05 && race.phase !== 'racing');
      const tip = vis.exhaustTip.clone().add(new THREE.Vector3(x - vis.frontTyreX, 0, z));
      this.tips[i] = tip;
      const rear = [new THREE.Vector3(x - vis.frontTyreX - 1.4, 0.25, z + 0.8), new THREE.Vector3(x - vis.frontTyreX - 1.4, 0.25, z - 0.8)];
      const idleHaze = s.v < 1 ? 0.04 : 0;
      this.smoke.emit(`car${i}`, dt, tip, rear, s.v, Math.max(idleHaze, s.smoke * (0.3 + s.load)), s.tireSmoke, SMOKE_MAX[this.renderer.quality] / 6, vis.exhaustDir);
      if (i === 0) this.hud?.update(s, dt);
      const rel = x - (race.player.vehicle.state.x);
      const dist = Math.hypot(rel, z - LANE_Z.player);
      audioParams.push({
        rpm: s.engineRpm,
        load: s.load,
        turbo: s.turboSpeed,
        limiter: s.limiter,
        pan: i === 0 ? 0.1 : Math.max(-1, Math.min(1, rel / 25)),
        volume: i === 0 ? 0.75 : Math.min(0.6, 3.5 / Math.max(3, dist)),
        shaftHz: (s.wheelOmega * lane.vehicle.tune.finalDrive) / (2 * Math.PI),
        squeal: s.tireSmoke,
        wind: i === 0 ? s.v : 0,
        nitrous: s.nitrousActive,
        sound: i === 0 ? this.playerSound : undefined,
      });
      // Cold start: the starter cranks for the first second of the session, then it catches.
      const last = audioParams[audioParams.length - 1]!;
      if (race.t < 0.9) {
        last.rpm = 160 + 120 * Math.sin(race.t * 40) ** 2 + (race.t > 0.6 ? (race.t - 0.6) * 2500 : 0);
        last.load = 0.5;
      }
    }
    this.audio.update(audioParams);
    // Camera: launch close-up for the first 1.3 s after green, then the chase cam.
    if (this.director.mode === 'launch' && this.director.elapsed > 1.3) this.director.set('chase');
    const px = race.player.vehicle.state.x - (this.visuals[0]?.frontTyreX ?? 2.7);
    const rx = race.lanes[1] ? race.lanes[1].vehicle.state.x - (this.visuals[1]?.frontTyreX ?? 2.7) : null;
    this.director.update(dt, { x: px, z: LANE_Z.player, v: player.v }, rx);
    // Background motion blur follows how fast the camera is panning.
    const camX = this.renderer.camera.position.x;
    const pan = Math.abs(camX - this.lastCamX) / Math.max(1e-3, dt);
    this.lastCamX = camX;
    this.renderer.blurPx = this.director.mode === 'chase' ? Math.min(34, pan * 0.75) : 0;
  }

  private updateDev() {
    const want = this.save.data.settings.devOverlay;
    if (want && !this.dev) {
      this.dev = h('div.dev');
      document.body.append(this.dev);
    } else if (!want && this.dev) {
      this.dev.remove();
      this.dev = null;
    }
  }

  private devT = 0;
  private drawDev() {
    const now = performance.now();
    if (now - this.devT < 250) return;
    this.devT = now;
    const st = this.renderer.stats();
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const s = this.race?.player.vehicle.state;
    this.dev!.textContent = [
      `${st.fps} fps  q:${st.quality}  dpr:${st.pixelRatio.toFixed(2)}`,
      `calls ${st.calls}  tris ${(st.triangles / 1000).toFixed(1)}k`,
      `geo ${st.geometries}  tex ${st.textures}`,
      `heap ${mem ? (mem.usedJSHeapSize / 1048576).toFixed(0) + ' MB' : 'n/a (Safari)'}`,
      s ? `afr ${s.afr.toFixed(1)} slip ${s.slip.toFixed(2)} tyre ${s.tireTempC.toFixed(0)}°C` : '',
    ].join('\n');
  }
}
