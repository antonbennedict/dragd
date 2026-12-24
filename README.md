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
| `node tools/shots/garage.mjs` | Walk through the garage in mobile WebKit and save screenshots |
| `node tools/shots/fitment.mjs` | Close-ups of every visible part on the model (intercooler, cage, exits, hood, tyres, calipers, tips, cargo) |
| `npm run report` | Dev reports: power, ET and stress for Stage 1–3 and maxed builds (`CAR=<id>`), every career rival's dial-in, and the cheapest build that beats each boss |
| `node tools/shots/career.mjs` | Career, quick race, car lot, garage locks and daily challenge with a mid-career save |

Keyboard (desktop): **W/↑** gas, **S/↓** brake (line-lock in the burnout), **E/Space/→** shift up, **Q/←** shift down, **N** nitrous.

## Play

**https://antonbennedict.github.io/dragd/**

On iPhone: open it in **Safari**, tap **Share > Add to Home Screen > Add**, then open **Drag Diesel** from the Home Screen once while online and wait for **Ready to play offline**. After that it runs with no connection.

Publish a new version with `npm run deploy` (builds and pushes `dist/` to the `gh-pages` branch). Only models whose licence allows sharing (see `data/models.json`) may be in `public/cars/` when you deploy.

## Install from your PC instead (private, offline)

The game is served from this PC over your own Wi-Fi only, so the licensed car model never goes on the internet.

1. PC and iPhone on the same Wi-Fi. On the PC: `npm run phone` (allow Node on private networks if Windows Firewall asks). Leave it running while you install.
2. **First time only, trust this PC.** In iPhone Safari open `https://<PC address>:5443/drag-diesel.crt` (the script prints the exact address). If Safari warns, tap **Show Details** > **visit this website**. Tap **Allow** to download the profile.
3. iPhone **Settings > General > VPN & Device Management** > **Drag Diesel (this PC)** > **Install**.
4. **Settings > General > About > Certificate Trust Settings** > turn **Drag Diesel (this PC)** on.
5. In Safari open `https://<PC address>:5443/`, then **Share > Add to Home Screen > Add**.
6. Open **Drag Diesel** from the Home Screen once while the PC is still running, and wait for **Ready to play offline**. From then on it plays with no PC and no internet.

Updating: run `npm run phone` again and open the Home Screen app while on the same Wi-Fi; it downloads the new build in the background and uses it from the next launch. If the PC's Wi-Fi address changes, the script makes a new certificate: repeat steps 2 to 4.

Your save lives inside the Home Screen app (separate from Safari). Use **Settings > Export** now and then.

Race flow: **Burnout** (hold Brake + Gas until the tyre bar is in the green, then **Stage**) → **creep** in with light Gas taps until both small top bulbs light → **hold Brake + Gas** on the tree to build boost → let go of Brake on green → shift on the green mark of the tach (manual mode) → read the timeslip.

HTTPS matters: on a plain `http://` LAN address Safari turns off the AudioWorklet, so the engine would be silent.

Not testable yet without real hosting: Add to Home Screen + offline play. The service worker needs a trusted certificate. That comes with the Cloudflare setup when you say deploy.

## Career (Phase 4)

Menu → **Career**. Five crews; beat the four racers in a crew to call out its boss. A boss win opens the next crew, puts new cars on sale (**Change car** on the menu) and unlocks higher part levels, ECU stages and pro maps. Each racer card shows how fast they run clean and how fast your car runs, so you know when to go back to the garage. First wins pay in full; rematches pay less.

- **Quick race**: anyone from the crews you have reached. No prize money; parts still wear.
- **Test and Tune**: solo runs with a timeslip.
- **Daily challenge**: one goal a day, scaled to the car you drive, paid once.

Rivals, payouts and unlocks live in `data/career.json` and `data/economy.json`.

## Garage (Phase 3)

Menu → **Garage**. Tabs:

- **Parts**: pick a group, a part, then a level. Before you buy you see power, torque, weight, estimated 1/4 and any new warnings. Owned levels can be swapped back for free.
- **ECU**: three maps per car. Easy mode is Stock or Stage 1–3 (Stage 2 and 3 need parts) and never pushes a part past its warning line. Pro mode gives you every slider, including past the limits.
- **Dyno**: run a pull on any map, with or without nitrous. Gray is the previous pull (or the stock car), amber is this one.
- **Look**: paint, two-tone, wrap, number and stickers, rim colour, ride height and camber, tint and headlights, exhaust exit. Preview is free; **Apply** charges for what changed.
- **Repair**: health of the six components and what is stressing them. Only parts marked **Over** wear, once per run, and repairs cost cash.

Hold **Rev** to free-rev the engine. For testing, set **Parts: Free (testing)** in the menu so nothing costs cash. Tuning values live in `data/parts.json`, `data/looks.json` and `data/economy.json`.

## Car models

Raw downloads go in `assets-raw/<car_id>/` (git-ignored). Each car has an entry in `data/models.json`: source file, triangle budgets, paint, a map from the model's material names to the contract names (`paint`, `glass`, `chrome`, `plastic`, `rubber`, `rim`, `light`...), and `supports`: the looks and visible parts that were checked on that model (run `tools/shots/fitment.mjs` and look before adding one). Then:

```
set BLENDER="C:\Program Files\Blender Foundation\Blender 5.0\blender.exe"
%BLENDER% -b --factory-startup -P tools/blender/clean_car.py -- --car fortuner_1kd
%BLENDER% -b --factory-startup -P tools/blender/preview.py -- public/cars/fortuner_1kd/race.glb shots/fortuner
node tools/pack-car.mjs fortuner_1kd
```

A model that already comes part-structured (named wheels, separate hood, bumpers, doors, side steps, like the Fortuner 1st gen in `assets-raw/fortuner_1kd/gen1/`) uses `tools/blender/import_structured.py` instead of `clean_car.py`: it keeps the pieces the garage shows or hides, joins the rest into one body, turns the car nose to +X, pulls the window glass into its own node, drops suspension, cameras and FX empties, and maps materials (its config is the `structured` block in `data/models.json`). Then pack as usual:

```
%BLENDER% -b --factory-startup -P tools/blender/import_structured.py -- --car fortuner_1kd
node tools/pack-car.mjs fortuner_1kd
```

For downloaded models, the first step (`clean_car.py`) cleans, splits wheels/lights/glass, decimates (race 110k / garage 200k triangles) and caps textures. The second renders QA images (before packing: Blender cannot read Meshopt files). The third applies Meshopt compression. Read `public/cars/<id>/report.json`: wheelbase, track, overhangs, unmapped materials, warnings. A car without `public/cars/<id>/race.glb` shows as a gray **PLACEHOLDER**.

## Night environment (optional HDRI)

Drop an equirectangular `.hdr` at `public/env/night_strip.hdr` and it replaces the built-in procedural night sky for reflections. Without it the game uses the procedural one.

## Layout

- `src/sim/`: pure TypeScript physics and race logic. No Three.js, DOM or audio imports (`tools/check-sim-imports.mjs` enforces this).
- `src/render/`, `src/audio/`, `src/ui/`, `src/game/`: everything you see and hear.
- `src/platform/`: storage, audio session, lifecycle behind small interfaces (for Capacitor later).
- `data/`: every tuning value. `cars.json` specs with sources and labeled estimates, `physics.json` constants, `calibration.json` fitted estimates, `rivals.json`, `builds/` reference builds.
