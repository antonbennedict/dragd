# Drag Diesel: Build Plan (Phase 0 draft)

Status: **draft for approval**. No game code yet.
Source brief: `DIESEL_DRAG_PROMPT.md`. Setup: **iPhone 11 or newer** (you confirmed), iOS 26, Windows PC with no Mac, no 3D models yet.

---

## 1. Where I'd push back before we start

| Brief says | Concern | Suggestion |
|---|---|---|
| Private URL with access protection, installed as a Home Screen PWA | The installed app has its **own cookie jar**, separate from Safari. A login wall (such as Cloudflare Access) has to be passed *inside* the installed app, and the service worker's asset download needs that cookie. When the session expires, updates fail until you log in again. | Plan on **Cloudflare Pages + Cloudflare Access** (free Zero Trust tier, one email allowed, one-time PIN login). Set a long session. All assets get cached on first launch, so the game keeps working offline after the session expires. I'll confirm the free tier limits in Phase 0 before recommending it for sure. |
| Motion blur on the background, not on the cars | A full-screen velocity blur pass costs a lot on a phone with two cars and smoke. | Do it cheaply: blur the track, barriers, and crowd with a directional blur on their own layer (or a scrolling, stretched texture at speed), and draw the cars sharp on top. |
| 60 fps with full smoke, HDRI, bloom, and shadows | Each part is fine alone. Together they need a firm budget on an iPhone 12. | Frame budget per system (below), automatic quality drop, and half-res smoke by default on A14 chips. |
| Real cars with real brand names | Fine for a private, personal game. Using brand names and likenesses would be a problem if it is ever shared or sold. | Keep each car's display name and badge in `cars.json` so they can be renamed later without code changes. |
| "Commit after each working step" | `C:\dragdgame` is not a git repo yet. | `git init` at the start of Phase 1, with `.gitignore` for `assets-raw/` and licensed GLBs. Licensed files must never go into a public remote. |
| Web fonts | An offline PWA can't rely on Google Fonts at runtime. | Self-host the font files and precache them. |

Nothing in the brief is impossible on iOS 26 Safari. The two parts most likely to fail are hosting/auth and the smoke + render budget. Both get checked early.

---

## 2. Folder structure

```
dragdgame/
├─ PLAN.md  ASSETS.md  RISKS.md  README.md
├─ data/                      # all tuning lives here, no magic numbers in code
│  ├─ cars.json               # specs + source link per car, estimates labeled
│  ├─ engines.json            # torque curves, redline, cylinders, firing order
│  ├─ turbos.json  parts/*.json  ecu-maps.json
│  ├─ rivals.json  crews.json  economy.json
│  └─ tracks.json  quality-presets.json
├─ assets-raw/                # YOU drop purchased files here (git-ignored)
├─ assets/                    # cleaned GLB (Meshopt) + KTX2, HDRI, audio, flipbooks
├─ tools/blender/             # Blender Python: clean, rename, scale, export, validate
├─ tools/validate-model.ts    # checks node + material contract, lists what's missing
├─ src/
│  ├─ sim/                    # PURE TypeScript physics, no Three.js imports
│  │  ├─ engine.ts turbo.ts fuel.ts gearbox.ts tire.ts chassis.ts aero.ts
│  │  ├─ vehicle.ts           # composes the above, steps at 120 Hz
│  │  ├─ driver.ts            # player input OR AI (reaction, shift accuracy)
│  │  └─ race.ts              # tree, staging, timing, timeslip
│  ├─ render/                 # Three.js: scene, car rig, cameras, smoke, track, post
│  ├─ audio/                  # Web Audio graph, AudioWorklet synth, sample crossfade
│  ├─ ui/                     # plain HTML/CSS screens + HUD
│  ├─ game/                   # modes, career, economy, save model
│  ├─ platform/               # interfaces: Storage, Audio session, Haptics, Lifecycle
│  │  └─ web/                 # IndexedDB, audioSession, visibility (Capacitor later)
│  └─ main.ts
├─ tests/
│  ├─ calibration.test.ts     # quarter-mile targets ±4%, tuned 1KD 12.6–13.2 s
│  └─ sim/*.test.ts
├─ public/  (manifest, icons, service worker)
└─ vite.config.ts  tsconfig.json (strict)
```

Rule: `src/sim` cannot import from `render`, `audio`, or `ui`. A lint rule enforces this. Tests run the sim headless in Node with Vitest.

---

## 3. Architecture in one picture

