# Drag Diesel

Diesel SUV drag racing for iPhone (Home Screen web app). Three.js + TypeScript + Vite. See `PLAN.md`, `ASSETS.md` and `RISKS.md`.

## Commands

| Command | What it does |
|---|---|
| `npm test` | Sim boundary check + all tests (calibration, race flow, physics character) |
| `npm run build` | Type-check and production build into `dist/` |
| `npm run dev` | Local dev server (desktop browser; keyboard controls) |
| `npm run phone` | Build and serve over **HTTPS** on your Wi-Fi for iPhone testing |
| `npm run shots` | Play one race in mobile WebKit and save screenshots (needs `npx vite preview` running) |

Keyboard (desktop): **W/↑** gas, **S/↓** brake (line-lock in the burnout), **E/Space/→** shift up, **Q/←** shift down, **N** nitrous.

## Test on your iPhone (Phase 1)

1. PC and iPhone on the same Wi-Fi.
2. On the PC: `npm run phone`. It prints an address like `https://192.168.100.8:5443/`. If Windows Firewall asks, allow Node on private networks.
3. On the iPhone, open that address in **Safari**. It warns about the certificate because it is self-signed: tap **Show Details**, then **visit this website**, then **Visit Website**.
4. Turn the phone sideways, tap to start. Sound should play even with the silent switch on (iOS 17+).
5. Race flow: **Burnout** (hold Brake + Gas until the tyre bar is in the green, then **Stage**) → **creep** in with light Gas taps until both small top bulbs light → **hold Brake + Gas** on the tree to build boost → let go of Brake on green → shift on the green mark of the tach (manual mode) → read the timeslip.

HTTPS matters: on a plain `http://` LAN address Safari turns off the AudioWorklet, so the engine would be silent.

Not testable yet without real hosting: Add to Home Screen + offline play. The service worker needs a trusted certificate. That comes with the Cloudflare setup when you say deploy.

## Car models

Raw downloads go in `assets-raw/<car_id>/` (git-ignored). Each car has an entry in `data/models.json`: source file, triangle budgets, paint, and a map from the model's material names to the contract names (`paint`, `glass`, `chrome`, `plastic`, `rubber`, `rim`, `light`...). Then:

```
"C:\Program Files\Blender Foundation\Blender 5.0lender.exe" -b --factory-startup -P tools/blender/clean_car.py -- --car fortuner_1kd
node tools/pack-car.mjs fortuner_1kd
"C:\Program Files\Blender Foundation\Blender 5.0lender.exe" -b --factory-startup -P tools/blender/preview.py -- public/cars/fortuner_1kd/race.glb shots/fortuner
```

The first step cleans, splits wheels/lights/glass, decimates (race 110k / garage 200k triangles) and caps textures. The second applies Meshopt compression. The third renders QA images; run it before the pack step, because Blender cannot read Meshopt files. Read `public/cars/<id>/report.json`: wheelbase, track, overhangs, unmapped materials, warnings. A car without `public/cars/<id>/race.glb` shows as a gray **PLACEHOLDER**.

## Night environment (optional HDRI)

Drop an equirectangular `.hdr` at `public/env/night_strip.hdr` and it replaces the built-in procedural night sky for reflections. Without it the game uses the procedural one.

## Layout

- `src/sim/`: pure TypeScript physics and race logic. No Three.js, DOM or audio imports (`tools/check-sim-imports.mjs` enforces this).
- `src/render/`, `src/audio/`, `src/ui/`, `src/game/`: everything you see and hear.
- `src/platform/`: storage, audio session, lifecycle behind small interfaces (for Capacitor later).
- `data/`: every tuning value. `cars.json` specs with sources and labeled estimates, `physics.json` constants, `calibration.json` fitted estimates, `rivals.json`, `builds/` reference builds.
