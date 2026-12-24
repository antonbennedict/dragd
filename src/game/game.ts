import { viewRect, viewSize } from '../platform/web/view';
import * as THREE from 'three';
import modelsJson from '../../data/models.json';
import type { PaintSpec } from '../render/materials';
import { GameAudio } from '../audio/audio';
import type { KeyValueStore, Lifecycle } from '../platform/types';
import { buildBlockout, loadCarModel, type CarVisual } from '../render/car-rig';
import { CameraDirector, GarageCamera, SceneRenderer } from '../render/scene';
import { defaultLivery, type Livery } from '../render/livery';
import economyJson from '../../data/economy.json';
import { applyWear, compileBuild, PARTS, type CarBuild } from '../sim/build';
import { kwToHp, runDyno } from '../sim/dyno';
import {
  bossOpen, CAREER, carUnlocked, crewOpen, dailyChallenge, dailyMet, findRacer, racePrize, racerBuild, tier, type RacerDef,
} from '../sim/career';
import { runPass } from '../sim/runner';
import { careerScreen, carsScreen } from '../ui/career';
import { evaluateStress } from '../sim/stress';
import { GarageController } from './garage';
import { garageScreen } from '../ui/garage';
import { Smoke } from '../render/smoke';
import { setSharp } from '../render/post';
import { buildTrack, LANE_Z, type Track } from '../render/track';
import { loadCars, PHYSICS, tireRadiusM } from '../sim/data';
import { Race, type LaneSetup } from '../sim/race';
import { DT } from '../sim/runner';
import { tireParams } from '../sim/tire';
import type { CarSpec, Tune } from '../sim/types';
import { explainResult } from './analysis';
import { SaveManager, type Quality } from './save';
import { h } from '../ui/dom';
import { Hud } from '../ui/hud';
import { Controls } from '../ui/input';
import { menuScreen, slipScreen } from '../ui/screens';
import { tutorialOverlay } from '../ui/tutorial';

/** What the current run is for. */
type RaceMode = { kind: 'career' | 'quick'; racer: string } | { kind: 'test' } | { kind: 'daily' };
const MODELS = modelsJson.cars as unknown as Record<string, { paint?: PaintSpec; supports?: string[] }>;
const DEFAULT_PAINT: PaintSpec = { color: '#a9adb2', finish: 'metallic' };
const paintFor = (id: string): PaintSpec => MODELS[id]?.paint ?? DEFAULT_PAINT;
const SMOKE_MAX: Record<Quality, number> = { low: 350, medium: 700, high: 1200 };

/** A rival's build in words, biggest items first: the map, then every part that is not stock. */
function describeBuild(b: CarBuild, whp: number): string[] {
  const m = b.maps[b.activeMap]!;
  const out = [`${whp.toFixed(0)} whp`, m.mode === 'pro' ? 'custom pro map' : m.stage ? `${PARTS.ecu.stages[m.stage]!.name} map` : 'stock map'];
  for (const cat of PARTS.categories) {
    const lvl = b.parts[cat.id] ?? 0;
    if (lvl > 0) out.push(cat.levels[lvl]!.name);
  }
  return out;
}