```
Input (touch) ─┐
AI driver ─────┼─► Sim @120 Hz fixed step (pure TS) ─► SimState snapshot
               │        engine → turbo → fuel/AFR → gearbox → tires → chassis
               │                                   │
               │          interpolated per frame   ▼
               └──────────────────────  Render (Three.js, rAF)   Audio (rpm, load, boost, AFR)
                                        Smoke (AFR, slip)        HUD (rpm, boost, EGT, speed)
```

The sim outputs the values that drive the signature features: **AFR → exhaust smoke density, wheel slip → tire smoke, turbo shaft speed → whistle, load → engine sound layer**. Smoke and sound come from the physics, not from scripted animations.

---

## 4. Phases (from the brief, broken into steps)

### Phase 0: Plan and assets (now)
- [x] Plan, folder structure, architecture (this file)
- [x] UI design direction (section 6)
- [x] Risk list draft (section 7)
- [x] `data/cars.json`: all 12 cars with sources. Estimated fields are listed per car.
- [x] `ASSETS.md`: model candidates (opened vs. not opened kept separate), audio, phone recording guide, hosting
- [x] Hosting check: Cloudflare Pages + Access free tier confirmed (50 users, 1-month session, 25 MiB per file)
- [x] `RISKS.md`
- **Stop for approval**

### Phase 1: Physics and race feel: BUILT, waiting for your phone test
- [x] Vite + TS strict + Vitest, git, PWA shell (manifest, icons, basic service worker), rotate screen, Tap to Start
- [x] Sim: air/fuel-limited diesel, turbo lag, smoke limiter, AFR → smoke/EGT, torque converter + lockup, manual clutch, tyre slip + temperature, weight transfer, pitch
- [x] Calibration tests: 6 stock cars within 4%, 1KD reference build 12.6–13.2 s, remap alone never a 10 s car
- [x] Race flow: burnout → stage → tree → launch → shift grading → nitrous (demo kit) → timeslip with best-run compare and "why you lost"
- [x] Controls ≥ 56 px, manual/auto shifting, gauges (rpm, boost, EGT, speed), dev overlay, auto quality drop
- [x] Real Fortuner 1st-gen model (your download) loaded; every other car is a gray PLACEHOLDER
- [x] Synth engine sound (firing frequency + clatter + turbo whistle + compressor flutter)
- [x] Mobile WebKit screenshots reviewed and fixed (camera wall, backwards model, lamp colours, smoke blobs, tyre meter)
- [ ] Your iPhone test: feel, controls, sound, frame rate

### Phase 2: One perfect race (in progress, waiting for your look check)
- [x] Config-driven model pipeline (`data/models.json`): material mapping, wheels/lights/glass split, smooth decimation (110k race / 200k garage), Meshopt (race 1.6 MB), QA renders
- [x] Fortuner 1st gen: clearcoat metallic paint with flake, chrome, rims, rubber, tinted glass, lit lamps
- [x] Night lighting: procedural floodlit environment (HDRI drop-in supported), key + rim light, ACES
- [x] Contact shadow, headlight glow (bloom on lights only), headlight pool on the asphalt
- [x] Background-only motion blur; squat, shift pitch and idle shake from the sim
- [x] Smoke: instanced flipbook, AFR-driven exhaust, slip-driven tyre smoke, shift puffs, soft ground contact, pole-light tint
- [x] Sound: synth engine plus gear whine, tyre squeal, wind, nitrous hiss, crowd, cold start, compressor flutter
- [ ] Montero Sport 3rd gen model: **waiting for your download** (ASSETS.md 3A)
- [ ] Optional: a real night HDRI at `public/env/night_strip.hdr`
- [ ] Recorded engine layers (needs your phone recordings)
- [ ] KTX2 textures (needs KTX-Software `toktx` installed; WebP until then)
- [ ] Your verdict on iPhone: "looks real" or what still looks fake

