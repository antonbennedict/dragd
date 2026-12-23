# ASSETS.md: models, sounds, hosting

Researched 2026-12-23. **I haven't downloaded or bought anything.** You choose, download, and drop files into `assets-raw/<car_id>/`.

## How to read this file

- **Opened**: I read the listing itself (RenderHub and 3D CAD Browser pages, or the Sketchfab API record for the model, which has the official triangle count, download flag, and license).
- **Not opened**: CGTrader blocked automated page reads (every page came back empty), so its listings are in a separate list from search results only. Please open those yourself before choosing one. I'm not vouching for their details.
- "faces" on Sketchfab = triangles.

## Budget rule (you asked me to decide)

| Tier | Limit | Why |
|---|---|---|
| Free CC-BY with clean provenance | first choice | Costs nothing; credit the author in the credits screen |
| Normal car | ≤ **US$60** | Enough for a solid mid-poly model |
| Phase 2 hero cars (Fortuner 1st gen, Montero Sport 2nd gen) | ≤ **US$130** | These set the quality bar, so they're worth paying for |
| Whole roster | ≤ **~US$400** total | Everest Bi-Turbo and Everest V6 share one body, which saves one purchase |

Prefer a **royalty-free** license over **"Editorial Use Only"**. RenderHub's car models carry an editorial restriction because of the car brand IP. That's tolerable for a private game nobody else downloads, but read the terms before buying.

## Red flags I found (read before choosing)

1. **Ripped game models re-uploaded as CC-BY.** Several free Sketchfab models say in their own description that they were "exported from a GTA SA mod" (BHP3D) or are a "Model From Nissan China" (Asadawut.Kaewma). The uploader probably doesn't own the rights, so the CC-BY label means little. I've marked these ⚠ and ranked them last.
2. **Duplicate re-uploads.** Identical triangle counts under different authors (e.g. three Terra 2020 uploads at 155,372 faces, two 2013 Fortuners at ~926,7xx) usually means one is a copy. Use the original uploader's version.
3. **Very heavy models** (1M+ triangles) need decimating to ≤100k (race) / ≤200k (garage). My Blender scripts do this, but fine detail like grilles and badges can suffer.
4. **3D CAD Browser models** list "Textures: 0, UV Mapped: No" for several cars. Paint and chrome work without UVs, but **wraps and decals need UVs**, so I'd have to unwrap the body in Blender (doable, slower).

---

## Cars

