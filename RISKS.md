# Risks

Ranked by how likely each one is to hurt the project. Updated 2026-12-23 after Phase 0 research.

| # | Risk | Likelihood | Impact | Mitigation | Status |
|---|---|---|---|---|---|
| 1 | **No openable model for the Montero Sport 2nd gen** (Phase 2 hero) or the Trailblazer 2.8 | Confirmed | Phase 2 can't use the car as specified | Swap Phase 2's second car to the 3rd-gen Montero Sport. Check the CGTrader listings yourself. Add the 2nd gen when a model turns up. | **Needs your call** |
| 2 | **Free CC-BY models with doubtful provenance** (GTA rips, "from Nissan China") | High | Not legally ours to use | Prefer royalty-free or paid models from studios. Keep the private-only hosting. Credit authors. | Flagged in ASSETS.md |
| 3 | **iPhone 11 GPU (A13) budget** with two cars, smoke, HDRI and bloom | High | Under 50 fps | iPhone 11 runs at **Medium** by default: half-res smoke, ≤ 70k tris per car in a race, a single contact-shadow plane instead of a shadow map, and 1/4-res bloom on headlights only. High quality is for newer phones. Auto-downgrade after 3 s below 55 fps. | Planned |
| 4 | **Heavy source models** (0.5–1.8M tris, some without UVs) | Confirmed | Lots of Blender work; wraps and decals need UVs | Scripted decimation plus a UV unwrap pass. Wraps are offered only on cars whose body UVs come out clean. | Planned |
| 5 | **Gear ratios and final drives are estimates** for 8 of 12 cars | Confirmed | Quarter-mile times off | Calibration tests fit the *labeled* unknowns (final drive first, then mass within the published range) to the real ¼-mile targets. Real data replaces them as found. | Planned |
| 6 | **Cloudflare Access + Home Screen app**: separate cookies, login inside the installed app, 1-month max session | Medium | Can't install or update | Test the install flow on your iPhone in Phase 1 with no real assets yet. Offline play keeps working after the session expires. | Test early |
| 7 | **25 MiB per-file limit on Cloudflare Pages** | Medium | Big car GLBs can't be uploaded | Meshopt + KTX2 keeps a car to ~5–15 MB. Split textures into separate files if needed; R2 as a fallback. | Planned |
| 8 | **Synthesized diesel sound sounds fake** | Medium | Signature feature falls flat | Layer the CC0/CC-BY clips. Your own recordings (guide in ASSETS.md) are the real fix. | Waiting on recordings |
| 9 | **iOS audio**: interruptions, silent switch, AudioWorklet suspended in the background | Medium | Silent game | `audioSession.type = "playback"`, resume on `visibilitychange`/`pageshow`, rebuild the graph if the context is closed | Planned |
| 10 | **WebGL context loss / memory kill** (iPhone 11 has 4 GB RAM) | Medium | Crash mid-race | Keep total textures ≤ ~250 MB on GPU, dispose garage assets before a race, save on every state change, rebuild the scene on restore | Planned |
| 11 | **Safari storage eviction** | Low (Home Screen apps are mostly exempt) | Lost save | `navigator.storage.persist()`, a reminder to export the save every 7 days, save file export | Planned |
| 12 | **Editorial-only licenses** (RenderHub) | Low while private | Can't ever share or sell the game | Keep it private. Pick royalty-free if you think you'll ever share it. | Flagged |
| 13 | **Scope**: 12 cars × visual parts × tuning | High | Never finished | Phase gates, data-driven cars, parts only where the model supports them | Ongoing |