### Phase 3: Garage and tuning: BUILT (started at your go-ahead before the Phase 2 look check)
- [x] `data/parts.json`: 35 parts in 8 groups, 2 to 5 levels each, every level changes the sim; auto-only converter, manual-only clutch, DPF delete only on DPF cars
- [x] Compiler `src/sim/build.ts`: parts + ECU map + part health → the Tune the sim runs (pure, tested)
- [x] ECU easy mode (Stock, Stage 1–3, with required parts; Stage 3 fitted to your hardware) and pro mode (9 sliders); 3 saved maps per car
- [x] Dyno: animated pull, power/torque at the wheels, before/after overlay, boost, EGT, AFR strips
- [x] Hardware ratings and stress per component (turbo, injectors, head gasket, pistons/rods, clutch/converter, transmission): OK → Close → Over; wear only when Over, then it breaks with a real effect; repairs cost cash
- [x] Before you buy: power, torque, weight, estimated 1/4 and any new warnings
- [x] Studio garage, drag to orbit, pinch to zoom, camera moves to the part
- [x] Looks: paint (gloss/metallic/pearl/matte), two-tone, 3 wraps, door number, fictional sponsor stickers, rim colour, tint, headlight colour, ride height (coilovers), camber, exhaust exit (rear / side / hood stack, smoke follows it)
- [x] Visible parts checked on the Fortuner: front-mount intercooler, roll cage, side exit, hood stack. Left out for this model (no clean parts): bumpers, hood scoop, grille, skirts, roof rack, spoiler, wheel size, tyre width
- [x] Exhaust, turbo and intake parts change the engine sound; free-rev button in the garage
- [x] Save v2 (cash, per-car builds, looks), migrates v1; export/import; placeholder payouts (Phase 4 balances them)
- [x] Tests: reference 1KD build made of real parts (375 whp, 12.70 s, nothing over its limits), easy maps never past the warning line on all 12 cars, maxed builds 10–11 s, wear → break → slower
- [ ] Your iPhone test of the garage

### Phase 4: Career: BUILT
- [x] `data/career.json`: 5 crews (Street, Provincial, Shop Wars, Pro Diesel, King of Diesel) × 4 racers + boss, all fictional, Taglish lines, paint and race numbers
- [x] Rival builds are real parts + ECU maps compiled like yours; AI only has skill (reaction, shift accuracy, brake boost, burnout, pedal, red-light chance); no rubber banding
- [x] Dial-ins: Street 20.3 → 16.9 s, Provincial 16.1 → 14.0, Shop Wars 14.1 → 11.9, Pro 11.3 → 10.3, King 10.3 → boss 9.79 s
- [x] Boss wins unlock part tiers, ECU stages, pro maps and cars; car lot to buy and switch cars (12 cars; only the Fortuner has a model)
- [x] Economy: payouts per crew, rematches 40%, bosses double, clean loss 15%, perfect shifts, personal bests; first upgrade (Stage 1, −1 s) affordable before race 1
- [x] "Why you lost" compares real tuned power, launch and driving; the rival's full build is shown after the race
- [x] Quick Race (any racer you have reached, no prize), Test and Tune, daily challenge (same for everyone that day, scaled to your car, paid once)
- [x] Save v3 (owned cars, career progress, daily), migrates v1/v2
- [x] Slick grip raised to prepped-strip levels (μ 1.8) so 9-second runs are possible at the very top; drag radials unchanged (reference test still 12.70 s)
- [x] Tests: crew order, each boss beatable with the parts unlocked by then, King boss in the 9s while easy maps are not, economy, daily challenge
- [ ] Your iPhone run through the first crews

### Phase 5: Roster and polish (in progress)
- [x] Realistic strip: concrete launch pad, wet burnout box, staging beams, rubber laydown, jersey barriers with fictional sponsor boards, catch fence, distance boards, finish gantry, tower, roofed grandstand, pits, tree line, night sky; merged meshes (≈75 draw calls on Low)
- [x] Garage is a real tuning shop (bench, pegboard, parts shelving with turbos and boxed parts, tool chest, tyre rack, 1KD on a stand, intercooler, nitrous bottles, drums, compressor, roll-up door, tube lights reflected in the paint)
- [x] Car in motion: rim motion blur with capped visible spin (no strobing), reflections that slide as the car runs, exhaust smoke from the model's real pipe, 200k model for the player car on Medium/High
- [x] More parts show on the car: carbon hood, nitrous bottles and water/meth tank in the cargo area, wider rear tyres with sidewall lettering (radials, slicks), forged wheel finish, red calipers, 3"/4" exhaust tips; garage tags parts that are VISIBLE
- [x] UI pass: line icon set, home screen with tiles and an Up next race card, settings sheet, first-race tutorial, loading overlay, shift light, pedal icons, timeslip count-up, Garage shortcut after a race, screen transitions, reduced motion respected
- [ ] Remaining 10 car models (waiting on your downloads; Montero Sport 3rd gen first)
- [ ] Sunset strip variant, download-on-unlock caching with progress bar (only matters once more models exist)
- [ ] iPhone performance pass on a real device, balance from your play-through