### 1. Toyota Fortuner, 1st gen (`fortuner_1kd`): PHASE 2 HERO
| # | Model | Source | Price | License | Triangles | Wheels separate? | Notes |
|---|---|---|---|---|---|---|---|
| A | [2013 Toyota Fortuner](https://sketchfab.com/3d-models/none-36ce3020b059457fa0b20fd45e0db8ae) by Tyler_Dave | Sketchfab (opened) | Free | CC Attribution | 926,791 | Check on download | **Recommended first try.** Right generation and year. Heavy, so it needs decimating. |
| B | [Toyota Fortuner 2014](https://sketchfab.com/3d-models/none-7a4c1cc884a84512a876ac14c1703cfa) by David_Holiday | Sketchfab (opened) | Free | CC Attribution | 230,931 | Check on download | Lighter. The same author's other uploads have spam descriptions, so check its quality in the 3D viewer. |
| C | [2013 Toyota Fortuner 2.5 G VNT](https://sketchfab.com/3d-models/none-2c1678caef27456ba1b0cc14680c656d) by yuanc16 | Sketchfab (opened) | Free | CC Attribution | 926,746 | — | Likely a re-upload of A |

Not opened (CGTrader, open it yourself): [SW4 Fortuner 2005–2011 3D scan](https://www.cgtrader.com/3d-models/vehicle/truck/toyota-sw4-fortuner-2005-2011-3d-scan-model), [SW4 Fortuner TRD Sportivo 2014](https://www.cgtrader.com/3d-models/car/luxury-car/toyota-sw4-fortuner-trd-sportivo-2014) (~$35 in search snippet), [Fortuner SW4 2014](https://www.cgtrader.com/3d-models/car/suv/toyota-fortuner-sw4-2014).

### 2. Mitsubishi Montero Sport, 2nd gen (`montero_4d56`): PHASE 2 HERO, ⚠ GAP
**I found no 2008–2015 model I could open.** Sketchfab searches for this generation returned nothing.
- Not opened: [CGTrader "Mitsubishi Pajero Sport 2015"](https://www.cgtrader.com/3d-models/car/suv/mitsubishi-pajero-sport-2015) (~$60 in search snippet). A 2015 Pajero Sport *could* be the late 2nd gen (2013–15 facelift) or the early 3rd gen, so check the photos: the 2nd gen has a rounder nose and horizontal tail lights.
- **My suggestion:** for Phase 2, swap the second hero car to the **3rd-gen Montero Sport (4N15)**, which has openable candidates (below), and add the 2nd gen later if a model turns up. Or pay for a custom model (usually several hundred USD, which is over budget).

### 3. Mitsubishi Montero Sport, 3rd gen (`montero_4n15`)
| # | Model | Source | Price | License | Triangles / polys | Notes |
|---|---|---|---|---|---|---|
| A | [Mitsubishi Pajero Montero Sport GT 2016](https://sketchfab.com/3d-models/none-ba368bcb1b10450a8ed0b476b4dc0d05) by zapkolenko07 | Sketchfab (opened) | Free | CC Attribution | 131,519 tris | **Recommended.** Already near the race budget. |
| B | [Mitsubishi Montero Sport](https://www.3dcadbrowser.com/3d-model/mitsubishi-montero-sport-155276) | 3D CAD Browser (opened) | Not shown (paid account) | Royalty-free | 267,458 polys | No textures, no UVs. 18 objects. |
| C | [Mitsubishi Pajero Sport 2022](https://www.renderhub.com/podshyvalov/mitsubishi-pajero-sport-2022) | RenderHub (opened) | $80 | Extended, **Editorial Use Only** | 198,997 polys | Facelift look, no PBR |

### 4. Isuzu mu-X, 2nd gen (`mux_4jj3`)
| # | Model | Source | Price | License | Triangles / polys | Notes |
|---|---|---|---|---|---|---|
| A | [2019 Isuzu Mu-x Twin Turbo Thaispec](https://sketchfab.com/3d-models/none-4a99f1bf8fd243349d717b67ac0d98c4) by win850850th | Sketchfab (opened) | Free | CC Attribution | 171,214 | ⚠ **1st-gen body** (2019), and a modified "tuned" version. Use only as a stand-in. |
| B | [Isuzu Mu-X (2020)](https://www.3dcadbrowser.com/3d-model/isuzu-mu-x-2020) | 3D CAD Browser (opened) | Not shown | Royalty-free | 1,006,799 polys | Check whether it's the new body. No UVs. |
| C | [2022 Isuzu MU-X Base Spec](https://sketchfab.com/3d-models/none-58956e0c15b246c391ba478fe8489a19) by Raysh_. | Sketchfab (opened) | Not downloadable | — | 107,878 | Right generation. Could ask the author to sell it. |

### 5. Nissan Terra (`terra_yd25`)
| # | Model | Source | Price | License | Triangles | Notes |
|---|---|---|---|---|---|---|
| A | [Nissan Terra 2020](https://sketchfab.com/3d-models/none-46727bb6f4f84df5878bed50c58a70bf) by Asadawut.Kaewma | Sketchfab (opened) | Free | CC Attribution | 155,372 | ⚠ Description says "Model From Nissan China", so provenance is unclear |
| B | [Nissan Terra](https://sketchfab.com/3d-models/none-7f68c66996984a87b4b312b7b71e083b) by sharkaccessories | Sketchfab (opened) | Not downloadable | — | 411,261 | Ask the author |

Not opened: [CGTrader Nissan Terra 2020](https://cgtrader.com/3d-models/car/suv/nissan-terra-2020) (~$25 low-poly in search snippet).

### 6. Toyota Fortuner, 2nd gen (`fortuner_1gd`)
| # | Model | Source | Price | License | Triangles | Notes |
|---|---|---|---|---|---|---|
| A | [2021 Toyota Fortuner](https://sketchfab.com/3d-models/none-a70b997f11b7482e9affbf318a508f85) by Asadawut.Kaewma | Sketchfab (opened) | Free | CC Attribution | 1,835,730 | ⚠ Same uploader as the Terra; provenance unclear. Very heavy. |
| B | [Toyota Fortuner 2016](https://sketchfab.com/3d-models/none-f1e72c71d3dc4faaa4c9b179ec61a5e2) by David_Holiday | Sketchfab (opened) | Free | CC Attribution | 472,984 | Pre-facelift look |
| C | [Toyota Fortuner TRD 2021](https://sketchfab.com/3d-models/toyota-fortuner-trd-2021-439cc01cee7746ce8eccf705a339e01f) by SQUIR3D | Sketchfab Store (opened) | Not shown | "Royalty Free" | 1.1M | Pro studio; likely best quality. Check the price. |

### 7 & 11. Ford Everest Bi-Turbo and Everest V6 (`everest_biturbo`, `everest_v6`): one body, two cars
| # | Model | Source | Price | License | Triangles / polys | Notes |
|---|---|---|---|---|---|---|
| A | [Ford Everest Sport 2023](https://sketchfab.com/3d-models/none-c37bec0353a94f90a3acbe09ceb3aecf) by Asadawut.Kaewma | Sketchfab (opened) | Free | CC Attribution | 483,900 | ⚠ Provenance (same uploader as above) |
| B | [Ford Everest Sport (2023)](https://3dcadbrowser.com/3d-model/ford-everest-sport-2023) | 3D CAD Browser (opened) | Not shown | Royalty-free | 479,644 polys | 65 objects. No textures, no UVs. **Safest license.** |
| C | [Ford Everest 2023 by SQUIR](https://www.renderhub.com/squir/ford-everest-2023) | RenderHub (opened) | $199 | Extended, **Editorial Use Only** | 700,000 polys | Over budget. Preview images carry an "AI" badge. |

### 8. Chevrolet Trailblazer 2.8 (`trailblazer_28`): ⚠ GAP
Nothing usable found for the 2012–2020 body. Sketchfab only has the US 2007 Trailblazer, which is a different car.
- Not opened: [CGTrader "3D model of the Chevrolet Trailblazer car"](https://www.cgtrader.com/3d-models/car/suv/3d-model-of-the-chevrolet-trailblazer-car) (~$49 in search snippet). Check that it's the Thai/Brazil-built body.

### 9. Hyundai Santa Fe TM (`santafe_22`)
| # | Model | Source | Price | License | Triangles / polys | Notes |
|---|---|---|---|---|---|---|
| A | [2019 Hyundai Santa Fe by HKV Studios](https://www.renderhub.com/hkv-studios/2019-hyundai-santa-fe) | RenderHub (opened) | $129 ($90 on sale when checked) | Extended, **Editorial Use Only** | 216,230 polys (low level) | **Wheels and doors are separate objects**, interior included. Listing has an AI badge. |
| B | [Hyundai Santa Fe (2019)](https://www.3dcadbrowser.com/3d-model/hyundai-santa-fe-2019) | 3D CAD Browser (opened) | Not shown | Royalty-free | 1,726,120 polys | Has UVs and 13 textures. Heavy. |
| C | [2018 Hyundai Santa Fe](https://sketchfab.com/3d-models/none-250d753b9dc44c7ab5d592324f8ed25c) by ActsOfDoge | Sketchfab (opened) | Free | Free Standard | 106,268 | Check its quality in the viewer |

### 10. Nissan Patrol Y61 (`patrol_y61_zd30`)
| # | Model | Source | Price | License | Triangles / polys | Notes |
|---|---|---|---|---|---|---|
| A | [Nissan Patrol MK5 Y61 2012–2023](https://sketchfab.com/3d-models/none-f7fb47c5e83e4aba80a2a45ef6afdabf) by szymonpasterczyk | Sketchfab (opened) | Free | CC Attribution | 710,425 | **Recommended.** Late Y61 face. A 567k "With Configs" version also exists. |
| B | [Nissan Patrol (Y61) 5door 2004](https://sketchfab.com/3d-models/none-b1ad13990d504d60bf3848431e7d9d76) by niev | Sketchfab (opened) | Free | CC Attribution | 1,295,476 | 2004 facelift face |
| C | [Nissan Patrol GR Y61](https://www.3dcadbrowser.com/3d-model/nissan-patrol-gr-y61) | 3D CAD Browser (opened) | Not shown | Royalty-free | 334,120 polys | Has UVs, 12 textures, 76 objects |

### 12. Toyota Land Cruiser 300 (`lc300_f33a`)
| # | Model | Source | Price | License | Triangles / polys | Notes |
|---|---|---|---|---|---|---|
| A | [2022 Toyota Land Cruiser 300 by HKV Studios](https://www.renderhub.com/hkv-studios/2022-toyota-land-cruiser-300) | RenderHub (opened) | $149 ($104 on sale when checked) | Extended, **Editorial Use Only** | 238,030 faces | **Wheels, body and doors are separate.** Detailed interior. Page says it can be used in real time after optimization. |
| B | [Toyota Land Cruiser 300](https://sketchfab.com/3d-models/none-30b7566b8752430a97c770df0744f82c) by ZapupaNekra | Sketchfab (opened) | Free | CC Attribution | 689,713 | Free option |
| C | [300 land cruiser](https://sketchfab.com/3d-models/none-60b30561361645bc9e16a8f299ce8f28) by yarik031206 | Sketchfab (opened) | Free | CC Attribution | 1,093,327 | Heavier |

### My picks to try first
| Car | Pick | Cost |
|---|---|---|
| Fortuner 1st gen | 1A (Tyler_Dave, free) | $0 |
| Montero Sport | 3A (3rd gen, free) until a 2nd-gen model is found | $0 |
| mu-X | 4C if the author will sell it, else 4B | ≤ $60 |
| Terra | CGTrader $25 (check it first), else 5A | ≤ $25 |
| Fortuner 2nd gen | 6B (free) | $0 |
| Everest ×2 | 7B (royalty-free, needs UVs) | ≤ $60 |
| Trailblazer | CGTrader $49 (check it first) | ≤ $49 |
| Santa Fe | 9A (on sale) | ~$90 |
| Patrol Y61 | 10A (free) | $0 |
| LC300 | 12A (top car, on sale) | ~$104 |
| **Total** | | **≈ $330–390** |

---

## Sounds

### Licensed recordings found (opened, licenses read)
| Recording | License | Length | Use |
|---|---|---|---|
| [Diesel engine starting revving and stopping](https://freesound.org/people/chlund/sounds/500193/) (Citroën 2.0 HDi) | **CC0** | 0:18 | Cold start, idle, free rev |
| [diesel car engine in street](https://freesound.org/people/ElGeorgia/sounds/332850/) | **CC0** (from CC0-filtered search) | ? | Idle layer |
| [Diesel engine operation](https://freesound.org/people/nomerodin1/sounds/723104/) | **CC0** (from CC0-filtered search) | ? | Running layer |
| [Truck Engine (Diesel)](https://freesound.org/people/Spencer_Eisenhauer/sounds/611760/) (Ford F250 diesel) | **CC0** (from CC0-filtered search) | ? | Big-diesel low end, V-engine reference |
| [truck big diesel… sustained rev and pass by](https://freesound.org/people/kyles/sounds/637914/) | **CC0** (from CC0-filtered search) | ? | Pass-by, rival panning reference |
| [suburban.aiff](https://freesound.org/s/92619/) (1983 GMC diesel Suburban, hood open) | CC-BY 4.0 (credit kineticturtle) | 0:43 | Clatter texture |
| [Renault Master dCi135 start/idle/throttle](https://freesound.org/s/425845/) | CC-BY 3.0 (credit Soundholder) | 1:30 | **Best match for a 4-cyl common-rail.** On/off-load idle and throttle. |
| [Diesel V8 Engine Start](https://freesound.org/s/276477/) | CC-BY-**NC** 4.0 | 1:50 | OK only while the game stays private and non-commercial |

None of these is a recording of an SUV at steady rpm under load, so the engine sound will start as **synthesis + these layers** until you record the real thing (guide below). Turbo whistle, compressor flutter, and transmission whine will be synthesized.

### Phone recording guide (do this for 1–3 real diesel SUVs)
**Gear:** your iPhone in Voice Memos with **Lossless** quality turned on (Settings → Apps → Voice Memos → Audio Quality → Lossless). Put a sock or foam over the mic as a windscreen. Second phone or a friend to call out rpm.
**Safety:** parked, handbrake on, in neutral/P, someone in the driver's seat. Never hold steady rpm for long on a hot engine.

Record each step as its own file. Keep 3 s of silence before and after.
1. **Cold start** (engine cold, morning): start → 20 s idle.
2. **Idle** (warm): 30 s, at three mic spots: **exhaust tip** (50 cm away, 45° off-axis, never straight into the pipe), **engine bay** (hood open, 50 cm above the engine), **cabin** (driver seat, windows closed).
3. **Steady 1500 rpm**, 15 s. Same three spots.
4. **Steady 2500 rpm**, 15 s.
5. **Steady 3500 rpm**, 10 s.
6. **Full free rev**: idle → floor it to the limiter → let go. Three times. This captures the turbo spool and the lift-off flutter.
7. **Lift-offs**: blip to ~3000 and snap off. Five times.
8. **Drive-by** (on a safe, empty road, someone else driving): stand 5 m from the road, car passes at 40 km/h on throttle, then at 60 km/h. This gives on-load sound and the rival pan reference.
9. Write down: car, engine, mods (intake, exhaust, tune), weather, phone model.

Name files like `fortuner1kd_exhaust_2500.m4a` and drop them in `assets-raw/audio/`. I'll cut loops and line them up at the right rpm points.

---

## Hosting (checked, not deployed)

**Recommendation: Cloudflare Pages + Cloudflare Access (Zero Trust free plan).**

| Fact | Value | Source |
|---|---|---|
| Max single file | **25 MiB** per file. Every car GLB must stay under this, or go on R2. | [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) |
| Files per site | 20,000 (free) | same |
| Builds | 500/month, 1 at a time, 20-min timeout (free) | same |
| Access included free | Yes, **50-user limit** | [Zero Trust plans](https://www.cloudflare.com/plans/zero-trust-services/) |
| Login method | Email one-time PIN: valid 10 min, single use | [One-time PIN](https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/) |
| Session length | Up to **1 month** (default 24 h) | [Session management](https://developers.cloudflare.com/cloudflare-one/identity/users/session-management/) |

Setup when you say deploy: a Pages project, an Access "self-hosted application" covering the Pages domain, a policy allowing only your email, and a 1-month session. The Pages project setting for preview deployments protects **only preview URLs**, so the main site needs the separate Access application. I still have to confirm those exact setup steps when we deploy.

**iPhone catch:** the Home Screen app has its own cookies, so you log in once **inside the installed app**. The service worker then caches everything. When the session expires the game still runs offline; you only need to log in again to get updates.

Alternatives I'd skip: GitHub Pages (no access control on free), and Netlify and Vercel (password protection needs a paid plan, per their usual pricing; I didn't recheck).
