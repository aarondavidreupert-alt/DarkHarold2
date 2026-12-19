# DarkHarold2

A post-nuclear RPG remake

This is a modern reimplementation of the engine of the video game [Fallout 2](http://en.wikipedia.org/wiki/Fallout_2), as well as a personal research project into the feasibility of doing such.

The project is based on [darkfo](https://github.com/darkf/darkfo) codebase, but is modernized for Python 3, potentially
with more improvements and bug fixes coming in the future.

It is written primarily in TypeScript and Python, and targets recent browsers with WebGL 2.0 support.

## Status

DarkHarold2 is not a complete remake at this time. Estimated overall completion: **~99%**.
Every gap tracked in [`wiki/known_bugs.md`](wiki/known_bugs.md) before 2026-10-24 was closed on the `100percent` branch, including
the systems previously deferred: movies, talking heads and speech, radiation, drugs and addiction, party level-ups,
the car, and line of fire. The 2026-10-18 audit re-checked every wiki doc against CE and the code and ported what
still differed (worldmap travel and random encounters, skill use, game-load script procs, translucency, …). The
remaining share is verification and a few documented approximations: since 2026-12-10 the agent (`dh2agent`) has
played the game to the ending six times (agent/JOURNAL.md: new paths, INT 2, the evil route, a sneak run), and a handful of places still simplify CE (listed under "Known approximations"
below). The 2026-10-24 function-by-function CE parity audit
([`wiki/CE_PARITY_AUDIT.md`](wiki/CE_PARITY_AUDIT.md)) found 1780 CE function rows, 835 of them matching, and opened
23 HIGH groups (known_bugs §33) plus ~150 MED findings; all 23 HIGH groups were fixed the same day (script opcodes,
character rules, combat, the map pipeline, doors, worldmap, dialogue, VM robustness, music), and on 2026-10-25 119 of the
120 MED findings (known_bugs §34 lists what is left). See [`ROADMAP.md`](ROADMAP.md) and [`wiki/known_bugs.md`](wiki/known_bugs.md) for the canonical trackers.

If you're looking for documentation on how Fallout 2 works, documentation on certain file formats, or
tools to work with them, this project will be useful to you as well.

<img src="docs/screenshot.png" width="640" height="480">

---

## Project Index / New Contributor Readthrough Guide

If you're new to the codebase, read these files in the order below. The list mirrors how
existing maintainers stay oriented; each section builds on the previous.

### 🗺️ Start here

| File | Purpose |
|---|---|
| [`README.md`](README.md) | This file — project overview, completion status, build commands |
| [`CLAUDE.md`](CLAUDE.md) | AI-assistant instructions, research workflow, architecture rules, what NOT to implement |
| [`ROADMAP.md`](ROADMAP.md) | Phased plan toward 95%; canonical completion estimate |

### 📐 Architecture & codebase

| File / dir | Purpose |
|---|---|
| [`CODEBASE.md`](CODEBASE.md) | Full module map, repository layout, file responsibilities, key data flows |
| `src/` | TypeScript engine (renderer, object, critter, vm, scripting, combat, party, …) |
| `src/main.ts` | Boot: renderer, audio, fallout2.cfg, asset caches, `initGame` (game loop: `gameTick.ts`; input: `input.ts`) |
| `src/heart.ts` | 60 Hz heartbeat loop |
| `src/state/` | Owned game state: `world` (`gMap`, `player`, `combat`, …), `uiState`, `view`, `services`, `assets` |
| `src/globalState.ts` | Engine runtime fields plus one-object access to all of `src/state/` (also `window.globalState`) |
| `src/config.ts` | Engine / UI / scripting / combat flags |
| `shaders/` | GLSL shaders (vertex, fragment, lighting, font) |
| `lut/` | Pre-baked JSON lookup tables (LST indexes, crit tables, palette data) |

### 📚 Wiki (read in this order)

Pre-audited summaries of CE behaviour with DH2 gaps already identified. Trust these over raw CE source reads.

| Order | File | Topic |
|---|---|---|
| 1 | [`wiki/README.md`](wiki/README.md) | Wiki index and lookup-order rules |
| 2 | [`wiki/CODEBASE_FOCE.md`](wiki/CODEBASE_FOCE.md) / [`wiki/CODEBASE_jsFO.md`](wiki/CODEBASE_jsFO.md) | Reference-source orientation |
| 3 | [`wiki/CROSS_CHECK_NOTES.md`](wiki/CROSS_CHECK_NOTES.md) | Where DH2 disagrees with CE/jsFO and why |
| 4 | [`wiki/known_bugs.md`](wiki/known_bugs.md) | **Canonical bug/feature tracker** — S/C/P/U/FA/RD/LE/IW/CI categories with fix status |
| 5 | [`wiki/animation.md`](wiki/animation.md) | FRM format, atlas system, `artOffset` zero-jump model, FA-series known gaps |
| 6 | [`wiki/failed_animation_offset_attempts.md`](wiki/failed_animation_offset_attempts.md) | Full post-mortem of pixel-drift fix attempts (Attempts 0–7) |
| 7 | [`wiki/rendering.md`](wiki/rendering.md) | WebGL pipeline, z-sort, lighting passes, accepted deviations |
| 8 | [`wiki/combat.md`](wiki/combat.md) | Combat loop, hit/damage formulas, crit tables, AI turns |
| 9 | [`wiki/weapon_combat.md`](wiki/weapon_combat.md) | Weapon AP costs, burst spread, called shots, reload |
| 10 | [`wiki/damage_formula.md`](wiki/damage_formula.md) | Per-step damage math (RD → DT → DR → CM → final) |
| 11 | [`wiki/ai_behavior.md`](wiki/ai_behavior.md) | AI packets, distance modes, perception, taunts |
| 12 | [`wiki/scripting_vm.md`](wiki/scripting_vm.md) | VM architecture, three-file split (`vm.ts`/`vmBridge.ts`/`scripting.ts`) |
| 13 | [`wiki/scripting_reference.md`](wiki/scripting_reference.md) | Opcode reference and coverage table |
| 14 | [`wiki/dialogue_system.md`](wiki/dialogue_system.md) | Dialogue runtime, MSG files, `gsay`/`giq` chain |
| 15 | [`wiki/worldmap.md`](wiki/worldmap.md) | Worldmap travel, encounter tables, area entrances |
| 16 | [`wiki/car_system.md`](wiki/car_system.md) | Highwayman car system deep-dive: CE-vs-DH2 tables, bytecode-extracted per-map parking tiles, gap list |
| 17 | [`wiki/map_scripting.md`](wiki/map_scripting.md) | Map-level script hooks (`map_enter_p_proc`, etc.) |
| 18 | [`wiki/items.md`](wiki/items.md) | Item system, weights, stacking rules |
| 19 | [`wiki/proto_system.md`](wiki/proto_system.md) | Proto binary layout (types 0–5) and JSON schema |
| 20 | [`wiki/file_formats.md`](wiki/file_formats.md) | DAT2/FRM/PRO/MSG binary layouts |
| 21 | [`wiki/character_stats.md`](wiki/character_stats.md) / [`wiki/critter_stats.md`](wiki/critter_stats.md) | SPECIAL stats, derived stats, base ranges |
| 22 | [`wiki/perks_traits.md`](wiki/perks_traits.md) | Perk and trait registries, effects |
| 23 | [`wiki/skill_checks.md`](wiki/skill_checks.md) | Skill-use rolls, modifiers, XP awards |
| 24 | [`wiki/companion_party.md`](wiki/companion_party.md) | Party system, CHA cap, follow logic |
| 25 | [`wiki/quest_system.md`](wiki/quest_system.md) | Quest GVAR tracking, Pip-Boy ARCHIVES |
| 26 | [`wiki/pipboy.md`](wiki/pipboy.md) | Pip-Boy panels, AUTOMAP, clock/alarm |
| 27 | [`wiki/interface_windows.md`](wiki/interface_windows.md) | HUD, character/inventory windows, indicator bar |
| 28 | [`wiki/hotkeys.md`](wiki/hotkeys.md) | Default keybindings; `fallout2.cfg [keys]` to change them |
| 29 | [`wiki/save_load.md`](wiki/save_load.md) | Save/load format, IndexedDB slots, thumbnails |
| 30 | [`wiki/time_clock.md`](wiki/time_clock.md) | In-game time, day/night cycle, midnight queue |
| 31 | [`wiki/spatial_triggers.md`](wiki/spatial_triggers.md) | Spatial trigger system |
| 32 | [`wiki/tile_system.md`](wiki/tile_system.md) | Tile grid, hex math, screen projection |
| 33 | [`wiki/pathfinding.md`](wiki/pathfinding.md) | A\* path-blocking vs shoot-blocking, MULTIHEX |
| 34 | [`wiki/lighting.md`](wiki/lighting.md) | Lightmap, ambient curve, object light emission |
| 35 | [`wiki/sound_system.md`](wiki/sound_system.md) | Audio engine, GainNode chain, ambient SFX |
| 36 | [`wiki/economy.md`](wiki/economy.md) | Caps, barter formula, vendor stock |
| 37 | [`wiki/faction_reputation.md`](wiki/faction_reputation.md) | Karma, town reputation, title tiers |
| 38 | [`wiki/status_effects.md`](wiki/status_effects.md) | Poison, radiation, addictions, drug effects |
| 39 | [`wiki/random_numbers.md`](wiki/random_numbers.md) | PRNG seeding, `rollSkillCheck` ranges |
| 40 | [`wiki/settings.md`](wiki/settings.md) | Config/preferences system |
| 41 | [`wiki/actions.md`](wiki/actions.md) | `actions.cc` dispatch, death animations, float text |
| 42 | [`wiki/endgame.md`](wiki/endgame.md) | Endgame slides, death narrator |
| 43 | [`wiki/extended_flags.md`](wiki/extended_flags.md) | Wall/scenery `extendedFlags` orientation bits — egg occlusion vs light blocking |
| 44 | [`wiki/alignment.md`](wiki/alignment.md) | Screen-space anchor reference for all renderable categories (floor/roof `−96`, object bottom-centre anchor, `uniformFrameWidth` vs `frameWidth`, `8.4` lightmap-UV inverse) **plus the lighting-alignment work** — centring offset (RD17 §6), interpolation stripes / `hex-lerp` (§7), W-E wall occlusion (LD11 §8), object light-sampling modes (`wall-clamp` default), alpha-silhouette wall top-fade, and moving-torch smoothing (`egg-split`); §9 lists all runtime `setLighting*/setObjectLighting*/setWallTopFade*/setPlayerLightSmooth` console commands |
| 45 | [`wiki/drugs.md`](wiki/drugs.md) | Drugs, chems, addiction and withdrawal (CE `item.cc` port) |
| 46 | [`wiki/palette_colors.md`](wiki/palette_colors.md) | Palette colour usage audit — palette vs hard-coded colours |
| 47 | [`wiki/scroll_clamping.md`](wiki/scroll_clamping.md) | Map scroll borders and edge rendering (`tileSetBorder`, `tileSetCenter`) |
| 48 | [`wiki/ts-split-refactor.md`](wiki/ts-split-refactor.md) | Source split strategy and the subfolder / barrel convention |
| 49 | [`wiki/lua_scripts.md`](wiki/lua_scripts.md) | Scripts decompiled to Lua (`tools/int2lua.py`), the Lua backend and the VM-vs-Lua test |
| 50 | [`wiki/lua_variable_names.md`](wiki/lua_variable_names.md) | Review list for the decompiled scripts' variable names: inferred names and remaining numbers |
| 50a | [`wiki/CE_PARITY_AUDIT.md`](wiki/CE_PARITY_AUDIT.md) | 2026-10-24 function-by-function CE parity audit; per-subsystem tables in `wiki/ce_audit/` |
| 51 | [`wiki/upu_support.md`](wiki/upu_support.md) | The Unofficial Patch (UPU) and mod folders: what UPU changes, how DH2 builds and loads it (`mods/<name>/`, sfall functions, global scripts, hooks), conflicts |
| 52 | [`wiki/edit_history.md`](wiki/edit_history.md) | Sprint notes, newest first |
| 53 | [`wiki/autocrawler.md`](wiki/autocrawler.md) | AutoCrawler: automated map / dialogue / combat test harness, URL auto-start, report format |
| 54 | [`wiki/cleanup_audit.md`](wiki/cleanup_audit.md) | 2026-10-26 codebase hygiene audit: dead code, debug console (`play.html#dev`), stale docs; SAFE items fixed, RISKY items open |
| 55 | [`wiki/code_quality.md`](wiki/code_quality.md) | Code quality vs modern standards (2026-10-27): type safety, import cycle, sync I/O, tests / CI, toolchain; phased fixing plan Q1–Q17 |
| 56 | [`wiki/planning_archive.md`](wiki/planning_archive.md) | The early (spring 2026) planning documents, formerly `docs/planning/*.docx`, as text; superseded |
| 57 | [`wiki/action_recorder.md`](wiki/action_recorder.md) | Action recorder (on by default), replays, save history, save sizes, save files, bug reports: user guide and file formats |
| 59 | [`wiki/browser_import_plan.md`](wiki/browser_import_plan.md) | Browser import plan + prototype: the player's own .dat files converted in the browser into OPFS, served by a service worker (`import.html`); Pyodide vs TypeScript port, measured |
| 58 | [`agent/README.md`](agent/README.md) | Agent interface (`window.dh2agent`): play the game from a script or an LLM agent, saves exported to disk |
| 59 | [`wiki/dh1_plan.md`](wiki/dh1_plan.md) / [`wiki/fallout1.md`](wiki/fallout1.md) | DH1 (Fallout 1 on the DH2 engine, switchable rule sets): the plan, and every F1-vs-F2 difference checked against fallout1-ce (`raw/fallout1-ce`) |

### 🐛 Known issues & roadmap

| File | Purpose |
|---|---|
| [`wiki/known_bugs.md`](wiki/known_bugs.md) | Primary tracker — fix status per ID across all subsystems |
| [`ROADMAP.md`](ROADMAP.md) | Phased plan (Phases 1–9) toward 95% with audit dates |
| Inline `// TODO` / `// FIXME` in `src/` | Source-level annotations |
| [`CLAUDE.md`](CLAUDE.md) → "Intentionally Incomplete Systems" | Remaining deliberate approximations |

### 🔧 Asset pipeline (Python 3.11+)

All pipeline scripts live under [`tools/`](tools/) (moved from the repository root
2026-06-18 for a cleaner layout). `tools/setup.py` orchestrates the full extraction; the
rest are reusable converters. Run everything from the **project root** (output paths
like `art/`, `proto/`, `maps/`, `lut/` are relative to your current directory, not to
the scripts' location):

```
pipenv run python tools/setup.py /path/to/Fallout2/installation/directory
```

Or use the graphical front-end — lets you pick which stages to run, whether to
overwrite already-generated output, and whether to delete the raw source files
(FRM/PRO/MAP/ACM) once converted (not needed for a real install, just for re-running
the pipeline):

```
pipenv run python tools/pipeline_gui.py
```

| File | Purpose |
|---|---|
| [`tools/setup.py`](tools/setup.py) | Full extraction pipeline — runs every other converter in order; `--stages`, `--skip-existing`, `--delete-originals` flags |
| [`tools/pipeline_gui.py`](tools/pipeline_gui.py) | Tkinter GUI front-end for `tools/setup.py` |
| [`tools/exportImagesPar.py`](tools/exportImagesPar.py) | FRM → PNG sprite exporter (parallel) |
| [`tools/frmpixels.py`](tools/frmpixels.py) | FRM pixel helpers and atlas generation |
| [`tools/exportPRO.py`](tools/exportPRO.py) / [`tools/proto.py`](tools/proto.py) | PRO binary → JSON |
| [`tools/fomap.py`](tools/fomap.py) | MAP → JSON (tiles, objects, spatials, lights) |
| [`tools/convertAudio.py`](tools/convertAudio.py) | ACM → WAV (`export_audio` stage; ACM decoded by `tools/acmDecoder.py`, a port of CE `sound_decoder.cc`) |
| [`tools/dat2.py`](tools/dat2.py) | DAT2 archive extractor |
| [`tools/pal.py`](tools/pal.py) | PAL palette loading |
| [`tools/convertLST.py`](tools/convertLST.py) | LST → JSON pre-bake (`lut/lst/`) |
| [`tools/convertPRO.py`](tools/convertPRO.py) | Standalone PRO converter (debug) |
| [`tools/convertEndgame.py`](tools/convertEndgame.py) | Endgame slide extraction |
| [`tools/parseCritTable.py`](tools/parseCritTable.py) | EXE table extractor → `lut/` |
| [`tools/stitchWorldmap.py`](tools/stitchWorldmap.py) | World map tiles → `art/worldmap.png` (`stitch_worldmap` stage) |
| [`tools/makeCutouts.py`](tools/makeCutouts.py) | Pieces of window backgrounds DH2 needs as images of their own (the save window's plate for DELETE / NEW) → `art/intrface/cutout/` (`make_cutouts` stage) |
| [`wiki/animation.md`](wiki/animation.md) → "imageMap.json" | Atlas/imageMap.json schema reference |

---

## Feature completion

The buckets below are sourced from [`wiki/known_bugs.md`](wiki/known_bugs.md) (current
audit: 2026-10-25, the CE parity audit §33 / §34). Items marked FIXED there roll up here. If you spot a contradiction,
the wiki tracker is the source of truth.

### ✅ Substantially implemented (~85–100%)

- **Map loading & rendering** — tile maps, multi-elevation, WebGL 2.0 renderer, lightmap, real-time lighting, screen-space hex z-sort (RD09), camera clamp + `OBJECT_SCROLL_BLOCK` (RD11/RD12), per-building roof flood-fill + roofEgg transparency (RD06), post-roof hex cursor/outline pass (RD08), palette colour cycling for water/fire/monitors in both floor paths (RD10, `[system] color_cycling` / `cycle_speed_factor`), CE translucency for force fields, windows, steam and Stealth Boy (C57), pixel-precise `_tile_mask` hex picking (RD13), parity-correct lightmap hex sampling (RD17), directional wall light occlusion (LD11); see [`wiki/alignment.md`](wiki/alignment.md)
- **Walking & running** — the literal CE path finder (`pathfinderFindPath`, `canUseDoor`: NPCs open doors on the way, the player opens them himself — C45), separate shoot-blocking predicate (P6), `OBJECT_MULTIHEX` neighbour scan, scenery LoS via `OBJECT_LIGHT_THRU` (P7), exit grids (`set_exit_grids`, C39)
- **Combat** — `attackDetermineToHit` port (line-of-fire critter count, distance/perception with Long Range/Scope/Sharpshooter, min ST, Accurate, One Hander, knocked-down/multihex, combat difficulty — C18); `_compute_spray`/`_shoot_along_path` bursts that hit whoever stands on a line of fire, missed shots that fly on and hit someone else, grenade/rocket blast rings (C17); 6-level criticals, critical failures, YAAM, armor DR/DT, crippling, knockdown, DAM_DROP, fire; attack sound on frame 0 and damage on the FRM action frame (FA3); who-hit-me / retaliation and the reaction hit (C19); CE death animations (`_pick_death`: damage thresholds, violence level, Bloody Mess, fire dance, single-frame corpses) with their death sounds (C20); CE attack roll, critical failures, melee damage, difficulty, kill XP and AP rules after the 2026-10-17 audit (C22)
- **Combat AI** — CE `_combat_ai` port (C28):
  - Fights: target choice (`_ai_danger_source`), weapon switching and picking up weapons from the floor, called shots, primary/secondary hit modes with the friendly-fire check (`_ai_pick_hit_mode`, `_combat_safety_invalidate_weapon`).
  - Ammo and health: reloading and fetching ammo; stimpaks and chems by `chem_use`.
  - Movement: fleeing (`min_hp`, `hurt_too_much`, disengage past `max_dist`), distance preferences (charge, snipe, stay close), taunts (gated by the combat-taunts preference).
- **Perks & traits** — CE perk table (`perks/cePerks.ts`): perks addressed by CE id from scripts, per-rank stat effects (Toughness, Action Boy, Dodger, …), armor perks on equip (Powered Armor, …), `perkGetSkillModifier` as CE (K6); level-up with Swift Learner / Lifegiver, perk selection modal
- **Dialogue** — full `gsay_*`/`giq_option`/`gsay_option` set, barter/combat-control buttons, review log, highlight overlays; **talking heads** with fidgets, reactions and lip-synced speech (P4)
- **Bartering** — CE `_barter_compute_value`, reaction LVAR, Master Trader, difficulty bonus, scrollable tables, quantity picker
- **Party / companions** — `party_add`/`party_remove`, companion level-ups from `party.txt` (`_partyMemberIncLevels`), CE `_partyMemberSyncPosition` placement on map entry, script-driven following (`critter_p_proc`), companion control/customize/trade screens; the party travels with the player and is excluded from map snapshots (M10)
- **Inventory & items** — drag-and-drop, equip slots, carry weight, CE ammo stacks (C36), container capacity, CE ammo bar (AF5); script wield / unwield / strip as CE (C44); flares light, burn out and light their holder (C46); CE item menus and bags (open up to 9 deep) in the inventory, loot, steal and trade windows
- **Active skill use** — CE `skillUse` (C59): First Aid / Doctor / Repair with CE heal ranges, per-limb rolls by the party's best, robots only for Repair, time per attempt, the 3-a-day use slots (saved) and skill XP; Lockpick / Traps / Science left to the scripts as in CE; Sneak, Steal; party delegation (AC6)
- **Look & examine** — `look_at_p_proc`/`description_p_proc` scripts, CE health/crippled text, Awareness details, weapon/ammo lines (IU6)
- **Karma & reputation** — karma title, per-town reputation tiers; CE has no engine-side reaction modifier beyond the who-hit-me reaction hit (C19)
- **Worldmap** — CE travel loop (`wmPartyWalkingStep`, terrain pace, game time per frame) and random encounters (`wmRndEncounterOccurred` / `Pick` / `wmSetupRandomEncounter`: frequency, difficulty, Outdoorsman, formations, placement — C55), Pathfinder, walk masks, panning, labels; towns revealed by `mark_area_known` (W15), area state and party position saved; clicking the stopped party marker in the wilderness enters the desert map like CE (W16)
- **Car (Highwayman)** — script-driven like CE: town map scripts place the car, the trunk travels in the party (W14); speed tiers (blower / New Reno upgrade / super car), fuel-saving upgrades, out-of-gas handling, metarule 52/53 trunk capacity; see [`wiki/car_system.md`](wiki/car_system.md)
- **Scripting VM** — INT parser, all 181 vanilla opcodes bridged (S29), MVARs persisted per map (M8), `map_exit_p_proc` on every script (M9), timed events, `critter_p_proc` round-robin (CE `_script_chk_critters`)
- **Lua scripts (default)** — `tools/int2lua.py` decompiles 1440 of 1443 scripts to readable Lua (the other 3 are unused Fallout 1 leftovers), with global, map and local variables by name from the game data and Black Isle's sources (a few inferred and marked so; `data/scripts/variable_names.tsv` lists every variable and where its name comes from); they run by default (wasmoon; `[dh2] script_backend=vm` runs the `.int` bytecode instead, and an install without decompiled scripts falls back to it), `[dh2] mods=a,b` loads mod scripts in order. All 1436 decompiled scripts match the VM call for call in the `luadiff.html` test except one Black Isle script bug; the story crawler's deterministic playthrough of 29 main-quest maps (every dialogue path, every scripted object's examine / use / skill procedures, barter purchases, game time passing; 37 681 steps) is identical on both backends (L1–L18, [`wiki/lua_scripts.md`](wiki/lua_scripts.md))
- **Unofficial Patch (UPU), optional** — the pipeline builds the install's `mods/upu.dat` into a mod folder `mods/upu/` that the engine loads over the untouched vanilla files while `upu` is listed in `mods/mods_order.txt` (switch it off with a `;`); the sfall script functions, global scripts, hooks and virtual files UPU uses are ported (from CE where CE has them), all four of its global scripts run. Not yet played through on a real UPU install; the hi-res / `sfall.dat` art is left out. The main menu names the active mods and whether DH2's script fixes are on; a save remembers both and warns in the message log when loaded under others (UP1–UP7, [`wiki/upu_support.md`](wiki/upu_support.md))
- **Time** — CE game clock and ambient light (`gAmbientIntensity`, Night Vision), midnight events, ARTIMER/AFAILED game events, time jumps drain timed events
- **Status effects** — radiation (`critterAdjustRadiation`/`processRads`), drugs and addiction from proto data with withdrawal perks, poison decay (S26)
- **Movies** — MVE → WebM pipeline stage, CE `gameMoviePlay` with subtitles and fades, Pip-Boy video archive (S15)
- **Audio** — music, weapon/action/ambient SFX, master/music/sfx/speech volumes, speech playback for talking heads
- **Pip-Boy** — CE STATUS page (quest locations from `quests.txt`, holodisk reader), ARCHIVES (video archive), AUTOMAP (CE's seen band, colours and High / Low detail; critters only with the Motion Sensor scanner), the CE alarm clock (`pipboyRest`: rest-location check, healing every 3 hours, until-party-healed), available after the Vault Suit movie (C40)
- **Character screen / HUD** — SPECIAL/skills/perks, warnbox indicator badges, numbers.frm counters, AP lights, end-turn lights with enable/disable (AF6), CE to-hit hover readout, CE action menu (use-on inventory, skill on target, push, rotate — C42)
- **Keyboard** — CE `gameHandleKey` layout: C I S O P Z N B M A Tab, 1–8 skills, Space / Return in combat, F1–F7 incl. quick save / load, Ctrl keys, brightness, rotate, date (C43)
- **Endings** — victory slideshow (CE pan timing), credits, death screen then back to the main menu (C41)
- **Save / load** — IndexedDB; player, party (+ levels), inventory + weapon ammo, GVARs, MVARs, area states, timed events, car state, kills, automap, skill use slots, seen movies, thumbnails; CE `gameReset` before NEW GAME and every load, so nothing leaks between games (U12); a load runs the map's start / map_enter / map_update procs with `is_loading_game` set, as CE (C61)
- **Preferences** — full CE options panel, persisted (localStorage) and seeded from `fallout2.cfg` (CI1); DH2-only options in a `[dh2]` section of the same file — `profile=ce` sets every one of them that has a CE setting to it in one line (a key written in the section still wins; `src/uiOptions/ceProfile.ts`) —, e.g. `day_night_cycle=0` for CE lighting instead of the default smooth day/night curve (GTC10), `pixel_font=0` to use the browser font instead of the default Fallout pixel font on all UI text (U15), `script_fixes=0` to keep the original Black Isle script bugs the decompiled Lua repairs (L7, L19, L20; a fix that does not match the install's script is reported when it is generated, L21), `elevator_use=0` to drop the Use action on elevators (a DH2 addition; CE elevators open only when you walk in, C66), `walk_model` / `anim_offset_model` to switch the CE walk and animation-offset models (FA13), `object_sort=ce|ce-dh2|dh2` for the object draw order (default `ce-dh2`: CE's tile order plus walls first on a shared tile; `dh2` = the old screen-space test, C67), `pipboy_available_at_game_start=1` (the sfall option; CE opens the Pip-Boy only after the Vault Suit movie, C40); `drag_windows=0` / `drag_<window>=0` to fix windows in place (dragging is a DH2 addition, C48); `debug_overlay=1` for the mouse-hex / tile / light / camera readouts (default off; console `setDebugOverlay(true)`), `fps_overlay=0` to hide the fps counter (default on; console `setFpsOverlay(false)`); `show_spatials=1` for the spatial triggers' script names on the map (default off; console `setShowSpatials(true)`); `scroll_edge=<px>` for how close to the screen edge the map scrolls (default 10 — CE scrolls only on the edge itself); `scroll_limit=0` to let the screen centre scroll past the black map border (default 1: the border reaches the middle of the screen at most, RD19); `scroll_bounds=dh2` for the older scroll rectangle (default `ce`: CE's limits — the map's scroll-blocker ring and 480×400 px from the player, RD20), `scroll_player_limit=0` to drop that player limit (console `setScrollPlayerLimit(false)`), `scroll_return=0` for CE's view that stays behind a scroll-blocker wall when the player walks across one (default 1: the view may cross blockers on its way back to the player, never away), `walk_limit=0` to let the player and NPCs walk past the black border (default 1: they stop at it; exits outside it stay reachable); `mouse_mode=ce` for CE's clicks (a move click always walks, an arrow click does the primary action, holding the button opens the action menu; default `dh2`); `talk_mode=ce` to talk from where you stand when the critter is under 9 hexes away and in sight (CE; default `dh2` walks up first); `scroll_mode=ce` for CE's 32 × 24 px scroll steps at the edge and on the arrow keys (default `dh2`: smooth); `mouse_wheel=ce` to scroll the map with the wheel (default `zoom`); `barter_running_item=ce` for CE's plain "not good enough" when you offer a running item (default `dh2`: the merchant names it — a burning flare, a ticking explosive, a switched-on Geiger counter or Stealth Boy); `save_slots=ce` for CE's ten save slots without DELETE / NEW (default `dh2`: unlimited, a DELETE button over the SAVE / LOAD button and a NEW button over CANCEL that starts a new save on the free slot — the LOAD window shows the Pip-Boy's empty button socket there instead); `combat_outline=ce` for CE's combat outlines (red / green by team in the line of fire, a dim outline out of sight within Perception × 5 hexes; default `dh2`: hostile red, team green, neutrals blue, seen through walls); `outline_through_walls=0` to show only the outline border through walls (default 1, with `combat_outline=dh2`: outlined critters show through walls and roofs as a tinted silhouette); `elevation_fade=0` for CE's instant elevation switch (default 1: a short fade from black); `party_placement=ce` for CE's placement of companions when you arrive on a map (default `near`: on the free tiles next to you — CE may put them up to 8 hexes away, in the next building); `stand_offset=ce` for CE's standing offsets (default `dh2`: an armed critter stands from the map load on where its first idle animation ends; CE moves it a few pixels then), `ladder_down=ce` for CE's way down a ladder, the use animation only (default `climb`: at the bottom you come down the ladder — the climb animation backwards; CE has no climb-down animation); `save_text=ce` for CE's left-aligned save description while you type it (default `center`: written centred, growing both ways); `autosave_minutes=<n>` for a save named AUTOSAVE every n minutes of play, overwritten each time (default 5; 0 = off; CE has no autosave); `light_shading=smooth` for a plain multiply below full light (default `ce`: CE's shading in 5-bit colour steps, which darkens dark colours more — caves and nights are moodier); `light_dim=0` for CE's darkness (default 5: the ambient light is drawn darker on a straight line — full light stays full, the 40 % night is drawn at 35 %, caves and interiors in between — the picture only, the darkness to-hit penalty keeps CE's light); `egg_mode=dh2-egg|ce-egg|alpha|bbox` for the wall transparency around the player (default `dh2-egg`); `damage_formula=vanilla|glovz|glovz_tweak|yaam` for sfall's alternative damage formulas (default `vanilla`, wiki/damage_formula.md); `worldmap_entry=ce` to enter a town from the world map at the map header's start (default `exit`: by the map's world-map exit grid, just inside the map's scroll-blocker ring, e.g. the far end of the Arroyo bridge); `car_marker=0` for CE's car left in a random encounter (default 1: it gets the "Car Outta Gas" circle on the world map); `inventory_drag_drop=0` for CE's inventory (default 1: an item dragged out of the window is dropped); `sight_through=shoot` / `light` to let the scripts' sight check (`obj_can_see_obj`) see over objects shots fly over / light passes (default `ce`: anything that blocks walking blocks sight, e.g. the bushes around Arroyo's spore plants; wiki/ai_behavior.md); `worldmap_fps=0` for CE's world map travel speed, which follows the frame rate (default 30: a fixed 30 steps a second); `encounter_interval=0` for CE's encounter roll every 1.5 s of real time, which gives fewer rolls on a fast machine (default 24: one roll per 24 game hours of walking; wiki/worldmap.md §8.3); `encounter_rate=<percent>` for more (or fewer) random encounters on the world map, in percent of `worldmap.txt`'s chances (default 100 = CE; a DH2 addition); `dev_console=1` for the developer console commands on every start (default 0: only with `play.html#dev`); `menu_text=ce` for CE's yellow main-menu button labels (default `white`); `combat_start=ce` for CE's combat start, where the HUD's combat panel opens before the first blow lands (default `dh2`: the attack runs while the panel slides open); `fullscreen_exit_button=0` to hide the Exit Fullscreen button in fullscreen (Esc leaves it; default 1); the pipeline's `write_config` stage creates the file with CE defaults, and on an existing file adds only the options it lacks (with their comments; your values stay); combat looks/taunts, brightness (CE gamma table) are live (CI18)
- **Random numbers** — CE Park-Miller generator with MSVC seeding (RN)

---

### 🔶 Known approximations

- **Hover readout** is a DOM overlay rather than a cursor blit, and isn't shown for non-critter targets (CI18).
- **Action menu** opens on a command-mode left click instead of CE's held left button, and a move-cursor click on a door opens it (CE: walks; any other object is walked to since 2026-11-15, MOUSE-01 / 02); `[dh2] mouse_mode=ce` gives CE's clicks. The mouse wheel zooms instead of scrolling (C42 / C43; `[dh2] mouse_wheel=ce` scrolls). Map scrolling is smooth (`scroll_mode=ce`: CE's steps), Talk walks up to the critter first (`talk_mode=ce`: CE talks within 9 hexes in sight), and saves have unlimited slots (`save_slots=ce`: CE's ten).
- **Day / night** — DH2 adds a smooth day/night light curve by default on maps whose script lights them by the clock (outdoors; caves and interiors keep their fixed light as in CE); `[dh2] day_night_cycle=0` gives CE's script-only lighting (GTC10).
- **Skill use** — no black palette fade around First Aid / Doctor / Repair (cosmetic).
- **Browser limits** — preferences can't be written back to `fallout2.cfg` (CI5, localStorage instead); mouse sensitivity is stored but the browser owns pointer speed.
- **Script fixes** — the decompiled Lua repairs a Black Isle script bug where the sources make the intent clear (so far three: Redding's caravan guards are given their rifle as caps, L7; Vault City's Greeting Office clerks appear after a rest on that map, L19; Gecko's Hank no longer takes a crowbar for the reactor part, L20); a deliberate deviation from the shipped scripts and CE, marked in the generated Lua, listed in [`wiki/lua_scripts.md`](wiki/lua_scripts.md) → "Script fixes", off with `[dh2] script_fixes=0`.
- **Playthrough-verified by the agent only** — six agent runs reached the ending (agent/JOURNAL.md); no full human playthrough has been recorded yet.

---

See [`wiki/known_bugs.md`](wiki/known_bugs.md) for the complete tracker with CE references and fix
status per ID.

---

## Roadmap

[`ROADMAP.md`](ROADMAP.md) is the canonical phased plan (Phases 1–9). The 2026-10-07 audit on the
`100percent` branch closes the remaining tracker items and the formerly deferred systems. Recent
work includes movies (S15), talking heads (P4), radiation, drugs and addiction, party level-ups, the
script-driven car (W14), line of fire and blast radius (C17), the `attackDetermineToHit` port (C18),
per-object weapon ammo (LE12), the CE perk table (K6), MVAR persistence (M8) and map-exit scripts (M9).
See the file header for the per-phase breakdown.

[`CLAUDE.md`](CLAUDE.md) → "Intentionally Incomplete Systems" now lists only the remaining
deliberate approximations.

---

## Data Pipeline

### Philosophy
The long-term goal is for the engine to own all its data in clean, typed, pre-baked JSON — no runtime parsing of original Fallout 2 file formats. Every conversion step that moves data out of `.lst`, `.pro`, `.ini`, or `.msg` files and into `lut/` is a step toward a fully self-contained engine that doesn't depend on the original file layout at runtime.

The existing `lut/` directory already follows this pattern:
- `lut/criticalTables.json` — crit tables extracted from the EXE
- elevator data — now compiled in from CE `elevator.cc` (`src/ceElevators.ts`), like the critical tables
- `lut/color_lut.json`, `lut/color_rgb.json` — palette data

LST files are next.

### LST → JSON pre-bake (`tools/convertLST.py`)
All Fallout 2 `.lst` files are converted to JSON arrays at setup time by `tools/convertLST.py` and written to `lut/lst/`. Each file is a plain JSON array indexed by line number, preserving exact indices.

**Naming convention:** consecutive duplicate path components are collapsed.

| Source | Output |
|---|---|
| `data/art/critters/critters.lst` | `lut/lst/art_critters.json` |
| `data/proto/critters/critters.lst` | `lut/lst/proto_critters.json` |
| `data/art/items/items.lst` | `lut/lst/art_items.json` |
| `data/art/scenery/scenery.lst` | `lut/lst/art_scenery.json` |
| `data/art/misc/misc.lst` | `lut/lst/art_misc.json` |
| `data/art/intrface/intrface.lst` | `lut/lst/art_intrface.json` |
| `data/scripts/scripts.lst` | `lut/lst/scripts.json` |

**Critical:** the converter splits on `'\n'` exactly — not `splitlines()` — to match the behaviour of `data.ts::loadLst()`. Any deviation will cause silent index drift in FRM resolution.

### Migration strategy
The runtime LST path (`data.ts::getLstId()`) is **not removed** — it stays intact as a fallback while call sites are migrated one at a time.

A parallel helper `getLstJson(lst, id)` reads from `lut/lst/` instead. Call sites in `pro.ts` are the primary migration target:

| Call site | LST | Status |
|---|---|---|
| `pro.ts::getCritterArtPath()` | `art/critters/critters` | 🔜 next |
| `pro.ts::lookupInterfaceArt()` | `art/intrface/intrface` | 🔜 next |
| `pro.ts::lookupArt()` | `art/items/items`, `art/scenery/scenery`, `art/misc/misc` | 🔜 next |
| `pro.ts::loadPRO()` | `proto/critters/critters` + 4 others | 🔜 next |
| `data.ts::lookupScriptName()` | `scripts/scripts` | later |

Skilldex and audio do **not** use LSTs and are not part of this migration.

When all call sites in a file are migrated, `getLstId()` calls in that file are removed. Once all files are migrated, `getLstId()` and `loadLst()` in `data.ts` are deleted.

## Installation

To use this, you'll need a few things:

-   A copy of Fallout 2 (already installed). You can buy one on [GOG](https://www.gog.com/en/game/fallout_2), download
    the standalone installer, and unpack on any platform supported by
    [innoextract](https://github.com/dscharrer/innoextract), or run the installer `.exe` if you're on Windows.

The other dependencies (on macOS with [Homebrew](https://brew.sh): `brew install pipenv innoextract node`):

-   Python 3.11 or later (the locked numpy 2.4 needs it; `tools/` already uses 3.10 syntax). Python 2 is not supported.

-   [Pipenv](https://github.com/pypa/pipenv) for Python dependency management.

-   The TypeScript compiler, installed via `npm install` (you'll need [node.js](https://nodejs.org/en/)).

-   [FFmpeg](https://ffmpeg.org/) for sound, movies and talking-head speech: on the PATH, or `ffmpeg.exe` placed in
    the project root (it is not part of the repository).

Once you've got all that, you can start trying it out.

Open a command prompt inside the DarkHarold2 directory, and then run:

```
pipenv install
pipenv shell
python tools/setup.py path/to/Fallout2/installation/directory
```

Or use the graphical front-end (`python tools/pipeline_gui.py`) to pick which stages to
run, whether to overwrite existing output, and whether to delete the raw source files
once converted. A Requirements panel shows whether numpy, Pillow, fontTools, FFmpeg and
node.js are there, and **Run** warns before it starts when a ticked stage needs one that
is missing (without numpy or Pillow it does not start; an option turns this check off).
Two progress bars show the whole run (stage i of n) and the running
stage (file i of n, with the file's name). Its output panel can show errors and warnings only, stage summaries, or
every file, collapses repeated lines, and copies or saves just what is shown — handy
for bug reports. **Cancel** stops a run and offers to remove the files it wrote
(git-tracked files are never touched).

This will take a few minutes, it's unpacking the game archives and converting relevant game data into a format DarkHarold2 can use.

You'll need an HTTP server to run (despite being all static content) due to the way browsers sandbox requests.
If you're comfortable with setting up nginx, lighttpd, or Apache, go for that. If not, a simple way is to use Python:

-   Python 3: `python -m http.server`

The pipeline's last stage, `compile_ts`, compiles the source code to `js/` (it runs
`npm install` first when `node_modules/` has no TypeScript yet, and needs node.js). After
changing `src/`, or without that stage, run `npm install` once and then `npx tsc`.

Checks (node.js 22 or later; GitHub Actions runs the first five on every push and pull request,
`.github/workflows/ci.yml`):

| Command | What it checks |
|---|---|
| `npm run build` | `tsc -p .`, must report 0 errors (writes `js/` with source maps) |
| `npm run format:check` | Prettier (`npm run format` rewrites) |
| `npm run cycles` | the import cycles between modules; CI fails if the largest grows (`--max 73`) |
| `npm run checks` | every `npm run *check` below in one go: tsc once, then each check, one summary (`--only a,b`, `--skip a,b`, `--verbose`); a check without the game data counts as skipped. Local, like parity |
| `npm run lint:ratchet` | ESLint over `src/`; fails only if errors or warnings rise above `tools/eslintBaseline.json` (`-- --update` lowers it) |
| `npm test` | unit tests (`test/*.test.mjs`, `node --test`) of formula code against values from fallout2-ce |
| `npm run smoke` | boots `play.html?<map>` headless (artemple, klamall, denbus1) and fails on page errors; `SMOKE_SYNC_XHR=1` counts blocking requests; `SMOKE_IMPORT=1` boots from a browser import only (service worker + OPFS, `wiki/browser_import_plan.md`). Needs the game data |
| `npm run storycrawl` | the AutoCrawler's story crawler on both script backends; fails unless VM = Lua (`--save` / `--compare` a stored run); `STORY_IMPORT=1` crawls from a browser import only (VM, fails on blocking requests the service worker misses). Needs the game data |
| `npm run autocheck` | gameplay invariants headless: save/load round trip on every map, GVAR watcher during the story crawler (counters below 0), barter conservation (`agent/README.md`). Needs the game data |
| `npm run questcheck` | plays the ways through each quest headless (default Arroyo and Klamath, `--locations all` for every town, ~25 min): teleports to each step, sets the stats / items / variables it needs, forces and samples the skill rolls (`wiki/autocrawler.md` §11). Needs the game data with decompiled scripts |
| `npm run skillcheck` | skill checks headless: every skill against CE's formula (stats, tags, traits, perks, difficulty, blindness), every drug's stat changes, First Aid / Doctor, and every way a script reacts to a skill or item used on its object — locks with the Skilldex and each lockpick, traps, repair, science … (rolls forced, flipped, then free dice; `wiki/autocrawler.md` §12). Needs the game data with decompiled scripts |
| `npm run exitcheck` | every way into a map — exit grids, elevators, world map entrances, random start points — must reach a map, elevation and free hex that exist and not land on another exit grid; `-- --play` walks every exit grid in the browser and compares where DH2 puts the player with CE's `mapHandleTransition` (`wiki/autocrawler.md` §14). Needs the game data |
| `npm run combatcheck` | random attacks (every weapon and its ammo, player or critter attacker, armor, distance, light, hit location, perks, traits, blindness, knock-down, difficulty) set up in the browser; DH2's hit chance, critical chance, damage and knockback must equal CE's `attackDetermineToHit` / `attackComputeDamage` (`tools/ceCombat.mjs`, `wiki/autocrawler.md` §15). Needs the game data |
| `npm run perkcheck` | random characters (SPECIAL, traits, perks, level, skill points) built in the browser; DH2's stats, the perks the level-up dialog offers and a level-up (HP, skill points, free perk) must equal CE's — the perk table read from the CE source itself (`wiki/autocrawler.md` §16). Needs the game data and `raw/fallout2-ce` |
| `npm run itemcheck` | every drug taken one to four times (healing, poison, radiation, stacking limit, delayed effects, addiction with Chem Reliant / Resistant and Flower Child), the skill books, flares and power cells on the car, used in the browser as the inventory does and compared with CE's `_item_d_take_drug`, `_obj_use_book`, `_obj_use_flare`, `_obj_use_power_on_car` (`wiki/autocrawler.md` §17). Needs the game data and `raw/fallout2-ce` |
| `npm run worldcheck` | random-encounter rolls on the world map (position, time of day, difficulty, luck, level, Explorer / Ranger / Scout, Outdoorsman, motion sensor, car, the GVARs of the table conditions, spent counters, Frank Horrigan) through DH2's `rndEncounterOccurred`, compared with CE's `wmRndEncounterOccurred` / `wmRndEncounterPick` and its own C-style read of `worldmap.txt` (`wiki/autocrawler.md` §18). Needs the game data |
| `npm run partycheck` | parties of one to five companions from party.txt with a level-up state through a run of PC level-ups (the level-up schedule, early roll, stage protos, SPECIAL / skills / HP after) and each companion's allowed options, compared with CE's `_partyMemberIncLevels` / `_partyMemberCopyLevelInfo` / `partyMemberSupports*` (`wiki/autocrawler.md` §19). Needs the game data and `raw/fallout2-ce` |
| `npm run bartercheck` | merchant tables (ammo stacks with a partial top box, loaded weapons, containers with contents, caps) with both sides' Barter, Master Trader, the script's barter modifier and the merchant's reaction, priced by DH2's `barterQuote` and compared with CE's `_barter_compute_value` / `itemGetCost` / `objectGetCost` (`wiki/autocrawler.md` §20). Needs the game data |
| `npm run travelcheck` | world map walks (on foot or in the car with its fuel and upgrades, Pathfinder, Scout, the walk masks) run frame by frame through DH2's `walkFrame` and compared with CE's `wmPartyWalkingStep` / `wmCarUseGas` / `wmSubTileMarkRadiusVisited` / `wmGameTimeIncrement`: the path, the clock, the fuel, the visited subtiles (`wiki/autocrawler.md` §21). Needs the game data |
| `npm run restcheck` | Pip-Boy rests (every option, with poison, radiation and the midnight check, a withdrawal on its way, Fast Metabolism / Chem Reliant / Flower Child) run through DH2's `pipboyRestSteps` and compared with CE's `pipboyRest` / `_Check4Health` and the queue: clock, hit points, poison, radiation, stats, the queued events (`wiki/autocrawler.md` §22). Needs the game data |
| `npm run aicheck` | NPC combat decisions (AI packet, INT, AP, crippled arms, an inventory of weapons and ammo, the weapon in hand, the defender's distance) compared with CE `combat_ai.cc`: the weapon chosen (`_ai_search_inven_weap` / `_ai_best_weapon` / `_ai_can_use_weapon` / `aiHaveAmmo`), primary or secondary attack (`_ai_pick_hit_mode`), the called-shot location (`_ai_called_shot`) (`wiki/autocrawler.md` §23). Needs the game data |
| `npm run carcheck` | The car on local maps: every map whose script places the car (`create_object_sid(PID_DRIVABLE_CAR, …)`) entered the way CE's world map lets the party out, with fuel and with an empty tank — the car on a tile the script names, the trunk parked by `zicrtrnk` with its blocking hexes, `car_current_town`, and using the car (`give_car_to_party`, `worldmap.cc wmCarGiveToParty`) (`wiki/autocrawler.md` §24). Fuel, speed and running out of gas on the world map are in `npm run travelcheck`. Needs the game data and the decompiled scripts |
| `npm run endcheck` | The endings: `lut/endgame.json` and `lut/enddeath.json` against CE's own parse of `data/endgame.txt` / `enddeath.txt`, the slides the victory slideshow plays (`endgame.cc endgamePlaySlideshow`) and the death ending picked (`endgameSetupDeathEnding`) for random GVARs, area states, levels and seeds (`wiki/autocrawler.md` §25). Needs the game data |
| `npm run karmacheck` | The character screen's karma folder (karma and its title, the other karmas, town reputation tiers of the known towns, addictions) for random GVARs and town states against CE `character_editor.cc characterEditorDrawKarmaFolder`, with `karmavar.txt` / `genrep.txt` parsed as CE does (`wiki/autocrawler.md` §26). Needs the game data |
| `npm run reactcheck` | The engine's part of NPC reactions: `giq_option`'s INT + Smooth Talker test, the talking head's starting fidget from the speaker's reaction and its transition after an option, all combinations against CE `_op_giq_option`, `reactionTranslateValue` and `_talk_to_critter_reacts` (`wiki/autocrawler.md` §27). Needs the game data |
| `npm run pathcheck` | Walking paths on random maps (the player or a critter, goals 1–25 hexes away, free or blocked, in and out of combat) against CE `animation.cc pathfinderFindPath` with `_obj_blocking_at` and `canUseDoor`, built from the map's objects: path or none, length, cost and route (`wiki/autocrawler.md` §28). Needs the game data |
| `npm run invcheck` | Inventory weight, carry weight and taking an item (random inventories: ammo stacks, loaded weapons, bags with contents, power armor, hidden items, wielded / worn stacks; the dude with ST 1–10, Small Frame, Strong Back, or a proto critter) against CE `item.cc itemGetWeight` / `objectGetInventoryWeight` / `itemAttemptAdd` and `stat.cc` (carry weight, the overload AP penalty) (`wiki/autocrawler.md` §29). Needs the game data |
| `npm run lightcheck` | The floor light on random maps — the map's own lights, then random light changes (distance 0–10, intensity 0 to 70 000) — tile by tile against CE `object.cc _obj_rebuild_all_light` / `_obj_adjust_light` (its v28 table, `_light_distance` and blocking switch read from the vendored CE source and run as written), and `objectGetLightIntensity` per critter (`wiki/autocrawler.md` §30). Needs the game data |
| `npm run statuscheck` | Knock-downs, knock-outs, lost turns and crippled arms (random flags, END, queued events, AP, weapons, defenders) against CE `combat.cc _set_new_results` / `_combat_standup` / `_combat_turn` / `_combat_check_bad_shot` and `critter.cc knockoutEventProcess` (`wiki/autocrawler.md` §31). Needs the game data |
| `npm run critcheck` | Critical hits and failures on seeded RNG (defender kind, hit location, Better Criticals, weapon; attacker, Luck, weapon, ammo, rounds, the day) against CE `combat.cc attackComputeCriticalHit` / `attackComputeCriticalFailure`, with the critical tables, `criticalsInit`'s fixes and `_cf_table` read from the CE source (`wiki/autocrawler.md` §32). Needs the game data |
| `npm run burstcheck` | Burst fire on seeded RNG against CE `combat.cc _compute_spray` (rolls, split of the rounds, the three lines) with `tile.cc`'s screen geometry ported (`wiki/autocrawler.md` §33). Needs the game data |
| `npm run spatialcheck` | Spatial scripts on all 27 maps that have them: a critter walks, is knocked back or placed on and around each spatial; the `spatial_p_proc`s that run against CE `scripts.cc scriptsExecSpatialProc` / `animation.cc _object_move` (`wiki/autocrawler.md` §34). Needs the game data |
| `npm run pipcheck` | The Pip-Boy STATUS page (quest locations, quest lists and their strike-through, holodisks) for random quest and holodisk GVARs, and the `quests.txt` / `holodisk.txt` tables, against CE `pipboy.cc questInit` / `holodiskInit` / `pipboyWindowHandleStatus` (`wiki/autocrawler.md` §35). Needs the game data |
| `npm run hotkeycheck` | Static, no browser: the game screen's keys in `src/hotkeys.ts gameHandleKey` against CE `game.cc gameHandleKey` (each key handled, and with the same action) (`wiki/autocrawler.md` §36) |
| `npm run explcheck` | Explosions on seeded RNG: grenades, rockets and `DAM_EXPLODE` through `computeExplosionOnExtras` (ring walk, blocking, backwash, the 6 extras) and scripted explosions through `explosionBlast`, against CE `combat.cc _compute_explosion_on_extras` and `actions.cc actionExplode` (`wiki/autocrawler.md` §37). Needs the game data |
| `npm run agecheck` | Revisited maps: living and dead critters with items and jammed locks on all three elevations through `mapLoadSavedAging` against CE `map.cc mapLoadSaved` / `_map_age_dead_critters` with `maps.txt`'s `dead_bodies_age` (`wiki/autocrawler.md` §38). Needs the game data |
| `npm run xpcheck` | Kill experience: a dying critter's who-hit-me, the fight's experience and the kill counter, and `giveExps`'s message, against CE `combat.cc _apply_damage` / `_damage_object` / `_combat_give_exps` (`wiki/autocrawler.md` §39). Needs the game data |
| `npm run seqcheck` | The combat sequence: who acts next round and in which order, and the first round's list and who-hit-me's, against CE `combat.cc _combat_sequence` / `_compare_faster` / `_combat_sequence_init` (`wiki/autocrawler.md` §40). Needs the game data |
| `npm run logcheck` | Combat messages: random attacks (either side the dude or a critter of either gender, oops, flags, damages, hit locations, critical messages, extras, weapon strength, brief / verbose) read back from the message window against CE `combat.cc _combat_display` and its helpers (`wiki/autocrawler.md` §41). Needs the game data |
| `npm run deathcheck` | Deaths: the death animation (`pickDeath`), the corpse of a kill without animation (hidden items destroyed) and the drop after electrified / exploded to nothing, against CE `actions.cc _pick_death` / `_show_death` and `critter.cc critterKill`, with `art/critters` standing for `artExists` (`wiki/autocrawler.md` §42). Needs the game data |
| `npm run perccheck` | Perception: `isWithinPerception` and `obj_can_hear_obj` for random observers and targets (facing, PER, multihex, Stealth Boy, the dude sneaking, combat) against CE `combat_ai.cc isWithinPerception` (`wiki/autocrawler.md` §43). Needs the game data |
| `npm run apcheck` | Action points: weapon attacks (Fast Shot, Bonus HtH Attacks, Bonus Rate of Fire, aimed), unarmed moves and reloads against CE `item.cc weaponGetActionPointCost` (`wiki/autocrawler.md` §44). Needs the game data |
| `npm run sightcheck` | Line of sight: `obj_can_see_obj`'s straight line past critters, scenery, walls and items with hidden, no-block, multihex, shoot- and light-through flags against CE `animation.cc _make_straight_path_func` / `object.cc _obj_blocking_at` (`wiki/autocrawler.md` §45). Needs the game data |
| `npm run savecheck` | Deep save / load: per map the seeded changes of play (kills, hidden objects, doors, turns, LVARs, script timers, the dude's weapon, ammo and armor), then every object's fields, the dude, GVARs, MVARs and timers compared after a save and load, and after leaving the map and coming back (the map cache), against CE `loadsave.cc` / `map.cc` (`wiki/autocrawler.md` §46). Needs the game data |
| `npm run invopcheck` | Inventory operations: seeded `add_mult_objs_to_inven` / `rm_mult_objs_from_inven` runs (ammo top boxes, loaded weapons, charges, money) against CE `item.cc itemAdd` / `itemRemove` / `_item_identical` (`wiki/autocrawler.md` §47). Needs the game data |
| `npm run protocheck` | Protos against the original `.pro` files (read from the install's `data/`, `patch000.dat`, `master.dat` by `tools/dat2.mjs`): every `proto/pro.json` field against CE `proto.cc protoRead`, and the `proto_data` intrinsic for every proto and member against `protoGetDataMember` (`wiki/autocrawler.md` §48). Needs the game data and a Fallout 2 install |
| `npm run mapfilecheck` | The converted maps against the original `.map` files read as CE `map.cc mapLoad` reads them: entrance, floor and roof tiles, spatial scripts, and per object pid, art, flags, tile, rotation, light, script, critter data, item / door / stairs / exit-grid data and inventory (`wiki/autocrawler.md` §49). Needs the game data and a Fallout 2 install |
| `npm run portalcheck` | Stairs, ladders and map transitions: every stairs and ladder of the maps plus seeded edge cases against CE `proto_instance.cc useStairs` / `useLadderUp` / `useLadderDown` and `map.cc mapHandleTransition`, and a few used for real (where the dude stands afterwards) (`wiki/autocrawler.md` §50). Needs the game data |
| `npm run turncheck` | Combat turns: AP at a round's start, the free move of Bonus Move, unused AP as AC (HtH Evade included) and the turns knocked-out or turn-losing critters skip, against CE `combat.cc _combat_set_move_all` / `_combat_turn` and `stat.cc critterGetStat(STAT_ARMOR_CLASS)` (`wiki/autocrawler.md` §51). Needs the game data |
| `npm run stealcheck` | Stealing and planting: the steal count, item size, facing, knocked-down / out targets, Pickpocket, party members and criticals, through `skillUse.ts performSteal` against CE `skill.cc skillsPerformStealing` (`wiki/autocrawler.md` §52). Needs the game data |
| `npm run queuecheck` | The timed event queue: events on four owners run through `game_time_advance`, the other clock jumps and a rest, adding events, removing an owner's or stopping the queue, against CE `queue.cc queueAddEvent` / `queueProcessEvents` and `interpreter_extra.cc opGameTimeAdvance` (`wiki/autocrawler.md` §53). Needs the game data |
| `npm run fidcheck` | `obj_art_fid`, `art_anim`, `obj_pid` and `obj_is_carrying_obj_pid`: every object of nine maps against its map-file fid, pid and inventory, and the dude with seeded armor, hand items and stance (standing, walking, running) against CE `art.cc buildFid` / `inventory.cc _adjust_fid`, and the rotation bits of corpses against the install's direction-split FRMs (`wiki/autocrawler.md` §54). Needs the game data |
| `npm run proccheck` | Proc dispatch: a probe script on a scenery object, an item and critters records which procs the engine's own paths run (use, pick up, drop, look, examine, skill, use item on, push, spatial, critter_dmg, a kill, kill_critter, destroy_object) and their source / target / fixed param, against CE's `scriptSetObjects` call sites (`wiki/autocrawler.md` §55). Needs the game data |
| `npm run elevatorcheck` | Elevators: every floor of every elevator stub on the maps. The request runs and the button is pressed, then the start floor, the travel sound, where the dude ends up (or the map transition) and the door shut are checked against CE `elevator.cc elevatorSelectLevel` / `scripts.cc scriptsHandleRequests` (`wiki/autocrawler.md` §56). Needs the game data |
| `npm run flagcheck` | Flag constants named as in CE's headers (OBJECT_*, DAM_*, …) against their CE values, and `obj_type`, `obj_item_subtype`, `obj_is_open`, `obj_is_locked` and `critter_state` on every object of nine maps (`wiki/autocrawler.md` §57). Needs the game data and `raw/fallout2-ce` |
| `npm run animcheck` | Every FRM against the original in the Fallout 2 install (fps, action frame, offsets, frame sizes and shifts), and the dude's pickup / use / use-on / skill sequences, whole or cut short, against what CE's `actions.cc` registers and `_anim_set_end` keeps, with the sprite offset (obj->x/y) at every step, walks and runs with turns frame by frame against `_object_move`, and weapon changes (put away, take out, the stand after them) (`wiki/autocrawler.md` §58). Needs the game data and the install |
| `npm run combatanimcheck` | One critter attacking another (unarmed, thrust, swing, guns with and without a visible projectile) with the outcome forced — hit with each result, knockback, miss, critical miss — at every violence level, from the front or behind, against CE's `actions.cc` sequence: the attack, point / unpoint, the dodge and its timing, the hit, knockdown and knockback animations, the normal and maximum-blood deaths (`_pick_death`, `_pick_fall`, `_action_blood`, the knockback slide, the fire dance, `_show_death`), the sounds, and both critters' sprite offsets (obj->x/y) through the attack (`wiki/autocrawler.md` §59). Needs the game data |
| `npm run figcheck` | Every critter figure with every weapon type it has art for, as an NPC, in all six rotations: each single animation from the stand and back, the falls with their stand-up, a walk and a run with turns. The sprite offset (obj->x/y) is checked at every frame against CE's `_object_animate` / `_object_move` / `_dude_stand` (`wiki/autocrawler.md` §68). Needs the game data |
| `npm run healcheck` | First Aid, Doctor, Repair (Traps / Science without a script) and the four medical kits on the player, an NPC or a robot — hurt, crippled, blind, dead or healthy, Healer ranks, the daily usage slots, a party member better at the skill, combat — against CE's `skill.cc skillUse` and `proto_instance.cc _protinst_use_item_on`: the rolls (chance, critical chance, who), HP healed, flags, time, XP, slots, messages, the kit (`wiki/autocrawler.md` §60). Needs the game data |
| `npm run reloadcheck` | Reloading from the HUD (in combat with some AP or out of it), dropping an ammo stack on a weapon (the Move Items window answering) and unloading from the item menu — the weapon in the hand or the list, alone or stacked, among ammo stacks of its caliber and others — against CE's `item.cc` / `interface.cc` / `inventory.cc`: the weapon, the whole inventory list afterwards, the AP, the READY sound (`wiki/autocrawler.md` §61). Needs the game data |
| `npm run trapcheck` | Setting a dynamite / plastic explosive timer from the interface bar or the inventory window — one or a stack, already ticking, Cancel, the Traps roll forced, Demolition Expert, a party member better at Traps — against CE's `_obj_use_explosive` / `_obj_use_item` / inventory use: the messages, the roll, where each explosive ends up, its queued explosion, an explosion at once (`wiki/autocrawler.md` §62). Needs the game data |
| `npm run sneakcheck` | Sneak — toggling it, the sneak event's roll and retry delay by skill, leaving the map, the run command and running while sneaking (Silent Running), Silent Death's condition, a party member better at Sneak — against CE's `critter.cc` sneak states / `sneakEventProcess`, `_dude_run` and `attackCompute` (`wiki/autocrawler.md` §63). Needs the game data |
| `npm run doorcheck` | Doors and containers — used by the player or another critter, opened / closed by a script, locked, jammed, a script that runs or overrides, a blocked doorway — against CE's `_obj_use_door` / `_obj_use_container` / `objectOpenClose`: the messages, the sounds, the script, open, passable, locked, jammed (`wiki/autocrawler.md` §64). Needs the game data |
| `npm run drugcheck` | Drugs, addiction and withdrawal — taken by the player or another critter, doses queued, addicted or not, a withdrawal pending or running, Chem Reliant / Resistant, Flower Child, a dose wearing off, withdrawal start / end, leaving the map — against CE's `item.cc` drug and withdrawal functions: the messages, the bonus layer, HP, the queued events, the addiction GVARs (`wiki/autocrawler.md` §65). Needs the game data |
| `npm run radcheck` | Radiation and poison — on a stand-in for the player: radiation and poison doses with resistances, Geiger counters, the poison event, the midnight radiation check, sickness and recovery events — against CE's `critter.cc` radiation and poison functions: the messages, the levels, the queued events, the stat penalties, HP and death (`wiki/autocrawler.md` §66). Needs the game data |
| `npm run charcheck` | Character creation — every premade `.gcd` as the character selector loads it and random characters as the creator's DONE hands them over — against CE's `gcdLoad`, `_ResetPlayer`, `critterUpdateDerivedStats` and `critterGetStat` with the trait modifiers: every stat, HP, level, name, gender, tags and traits (`wiki/autocrawler.md` §67). Needs the game data |
| `npm run scriptlint` | static script lint, a few seconds: message lines and .msg files the scripts ask for, LVARs past `local_vars=`, PIDs without a proto, scripts without a .lua, file-name case; new findings against `tools/scriptlintBaseline.json` (`wiki/autocrawler.md` §13). Needs the game data with decompiled scripts |
| `npm run parity` | `tools/luadiff.html` (VM vs Lua scripts) in headless Chromium; needs the extracted game data, so local only. First time: `npx playwright install chromium` (or it uses an installed Chrome / Edge) |

Browse to `http://localhost/play.html?artemple` (or whatever port you're using). If all went well, it should begin the game. If not, check the JavaScript console for errors.

Alternatively, Firefox can load directly from `file://` by opening `play.html` file.

Review `src/config.ts` for engine options. Be sure to re-compile if you change them.

Sound is converted by the pipeline's `export_audio` stage (default since 2026-10-23). Sound effects and music are decoded in Python (`tools/acmDecoder.py`, a port of CE's `sound_decoder.cc`) and need no external tool; speech (MP3) and movies need ffmpeg on the PATH or `ffmpeg.exe` in the project root.

## Debug Logging

All debug output is off by default and toggled at runtime via `Config.scripting.debugLogShowType`.
Flags are plain booleans on the global `Config` object — no rebuild needed.

### Enabling flags at runtime

Enable a single category in the browser DevTools console:

```js
Config.scripting.debugLogShowType.rolls = true
```

Enable multiple categories at once:

```js
Object.assign(Config.scripting.debugLogShowType, { combat: true, ai: true, damage: true })
```

### Flag reference

| Flag | Default | What it logs |
|------|---------|--------------|
| `stub` | `true` | Unimplemented script opcodes |
| `log` | `false` | `script log()` calls |
| `timer` | `false` | Timed event fire/cancel |
| `load` | `false` | Script file loads |
| `debugMessage` | `true` | `debug_message()` from scripts |
| `displayMessage` | `true` | `display_message()` (in-game console) |
| `floatMessage` | `false` | Floating critter messages |
| `gvars` | `false` | Global variable reads/writes |
| `lvars` | `false` | Local variable reads/writes |
| `mvars` | `false` | Map variable reads/writes |
| `tiles` | `true` | Tile/elevation changes |
| `animation` | `false` | Animation state transitions |
| `movement` | `false` | Pathfinding steps |
| `inventory` | `true` | Inventory add/remove |
| `party` | `false` | Party member status |
| `dialogue` | `false` | Dialogue node entry/exit |
| `combat` | `false` | Turn flow, enrollment, forceEnd |
| `ai` | `false` | AI packet lookup, action chosen, AP spent |
| `rolls` | `false` | Hit chance, roll result, hit/miss/crit |
| `skills` | `false` | Skill check rolls and outcomes (Lockpick, Doctor, Steal, …) |
| `damage` | `false` | Full damage formula: RD/CM/ADR/ADT/Base/Adj/Final |
| `script` | `false` | Script execution tracing (verbose) |
| `map` | `false` | Map load, exit grid, elevation |
| `object` | `false` | Object create/destroy/flags |
| `audio` | `false` | Audio load/play/stop |
| `renderer` | `false` | WebGL draw calls |
| `lighting` | `false` | Lightmap recalculation |
| `worldmap` | `false` | Worldmap travel and transitions |
| `encounters` | `false` | Random encounter rolls |
| `saveload` | `false` | Save/load slot operations |

### Example: auditing a combat encounter

1. Load `play.html?artemple`
2. In DevTools console:
   ```js
   Config.scripting.debugLogShowType.rolls = true
   Config.scripting.debugLogShowType.damage = true
   Config.scripting.debugLogShowType.ai = true
   ```
3. Trigger combat with a Giant Ant
4. Expected DevTools output:
   ```
   [ai]    [AI] Giant Ant turn start — AP: 10, packet: Giant Ant
   [ai]    [AI] Giant Ant → attack on you (AP cost: 4)
   [rolls] Giant Ant attacks you — hit chance: 45%
   [rolls] Giant Ant misses you. (roll: 67 vs target: 45)
   [damage] RD: 3 | CM: 2 | ADR: 30 | ADT: 4 | Base: 3 | Adj: 0 | Final: 0
   ```

Player-visible results (hits, damage, kills) still appear in the in-game console regardless of these flags.

## Combat Log

Every combat event (turn start/end, attack rolls, damage, AI decisions, kills) is appended to a structured in-memory log as `EventLogEntry` objects. The log persists across map changes and is saved with the save game, so you can review a full fight's history even after it ends.

### Exporting

Open the browser console during or after combat and call:

```js
exportEventLog()             // defaults to "full" tier
exportEventLog("summary")
exportEventLog("diagnostic")
```

This downloads a JSON file named `eventLog_<tier>_<timestamp>.json`.

You can also inspect the live log without downloading:

```js
__eventLog              // the full array
__eventLog.length       // number of entries recorded so far
```

## Save Files

Saves are kept in the browser's IndexedDB, so they stay with that browser profile. To move one to
another browser or machine, or attach it to a bug report, use the console:

```js
exportSave()                  // the newest save → <name>_<date>_<time>.dh2save.json (the save's own date)
exportSave("tttt")            // the newest save with that name (a number picks the save id)
importSave()                  // pick a .json file, store it as a new save and load it
importSave(false)             // store it only; it shows in the Load Game list
importSave("saves/tttt.json") // read it from a URL instead of a file picker
exportAllSaves()              // every save in one file: dh2saves_<date>.jsonl.gz (gzip, one save a line)
importAllSaves()              // pick such a file; each save in it becomes a new save
```

### Tiers

| Tier         | Fields included                                                                 | Use case                          |
|--------------|---------------------------------------------------------------------------------|-----------------------------------|
| `summary`    | `round`, `turn`, `actor`, `action`, `result`, `damage` (only when > 0)         | Quick sanity check, who did what  |
| `full`       | All fields except `RD`, `DT`, `DR`, `CD`, `ammoX`, `ammoY`, `critMultiplier`, `critChance` | Normal debugging session |
| `diagnostic` | Every field, unfiltered                                                         | Chasing damage formula bugs       |

### Persistence

The event log is serialised into the save game. When a save is loaded, `globalState.eventLog` is restored from the file, so the full fight history is available even after a page reload. Saves written before the `eventLog` field was introduced are loaded cleanly (the log starts empty).

## Bug Reports

The full guide to the recorder, replays, save files, sizes and bug reports:
[wiki/action_recorder.md](wiki/action_recorder.md).

One file with everything needed to look at a bug and replay it (console, every page load):

```js
exportBugReport("the guard walks through the wall")       // the game now → dh2bug_<note>_<date>.dh2bug.json.gz
exportBugReport("...", { save: "name" })                  // the same for a stored save
importBugReport()                                         // pick a .dh2bug file (or importBugReport("url"))
```

The bundle holds the game at that moment as a save (with its action recording since the load
before), the parent saves the recording goes back through (up to 8), the last 300 console errors
and warnings (captured from page load, uncaught errors and rejected promises too), the combat
event log (inside the save), the settings that change behaviour (script backend, script fixes,
mods, `record_actions`, mouse / talk mode, ...) and the browser. About 70–80 KB gzipped per save in
it. `importBugReport()` prints the note and the errors, stores the game as a save named
`bug: <note>` (load it to stand where the report was made), stores the parent saves under their
own names, and makes the recording `__recording`: `replayRecording()` replays the actions that led
there (or `replayHistory("bug: <note>")` the whole chain).

### Error log

Every error and warning the game produces — `console.error` / `console.warn`, uncaught errors,
rejected promises, and `dbgWarn` calls even while their category is off — is folded into one entry
per kind of message, with a count, the first / last game tick and the maps (`src/errorLog.ts`).
The game's log goes into every save (`errorLog`) and comes back with the load, so a save carries
the errors of the play that led to it; NEW GAME empties it. A second, all-time copy over every
session stays in `localStorage`. In the console: `errorLog()` (this game), `errorLog('all')`,
`clearErrorLog('all')`. `npm run autocheck` lists what its games logged, and its `errors` check the
logs in the exported saves of `agent_saves/`.

## Action Recorder

Records what you do while play-testing — one compact entry per action — so a session can be
replayed later as an automated test run that reports where the game first behaves differently.
DH2 test tooling (no CE equivalent). User guide: [wiki/action_recorder.md](wiki/action_recorder.md).

**Automatic (`[dh2] record_actions=1`, the default):** nothing to start or stop. Every save, every
save load and every NEW GAME starts a piece of recording, and every save stores the piece up to that
moment (the save's `recording` field: the actions since the save made or loaded before it, or since
NEW GAME with a snapshot of the first map). After a page reload you just load a save; the next piece starts
there. Every save also carries **its whole chain** (`history`): every earlier piece back to the
start — NEW GAME, a `startRecording()` snapshot, or the first save that was loaded without a
recording (that save itself becomes the start) — gzip-compressed, so it does not depend on the
earlier saves: overwrite or delete them and the history is still complete. `record_actions=0` is CE: no recording, and the RNG keeps its one seed
(the recorder reseeds it before every action).

The console commands are registered on every page load:

```js
recordingStatus()             // what is being recorded now (from which save, how many actions, size)
replaySave("name")            // load the save's parent, replay its piece, compare with the save
replayHistory("name")         // the save's whole chain, oldest piece first, from that save alone
replaySinceStart()            // the game being played, from its start (NEW GAME or the chain's oldest save)
replaySinceSave()             // the game being played since its last save or load
replayFromSave("name")        // the game being played since one of its saves (or a slot number: replayFromSave(3))
gameSize()                    // the game as a save would store it now, by part (maps, recording, ...)
saveSize()                    // every stored save with its size and the recording's share
saveSize("name")              // one save by part (a number picks the save id)
startRecording()              // a piece from a snapshot of the game now (reloaded at once), also with record_actions=0
startRecording({ seed: 7 })   // the same with a chosen RNG seed
stopRecording()               // end the current piece (it becomes __recording); the next load / NEW GAME starts one
exportRecording()             // download __recording as <map>_<date>.dh2rec.json.gz ({ gzip: false } for plain JSON)
exportRecording({ save: "name" }) // a save's piece, with its parent save packed in (replays anywhere)
importRecording()             // pick a .gz / .json file (or importRecording("url")); becomes __recording
replayRecording()             // replay __recording; report on the console and autoCrawler.getLastReplayReport()
downloadReplayReport()        // the last replay's report as JSON
```

`exportSave()` exports a save with its recording and its whole history. `replayHistory` starts each
piece from its own snapshot, else from its real parent save while that is still stored, else from
the state the replay of the piece before ended in (the moment that save was made);
`replayHistory("name", { useSaves: false })` never uses the stored saves.

Headless, on both script backends (needs the extracted game data, like the story crawler):

```bash
npm run storycrawl -- --replay my_session.dh2rec.json.gz [--backends vm,lua] [--stop]
```

**What is recorded:** walk / run targets (tile), using an object, talk / look / pick up / use /
loot / push from the action menu (objects by `pid@tile` where they stood when the map loaded),
skill use, use item on, dialogue option picks (option, speaker's script, option text), barter
moves / Offer / Talk, inventory actions and slot moves, every Move Items quantity, combat start,
attacks, called-shot regions, hit mode, swap hands, end turn / end combat, world map walking,
area and entrance picks, save and load, the loot window (moves, Take All, Done), steal / plant
attempts, companion-trade moves / Offer / Talk, perk picks (with the Tag! and Mutate! follow-up
picks), what the character screen keeps on Done / Cancel (skills, tags, skill points, SPECIAL,
perks, traits), the Pip-Boy rest option and explosive timer settings. Each entry also notes the
frame, the game tick, the player's tile, the map / elevation when they changed and the GVARs
that changed since the entry before — the per-step check. Opening and closing windows that change
nothing (inventory, Pip-Boy, skilldex) is not an entry; bags opened inside the loot / steal
windows are not recorded.

**Determinism:** a piece starts at the end of a load (the replay starts with the same load of the
parent save, or of the snapshot; a NEW GAME piece's replay then sets the GVARs and map variables
back to the snapshot's, since its load ran the map's load procedures once more), the RNG is reseeded before every action (and when a map finishes loading) from the
recording's seed, the game loop's own schedule restarts at the start (`resetLoopSchedule`), and
the replay runs the recorded frames at the recorded times (a frame-time track: animations and the
10 Hz game tick run on real time) while it pins the game clock to each entry's tick. Time read
*inside* a frame is not recorded, so a walk can end a hex off: a player tile within one hex counts
as drift, not a divergence (`replayRecording(rec, { tileTolerance: 0 })` for exact). A `load`
entry replays only where that save exists (move it with `exportSave()` / `importSave()`).

**Size:** an hour of play at 30 fps with ~2,400 actions adds ~430 KB to a save while it is the
current piece (half of it the frame-time track); once a load ends it, it moves into the history
compressed (~4:1 for the actions, the chain's start snapshot ~90 KB). A long playthrough's history
grows by roughly 100 KB per hour of play in every save.
A NEW GAME or `startRecording()` piece carries its start snapshot (a save of the current map and
every changed map, ~1.4 MB as JSON in Arroyo; ~0.7 MB at NEW GAME in Arroyo's temple). Saves
themselves are ~1.4 MB and grow with every map you change; `gameSize()` / `saveSize()` show where
the bytes are and mark a save over 20 MB. An exported recording is gzip by default (~20:1).

## FAQ

**Note**: This section has been copied from `README.md` of DarkFO, the answers don't represent opinions of the current maintainer
of DarkHarold2 and are only given to explain the status quo. The technical direction of DarkHarold2 may change in the future.

-   **Q:** Why TypeScript? Why a browser?

    A: Everyone has a browser: it's a portable platform for running code with more features than people expect.
    There are other projects that use native code already... and are already seeing segfaults. :)

    The project started out in JavaScript and was ported to TypeScript as it was continuing to grow. TypeScript strikes
    an excellent balance between useful and safe.

-   **Q:** But why Python?

    A: Python is actually quite fast when written well, despite many peoples' expectations. It is very elegant and allows me to write
    backend code like file parsers and exporters with tiny code, very few troubles, and that I know is portable and safe.

-   **Q:** Do I need `acm2wav` for sound?

    A: No. The pipeline decodes ACM itself (`tools/acmDecoder.py`, a port of CE's `sound_decoder.cc`; sound effects mono, as CE plays them: `tools/acmMono.py`). It matches acm2wav's output sample for sample, and unlike ffmpeg's decoder it doesn't drop the end of some files. (Background: [darkf/darkfo#30](https://github.com/darkf/darkfo/issues/30))

-   **Q:** Why convert all assets up front, why not load them directly?

    A: Because it would require more processing time to load them each time they're needed rather than having them already in a sane, modern format.

    By converting, for example, FRMs (a proprietary Interplay format) to PNGs (a ubiquitous, open modern format) we allow normal browsers or image viewers to open them, as well as edit them -- a huge win for modders. Other games or tools could take advantage of the new formats as well.

-   **Q:** Why do this at all?

    A: Why not? It's a fun project, and I love Fallout. Fallout 1 and 2 do not run particularly well on modern machines, even with engine hacks. They're also hard to mod -- I'd like to change that.

## Development / Debug

`src/debug.ts` exports a typed `debug` object with cheat/testing utilities.
All methods return immediately unless `Config.engine.debug` is `true` (the default).

### Developer console (`play.html#dev`)

The DH2 console commands — `skipTemple()`, `revealWorldmap()`, `giveCar()`, `blackBar()`,
`lightingDebug()`, `setEggMode()`, `setDevKeys()`, the other `set...()` switches and the
`debugGlobalState` / `debugRenderer` / `debugLightmap` handles — are only registered when the URL hash
has `dev`: `play.html#dev`, or with other hash keys `play.html#script_backend=lua&dev`
(`src/devConsole/`), or on every start with `dev_console=1` in the `[dh2]` section of `fallout2.cfg`. `exportEventLog()` / `__eventLog` (Combat Log), `exportSave()` / `importSave()` (Save Files) and `globalState`, `Config`,
`Scripting` are always there.

`play.html#novid` (or `#dev&novid`) starts without any movie: no logos or intro before the main
menu, no elder after character creation, and the scripted movies count as seen at once — for
testing (`src/init.ts noMoviesRequested`).

World map: `encounterLog()` prints one line per random-encounter roll (square, chance, roll, result;
`encounterLog(false)` stops it), `encounterStats()` prints the counters as one line of JSON to copy
(world map fps, walking seconds, travel px/s, game hours per walking second, rolls, skipped rolls,
expected and actual encounters), `resetEncounterStats()` starts counting again, and `setWalkSpeed(x)`
changes the world map travel speed (1 = CE; game time per distance stays CE's).

Scrolling: `scrollDebug()` prints the player's hex, the view-centre hex and how far the view can scroll
each way (copyable JSON); `scrollLog()` prints one line whenever a scroll is refused (scroll blocker,
player limit, grid or black border) or the view is centred, and warns with the call stack when the view
centre crosses a scroll-blocker wall; it stays on across reloads until `scrollLog(false)`. See
`wiki/scroll_clamping.md`.

### Enabling

`Config.engine.debug` is on by default (`src/config.ts`); the AutoCrawler needs it too.

### Using from the Browser DevTools

Because the game uses ES modules you cannot call `debug.*` directly in the
DevTools console. Use a dynamic import snippet instead:

```js
const { debug } = await import('./js/debug.js')
debug.addXP(2000)
```

Or wire it once per session at the top of a console snippet:

```js
window._debug = (await import('./js/debug.js')).debug
_debug.addXP(2000)
```

### Available methods

| Method | Description | Example |
|---|---|---|
| `addXP(n)` | Add `n` experience points. Fires level-up and opens the perk picker if the XP threshold is crossed. | `debug.addXP(2000)` |
| `skipTemple()` | Skip the Temple of Trials: load Arroyo Village at the temple exit's destination (map 4, tile 11683). Also on `window` as `skipTemple()` (`play.html#dev`). | `debug.skipTemple()` |
| `revealWorldmap()` | (`window`, `play.html#dev`) Open the worldmap with every square, town and entrance revealed; clicks (map or town list) then move the party there at once — no game time, no encounters. `revealWorldmap(false)` reveals without instant travel; `setInstantTravel(false)` stops it. DH2 debug, not in CE. | `revealWorldmap()` |
| `setHP(n)` | Set player current HP to `n`. | `debug.setHP(1)` |
| `setKarma(n)` | Set player karma to `n`. Clamped to ±99999999. | `debug.setKarma(500)` |
| `combatLog()` | Returns the current `eventLog` array (same data exported by the Combat Log tools). | `debug.combatLog()` |
| `teleport(map)` | Load a map by name. | `debug.teleport('artemple')` |
| `giveItem(pid)` | Add an item with the given prototype ID to the player's inventory. | `debug.giveItem(41)` (caps) |
| `step(dtMs?)` | Advance the engine one logical frame without waiting for `requestAnimationFrame`. Used internally by the AutoCrawler; also useful for stepping through scripted sequences manually. | `debug.step()` |
| `movePlayer(tileNum)` | Teleport the player to a tile by number within the current map (no map reload). | `debug.movePlayer(18040)` |
| `crawlerMode(on)` | Silence noisy log categories (`stub`, `dialogue`, `combat`, `ai`) and set difficulty to neutral for a clean crawler run. | `debug.crawlerMode(true)` |

### Car system (worldmap travel)

In-game, the car is handed over by quest scripts (`GVAR_PLAYER_GOT_CAR` + metarule 31 `GIVE_CAR_TO_PARTY`). To enable it instantly from the DevTools console (`play.html#dev`) — **no in-game unlock required**:

```js
// Give the car with a full tank (80 000 fuel units)
giveCar()

// Give the car with a specific fuel amount
giveCar(40000)
```

`window.giveCar` sets `GVAR_PLAYER_GOT_CAR` and parks the car in the current town (its map script places it on the next map load), or puts the party in it outside any town. The car makes 4 worldmap steps per loop (+1 blower, +1 New Reno upgrade, +3 super car) for 100 fuel per loop (less with the fuel upgrades); encounters are halved while driving (CE ref: `worldmap.cc:3025-3082`, `wmCarUseGas`).

### Quick level-up test (no debug flag needed)

The classic one-liner works in any DevTools console without enabling debug
mode, because `globalState` is already exposed on `window`:

```js
globalState.player.addExperience(2000)
```

This triggers a level-up and opens the perk selection modal, useful for
testing the perk picker during development.

## AutoCrawler

The AutoCrawler is an automated testing tool that exercises dialogue trees and combat encounters
without manual intervention. It runs entirely at engine speed (no `requestAnimationFrame` delays)
and is exposed on `window.autoCrawler` when `Config.engine.debug` is `true`.

### Prerequisites

Enable debug mode in `src/config.ts`, rebuild (`npx tsc`), and load the game in the browser.
The crawler is imported automatically — no extra steps needed.

### Usage

All commands run from the browser DevTools console. Commands that start a crawl return a
`CrawlerReport` object. Pass it to `autoCrawler.downloadReport()` to save the result as JSON.

#### URL auto-start

Load the page with a `?crawl=` parameter to start a crawl automatically after the game initialises.
No DevTools interaction needed.

| URL | Equivalent to |
|---|---|
| `play.html?crawl=dialogue` | `autoCrawler.runDialogueCrawler()` on the default map |
| `play.html?crawl=combat` | `autoCrawler.runCombatCrawler()` on the default map |
| `play.html?crawl=maps` | `autoCrawler.runMapCrawler()` — smoke-tests all 156 maps |
| `play.html?crawl=story#script_backend=vm`, then `…=lua` | `autoCrawler.runStoryCrawler()` — the main-quest maps in story order, every dialogue path (with a purchase in every barter screen), then every scripted object's examine / look / use / pick-up / skill procedures, then game time passing (timed events, `map_update_p_proc`, critter heartbeats); the second run compares its trace with the first (`&maps=a,b` for a subset; changing only the `#…` part does not reload the page) |

To run on a specific map, call the function manually from the console after load (see below).

#### Console commands

**Replay an action recording (README → "Action Recorder"):**

```js
const report = await autoCrawler.runReplay(__recording, { stopOnDivergence: true })
```

**Crawl all talkable NPCs on the current map:**

```js
const report = await autoCrawler.runDialogueCrawler()
autoCrawler.downloadReport(report)
```

**Crawl all talkable NPCs on a named map (loads the map first):**

```js
const report = await autoCrawler.runDialogueCrawler('artemple')
autoCrawler.downloadReport(report)
```

**Crawl all hostile critters on the current map:**

```js
const report = await autoCrawler.runCombatCrawler()
autoCrawler.downloadReport(report)
```

**Crawl all hostile critters on a named map:**

```js
const report = await autoCrawler.runCombatCrawler('modmeeting')
autoCrawler.downloadReport(report)
```

**Smoke-test every map (load, check player position, record result):**

```js
const report = await autoCrawler.runMapCrawler()
autoCrawler.downloadReport(report)
```

**Inspect targets before crawling:**

```js
autoCrawler.listTalkableNPCs()      // returns Critter[] — NPCs with a talk proc
autoCrawler.listHostileCritters()   // returns Critter[] — critters flagged hostile
```

### Command reference

| Command | Description |
|---|---|
| `runDialogueCrawler(mapName?)` | Walk every talkable NPC: call its talk proc, click through all dialogue options, assert `UIMode.none` on exit. Optionally loads `mapName` before crawling. Returns a `CrawlerReport`. |
| `runCombatCrawler(mapName?)` | Engage every hostile critter one-on-one: enter combat, pass the player turn (End Turn), wait for the AI, then force-end. Optionally loads `mapName` before crawling. Returns a `CrawlerReport`. |
| `runMapCrawler()` | Auto-discovers all maps from the `maps/` directory listing, loads each one in sequence, and records whether it loaded successfully, timed out, threw an exception, or placed the player correctly. Returns a `CrawlerReport`. |
| `runStoryCrawler({ maps?, maxPathsPerNpc?, maxDepth? })` | Loads the main-quest maps in story order (`STORY_MAPS`) and explores every talkable NPC's dialogue tree path by path (talk, click along the path, end), recording per step the reply, the options and what changed: GVARs, the map's MVARs, every script's LVARs, the player's XP, caps and inventory, the map. Deterministic — the frame loop is paused, the clock pinned and the RNG reseeded per step — so the trace of a `script_backend=vm` run must equal a `=lua` one: each run stores its trace (IndexedDB) and compares with the other backend's. Returns a `StoryReport` (`firstDiff` per map). |
| `listTalkableNPCs()` | Lists all critters on the current map that have a `talk` script procedure wired up. Useful for a quick pre-flight check before running the dialogue crawler. |
| `listHostileCritters()` | Lists all living, visible critters on the current map that have a valid AI packet (combat-capable, regardless of their `hostile` flag). Useful for a quick pre-flight check before running the combat crawler. |
| `downloadReport(report?)` | Downloads the `CrawlerReport` as a JSON file named `crawler_<type>_<map>_<timestamp>.json`. Omit the argument to download the most recent completed report. |

### Report format

The downloaded JSON has the following shape:

```json
{
  "type": "dialogue",
  "map": "artemple",
  "timestamp": 1748344800000,
  "summary": { "total": 2, "ok": 1, "exceptions": 0, "stuck": 1, "combatTriggered": 0 },
  "results": [
    {
      "uid": 42,
      "name": "Hakunin",
      "tileNum": 18040,
      "status": "ok",
      "optionsSeen": 7,
      "optionLabels": ["Tell me about...", "Farewell"],
      "replies": ["You are the Chosen One..."],
      "durationMs": 210
    },
    {
      "uid": 57,
      "name": "Tribal Guard",
      "tileNum": 18200,
      "status": "stuck-no-dialogue",
      "optionsSeen": 0,
      "optionLabels": [],
      "replies": [],
      "durationMs": 5002
    }
  ]
}
```

For combat reports, each result entry has `uid`, `name`, `tileNum`, `status`, `turnsObserved`, `aiBailout`, `durationMs`, and an optional `notes` string.

For map reports (`type: "maps"`, `map: "*"`), each result entry has `map`, `status`, `durationMs`, and an optional `error` string. The summary includes `timeout` and `playerMissing` counts instead of `combatTriggered`/`noDialogue`.

```json
{
  "type": "maps",
  "map": "*",
  "timestamp": 1748344800000,
  "summary": { "total": 156, "ok": 151, "stuck": 0, "exceptions": 1, "timeout": 3, "playerMissing": 1 },
  "results": [
    { "map": "arbridge", "status": "ok", "durationMs": 187 },
    { "map": "modgame",  "status": "exception", "durationMs": 12, "error": "ReferenceError: ..." },
    { "map": "kladwtwn", "status": "load-timeout", "durationMs": 10003 }
  ]
}
```

### Status codes

**Dialogue (`DialogueStatus`)**

| Status | Meaning |
|---|---|
| `ok` | Dialogue completed and `UIMode` returned to `none`. |
| `no-talk-proc` | NPC has no `talk_p_proc` script procedure. |
| `no-adjacent-tile` | Could not place the player adjacent to the NPC. |
| `no-dialogue` | `talk_p_proc` ran and `UIMode` returned to `none` — NPC has no dialogue tree (e.g. Brahmin, silent guard). Fast exit (~200 ms). |
| `stuck-no-dialogue` | `talk_p_proc` ran but `UIMode` never reached `none` or `dialogue` before the 5 s hard cap. Likely a stuck script. |
| `combat-triggered` | Talking to the NPC triggered combat; combat was force-ended and crawl continued. |
| `stuck-no-options` | Dialogue UI opened but no option buttons appeared. |
| `stuck-max-clicks` | Reached the click limit (`MAX_DIALOGUE_CLICKS`) without dialogue closing. |
| `stuck-no-exit` | Dialogue appeared to finish but `UIMode` did not return to `none`. |
| `exception-on-talk` | Exception thrown calling `Scripting.talk()`. |
| `exception-on-click` | Exception thrown clicking a dialogue option. |

**Combat (`CombatStatus`)**

| Status | Meaning |
|---|---|
| `ok` | Combat completed normally. |
| `no-valid-ai` | Critter has no valid AI packet and cannot fight. |
| `no-adjacent-tile` | Could not place the player adjacent to the critter. |
| `stuck-combat-active` | A previous combat was still active when this encounter started. |
| `stuck-no-combat` | `Combat.start()` returned but `combatActive` never became `true`. |
| `stuck-player-turn-timeout` | Combat started but the player's turn was never signalled within the timeout. |
| `stuck-ai-turn-timeout` | Player passed its turn but the AI phase never completed within the timeout. |
| `exception-on-start` | Exception thrown calling `Combat.start()`. |
| `exception-in-combat` | Exception thrown calling `combat.nextTurn()`. |

**Map (`MapStatus`)**

| Status | Meaning |
|---|---|
| `ok` | Map loaded, player placed at a valid position. |
| `load-timeout` | Map did not finish loading within 10 s. |
| `exception` | JS exception thrown by `loadMap()` synchronously. |
| `player-missing` | Map loaded but player position is undefined or not a valid tile. |

---

## License

DarkHarold2 is licensed under the terms of the Apache 2 license. See `LICENSE.txt` for the full license text.

Credits for the projects, mods and people DarkHarold2 builds on are in [`CREDITS.md`](CREDITS.md).

## Contributing

Contributions are welcome!

Testing is more than welcome: if you have issues running DarkHarold2, or if you find bugs, glitches, or other inaccuracies, please don't hesitate to file an issue on GitHub and/or contact the developers!

To contribute code, simply submit a pull request with your changes. Take care to write sensible commit messages, and if you want to change major parts of the code, please discuss it with other developers first (see the Contact section below).
I apologize in advance for any injury sustained while reading the code. :)

Thanks!

## Contact

If you have an issue, please file it in the GitHub issue tracker.