---

## 5. Performance budget (iPhone 11 / A13 at Medium quality, 60 fps = 16.6 ms)

| System | Budget | Notes |
|---|---|---|
| Sim (120 Hz, 2 cars) | ≤ 1.0 ms | 2 sim steps per frame, plain math |
| Render: cars + track | ≤ 7 ms | ≤ 70k tris/car in a race on iPhone 11 (100k on High), KTX2 (ASTC), ≤ 120 draw calls, contact-shadow plane instead of a shadow map |
| Smoke | ≤ 3 ms | pooled particles, soft particles, half-res by default on iPhone 11 |
| Post (tone map + bloom + bg blur) | ≤ 2.5 ms | bloom only on emissive lights layer |
| Audio | audio thread | AudioWorklet, not on the main thread |
| Headroom | ~3 ms | auto-lower quality after 3 s below target |

Download: first load ≤ 100 MB (2 cars ~15–25 MB each, 1 HDRI, 1 track, core audio). Other cars download on unlock.

---

## 6. UI design direction

Generated with ui-ux-pro-max (style match: HUD/telemetry, immersive). I adjusted its output to fit the brief: it suggested neon glow, a blue accent, and monospace type, which conflicts with "no generic neon" and "clean condensed type".

- **Surfaces:** carbon black `#0B0B10`, panel `#16161B` with a subtle carbon-weave texture, 1 px hairline borders `#2A2A31`
- **One accent:** diesel amber `#FFB020` (turbo glow, active state, primary button). Red `#EF4444` only for warnings, red light, and damage. Green only on the tree and "perfect shift".
- **Type:** Barlow Condensed (numbers, headings, gauges, use tabular figures) + Barlow (labels). Self-hosted.
- **Layout:** landscape only, car centered as the hero, panels at the left/right edges inside safe areas. Race HUD: gauges bottom center, gas/nitrous at bottom right, brake/shift at bottom left. All targets ≥ 56 px with ≥ 8 px gaps.
- **Icons:** custom SVG line icons (Lucide-style stroke), no emoji
- **Motion:** 150–300 ms UI transitions, no decorative scanning or blinking. Numbers count up on the timeslip and dyno.
- **Accessibility:** text contrast 4.5:1, shift grade shown as text + color (not color alone), reduced-motion respected for UI (not for the race camera)

---

## 7. Risk list (draft → `RISKS.md` once approved)

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | No suitable models exist for some cars (e.g. Montero Sport 2nd gen, Patrol Y61 at good quality) | Car can't ship looking real | ASSETS.md flags gaps early. Fallback: commission one or buy a close model and modify it in Blender. |
| 2 | Model licenses forbid web use or require protection | Legal / can't host | Check every license in ASSETS.md (look for "editorial", "no real-time", "no redistribution") |
| 3 | Auth wall + PWA storage separation on iOS | Can't install or update | Test the install flow on your phone in Phase 1, before real assets exist |
| 4 | Smoke cost on A14/A15 | Under 50 fps | Half-res smoke target, particle cap per quality preset, auto-downgrade |
| 5 | Calibration: missing gear ratios or weights | Times off | Label estimates and fit the unknowns to the real ¼-mile targets in tests |
| 6 | iOS audio quirks (interruptions, silent switch, worklet suspension) | Silent game | Platform audio interface, resume on `visibilitychange`, `audioSession.type = "playback"` |
| 7 | WebGL context loss / memory pressure kills the tab | Lost progress | Save on every state change (IndexedDB), rebuild the scene on `webglcontextrestored` |
| 8 | Safari evicts data | Lost save | `storage.persist()`, export reminders, save file export |
| 9 | Synthesized diesel sound sounds fake | Personality falls flat | Record real SUVs on your phone (guide in ASSETS.md), use synthesis as fallback and for layers |
| 10 | Scope (12 cars × visual parts) | Never done | Data-driven cars, parts shown only where the model supports them, phase gates |

---

## 8. Phase 0 decisions needed (see ASSETS.md and RISKS.md)

1. **Montero Sport 2nd gen has no usable model.** Use the 3rd-gen Montero Sport as the Phase 2 second car, or keep looking (check the CGTrader listing yourself)?
2. **Pick the Fortuner 1st gen model** (my pick: ASSETS.md 1A, free) and download it into `assets-raw/fortuner_1kd/`.
3. Approve Phase 0, and I start Phase 1 (gray boxes, physics, race flow) and run `git init`.
