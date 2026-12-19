# DarkHarold2 — Codebase Map

DarkHarold2 is a browser-based recreation of Fallout 2, forked from the DarkFO
project (Apache 2.0). Written in TypeScript 6 (`strict`, no implicit
returns) with WebGL 2.0 rendering and a Python 3 asset pipeline. Estimated completion: ~99%
(canonical figure: ROADMAP.md).

Ground-truth reference: [fallout2-ce](https://github.com/alexbatalov/fallout2-ce)
(authoritative C++ source). Secondary: [jsFO](https://github.com/ajxs/jsFO).

---

## Repository Layout

```
DarkHarold2/
├── src/             TypeScript engine (~28 k lines, compiles to js/)
│   └── formats/     Binary format parsers (fon.ts, struct.js)
├── shaders/         GLSL shaders (vertex, fragment, lighting, font)
├── lut/             Pre-baked JSON lookup tables (LST indexes, crit tables, etc.)
│   ├── lst/         LST index JSON files (art_critters.json, scripts.json, …)
│   └── pro/         Proto lookup indexes (proto_items.json, etc.)
├── maps/            Extracted map JSON + per-map image lists (*.json, *.images.json) — git-ignored
├── img/             DH2's own images (hex_outline.png: the hex cursor outline, loaded by mapLoader.ts)
├── lib/             Third-party JS: wasmoon/ (Lua 5.4 in WebAssembly, MIT, 1.16.0, added 2026-10-19)
├── audio/           Extracted WAV audio (music/ and sfx/) — git-ignored
├── mods/            Mod folders (git-ignored but mods_order.txt): Lua mods (mods/<name>/scripts/), and the
│                    ones build_mods makes from the install's mods (mods/upu/ + manifest.json, modAssets.ts)
├── third_party/     Optional reference sources (git-ignored): UPU's scripts_src, sfall's scripting headers
├── art/             Extracted PNG sprites — git-ignored
├── proto/           Extracted proto JSON — git-ignored
├── tools/           Asset pipeline (Python 3) — moved here from repo root 2026-06-18
│   ├── setup.py           Full extraction pipeline (run once against Fallout2/; last stage compile_ts: npm install + tsc); --stages/--skip-existing/--delete-originals
│   ├── pipeline_gui.py    Tkinter GUI front-end for setup.py
│   ├── fomap.py           Map extractor (MAP → maps/*.json)
│   ├── exportImagesPar.py FRM → PNG sprite exporter (parallel; the one setup.py actually uses)
│   ├── exportImages.py    Non-parallel FRM → PNG variant (documented but not setup.py-wired)
│   ├── exportPRO.py       PRO → proto/**/*.json extractor
│   ├── frmpixels.py       FRM pixel helpers (used by exporters)
│   ├── pal.py             PAL palette loading
│   ├── proto.py           PRO binary parser
│   ├── dat2.py            DAT2 archive extractor
│   ├── dat1.py            DAT1 (Fallout 1) archive extractor, for setup.py --game dh1 (wiki/dh1_plan.md)
│   ├── convertAudio.py    ACM → WAV (acmDecoder.py: CE sound_decoder.cc port, no ffmpeg)
│   ├── stitchWorldmap.py  World map tiles → art/worldmap.png (stitch_worldmap stage)
│   ├── makeCutouts.py     Pieces of window backgrounds → art/intrface/cutout/ (make_cutouts stage)
│   ├── convertLST.py      LST → JSON pre-bake (lut/lst/)
│   ├── convertPRO.py      Standalone PRO converter (debug)
│   ├── convertEndgame.py  Endgame slide extraction
│   └── parseCritTable.py  Extracts criticalTables.json from fallout2.exe
├── play.html        Main entry point (loads js/main.js)
├── ui.css           All UI/HUD styling
├── tsconfig.json    TypeScript config (target: ES2021, outDir: js/, strict; source maps)
├── package.json     npm devDeps only: typescript 6, eslint 10 + typescript-eslint (eslint.config.mjs), prettier, playwright; scripts build / lint:ratchet / format / test / parity / smoke / storycrawl / autocheck / questcheck / skillcheck / scriptlint / exitcheck / combatcheck / perkcheck / itemcheck / worldcheck / partycheck / bartercheck / travelcheck / restcheck / aicheck / carcheck / carcheck / endcheck / karmacheck / reactcheck / pathcheck / invcheck / lightcheck / statuscheck / critcheck / burstcheck / spatialcheck / pipcheck / hotkeycheck / explcheck / agecheck / xpcheck / seqcheck / logcheck / deathcheck / perccheck / apcheck / sightcheck / savecheck / invopcheck / protocheck / mapfilecheck / portalcheck / turncheck / stealcheck / queuecheck / fidcheck / proccheck / elevatorcheck / flagcheck / animcheck / combatanimcheck / healcheck / reloadcheck / trapcheck / sneakcheck / doorcheck / drugcheck / radcheck / charcheck
├── test/            Unit tests (node --test on js/, npm test): formula code vs fallout2-ce; support/ce.mjs reads the vendored CE sources
├── .github/workflows/ci.yml  CI on push / PR: tsc, ESLint ratchet (tools/eslintBaseline.json), npm test
├── Pipfile          Python deps for asset pipeline
├── CLAUDE.md        Claude Code project instructions
├── ROADMAP.md       Phased roadmap to 95% completion
├── docs/            README images (screenshot.png); the old planning .docx files are text in wiki/planning_archive.md
├── tools/luadiff.html  VM-vs-Lua script test page (src/lua/luaDiff.ts); tools/parity.mjs runs it headless (npm run parity; --game dh1, --scripts)
├── tools/dh1check.mjs  DH1's game checks: parity, smoke, storycrawl with --game dh1 (npm run dh1check, part of npm run checks)
└── tools/eslintRatchet.mjs  ESLint count check against tools/eslintBaseline.json (npm run lint:ratchet, CI)
```

`art/`, `proto/`, `audio/`, and `js/` are git-ignored — they are generated by
the pipeline or the TS compiler.

---

## Source Modules

### Engine Core

| File | Purpose | fallout2-ce counterpart |
|------|---------|------------------------|
| `src/main.ts` | Boot orchestrator: renderer + shaders, audio, fallout2.cfg / preferences, the IndexedDB asset caches, `initGame` wiring, `heart.update`/`heart.draw` assignments. Split into `playerUse.ts` (object/critter interaction router), `input.ts` (mouse + keyboard handlers via `installInputHandlers()`), `gameTick.ts` (per-tick game loop) | `main.cc` |
| `src/dataGuard.ts` | `play.html` guard, first in `main.ts` boot: no game data (pipeline `art/imageMap.json` nor a browser import) → a message linking to `import.html`; an import the service worker does not serve yet (hard reload, first visit) → one reload (`wiki/browser_import_plan.md`) | — (DH2 addition) |
| `src/heart.ts` | 60 Hz rAF game loop (`heart.update` / `heart.draw`); exposes `_stepOnly` for headless testing | `main.cc` (game loop) |
| `src/frameClock.ts` | The game logic's clock: one time per frame (`gameNow()`, set by `heart.ts`), read by the tick, animations, projectiles and script timers, so frames replay exactly (`wiki/action_recorder.md`) | — (DH2; CE `getTicks()`) |
| `src/map/pathfinder.ts` | Hex path finder: literal CE `pathfinderFindPath` + `canUseDoor` (used by `GameMap.recalcPath`) | `animation.cc pathfinderFindPath` |
| `src/hotkeys.ts` | The game keyboard: CE `gameHandleKey` + `_combat_input` (registered in `input.ts`) | `game.cc gameHandleKey`, `combat.cc _combat_input` |
| `src/init.ts` | Engine boot sequence: asset loading, renderer init, scripting setup | `main.cc` init path |
| `src/globalState.ts` | Central singleton: loading flags, frame times, `eventLog`, use handlers; a getter / setter for every field of `src/state/*` (old names keep working) | Spread across `game.cc`, `proto.cc` |
| `src/uiPort.ts`, `src/uiPortInstall.ts` | The UI windows game logic opens (dialogue, barter, loot, steal, world map, combat HUD), called through `uiPort`, filled at boot (code_quality Q14) | — |
| `src/classParts.ts` | Installs the split classes' method files (`scripting/opcodes/*`, `combat/combat*`, `object/objUse`) on `Script` / `Combat` / `Obj`; imported first by `main.ts` and `luaDiff.ts` | — |
| `src/globalVars.ts` | GVAR store: get / set, defaults from `data/gvars.json` (re-exported by `scripting.ts`) | `game.cc` `gameGetGlobalVar`, `gameLoadGlobalVars` |
| `src/state/` | Owned state (code_quality Q15): `world.ts` (`gMap`, `player`, `gParty`, `combat`, `gameTickTime`, areas, movies), `uiState.ts` (UI mode, cursor, hover), `view.ts` (camera), `services.ts` (renderer, audio), `assets.ts` (images, `proMap`, message files, caches) | Spread across `game.cc`, `proto.cc` |
| `src/config.ts` | `Config` singleton: all engine/UI/combat/scripting flags (debug, audio, lighting modes, etc.) | `preferences.cc` |

### Rendering

| File | Purpose | fallout2-ce counterpart |
|------|---------|------------------------|
| `src/renderer.ts` | Abstract `Renderer` base class + object picking helpers; camera/zoom/screen-coord math carved into `render/camera.ts` (re-exported from this file) | `draw.cc` |
| `src/render/scrollAreas.ts` | `[dh2] scroll_bounds=ce`: scroll-blocker groups, the blocker-enclosed areas, and the area / groups whose bbox gives the black border (`chooseRing`; pure, `test/scrollAreas.test.mjs`); state and the scroll clamp stay in `render/camera.ts` | `tile.cc tileSetCenter`, `object.cc _obj_scroll_blocking_at` |
| `src/webglrenderer.ts` | Barrel — `WebGLRenderer extends Renderer`; split into `render/webglContext.ts` (class shell + texture/shader/program plumbing), `render/webglLighting.ts` (CPU + GPU lit floor on prototype), `render/webglDraw.ts` (tile/object/font draws on prototype), `render/webglDebugOverlay.ts` (console-toggled light-source debug overlay on prototype) | `draw.cc` |
| `src/lighting.ts` | CPU floor-lighting: triangle-mesh light propagation (`Lighting` module) | `light.cc` |
| `src/lightmap.ts` | Per-tile intensity map: `obj_adjust_light`, `obj_rebuild_all_light`, GPU upload. Static table-generation (`light_offsets`, `obj_light_table_init`, `tile_num_in_direction`) carved into `lightmap/lightTable.ts` via `ensureLightTableInit()` | `light.cc` |
| `src/tile.ts` | Tile coordinate math: `toTileNum`, `fromTileNum`, `hexToTile`, tile pixel positions | `tile.cc` |
| `src/geometry.ts` | Barrel — hex/isometric geometry; split into `geometry/hexScreen.ts` + `geometry/hexGrid.ts` | `map.cc`, `tile.cc` |
| `shaders/vertex.glsl` | Vertex shader: world-space position + UV transform | — |
| `shaders/fragment.glsl` | Fragment shader: sprite sampling + world/ambient lighting blend | — |
| `shaders/fragmentLighting.glsl` | Floor lighting shader (GPU path) | — |
| `shaders/fragmentFont.glsl` | Bitmap font rasterisation shader | — |

### World & Map

| File | Purpose | fallout2-ce counterpart |
|------|---------|------------------------|
| `src/map.ts` | Barrel — `GameMap`; split into `map/GameMap.ts` (class core: object lists, elevation, party, tile helpers, serialize) + `map/mapLoader.ts` (loadMap, loadNewMap, loadMapByID on GameMap.prototype via declaration merging) | `map.cc` |
| `src/data.ts` | Area/map index lookups, message file loading, LST/script name resolution | `map.cc`, `scripts.cc` |
| `src/gameProfile.ts` | DH1 / DH1 demo / DH2 game profile (`play.html#game=dh1`, `#game=dh1demo`): `gamePath()` (game data under `games/dh1/`, the DH1 demo's under `games/dh1demo/`, used by `assetUrl`), `gameStorageName()` (per-game IndexedDB / localStorage names), `startMapName()`; Node-safe (`wiki/dh1_plan.md`) | fallout1-ce `main.cc main_load_new` |
| `src/fo1/mapTable.ts`, `src/fo1/elevators.ts` | DH1: Fallout 1's map table (map numbers from `map.msg`, compiled map music) and elevator table | fallout1-ce `worldmap.cc CityMusic`, `map.cc map_get_name_idx`, `elevator.cc retvals` / `elevator_select` |
| `src/fo1/pipboy.ts`, `src/fo1/tellMeAbout.ts`, `src/uiTellMeAbout.ts` | DH1: Fallout 1's Pip-Boy quests / holodisks (compiled in, `questData.ts`), the Vault 13 water clock (`gameTick.ts f1WaterEvents`, the note in `uiPipBoy/shell.ts`) and "Tell me about" in dialogue (word lookup Node-safe, `test/fo1Content.test.mjs`; the box and the ASK ABOUT button) | fallout1-ce `pipboy.cc sthreads` / `holodisks` / `pip_note`, `scripts.cc gtime_q_process`, `gdialog.cc talk_to_pressed_about` / `about_process_string` |
| `src/worldmap/fo1/` (`tables.ts`, `rules.ts`, `travel.ts`, `F1Worldmap.ts`) | DH1: Fallout 1's world map — the compiled-in tables and walk mask, travel / time / encounters / fog / town status (Node-safe, `test/fo1Worldmap.test.mjs`), the saved state and the silent jump after a map change (`Worldmap.ts init` on `mapTransition`), the world and town map windows (opened by `uiWorldmap.ts uiWorldMap` in DH1) and CheckEvents (water, Vats, Master) | fallout1-ce `worldmap.cc` (`world_map`, `town_map`, `worldmap_script_jump`, `CheckEvents`, `UpdVisualArea`, `UpdateTownStatus`, `LoadTownMap`, `CalcTimeAdder`), `worldmap_walkmask.cc`, `party.cc partyMemberRestingHeal` |
| `src/fo1/endgame.ts` | DH1: Fallout 1's end slides (a GVAR decision tree) and death-scene narrators, drawn by `src/endgame.ts` (its F1 branches: the slides, `endgame_movie`, the death scene; Node-safe, `test/fo1Endgame.test.mjs`) | fallout1-ce `endgame.cc endgame_slideshow` / `endgame_movie`, `main.cc main_death_scene` |
| `src/sceneWait.ts` | The scenes a script starts that CE blocks it for (`play_gmovie`, `endgame_movie`, the end slides): `metarule(13)` waits for them before the main menu (Node-safe) | CE `interpreter_extra.cc opPlayGameMovie` / `opEndgameMovie`, `scripts.cc scriptsHandleRequests` |
| `src/rules/ruleSet.ts`, `src/rules/install.ts`, `src/rules/fo1/*` | DH1 rule sets (`wiki/dh1_plan.md` Phase 3): `rulesFor(system)` (`[dh1] rules=` / `rules_<system>=`, DH2 always `fo2`), `installRuleTables()` (F1 perk table, Night Person, unpatched critical tables) at boot; F1 skills, character, perks, combat, barter as pure functions; F1 AI (`combatai.cc`) as branches of `combat/combatAiTurn.ts` / `combatAiActions.ts` under `fo1Rules('combat')` (Node-safe, `test/rulesFo1.test.mjs`) | fallout1-ce `skill.cc`, `stat.cc`, `editor.cc UpdateLevel`, `perk.cc`, `trait.cc`, `combat.cc determine_to_hit_func` / `compute_damage` / `attack_crit_failure`, `inventry.cc barter_compute_value`, `reaction.cc reaction_get` |
| `src/ceElevators.ts` | CE's elevator tables (backgrounds, floors: map / elevation / tile, labels), generated from `elevator.cc`; replaces `lut/elevators.json` | `elevator.cc` gElevatorBackgrounds, gElevatorLevels, gElevatorDescriptions, gElevatorLevelLabels |
| `src/pro.ts` | PRO (prototype) loading: `loadPRO`, PID encoding helpers, art path lookups | `proto.cc` |
| `src/worldmap.ts` | Barrel — world-map travel screen; split into `worldmap/types.ts` (interfaces), `worldmap/parser.ts` (worldmap.txt parser), `worldmap/encounterData.ts` (CE encounter-table / type parsers), `worldmap/Worldmap.ts` (DOM, CE travel loop, fog, areas, car), `worldmap/encounters.ts` (CE `wmRndEncounterOccurred` / `Pick` / `wmSetupRandomEncounter`, formations) | `worldmap.cc` |
| `src/encounters.ts` | Barrel — `encounters/conditionLang.ts` (`worldmap.txt` condition mini-language: tokenizer / parser / eval); the old `resolver.ts` was replaced by `worldmap/encounters.ts` (C55) | `worldmap.cc wmEvalConditional` |

### Objects & Characters

| File | Purpose | fallout2-ce counterpart |
|------|---------|------------------------|
| `src/object.ts` | Barrel — Obj/Critter/items; split into `object/Obj.ts` (base class + helpers + SerializedObj; `use` / `explode` / `pickup` / `drop` in `object/objUse.ts`, installed on the prototype — Q16), `object/items.ts` (Item/WeaponObj/Scenery/Door), `object/factories.ts` (createObjectWithPID, objFromMapObject, deserializeObj), `object/Critter.ts` (Critter class + combat/skill/armor accessors + walkTo/move/serialize), `object/critterAnimation.ts` (FRM state machine + animInfo on Critter.prototype via declaration merging) | `object.cc`, `critter.cc` |
| `src/critter.ts` | Barrel — critter module; split into `critter/Weapon.ts` (Weapon class + attack-mode/skin/damage-type constants + UnarmedMove table) + `critter/lifecycle.ts` (critterKill, critterDamage, killCounts) + `critter/deathAnim.ts` (CE death-anim choice: `_pick_death`, `_check_death`, `_pick_fall`, `_action_blood`, single-frame corpses) | `critter.cc`, `actions.cc` |
| `src/player.ts` | `Player extends Critter`: level-up, XP thresholds, HP-per-level formula, skill points | `player.cc` |
| `src/char.ts` | `StatSet` / `SkillSet` value objects and calculation helpers | `stat.cc`, `skill.cc` |
| `src/skills.ts` | Skill enum, cost curves, tagged-skill doubling, trait/perk/difficulty modifiers | `skill.cc` |
| `src/perks.ts` | Barrel — `PerkDef` registry; split into `perks/perks.data.ts` (selectable PERKS list), `perks/perks.ts` (getValidPerks/getPerkRank/applyPerk) and `perks/cePerks.ts` (CE `gPerkDescriptions` runtime fields by CE perk id: names, `perkApplyEffect`, `armorPerkSwap`) | `perk.cc` |
| `src/party.ts` | `Party` class: add/remove/enumerate, companion level-ups from `party.txt` (`incLevels`, `levelUpInfo`, saved as `partyLevels`). Following is script-driven (`critter_p_proc`); map-entry placement is `GameMap.placeParty` (CE `_partyMemberSyncPosition`) | `party_member.cc` |
| `src/statIds.ts` | CE stat enum id → DH2 stat name (`STAT_NAME_BY_ID`) | `stat_defs.h` |
| `src/weaponAmmo.ts` | Per-object weapon ammo (`ammoQuantity`/`ammoTypePid`), capacity/burst from the proto, `weaponCanBeReloadedWith`/`weaponReload` | `item.cc`, `proto.cc:758` |
| `src/examine.ts` | Look at / examine text incl. `look_at_p_proc` / `description_p_proc`, health/crippled lines, Awareness details | `proto_instance.cc _obj_look_at_func / _obj_examine_func` |
| `src/useItemOn.ts` | Using an item on an object: `itemCanUseOn`, the HUD use crosshair, `objUseItemOn` (medical kits, item/target `use_obj_on_p_proc`, drugs on critters) | `proto.cc _proto_action_can_use_on`, `proto_instance.cc _obj_use_item_on` |
| `src/premade.ts` | Premade characters: `.gcd` parser and `.bio` loader for Narg/Mingan/Chitsa | `critter.cc gcdLoad`, `character_selector.cc` |
| `src/uiCharSelect.ts` | NEW GAME character selector (TAKE/MODIFY/CREATE/BACK) | `character_selector.cc characterSelectorOpen` |

### Combat

| File | Purpose | fallout2-ce counterpart |
|------|---------|------------------------|
| `src/combat.ts` | Barrel — combat system; split into `combat/Combat.ts` (the Combat class: state, turn order, lifecycle; its methods by topic in `combat/combatAttack.ts`, `combatDisplay.ts`, `combatProjectiles.ts`, `combatAiTurn.ts`, `combatAiActions.ts`, installed on the prototype — 2026-10-28, Q16), `combat/actionPoints.ts` (ActionPoints class), `combat/damage.ts` (4 damage-formula variants + dispatcher), `combat/AI.ts` (AI class + helpers), `combat/hitChance.ts` (getHitChance + to-hit pipeline as free functions), `combat/results.ts` (DAM_* results, `_set_new_results`, knockout event, stand-up), `combat/explosion.ts` (blast rings, `actionExplode` damage, `_scr_explode_scenery`), `combat/Combat.ts` (Combat class — turn flow, the CE attack pipeline `attackCompute` / `_apply_damage` / `_combat_display`, AI dispatch, LoS). | `combat.cc`, `combat_ai.cc`, `actions.cc` |
| `src/criticalEffects.ts` | Barrel — hit-location penalties (`criticalEffects/effects.ts`) and CE's critical hit tables (`criticalEffects/ceTables.ts`, generated from `combat.cc`; `criticalEffects/table.ts` applies the sfall fixes of `criticalEffects/sfallPatches.ts`, CE `criticalsInit` with `OverrideCriticalTable=2`). The effects are applied by the attack pipeline in `combat/Combat.ts`. | `combat.cc` |
| `src/unarmed.ts` | Unarmed mode definitions (9 modes, threshold/AP/damage table) | `unarmed.cc` |
| `src/skillUse.ts` | CE `skillUse` (First Aid / Doctor / Repair, use slots, skill XP), `skillRoll`, sneak toggle and sneak event, `performSteal` (462 lines) | `skill.cc skillUse, skillRoll, skillsPerformStealing` |
| `src/combat/lineOfFire.ts` | `_combat_is_shot_blocked` (LoF critter count) on top of `GameMap.straightPathObstacle` (`_make_straight_path_func`) | `combat.cc`, `animation.cc` |
| `src/combat/whoHitMe.ts` | `_critter_set_who_hit_me` (incl. reaction −3), `_combatai_check_retaliation`, `_combatai_rating` | `critter.cc`, `combat_ai.cc` |

Wiki references: [wiki/CE_PARITY_AUDIT.md](wiki/CE_PARITY_AUDIT.md) (+ `wiki/ce_audit/`) · [wiki/actions.md](wiki/actions.md) · [wiki/ai_behavior.md](wiki/ai_behavior.md) · [wiki/alignment.md](wiki/alignment.md) · [wiki/animation.md](wiki/animation.md) · [wiki/character_stats.md](wiki/character_stats.md) · [wiki/combat.md](wiki/combat.md) · [wiki/companion_party.md](wiki/companion_party.md) · [wiki/critter_stats.md](wiki/critter_stats.md) · [wiki/damage_formula.md](wiki/damage_formula.md) · [wiki/dialogue_system.md](wiki/dialogue_system.md) · [wiki/economy.md](wiki/economy.md) · [wiki/endgame.md](wiki/endgame.md) · [wiki/extended_flags.md](wiki/extended_flags.md) · [wiki/faction_reputation.md](wiki/faction_reputation.md) · [wiki/file_formats.md](wiki/file_formats.md) · [wiki/hotkeys.md](wiki/hotkeys.md) · [wiki/interface_windows.md](wiki/interface_windows.md) · [wiki/items.md](wiki/items.md) · [wiki/known_bugs.md](wiki/known_bugs.md) · [wiki/lighting.md](wiki/lighting.md) · [wiki/map_scripting.md](wiki/map_scripting.md) · [wiki/pathfinding.md](wiki/pathfinding.md) · [wiki/perks_traits.md](wiki/perks_traits.md) · [wiki/pipboy.md](wiki/pipboy.md) · [wiki/proto_system.md](wiki/proto_system.md) · [wiki/quest_system.md](wiki/quest_system.md) · [wiki/random_numbers.md](wiki/random_numbers.md) · [wiki/rendering.md](wiki/rendering.md) · [wiki/save_load.md](wiki/save_load.md) · [wiki/scripting_reference.md](wiki/scripting_reference.md) · [wiki/scripting_vm.md](wiki/scripting_vm.md) · [wiki/settings.md](wiki/settings.md) · [wiki/skill_checks.md](wiki/skill_checks.md) · [wiki/sound_system.md](wiki/sound_system.md) · [wiki/spatial_triggers.md](wiki/spatial_triggers.md) · [wiki/status_effects.md](wiki/status_effects.md) · [wiki/tile_system.md](wiki/tile_system.md) · [wiki/time_clock.md](wiki/time_clock.md) · [wiki/weapon_combat.md](wiki/weapon_combat.md) · [wiki/worldmap.md](wiki/worldmap.md) · [wiki/drugs.md](wiki/drugs.md) · [wiki/palette_colors.md](wiki/palette_colors.md) · [wiki/scroll_clamping.md](wiki/scroll_clamping.md) · [wiki/ts-split-refactor.md](wiki/ts-split-refactor.md) · [wiki/lua_scripts.md](wiki/lua_scripts.md) · [wiki/lua_variable_names.md](wiki/lua_variable_names.md) · [wiki/upu_support.md](wiki/upu_support.md) · [wiki/cleanup_audit.md](wiki/cleanup_audit.md) · [wiki/code_quality.md](wiki/code_quality.md) · [wiki/action_recorder.md](wiki/action_recorder.md) · [wiki/browser_import_plan.md](wiki/browser_import_plan.md) · [wiki/dh1_plan.md](wiki/dh1_plan.md) · [wiki/fallout1.md](wiki/fallout1.md)

### Scripting VM

Three-file split — understand this before touching any opcode:

| File | Purpose | fallout2-ce counterpart |
|------|---------|------------------------|
| `src/vm.ts` | `ScriptVM` class + `opMap`: low-level bytecode decoder (stack ops, arithmetic, jumps, 319 lines) | `scripts.cc` (VM core) |
| `src/vmBridge.ts` | `bridgeOpMap`: maps ~118 bytecode opcode values to `Script` methods via `bridged(procName, argc)` factory (245 lines) | `scripts.cc` (opcode table) |
| `src/scriptProcs.ts` | SCRIPT_PROC_* numbers (`script_action`) and the intrinsics that end a procedure on its own `self_obj`, shared by both script backends | `scripts.cc gScriptProcNames`, `interpreter_extra.cc` |
| `src/scripting.ts` | `Script` class (fields, `_serialize`), script loading, GVAR/LVAR/MVAR access, TimedEvent system, map entry; the opcode methods are in `scripting/opcodes/<category>.ts` (core, metarule, critter, inventory, objects, map, anim, dialogue, combat, sfall; fo1: the Fallout 1 meanings DH1 bridges, `vmBridge.ts F1_BRIDGE_OPS`), installed on the prototype by `classParts.ts`; the object-event entry points (talk, use, damage, …) and the dialogue runtime in `scripting/events.ts` (1421 lines; split 2026-10-28, code_quality Q16) | `scripts.cc`, `script_list.cc` |
| `src/sfallArrays.ts` | sfall arrays (list / associative, temporary arrays freed per game tick) for the Unofficial Patch's scripts ([wiki/upu_support.md](wiki/upu_support.md)) | `sfall_arrays.cc`, `sfall_lists.cc` |
| `src/sfallIni.ts` | `get_ini_setting` / `set_ini_setting`: reads `file\|section\|key` from the install's ini files the pipeline copied (`data/ddraw.ini`, a mod's `data/mods/<mod>.ini`) | `sfall_ini.cc` |
| `src/sfallGlobalScripts.ts` | sfall global scripts (the active mods' `gl*.int`: start, repeat, type, map procedures, `game_loaded`) and sfall global variables (saved) | `sfall_global_scripts.cc`, `sfall_global_vars.cc` |
| `src/sfallHooks.ts` | sfall hook scripts (`register_hook_proc`, `get_sfall_arg`, `set_sfall_return`; `HOOK_INVENTORYMOVE`, `HOOK_GAMEMODECHANGE`) and `get_game_mode` flags | — (DH2 addition after sfall `HookScripts.cpp`) |
| `src/sfallFs.ts` | sfall's virtual files (`fs_copy`, `fs_seek`, `fs_read_*`, `fs_write_*`); an art FRM header edits the image's fps | — (DH2 addition after sfall `FileSystem.cpp`) |
| `src/scriptSetup.ts` | The active mods and whether the Lua script fixes are in effect: shown in the main menu, kept in saves, compared on load | — (DH2 addition) |
| `src/modAssets.ts` | Mod asset overlay: `assetUrl(path)` picks the highest-priority active mod folder (`mods/<name>/manifest.json`) that has a file; merges `art/imageMap.json` / `proto/pro.json`; rewrites overridden `ui.css` images | — (DH2 addition after sfall's `mods_order.txt`) |
| `src/transpiler.ts` | INT file disassembler / transpiler (produces debug output) | — |
| `src/intfile.ts` | `.INT` binary parser: procedure table, code section, string pool | — |
| `src/lua/luaRuntime.ts` | Lua script backend: starts wasmoon (`lib/wasmoon/`), `attachLuaScript` gives a `Script` one method per Lua procedure; `[dh2] script_backend=lua` ([wiki/lua_scripts.md](wiki/lua_scripts.md)) | — (DH2 addition) |
| `src/lua/prelude.ts` | Lua side: SSL semantics (`div`, `mod`, string `+`, `AND`/`OR`), per-script sandbox, coroutines for `gsay_end`/`gsay_message` | `interpreter.cc opAdd/opDivide/opModulo`; `game_dialog.cc gameDialogEnter` |
| `src/lua/luaDiff.ts` | VM-vs-Lua differential test behind `tools/luadiff.html` | — |

To add an opcode: add a method to the matching `scripting/opcodes/<category>.ts` object (first parameter `this: Script`), then wire
it in `vmBridge.ts` with `bridged("methodName", argCount)`; the Lua backend calls
`Script` methods by name, and `tools/int2lua.py` needs the opcode in its
`INTRINSICS` table (`--check-bridge src/vmBridge.ts` compares the two).

### Audio

| File | Purpose | fallout2-ce counterpart |
|------|---------|------------------------|
| `src/audio.ts` | `AudioEngine` interface + Web Audio API implementation: music, SFX, weapon sounds (282 lines) | `sound.cc` |
| `src/soundMap.ts` | Weapon → sound file mapping, `ImpactMaterial` enum | `sound.cc` |

### UI Panels

All UI files render to DOM elements over the WebGL canvas.

| File | Purpose |
|------|---------|
| `src/ui.ts` | Legacy UI root: `UIMode` enum, modal helpers, shared panel open/close (469 lines) |
| `src/uiPanels.ts` | `UIMode` re-export + panel registration helpers (138 lines) |
| `src/uiHud.ts` | Main HUD bar: HP/AC/AP readouts, weapon display, combat buttons, message log (309 lines) |
| `src/uiCharacter.ts` | Barrel — character screen + creator; split into `uiCharacter/descriptions.ts` (lookup tables), `uiCharacter/viewer.ts` (in-game character screen), `uiCharacter/folders.ts` (CE PERKS / KARMA / KILLS folder view), `uiCharacter/creator.ts` (new-game creator flow), `uiCharacter/perkModal.ts` (level-up perk selection), `uiCharacter/statPanels.ts` (CE status boxes) |
| `src/uiCharacterCreator.ts` | Entry-point shim into the character creator section of uiCharacter.ts (46 lines) |
| `src/uiPipBoy.ts` | Barrel — Pip-Boy overlay; split into `uiPipBoy/shell.ts` (container + date/time bar + wait menu + tab dispatcher + shared widget helpers) and `uiPipBoy/tabs/{status,automaps,archives}.ts` |
| `src/uiInventory.ts` | Barrel — inventory panel; split into `uiInventory/dragdrop.ts` (drag/drop primitives, uiMoveSlot, applyArmorArt, tryLoadAmmoIntoWeapon) + `uiInventory/panel.ts` (closeInventory, initInventory, showInventory) |
| `src/uiDialogue.ts` | Dialogue panel: NPC reply text + selectable options, pop-up animation (113 lines) |
| `src/uiBarter.ts` | Barrel — barter screen; split into `uiBarter/swap.ts` (uiGetAmount + uiSwapItem cross-list primitives) + `uiBarter/screen.ts` (uiBarterMode) |
| `src/uiLoot.ts` | Loot panel: container/corpse inventory transfer (191 lines) |
| `src/uiWorldmap.ts` | World map travel screen overlay (193 lines) |
| `src/uiCalledShot.ts` | Called-shot body region selector (173 lines) |
| `src/uiElevator.ts` | Elevator floor selection dialog (108 lines) |
| `src/uiSkilldex.ts` | Skilldex panel per CE skilldex.cc: skill buttons, values, CANCEL |
| `src/uiMainMenu.ts` | Main menu (New Game / Load / Options / Quit) (221 lines) |
| `src/uiOptions.ts` | Options/preferences screen; pref I/O (SavedPreferences, loadPreferences, savePreferences, getVolumeValue) carved into `uiOptions/preferences.ts` |
| `src/uiSaveLoad.ts` | Save/load window per CE loadsave.cc (slot list, info box, preview), plus scroll bar and delete |
| `src/uiAutomap.ts` | Standalone automap overlay (272 lines) |
| `src/uiContextMenu.ts` | Right-click context menu (178 lines) |
| `src/uiFont.ts` | Barrel — bitmap font renderer; split into `ui/fontCore.ts` (FontRenderer/FontWidget/renderBitmapText) + `ui/numberDials.ts` (setNumberDial/renderBignum); keeps font1–font4 singletons |
| `src/uiComponents.ts` | Shared UI components: buttons, sliders, scroll containers (215 lines) |
| `src/uiWidget.ts` | Generic widget helpers (88 lines) |
| `src/uiDrag.ts` | Drag-and-drop support for panels (76 lines) |

### Persistence & State

| File | Purpose |
|------|---------|
| `src/saveload.ts` | Save/load: IndexedDB-backed, serialises player state, GVARs, map dirty cache; records the mods / script fixes a save was made with and warns on a mismatch (`scriptSetup.ts`) |
| `src/gameReset.ts` | `gameReset()`: clears all per-game state (seen movies, GVARs/MVARs, timers, worldmap/car, party, kill counts, dude progression) before NEW GAME and before a load (`game.cc gameReset`) |
| `src/automapData.ts` | Barrel — automap tile tracking; split into `automap/tracking.ts` (state + public API), `automap/storage.ts` (IDB + legacy localStorage migration), `automap/render.ts` (canvas renderer) |
| `src/idbcache.ts` | Generic IndexedDB key-value cache helper (61 lines) |

### Ancillary Modules

| File | Purpose |
|------|---------|
| `src/gametime.ts` | Tick system: `TICKS_PER_*` constants, CE ambient light (`gAmbientIntensity`, light-level override), time accessors, time-jump handler (`game_time.cc`, `light.cc`) |
| `src/drugs.ts` | Drug effects and addiction from proto data (`DRUG_DESCRIPTIONS`, withdrawal perks), timed events `drug:`/`withdrawal:` (`item.cc`) |
| `src/perception.ts` | `canSee` / `isWithinPerception` shared by scripting and the combat AI (`actions.cc _can_see`, `combat_ai.cc isWithinPerception`) |
| `src/radiation.ts` | `critterAdjustRadiation`, midnight `checkRads`, `processRads` and radiation timed events (`critter.cc`) |
| `src/rest.ts` | Pip-Boy rest: `pipboyRestSteps` (CE `pipboy.cc pipboyRest`, the frame loop firing the queue up to its head + 1 per frame), the rest options with `_ClacTime`, `_Check4Health` / `_AddHealth`; driven by `uiPipBoy/shell.ts` and `src/restcheck.ts` |
| `src/random.ts` | Park-Miller RNG with MSVC rand seeding and chi-square check; `randomBetween` (`random.cc`) |
| `src/gameMovie.ts` | `gameMoviePlay` for the WebM movies (subtitles from `.sve`, fades from `.cfg`, seen-movie set) (`game_movie.cc`) |
| `src/talkingHead.ts` | Talking heads: fidgets, reactions, lip-synced speech from `.lip` files (`game_dialog.cc`, `lips.cc`) |
| `src/floatText.ts` | Floating text over critters in the CE interface font (text_object.cc textObjectAdd: wrap, outline, float_msg colours) |
| `src/uiOptions/fallout2Cfg.ts` | Reads `fallout2.cfg` into Config at startup (`config.cc`, `settings.cc`) |
| `src/questData.ts` | CE `questInit` / `holodiskInit`: quests from `data/data/quests.txt` + quests.msg + map.msg, holodisks from `data/data/holodisk.txt` |
| `src/questLog.ts` | Reads GVARs against `questData` to produce the active/completed quest list |
| `src/events.ts` | Pub/sub `Events` module + `scheduleExplosion` helper (52 lines) |
| `src/logger.ts` | `dbg` / `dbgWarn` category-gated console logging; `eventLogPush` for structured combat log (63 lines) |
| `src/eventlog.types.ts` | `EventLogEntry` / `EventLogInput` types (27 lines) |
| `src/images.ts` | `lazyLoadImage`: async image cache; `artExists()`: Promise-based existence check |
| `src/util.ts` | General helpers: file fetch, dice rolls, `BinaryReader`, `parseIni`, skill roll, etc. (261 lines) |
| `src/geometry.ts` | Barrel — hex/isometric geometry utilities; split into `geometry/hexScreen.ts` (projection + cube/round helpers) and `geometry/hexGrid.ts` (topology, lines, bbox predicates) |
| `src/devConsole.ts` | Barrel — DH2 developer console commands (`setEggMode()`, `lightingDebug()`, `blackBar()`, `giveCar()`, ...) in `devConsole/{register,toggles,lighting,egg}.ts`, registered for `play.html#dev` only; `devConsole/eventLog.ts` (`exportEventLog()`, `__eventLog`) on every load; `devConsole/recorder.ts`: the action recorder (automatic with `[dh2] record_actions=1`: a piece per save / load / NEW GAME stored in each save; `replaySave()` / `replayHistory()`, `replaySinceStart()` / `replaySinceSave()` / `replayFromSave()` on the game being played, `startRecording()` / `stopRecording()` / `exportRecording()` / `importRecording()` / `replayRecording()`; hooks via `src/actionLog.ts`); `devConsole/gameSize.ts` (`gameSize()`, `saveSize()`); `devConsole/bugReport.ts` (`exportBugReport()` / `importBugReport()`: save + parent saves + console log + settings in one file) |
| `src/debug.ts` | Dev/cheat console utilities: `debug.addXP`, `debug.teleport`, etc. — active when `Config.engine.debug = true` (79 lines) |
| `src/formats/fon.ts` | FON bitmap font binary parser |
| `src/formats/struct.js` | Binary struct unpacker (Python-style format strings) |

---

## Asset Pipeline

Run `pipenv run python tools/setup.py /path/to/Fallout2/` once to extract all assets
(`--game dh1` with a Fallout 1 install writes DH1's to `games/dh1/`, wiki/dh1_plan.md).
The engine consumes only pre-baked JSON/PNG — no runtime DAT parsing.

| Stage | Script | Output |
|-------|--------|--------|
| DAT extraction | `tools/dat2.py` (DH1: `tools/dat1.py`) | raw files |
| FRM → PNG | `tools/exportImagesPar.py` / `exportImagesPar_updated.py` | `art/**/*.png` |
| PRO → JSON | `tools/exportPRO.py` | `proto/**/*.json` |
| MAP → JSON | `tools/fomap.py` | `maps/*.json`, `maps/*.images.json` |
| LST → JSON | `tools/convertLST.py` | `lut/lst/*.json` |
| PRO indexes | `tools/convertPRO.py` (no pipeline stage; nothing reads its output) | `lut/pro/*.json` (proto lookup) |
| ACM → WAV | `tools/convertAudio.py` (`export_audio` stage, default; `tools/acmDecoder.py`, a port of CE `sound_decoder.cc`) | `audio/**/*.wav` |
| AAF/FON fonts → PNG atlas + web font | `tools/exportFonts.py` (`export_fonts` stage; the `.woff` needs fontTools) | `art/fonts/font<N>_aaf.png/.json/.woff`, `font<N>_fon.png/.json` |
| MVE → WebM | `tools/convertMovies.py` (`export_movies` stage; needs ffmpeg) | `art/cuts/*.webm` + `.json` |
| Speech ACM → MP3 | `tools/convertSpeech.py` (`export_speech` stage; needs ffmpeg) | `audio/speech/<head>/*.mp3` |
| Crit table | `tools/parseCritTable.py` | `lut/criticalTables.json` |

All of these are converted from the user's own Fallout 2 install and never committed (`.gitignore`;
untracked 2026-10-22: the fonts, `lut/lst/`, `lut/pro/`, `lut/criticalTables.json`, `lut/elevators.json`;
2026-10-23: `art/imageMap.json`).
A fresh clone needs the pipeline run before the game starts.
| GAM → JSON | `tools/parse_gam.py` (`convert_gam` stage; CE `globalVarsRead`) | `data/gvars.json` (from `data/data/vault13.gam`), `data/maps/*.mvars.json` |
| INT → Lua | `tools/int2lua.py` (`decompile_scripts` stage; own decompiler, [wiki/lua_scripts.md](wiki/lua_scripts.md)) | `data/scripts/*.lua` (git-ignored, next to the `.int`) |
| Default config | `tools/fallout2Cfg.py` (`write_config` stage; never overwrites) | `fallout2.cfg` (git-ignored) |
| Worldmap stitch | `tools/stitchWorldmap.py` (`stitch_worldmap` stage, after `export_images`) | `art/worldmap.png` |
| Interface cutouts | `tools/makeCutouts.py` (`make_cutouts` stage, after `export_images`; table `CUTOUTS`) | `art/intrface/cutout/<name>.png` |
| Color tables | `tools/pal.py` (via pipeline) | `lut/colorTable.json`, `lut/color_lut.json`, `lut/color_rgb.json` |

Key conventions:
- Tile coordinate: `tileNum = y * 200 + x` (200-wide grid, max 40 000 tiles/elevation)
- PID high byte type: 0=items, 1=critters, 2=scenery, 3=walls, 4=tiles, 5=misc
- LST naming: `art/critters/critters.lst` → `lut/lst/art_critters.json`

---

## Scripting VM — Opcode Coverage

_Last audited: 2026-10-06 against `main` branch (opcode table re-verified; first pass 2026-05-31)._

`vmBridge.ts` wires **~130 opcodes** via the `bridged()` factory plus a few custom
inline handlers (including `gsay_end` and `giq_option`).

No method in `scripting.ts` calls `stub(...)` at runtime any more. The 11 methods this
table used to list (`metarule`, `metarule3`, `get_critter_stat`, `has_trait`,
`critter_add_trait`, `using_skill`, `do_check`, `inven_cmds`, `set_pc_stat`,
`mod_pc_stat`, `anim`) are all closed — see `wiki/known_bugs.md` S1–S11. Unknown
sub-IDs now log via `dbgWarn`. Remaining no-op paths: `play_gmovie` (S15),
`obj_can_hear_obj` (S28), metarule 52/53 (car cargo, W8).

**Note on `giq_option` and `gsay_end`:** both are wired — they have custom
inline handlers in `vmBridge.ts` (lines 191 and 203) rather than using
`bridged()`. The `//,0x811D: bridged("gsay_end", 0)` and
`//,0x8121: bridged("giq_option", 5)` comments above them are leftover
reminders of the original bridged form, not the live wiring.

---

## Known Gaps and Incomplete Systems

_Last audited: 2026-10-18 (full wiki re-audit, known_bugs C48–C61; earlier: 2026-10-07 branch `100percent`, 2026-10-06 reconciliation, first pass 2026-05-31). Every entry below is
anchored to an active `stub(...)` call, a confirmed missing wire in
`vmBridge.ts`, or documented absent engine behaviour verified in source._

See `ROADMAP.md` for the prioritised plan.

### Opcode Stubs (wired in vmBridge.ts, but method body calls stub())

None — all 8 `stub(` occurrences in `src/` are commented out, and all 181 vanilla
opcodes are bridged (S29). `play_gmovie` (S15), `obj_can_hear_obj` (S28) and metarule
52/53 (W8) are implemented. See `wiki/known_bugs.md §2`. An opcode scan of the 1288 scripts in
scripts.lst (2026-10-18) finds a handler for all 192 opcodes they use; metarule 22
(`is_loading_game`) is live (C61).
<!-- audited: 2026-10-18 -->

### Engine Systems — Partial or Missing

| System | File(s) | Real status |
|--------|---------|-------------|
| Party member combat AI | `src/party.ts`, `src/combat/Combat.ts`, `src/map/GameMap.ts` | Party members take AI turns with their packets; level-ups (`incLevels`); CE placement on map entry; excluded from map snapshots (M10). |
<!-- audited: 2026-06-18 -->
| Active skill use | `src/skillUse.ts` | CE `skillUse` port (C59): heal ranges, party-best `skillRoll`, robots, time per attempt, saved use slots, skill XP; Lockpick / Traps / Science script-driven as CE. Only the palette fade is left out. |
| Subtitles / speech audio | `src/talkingHead.ts`, `src/gameMovie.ts` | Talking-head speech with lip sync (P4); movie subtitles from `.sve` (S15). |
| Movie playback | `src/gameMovie.ts`, `tools/convertMovies.py` | `play_gmovie` / startup / ARTIMER / endgame movies play as WebM (S15). |
| Endgame slideshow | `src/endgame.ts` | `endgame_slideshow` (0x8146) and `endgame_movie` (0x8148) wired. `playSlideshow()` iterates `lut/endgame.json`, shows static/panning PNG slides in a DOM overlay with narrator audio and subtitle support. `setupDeathEnding()` selects a death ending via weighted random from `lut/enddeath.json`. Split per wiki/ts-split-refactor.md §19: `endgame/deathEndings.ts` (selection) + `endgame/slideRender.ts` (slide rendering). See `wiki/endgame.md` and `wiki/known_bugs.md §23`. |
| Karma titles / town reputation | `src/player.ts`, `src/uiCharacter/viewer.ts`, `src/combat/whoHitMe.ts` | Karma titles (R1), town rep tiers (R2). CE has no engine-side reaction modifier (`_reaction_influence_` = 0); its one reaction write, −3 on being hit by the player, is ported (C19). |
| NPC schedule AI | `src/gameTick.ts` | Script-driven, as in CE: one `critter_p_proc` per tick round-robin (`_script_chk_critters`); the DH2 engine wander/follow inventions were removed 2026-10-06. |
| `wander_type` | — | Removed with the engine wander (2026-10-06); CE has no engine wander. |
| Animation interleaving | `src/scripting.ts` | Fixed (S13, 2026-06-02): `reg_anim_func` entries fire in registration order between animate steps, matching CE `animationRegAnimFunc`. |
| Worldmap | `src/worldmap.ts` (barrel; `src/worldmap/{types,parser,encounterData,Worldmap,encounters}.ts`) | CE travel loop and random encounters (C55): `wmPartyWalkingStep`, game time per frame, `wmRndEncounterOccurred` / `Pick` / `wmSetupRandomEncounter`, formations, placement; areas, fog, car (`wiki/car_system.md`). |
<!-- audited: 2026-10-18 -->
| Quest system | `src/questData.ts`, `src/questLog.ts` | GVAR-based tracking and Pip-Boy display. XP and completion are script-driven in CE (`give_exp_points`), so there's no engine award. Loaded from `quests.txt` / `quests.msg` as CE; STATUS page with locations, quests and holodisks (C40). |
| Karma / reputation scripting | `src/scripting.ts` | `set_pc_stat` / `mod_pc_stat` handle Karma (4) and Reputation (3); all PCSTAT IDs 0–5 handled (S9/S10); town-rep GVARs synced to stats (R2). |
| Lighting accuracy | `src/lighting.ts`, `src/lightmap.ts` | Functional. Lightmap hex sampling is parity-correct (RD17) with selectable interpolation (`setLightingBilinear`, default `hex-lerp`); directional wall occlusion reads `pro.extra.extendedFlags` so W-E walls no longer bleed light (LD11). Remaining: minor colour inaccuracies vs. original engine; CPU path slow on large maps; non-wall opaque-object directional shadowing still stubbed (LD11 note). See `wiki/alignment.md` §6–§8. |

<!-- audited: 2026-07-02 (Lighting accuracy row: RD17 parity sampling + interpolation, LD11 wall occlusion) -->

### Previously Listed as Gaps — Now Confirmed Implemented

The following were flagged as missing in earlier notes but are confirmed
present and functional in the current source:

| Item | Where it actually lives |
|------|------------------------|
| Perk selection UI | `showPerkModal()` in `src/uiCharacter/perkModal.ts`; triggered when `player.pendingPerkPick` is true. SPECIAL/skill prerequisites checked via `getValidPerks()` in `src/perks/perks.ts`. Perk applied and `pendingPerkPick` cleared via `applyPerk()` in `src/perks/perks.ts`. |
| Trait selection at character creation | Full 2-trait selector in `src/uiCharacter/creator.ts`; 2-trait limit enforced; traits live-update skill calculations during creation. |
| Name / age / sex entry at creation | Text input (name), spinner (age), toggle buttons (sex) all wired in `src/uiCharacter/creator.ts`; values applied via `player.applyCreationStats()` on DONE. |
| Drug decay / addiction | `src/drugs.ts`: CE item.cc port on timed events (`drug:` / `withdrawal:`); `tickAddictions` removed. |
| Poison tick-based damage | Superseded by S26 (2026-07-27): CE-faithful `poisonDecayEvent` timed event in `src/scripting.ts` (`10*(505-5*level)` ticks, -2 poison / -1 HP). |
| Radiation | `src/radiation.ts`: CE `critterAdjustRadiation` / `checkRads` (midnight) / `processRads`, replacing the old symptom approximation. |
| `get_month` / `get_day` | Both read from `GameTime.getDate()` in `src/vmBridge.ts:52,56` — not hardcoded. |
| `end_dialogue` | Implemented: calls `dialogueExit()` in `src/scripting.ts:1486`. |
| `gsay_end` | Implemented: halts the VM via `this._vm.halted = true` in `src/scripting.ts:1484`; wired in `vmBridge.ts:191`. |
| `giq_option` | Implemented: checks INT threshold, pushes option to `dialogueOptionProcs` and calls `uiAddDialogueOption()` in `src/scripting.ts:1490`; wired in `vmBridge.ts:203`. |
| `gfade_in` / `gfade_out` | Implemented: CSS `opacity` transitions via a dynamically created overlay div in `src/scripting.ts:1691,1708`. |
| `play_sfx` | Implemented: delegates to `globalState.audioEngine.playSfx()` in `src/scripting.ts:1798`. |

### Missing Assets (git-ignored, require pipeline run)

- `art/` — FRM sprites (empty without pipeline)
- `proto/` — PRO binaries as JSON (empty without pipeline)
- `audio/` — WAV audio (populated but git-ignored; `audio/music/` and `audio/sfx/` present in worktree)
- `js/` — compiled TypeScript output (run `npx tsc`)

---

## AutoCrawler — Automated Map/Dialogue/Combat Test Harness

**Merged into `claude/codebase-map-docs-xW0xV` 2026-06-02.** Loads all 156 maps, walks every NPC/critter on a map, triggers talk/combat, and reports failures with stack + eventLog for targeted fixes. See `wiki/autocrawler.md` for full usage.

| File | Purpose |
|------|---------|
| `src/autocrawler.ts` | Barrel — automated test harness; split into `autocrawler/{types,shared,dialogue,combat,maps,story,report,recording,replay}.ts`; `runReplay()` replays an action recording (`recording.ts` format) and reports where it diverges. `runMapCrawler()`, `runDialogueCrawler()`, `runCombatCrawler()` — smoke-test all maps; download JSON report of failures |
| `src/automapData.ts` | IndexedDB persistence for automap (replaces 5 MB localStorage limit) |
| `wiki/autocrawler.md` | Usage docs, URL auto-start (`?crawl=maps\|dialogue\|combat`), report JSON schema |
| `src/agentApi.ts` | Agent interface `window.dh2agent` (`play.html#agent`): `observe()` / `minimap()` as the screen shows them, actions through `playerUse` and the hotkeys, saves exported to disk via `agent/server.py`. See `agent/README.md` |
| `src/agentWeapons.ts` | Agent aid (no game rule): `dh2agent.weapons()` ranks the carried weapons by a rough damage per AP (proto damage, AP, range, burst rounds, ammo through `combat/damage.ts`); `observe().notices` lists level-ups, better or empty weapons (player and party) and the sale of a better gun |
| `src/agentLoadout.ts` | Agent aid (no game rule): `dh2agent.loadout()` (armour DT / DR, hands, weapons, ammo, healing, money, weight, warnings) and the merchant price catalog `dh2agent.prices()` (per-piece `barterQuote`, kept in localStorage) |
| `src/autocheck.ts` | Gameplay invariant checks `window.dh2check` (`#agent` / `#dev`) for `npm run autocheck` (`tools/autocheck.mjs`, headless): save/load round trip per map, GVAR write watcher (`globalVars.ts setGvarWatcher`), barter conservation; the data-free rules in `autocheck/{snapshot,gvarRules}.ts` are unit-tested. See `agent/README.md` |
| `src/questcheck.ts` | Quest checker, in-page half (`dh2check.quest*`) for `npm run questcheck` (`tools/questcheck.mjs` + `tools/questgraph.mjs`): teleport next to a quest script's object, set the requirements, force or sample skill / stat rolls (`util.ts setRollHook`), pick options by message number. The quest graphs from the decompiled scripts (`autocheck/questGraph.ts`) are unit-tested. See `wiki/autocrawler.md` §11 |
| `src/skillcheck.ts` | Skill checker, in-page half (`dh2check.skill*`) for `npm run skillcheck` (`tools/skillcheck.mjs` + `tools/skillgraph.mjs`), every way a script reacts to a skill or item used on its object (locks with the Skilldex and each lockpick, traps, repair, science …) played with the rolls forced, flipped and free, the lock state and the use checked; First Aid / Doctor; `Critter.getSkill` against CE's `skillGetValue`; every drug's stat changes. The lock ways and CE's skill formula (`autocheck/skillGraph.ts`) are unit-tested. See `wiki/autocrawler.md` §12 |
| `src/errorLog.ts` | Error log (leaf module): console errors / warnings, uncaught errors, rejections and every `dbgWarn` (also with its category off) folded by kind with counts, ticks and maps; the game's copy goes into saves (`errorLog`, emptied by `gameReset`), an all-time copy in `localStorage`; console `errorLog()` / `errorLog('all')`. README → "Error log" |

Usage from DevTools:
```js
const { autoCrawler } = await import('./js/autocrawler.js')
await autoCrawler.runMapCrawler()        // smoke-test all 156 maps
autoCrawler.downloadReport()            // download failures JSON
// or single-map crawls:
await autoCrawler.runDialogueCrawler('artemple')
await autoCrawler.runCombatCrawler('artemple')
```

Also available via URL: `?crawl=maps`, `?crawl=dialogue`, `?crawl=combat`.

---

## ✅ Merged: `claude/ai-packet-system-3P13i` — AI System

**Merged into main** (2026-10-06 audit: `src/aiPackets.ts` `getAiPacket()` is consumed by `combat/AI.ts`, `party.ts`, `Critter.ts`; distance modes, run-away, wander radius all live — see ROADMAP §4g). The notes below are historical. Adds a complete `AI.TXT` parser with typed
enums; wander radius differentiation and full AI-loop integration follow
after merge.

### What the branch delivers

| File | Purpose |
|------|---------|
| `src/aiPackets.ts` | Full `AI.TXT` parser → typed `AiPacket` records. No imports from the game module tree — circular-dependency-safe. `getAiPacket(num)` mirrors CE `aiGetPacketByNum()` fallback behaviour (first packet when `num` not found). |

**Typed fields matched to `fallout2-ce ai.h` enums:**

- `disposition`: `aggressive | berserk | coward | none | custom`
- `attackWho`: `closest | strongest | weakest | whomever | whomever_attacking_me`
- `bestWeapon`: `no_pref | melee | melee_over_ranged | ranged_over_melee | ranged | unarmed | unarmed_over_throw | random | never`
- `distance` (movement mode): `charge | snipe | stay | on_your_own | random`
- `runAwayMode`: `never | none | bleeding | finger_hurts | not_feeling_good | coward`
- `chemUse`, `areaAttackMode`, `minHp`, `minToHit`, `maxDist`, `chemPrimaryDesire[]` — all parsed

### Current wander status (🟡 Partial — in `src/combat/AI.ts`)

- Binary wander is live on `main`: `wander_type > 0` → 5% per-tick random-hex move (`combat/AI.ts`).
- CE (`ai.cc`) maps wander type 1 → short radius, type 2 → larger radius, type 3 → unrestricted. DH2 applies no radius cap regardless of type.
- Radius differentiation depends on `AiPacket.wander_type` field — **not yet added to the `AiPacket` interface** on the branch; must be added before merge.

### Remaining work after merge

1. Add `wander_type: number` to `AiPacket` interface in `aiPackets.ts`.
2. Wire `getAiPacket()` into `combat.ts` AI loop — replace the raw numeric `aiPacket` field read with a proper `AiPacket` lookup.
3. Implement `distance` / `runAwayMode` logic in the AI turn loop (charge vs. snipe vs. stay positioning).
4. Implement `minHp` flee threshold (replaces the hardcoded `hp < maxHp * 0.2` fallback).
5. Apply `wander_type` radius cap in the per-tick wander path (resolves 🟡 `wander_type` entry in Engine Systems above).

---

## Build & Dev

```bash
# Compile TypeScript
npx tsc

# Extract all assets (run once, requires Fallout 2 install)
pipenv run python tools/setup.py /path/to/Fallout2/

# Serve locally (any static HTTP server)
python3 -m http.server 8080
# then open http://localhost:8080/play.html
```

No test runner. Manual testing in browser. TypeScript strict mode enforced
(`noImplicitAny`, `noImplicitReturns`). No runtime npm dependencies — only
devDeps (`typescript`, `eslint`).