const today = () => new Date().toISOString().slice(0, 10);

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
  private rival: RacerDef | null = null;
  private mode: RaceMode = { kind: 'test' };
  private notes: string[] = [];
  private acc = 0;
  private last = 0;
  private prevX: number[] = [];
  private wheelAngle: number[][] = [];
  private screen: 'menu' | 'race' | 'slip' | 'garage' | 'career' | 'cars' = 'menu';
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

  private readonly store: KeyValueStore;
  /** File name of the player's own engine recording, if one is loaded on this device. */
  private recordingName: string | null = null;

  constructor(store: KeyValueStore, lifecycle: Lifecycle, audio: GameAudio) {
    this.store = store;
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
    // The player's own engine recording lives only in this device's storage.
    const rec = await this.store.get<{ name: string; bytes: ArrayBuffer }>('engineRecording').catch(() => undefined);
    if (rec?.bytes) {
      this.recordingName = rec.name;
      void this.audio.setRecordingFile(rec.bytes);
    }
    this.audio.useRecording = this.save.data.settings.engineSound === 'recording';
    progress(0.25, 'Building the strip');
    const canvas = document.getElementById('scene') as HTMLCanvasElement;
    this.renderer = new SceneRenderer(canvas, this.save.data.settings.quality);
    // An automatic drop (slow frames) lasts for this session only; the next launch tries High again.
    this.renderer.onQualityDrop = () => undefined;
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

  /** `garage` loads the 200k-triangle model for close-ups; races use the 110k one. */
  private async visualFor(car: CarSpec, livery: Livery, tint?: number, detail: 'race' | 'garage' = 'race'): Promise<CarVisual> {
    const front = car.drivetrain !== '4x2';
    if (this.realModels.has(car.id)) {
      for (const file of detail === 'garage' ? ['garage', 'race'] : ['race']) {
        try {
          return await loadCarModel(`cars/${car.id}/${file}.glb`, front, true, livery, MODELS[car.id]?.supports ?? []);
        } catch (e) {
          console.warn(`Model ${file} failed`, e);
        }
      }
    }
    const v = buildBlockout(4.8, tireRadiusM(car.tire), 2.75, front, true, tint);
    if (tint === undefined) v.applyLivery(livery, new Set());
    return v;
  }

  /** Player car visual with its saved looks and fitted visual parts. */
  private async playerVisual(car: CarSpec, detail: 'race' | 'garage' = 'race'): Promise<CarVisual> {
    const cs = this.carSave(car.id);
    const v = await this.visualFor(car, cs.livery, undefined, detail);
    v.applyLivery(cs.livery, compileBuild(car, cs.build).visuals);
    return v;
  }

  private menuLoad = 0;
  private async showMenuCar(previewId?: string, detail: 'race' | 'garage' = 'race') {
    // Only the latest request wins if the player taps around while a model loads.
    const token = ++this.menuLoad;
    const next = await this.playerVisual(this.car(previewId ?? this.save.data.settings.carId), detail);
    if (token !== this.menuLoad) {
      next.dispose();
      return;
    }
    this.menuVisual?.dispose();
    if (this.menuVisual) this.renderer.scene.remove(this.menuVisual.root);
    this.menuVisual = next;
    setSharp(next.root);
    this.renderer.scene.add(next.root);
    if (this.studio) {
      next.update(next.frontTyreX, 0, 0, 0, 0, 0);
      next.setGarage(true);
      // Centre the body on the turntable: the model origin is not the middle of the car.
      this.studioX = next.frontTyreX - visibleCentreX(next.root);
      // The shop spot casts the car's shadow onto the turntable.
      next.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !(m.material as THREE.Material).transparent) m.castShadow = true;
      });
      next.update(this.studioX, 0, 0, 0, 0, 0);
    } else next.update(-6, LANE_Z.player, 0, 0, 0, 0);
  }

  /** Home, showroom and garage share the shop: the car side-on on the lit turntable. */
  private studio = false;
  private pitchVis: number[] = [];
  private studioX = 0;
  private async enterStudio(previewId?: string) {
    this.studio = true;
    this.track.group.visible = false;
    this.renderer.setStage('garage');
    this.renderer.blurPx = 0;
    await this.showMenuCar(previewId, this.renderer.quality === 'low' ? 'race' : 'garage');
  }

  /** Back to the strip for a race. */
  private toTrack() {
    this.studio = false;
    this.track.group.visible = true;
    this.renderer.setStage('track');
    this.renderer.setCenterOffset(0);
  }

  showMenu() {
    this.leaveGarage();
    if (this.renderer) this.renderer.scene.environmentRotation.y = 0;
    this.screen = 'menu';
    if (this.renderer) this.renderer.blurPx = 0;
    this.audio.stopEngines();
    this.clearRace();
    this.garageCam.drift = false;
    this.garageCam.focus('profile');
    void this.enterStudio();
    // The car idles quietly on the turntable.
    { const e = this.car(this.save.data.settings.carId).engine; this.audio.recordingRefs = { idle: e.idleRpm, boost: Math.round(e.redlineRpm * 0.6) }; }
    this.audio.setEngines([this.car(this.save.data.settings.carId).engine.cylinders], false);
    const car = this.car(this.save.data.settings.carId);
    const st = this.playerStats(car.id);
    const daily = this.daily();
    this.ui.replaceChildren(menuScreen(this.save.data, {
      car, real: this.realModels.has(car.id), whp: st.whp, et: st.et, sixty: st.sixty, trap: st.trap,
      daily: { text: daily.text, reward: economyJson.daily, done: this.save.data.dailyDone === daily.date },
      recording: { name: this.recordingName, error: this.audio.recordingError },
      next: this.nextRace(),
    }, {
      onCareer: () => this.showCareer(false),
      onRaceNext: (id) => void this.startRace({ kind: 'career', racer: id }),
      onTutorial: () => { this.save.data.settings.tutorialDone = false; void this.save.save(); },
      onQuick: () => this.showCareer(true),
      onTest: () => void this.startRace({ kind: 'test' }),
      onDaily: () => void this.startRace({ kind: 'daily' }),
      onGarage: () => void this.showGarage(),
      onCars: () => this.showCars(),
      onSettings: (patch) => {
        if (patch.freeParts !== undefined) {
          Object.assign(this.save.data.settings, patch);
          void this.save.save();
          this.showMenu();
          return;
        }
        Object.assign(this.save.data.settings, patch);
        if (patch.engineSound) this.audio.useRecording = patch.engineSound === 'recording';
        if (patch.quality) {
          this.save.data.settings.qualityPicked = true;
          this.renderer.setQuality(patch.quality);
        }
        this.updateDev();
        void this.save.save();
      },
      onRecording: async (file) => {
        const bytes = await file.arrayBuffer();
        await this.store.set('engineRecording', { name: file.name, bytes });
        this.recordingName = file.name;
        await this.audio.setRecordingFile(bytes);
        this.save.data.settings.engineSound = 'recording';
        this.audio.useRecording = true;
        void this.save.save();
        this.showMenu();
      },
      onExport: () => this.exportSave(),
      onImport: (f) => void this.importSave(f),
    }));
    this.updateDev();
  }

  /** Stats of the player's car as built: peak wheel power and a clean-run estimate. Cached per build. */
  private statCache = new Map<string, { whp: number; et: number | null; sixty: number | null; trap: number | null }>();
  private playerStats(carId: string) {
    const car = this.car(carId);
    const b = this.carSave(carId).build;
    const key = carId + JSON.stringify([b.parts, b.maps[b.activeMap], b.health]);
    let st = this.statCache.get(key);
    if (!st) {
      const t = compileBuild(car, b).tune;
      const slip = runPass(car, t, { warmTires: true, brakeBoostS: 1.5, nitrous: t.nitrousKw > 0 }).slip;
      st = { whp: kwToHp(runDyno(car, t).peakWheelKw), et: slip.quarterS, sixty: slip.sixtyFtS, trap: slip.quarterKmh };
      this.statCache.set(key, st);
    }
    return st;
  }

  private rivalEt = new Map<string, number | null>();
  private dialIn(r: RacerDef): number | null {
    if (!this.rivalEt.has(r.id)) {
      const car = this.car(r.car);
      const t = compileBuild(car, racerBuild(r)).tune;
      this.rivalEt.set(r.id, runPass(car, t, { warmTires: true, brakeBoostS: 1.5, nitrous: t.nitrousKw > 0 }).slip.quarterS);
    }
    return this.rivalEt.get(r.id)!;
  }

  /** Today's challenge, scaled to the car you drive. */
  private daily() {
    const car = this.car(this.save.data.settings.carId);
    const st = this.playerStats(car.id);
    return dailyChallenge(today(), { sixtyS: st.sixty ?? 2.5, quarterS: st.et ?? 18, trapKmh: st.trap ?? 120, gears: car.gearbox.ratios.length });
  }

  /** One line under the Career button: who is next. */
  /** The next career race: first unbeaten racer in the open crew, then its boss. */
  private nextRace() {
    const p = this.save.data.career;
    for (const [i, crew] of CAREER.crews.entries()) {
      if (!crewOpen(p, i) || p.bosses.includes(crew.id)) continue;
      const r = crew.racers.find((x) => !(p.wins[x.id] ?? 0));
      const racer = r ?? crew.boss;
      return {
        racerId: racer.id, name: racer.name, crew: crew.name, car: this.car(racer.car).name, quote: racer.lines.before,
        their: this.dialIn(racer), prize: racePrize(economyJson, crew, !r, true, p.wins[racer.id] ?? 0), boss: !r,
      };
    }
    return null;
  }

  private money(n: number) {
    return `${PARTS.currency}${Math.round(n).toLocaleString('en-US')}`;
  }

  showCareer(quick: boolean) {
    this.screen = 'career';
    const p = this.save.data.career;
    this.ui.replaceChildren(careerScreen({
      progress: p, quick, cars: this.cars, money: (n) => this.money(n),
      prize: (crew, r, boss) => racePrize(economyJson, crew, boss, true, p.wins[r.id] ?? 0),
      dialIn: (r) => this.dialIn(r),
      yourEt: this.playerStats(this.save.data.settings.carId).et,
      onRace: (id) => void this.startRace({ kind: quick ? 'quick' : 'career', racer: id }),
      onBack: () => this.showMenu(),
    }));
  }

  showCars() {
    this.screen = 'cars';
    this.garageCam.drift = false;
    this.garageCam.focus('profile');
    if (!this.studio) void this.enterStudio();
    const d = this.save.data;
    this.ui.replaceChildren(carsScreen({
      cars: this.cars, owned: d.owned, progress: d.career, current: d.settings.carId, realModels: this.realModels,
      cash: d.cash, free: d.settings.freeParts, money: (n) => this.money(n),
      onPreview: (id) => void this.showMenuCar(id),
      onBuy: (id) => {
        const def = CAREER.cars[id];
        if (!def || !carUnlocked(d.career, id)) return 'Locked.';
        if (d.owned.includes(id)) return null;
        if (!this.save.spend(def.price)) return `Not enough cash: ${this.money(def.price)} needed.`;
        d.owned.push(id);
        void this.save.save();
        return null;
      },
      onDrive: (id) => {
        d.settings.carId = id;
        void this.save.save();
        this.showMenu();
      },
      onBack: () => this.showMenu(),
    }));
  }

  /** Garage: studio stage, orbit camera, the car on the turntable. */
  async showGarage() {
    this.audio.stopEngines();
    this.clearRace();
    const car = this.car(this.save.data.settings.carId);
    this.carSave(car.id);
    this.showLoading('Opening the garage');
    this.garageCam.drift = true;
    await this.enterStudio();
    this.hideLoading();
    if (!this.menuVisual) return;
    const vis = this.menuVisual;
    this.screen = 'garage';
    // Car centred on the turntable.
    vis.update(this.studioX, 0, 0, 0, 0, 0);
    vis.setGarage(true);
    const p = this.save.data.career;
    const nextBoss = CAREER.crews.find((c) => !p.bosses.includes(c.id))?.boss;
    const ctrl = new GarageController(car, this.save, vis, this.garageCam, this.audio, () => void this.save.save(),
      tier(p), nextBoss ? `Beat ${nextBoss.name} to unlock.` : '');
    this.garageView = garageScreen(ctrl, () => this.showMenu(), () => void this.startRace({ kind: 'test' }));
    this.ui.replaceChildren(this.garageView.el);
    this.updateDev();
  }

  private leaveGarage() {
    if (!this.garageView) return;
    this.garageView.dispose();
    this.garageView = null;
    this.audio.stopEngines();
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

  private loadingEl: HTMLElement | null = null;
  /** Dims the screen with a spinner while models load, so taps do not land on a screen that is going away. */
  private showLoading(text: string) {
    this.hideLoading();
    this.loadingEl = h('div.loading', { role: 'status', 'aria-live': 'polite' }, h('div', {}, h('div.spin'), h('div.ltext', {}, text)));
    document.body.append(this.loadingEl);
  }

  private hideLoading() {
    this.loadingEl?.remove();
    this.loadingEl = null;
  }

  async startRace(mode: RaceMode) {
    this.renderer.setCenterOffset(0);
    this.pitchVis = [];
    this.showLoading(mode.kind === 'test' || mode.kind === 'daily' ? 'Heading to the strip' : 'Rolling to the lanes');
    this.mode = mode;
    const found = mode.kind === 'career' || mode.kind === 'quick' ? findRacer(mode.racer) : null;
    if (found && mode.kind === 'career') {
      // Guard against stale screens: the crew must be open and, for a boss, the racers beaten.
      const p = this.save.data.career;
      if (!crewOpen(p, found.index) || (found.boss && !bossOpen(p, found.crew))) { this.hideLoading(); return; }
    }
    this.clearRace();
    if (this.menuVisual) {
      this.renderer.scene.remove(this.menuVisual.root);
      this.menuVisual.dispose();
      this.menuVisual = null;
    }
    this.leaveGarage();
    this.toTrack();
    const s = this.save.data.settings;
    const playerCar = this.car(s.carId);
    const compiled = compileBuild(playerCar, this.carSave(playerCar.id).build);
    const playerTune: Tune = compiled.tune;
    this.playerSound = compiled.sound;
    const lanes: LaneSetup[] = [{ car: playerCar, tune: playerTune, name: 'You' }];
    this.rival = found?.racer ?? null;
    let rivalVisuals = new Set<string>();
    if (this.rival) {
      const rc = this.car(this.rival.car);
      const rb = compileBuild(rc, racerBuild(this.rival));
      rivalVisuals = rb.visuals;
      lanes.push({ car: rc, tune: rb.tune, ai: this.rival.skill, name: this.rival.name });
    }
    this.race = new Race(lanes, (Date.now() & 0xffff) + 1);
    this.eventCursor = 0;
    this.slipShownAt = null;
    const rivalLivery = (r: RacerDef): Livery => ({
      ...defaultLivery(paintFor(r.car)), paint: { color: r.paint, finish: 'metallic' }, number: r.number, sponsors: true,
      numberColor: r.paint === '#121316' ? '#e9eaec' : '#121316',
    });
    this.visuals = await Promise.all(lanes.map(async (l, i) => {
      if (i === 0) return this.playerVisual(l.car, this.renderer.quality === 'low' ? 'race' : 'garage');
      const lv = rivalLivery(this.rival!);
      const v = await this.visualFor(l.car, lv, this.realModels.has(l.car.id) ? undefined : 0x6f6f78);
      if (!v.isPlaceholder) v.applyLivery(lv, rivalVisuals);
      return v;
    }));
    for (const v of this.visuals) {
      setSharp(v.root);
      this.renderer.scene.add(v.root);
    }
    this.prevX = this.race.lanes.map((l) => l.vehicle.state.x);
    this.wheelAngle = this.race.lanes.map(() => [0, 0]);
    this.audio.recordingRefs = { idle: playerCar.engine.idleRpm, boost: Math.round(playerCar.engine.redlineRpm * 0.6) };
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
      goal: mode.kind === 'daily' ? `Daily: ${this.daily().text}` : undefined,
      onQuit: () => this.showMenu(),
      onStage: () => this.race?.endBurnout(),
    }, this.controls);
    this.ui.replaceChildren(this.hud.el);
    this.hideLoading();
    if (!this.save.data.settings.tutorialDone) {
      this.ui.append(tutorialOverlay(() => { this.save.data.settings.tutorialDone = true; void this.save.save(); }));
    }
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
          this.audio.launchHit();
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
      title: rivalLane ? (won ? 'You win' : 'You lose') : this.mode.kind === 'daily' ? 'Daily challenge' : 'Test and Tune',
      won,
      you: { name: 'You', car: you.setup.car.name, slip: you.timer.slip },
      rival: rivalLane && this.rival ? {
        name: this.rival.name, car: rivalLane.setup.car.name, slip: rivalLane.timer.slip,
        build: describeBuild(racerBuild(this.rival), kwToHp(runDyno(rivalLane.setup.car, rivalLane.setup.tune).peakWheelKw)),
        quote: won ? this.rival.lines.lose : this.rival.lines.win,
      } : null,
      best,
      newBest,
      why: explainResult(you, rivalLane, !!won),
      payout: this.payout,
      wear: this.wear,
      notes: this.notes,
      money: (n) => `${PARTS.currency}${Math.round(n).toLocaleString('en-US')}`,
      onAgain: () => void this.startRace(this.mode),
      onGarage: () => void this.showGarage(),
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
    this.notes = [];
    if (!you.timer.started) return;
    const slip = you.timer.slip;
    const perfect = you.vehicle.state.shiftLog.filter((sh) => sh.grade === 'perfect').length;
    const mode = this.mode;
    if (mode.kind === 'career' && this.rival) {
      const f = findRacer(this.rival.id)!;
      const p = this.save.data.career;
      const prev = p.wins[this.rival.id] ?? 0;
      if (won || !slip.redLight) {
        this.payout.push({ label: won ? (prev ? 'Rematch win' : 'Win') : 'Race', amount: racePrize(E, f.crew, f.boss, !!won, prev) });
      }
      if (perfect) this.payout.push({ label: `${perfect} perfect shift${perfect > 1 ? 's' : ''}`, amount: perfect * E.perfectShift });
      if (won) {
        p.wins[this.rival.id] = prev + 1;
        if (!prev && !f.boss && bossOpen(p, f.crew)) this.notes.push(`${f.crew.boss.name} will race you now.`);
        if (f.boss && !p.bosses.includes(f.crew.id)) {
          p.bosses.push(f.crew.id);
          this.notes.push(`${f.crew.name} crew beaten. ${f.racer.unlockText ?? ''}`);
          const next = CAREER.crews[f.index + 1];
          if (next) this.notes.push(`The ${next.name} crew is open.`);
        }
      }
    }
    if (mode.kind === 'daily') {
      const c = this.daily();
      const met = dailyMet(c, {
        redLight: slip.redLight, reactionS: slip.reactionS, sixtyS: slip.sixtyFtS, quarterS: slip.quarterS, trapKmh: slip.quarterKmh,
        perfect, shifts: you.vehicle.state.shiftLog.length,
      });
      if (met && this.save.data.dailyDone !== c.date) {
        this.save.data.dailyDone = c.date;
        this.payout.push({ label: 'Daily challenge', amount: E.daily });
      } else if (!met) this.notes.push(`Daily challenge not met: ${c.text}`);
    }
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
    if (race && (this.screen === 'race' || this.screen === 'slip')) {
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
    } else if (this.studio && this.menuVisual) {
      this.garageCam.update(dt);
      this.garageView?.update(dt);
      if (!this.garageView) {
        const e = this.car(this.save.data.settings.carId).engine;
        this.audio.update([{ rpm: e.idleRpm + Math.sin(now * 0.004) * 12, load: 0, turbo: 0, limiter: false, pan: 0, volume: 0.32 }]);
      }
      const v = this.menuVisual;
      v.update(this.studioX, 0, 0, 0, 0, Math.sin(now * 0.07) * 0.0012);
      v.updateLights(this.renderer.camera, false, 0.3);
      this.centreOnStage();
    } else if (this.menuVisual) {
      this.director.update(dt, { x: -6, z: LANE_Z.player, v: 0 }, null);
      this.menuVisual.update(-6, LANE_Z.player, 0, 0, 0, Math.sin(now * 0.07) * 0.0012);
      this.menuVisual.updateLights(this.renderer.camera, false);
      this.centreOnStage();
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
      // Shown spin is capped: past ~13 rad/s the eye (and a 60 Hz screen) would see spokes strobe backwards,
      // so the rim keeps a believable slow turn and the blur disc carries the speed.
      const cap = (w: number) => Math.sign(w) * Math.min(Math.abs(w), 13);
      wa[0] = (wa[0]! + cap(s.wheelOmega) * dt) % (Math.PI * 2);
      wa[1] = (wa[1]! + cap(s.v / r) * dt) % (Math.PI * 2);
      vis.setWheelSpeed(s.wheelOmega, s.v / r);
      // A soft idle rumble (a fixed slow wobble; the old firing-frequency shake aliased into jitter on 60 Hz screens).
      const idleShake = s.v < 0.5 ? Math.sin(performance.now() * 0.001 * Math.PI * 2 * 7) * 0.0011 * (1.2 - s.load) : 0;
      // Body pitch eased toward the sim value: squat and settle read smoothly instead of stepping with each tick.
      const pv = this.pitchVis[i] ?? s.pitch;
      this.pitchVis[i] = pv + (s.pitch - pv) * (1 - Math.exp(-dt * 14));
      vis.update(x - vis.frontTyreX, z, wa[0]!, wa[1]!, this.pitchVis[i]!, idleShake);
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
        // The drag voice is the race's headline sound: the player's car sits higher in the mix.
        volume: i === 0 ? (this.save.data.settings.engineSound !== 'stock' ? 0.95 : 0.75) : Math.min(0.6, 3.5 / Math.max(3, dist)),
        drag: i === 0 && this.save.data.settings.engineSound === 'drag',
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
    // The camera follows the SAME interpolated position the car is drawn at. Following the raw sim value
    // (120 Hz, 1-3 steps per frame) made the car jitter on screen against the camera.
    const lerpX = (i: number) => this.prevX[i]! + (race.lanes[i]!.vehicle.state.x - this.prevX[i]!) * alpha;
    const px = lerpX(0) - (this.visuals[0]?.frontTyreX ?? 2.7);
    const rx = race.lanes[1] ? lerpX(1) - (this.visuals[1]?.frontTyreX ?? 2.7) : null;
    this.director.update(dt, { x: px, z: LANE_Z.player, v: player.v }, rx);
    // Floodlight reflections slide over the paint as the car runs down the strip.
    this.renderer.scene.environmentRotation.y = -px * 0.012;
    // No background motion blur: the picture stays sharp at speed (it also halved the background's
    // resolution). Speed reads from the camera's slight field-of-view kick instead.
    this.renderer.blurPx = 0;
    // A camera-side spotlight follows the car so its paint, lights and wheels stand out on the night strip.
    this.renderer.aimCarLight(this.renderer.camera.position, new THREE.Vector3(px + 2.2, 0.8, LANE_Z.player));
  }

  /** Put the car in the middle of the free area (.stage) of the current screen, not of the whole screen. */
  private centreOnStage() {
    const el = document.querySelector('#ui .stage');
    const r = el ? viewRect(el) : null;
    if (!r || r.width <= 0) return this.renderer.setCenterOffset(0);
    this.renderer.setCenterOffset(r.left + r.width / 2 - viewSize().w / 2, r.top + r.height / 2 - viewSize().h / 2);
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

/** Middle of the car along its length, from visible meshes only (the hidden headlight beam and pools would skew it). */
function visibleCentreX(root: THREE.Object3D): number {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    if (m.material && (m.material as THREE.Material).transparent && (m.material as THREE.Material).depthWrite === false) return;
    m.geometry.computeBoundingBox();
    tmp.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
    box.union(tmp);
  });
  return box.isEmpty() ? 0 : (box.min.x + box.max.x) / 2;
}
