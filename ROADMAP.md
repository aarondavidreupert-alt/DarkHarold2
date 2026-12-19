# Roadmap to 95%

Ordered by impact and dependency. Each phase is a coherent chunk of work that
unlocks the next. Phases 1–3 are pure connectivity — the engine infrastructure
already exists, these wire it up. Phases 4–5 introduce the only genuinely new
systems still needed.

**Last audited: 2026-10-18** (branch `animations-finally-working`: every `wiki/*.md` re-audited against CE and the live code; the differences found were ported — `wiki/known_bugs.md` C48–C61)
Current estimate: **~99% complete** (was ~98% at 2026-10-07). The 2026-10-18 audit ported the worldmap
travel loop and random encounters (C55), CE `skillUse` (C59), the game-load script procs and
`is_loading_game` (C61), translucency and the character-screen folders (C57), map aging (C52), the perk
table checks (C51), float text (C56) and ambient sfx (C58), and fixed spatial ranges after a load (C60).
An opcode scan finds a handler for every opcode the shipped scripts use. The last ~1% was a full
playthrough — since 2026-12-10 six agent runs reached the ending (#90, #96–#102) — plus the approximations in README → "Known approximations".

Previous: **2026-10-07** (branch `100percent`: every row in `wiki/known_bugs.md` closed or documented as won't-fix/approximation) — **~98% complete** (was ~94% at 2026-10-06). The 2026-10-06/07 sprint ported the
formerly deferred systems: movies (S15), talking heads/speech (P4), radiation, drugs/addiction, CE RNG,
party level-ups and placement, the script-driven car (W14), line of fire/friendly fire/blast radius
(C17), `attackDetermineToHit` (C18), the CE perk table (K6), per-object weapon ammo (LE12), MVAR
persistence (M8), map-exit scripts (M9), party-free map snapshots (M10), look/examine (IU6), area reveal
(W15) and fallout2.cfg (CI1). Target: 95% (a playable end-to-end run through Fallout 2's main quest with
companions, working scripted content, and correct combat).

Phases 1–7 are now mostly complete. Phase 8 (rendering) is the largest remaining
coherent block. Phase 9 collects all remaining tractable gaps across subsystems
(~55 items) that don't fit neatly into the earlier phases.

---

## Infrastructure

Work completed since the roadmap was written to support ongoing development. Not
game features, but prerequisites for reliable iteration.

- ✅ **Wiki Layer** (`wiki/` directory) — 38 audited docs covering all major systems
  with CE citations and DH2 gap inventories. Lookup order: wiki/ → CE source → ask.
- ✅ **CODEBASE.md** — post-audit source map with Known Gaps inventory; maintained
  in CLAUDE.md via the CODEBASE.md Maintenance rule.
- ✅ **CLAUDE.md update rules** — Wiki Layer lookup order and CODEBASE.md surgical
  edit rule added to project instructions.

---

## Phase 1 — Script Hook Connectivity ✅ Done
**Goal:** Script procedures actually fire when the engine expects them to.

### 1a. `damage_p_proc` and `destroy_p_proc` ✅ Done
### 1b. `reg_anim_func` + animation scripting ✅ Done
### 1c. `get_month` and `get_day` ✅ Done
### 1d. Object removal queue ✅ Done
### 1e. `reg_anim_func` callback interleaving ✅ Done

---

## Phase 2 — Dialogue Completeness ✅ Done
**Goal:** All standard NPC dialogue patterns work end-to-end.

### 2a. `gsay_message` ✅ Done
### 2b. `gSay_Start` / `gsay_start` ✅ Done
### 2c. `gdialog_set_barter_mod` ✅ Done

---

## Phase 3 — Scripting Stubs (P2 batch)
**Goal:** The remaining P2 stubs that scripted content depends on.

| Opcode | Status | Notes |
|---|---|---|
| `obj_art_fid` | ✅ Done | `vmBridge.ts:130`, `scripting.ts:1201` |
| `art_anim` | ✅ Done | `vmBridge.ts:118`, `scripting.ts:1209` |
| `obj_item_subtype` | ✅ Done | `vmBridge.ts:123`, `scripting.ts:1180` |
| `tile_contains_pid_obj` | ✅ Done | `vmBridge.ts:115`, `scripting.ts:1337` |
| `tile_is_visible` | ✅ Done | `vmBridge.ts 0x80f8`, `scripting.ts:1347` |
| `set_exit_grids` | ✅ Done | `vmBridge.ts:0x80E6`, `scripting.ts:1306` |
| `game_ui_disable` / `game_ui_enable` | ✅ Done | `vmBridge.ts:160–161`, `scripting.ts:1789–1793` |
| `wm_area_set_pos` | ✅ Done | `vmBridge.ts:96`, `scripting.ts:1782` |
| `critter_attempt_placement` | ✅ Done | `vmBridge.ts:101`, `scripting.ts:851` |
| `proto_data` critter fields | ✅ Done | Wired `vmBridge.ts`; all item and critter `data_member` IDs handled; name/description cases added 2026-06-02. Ref: `interpreter_extra.cc opGetProtoData` |
| `has_trait` | ✅ Done | TRAIT_OBJECT all cases (5,6,10,666,669=weight) handled 2026-06-02. Ref: `interpreter_extra.cc opHasTrait` |
| `do_check` | ✅ Done | CE `stat.cc statRoll()` — d10 roll, SPECIAL stat + modifier — `scripting.ts:839` |
| `using_skill` | ✅ Done | SKILL_SNEAK (8) on player returns `isSneaking`; others return 0 — `scripting.ts:836` |
| `inven_cmds` | ✅ Done | All INVEN_CMD_* cases handled 2026-06-02. Ref: `interpreter_extra.cc opInvenCmds` |
| `set_pc_stat` | ✅ Done | All PCSTAT IDs (0–4) handled 2026-06-02. Ref: `stat.cc pcSetStat` |
| `mod_pc_stat` | ✅ Done | All PCSTAT IDs (0–4) handled 2026-06-02. Ref: `scripts.cc opModifyPcStat` |
| `metarule` | ✅ Done | All CE IDs (13–53) handled — IDs 13/14/15/16/17/18/19/22/30/31/32/40/42/43/44/45/46/47/48/49/50/51/52/53. Car IDs 30/31/32 implemented with the car system (W8); 52/53 (car cargo capacity) still return 0. `default:` stub fires only for truly unknown IDs not in CE spec. Ref: `interpreter_extra.cc opMetarule` |
| `metarule3` | ✅ Done 2026-07-28 | IDs 100–111 all handled: 100=clear fixed events, 101=subtile mark (silent→0), 102=SET_WM_MUSIC, 103=kill-count, 104=wmMapMarkMapEntranceState (full impl), 105=visited query (→1), 106–108=various, 109=chem_use pref, 110=car_out_of_gas→0, 111=map_target_load_area. `default:` stub fires only for IDs outside CE spec. Ref: `interpreter_extra.cc opMetarule3` |
| `critter_add_trait` | ✅ Done | TRAIT_PERK (kind=0) added 2026-06-04 — player-only via applyPerk/perks.splice; TRAIT_OBJECT cases handled 2026-06-02. Ref: `interpreter_extra.cc opAddTrait` |
| `anim` | ✅ Done | Reverse direction (param ≠ 0) wired through animBatch 2026-06-04 — passed to `singleAnimation(reversed)`. IDs 1000/1010 + types 0–64 handled 2026-06-02. Ref: `interpreter_extra.cc opAnim` |
| `get_critter_stat` | ✅ Done | STAT_AGE (33) added 2026-06-04; STAT_CURRENT_POISON_LEVEL (36) / STAT_CURRENT_RADIATION_LEVEL (37) added 2026-07-27. SPECIAL 0–6, MaxHP/MaxAP/AC, Sequence, CritChance, BetterCriticals, DT/DR ranges all handled. Ref: `interpreter_extra.cc opGetCritterStat` |

---

## Phase 4 — Combat Correctness
**Goal:** Combat produces the right outcomes; AI behaves like FO2.

### 4a. AI team targeting ✅ Done (fully corrected 2026-07-28)
- `teamNum` assigned from proto AI packet at critter load — `object.ts:1290`.
- `findTarget()` filters by `x.teamNum !== obj.teamNum` — `combat.ts:1058`.
- Player-initiated `Combat.start()` now adds `teamNum=-1` to `triggerTeams`, enrolling all neutral (no `team_num` in ai.txt) map-placed critters so they retaliate when attacked.
- Ref: `ai.cc aiGetAttackTarget()`; `combat.cc combatBeginSequence`

### 4b. Perk crit bonuses ✅ Done
- **Better Criticals**: +30 per rank applied.
- **Slayer**: every melee hit auto-critical.
- **Sniper**: d10 ≤ LUK → critical (FIXED 2026-06-02; was d100).
- **Crit level formula**: CE non-uniform breakpoints (FIXED 2026-06-02).
- Ref: `combat.cc:3891 rollCriticalHit()`, `combat.cc:4102 attackComputeCriticalHit()`

### 4c. Melee critical table ✅ Done (verified 2026-07-28)
- Melee crit `DM` is halved (`max(2, floor(DM/2))`) — `combat.ts:538`.
- CE uses `gCriticalHitTables[killType][hitLocation]` for ALL weapon types — there is no separate melee-specific table. Single table is CE-accurate. (C5 verified 2026-06-02.)
- Ref: `combat.cc:4089 attackComputeCriticalHit()`

### 4d. `damage_p_proc` timing ✅ Done
### 4e. DAM_DROP ✅ Done (verified 2026-06-02)
### 4f. Party member combat AI ✅ Done (2026-06-02)

### 4g. AI packet system wired ✅ Done
- `src/aiPackets.ts`: `ai.txt` parser, `getAiPacket(num)`, 18 fields, 7 enum types.
- **AttackWho**, **RunAwayMode**, **BestWeapon**, **DistanceMode=STAY** all implemented.
- **Perception gate (C12)**: critters check LoS before attacking (FIXED 2026-06-02).
- **SNIPE distance (C13)**: sniper critters maintain optimal range (FIXED 2026-06-02).
- **STAY_CLOSE distance**: companion stays within 5 tiles of player (FIXED 2026-06-04).
- **YAAM formula (C3)**: armour-penetration capped per CE (FIXED 2026-06-02).
- **Sequence formula (C11)**: `2 * PER + Fast Shot bonus` (FIXED 2026-06-02).
- **Melee location penalty (C4)**: halved per CE (FIXED 2026-06-02).
- Line of fire, friendly fire and blast radius ported from CE (C17, 2026-10-07); hit chance is a straight port of `attackDetermineToHit` (C18).
- Remaining gaps: CE `_ai_move_away` to a safe blast distance and full `_ai_switch_weapons`.
- Ref: `wiki/ai_behavior.md §9`

---

## Phase 5 — Minimal Deferred Systems
**Goal:** The four systems marked "deliberately deferred" that are required for
a believable playthrough.

### 5a. Drug/chem effects and addiction ✅ Done (rewritten 2026-10-06 as a CE `item.cc` port — see wiki/drugs.md)
### 5b. Poison and radiation decay loops ✅ Done

### 5c. Party / companion follow logic ✅ Done
- Companion level-ups: `Party.incLevels`, a port of `party_member.cc _partyMemberIncLevels` driven by `party.txt` (known_bugs C6, 2026-10-06).
- Placement: `placeParty` is CE `_partyMemberSyncPosition` (C6, 2026-10-07).
- Following is script-driven by each member's `critter_p_proc` (party.h macros), as in CE; DH2's invented `Party.followPlayer` was removed (P2, 2026-10-06).
- Ref: `wiki/companion_party.md`

### 5d. NPC wander schedules ✅ Done (script-driven, as in CE)
- CE has no engine schedule or wander code: each critter's own `critter_p_proc` does it (`game_time_hour` checks, `animate_move_obj_to_tile`). `gameTick.ts` runs `critter_p_proc` like CE `scripts.cc _script_chk_critters`, one critter script per tick, round-robin (known_bugs P2, 2026-10-06).

---

## Phase 6 — Polish and Type Hygiene
**Goal:** Correctness, stability, and maintainability.

- ✅ `Obj.serialize()` equipment round-trips correctly.
- ✅ Spatial trigger LVARs serialized/restored.
- ✅ `get_month`/`get_day` save round-trip.
- ✅ **Preferences screen** — `uiOptions.ts` (434 lines): difficulty, running, audio,
  volume sliders, `localStorage` persist/restore.
- ✅ **Healer perk** — `skillUse.ts:227–230` (+4/+10 HP per rank for First Aid/Doctor).
- ✅ Encounter difficulty roll adjustments (W2 FIXED 2026-06-02).
- ✅ Karma title computation — `uiCharacter.ts:581–624`.
- ✅ `Melee Weapons` skill name remapped on deserialize.
- ✅ Encounter formations (straight_line/double_line/wedge/cone) — W6 FIXED 2026-06-02.
- ✅ Encounter-spawned critters carry items/equipment (W3 FIXED 2026-06-03).
- ✅ Encounter condition eval: level, time_of_day, operators — W5 FIXED 2026-06-02.
- ✅ Outdoorsman detection XP — W7 FIXED 2026-06-02.
- ✅ Reload AP cost: `Weapon.getReloadAPCost()` — Fast Reload perk + Solar Scorcher
  exceptions — IW6/U4 FIXED 2026-06-03.
- ✅ `rollSkillCheck` uses `[1,100]` range per CE (RN4 FIXED 2026-06-03).
- ✅ `jam_lock` opcode (0x814D) + `objectUnjamAll()` at midnight (IU3 FIXED 2026-06-03).
- ✅ Gambling/Outdoorsman skill use return proper refusal messages (K2 FIXED 2026-06-03).
- ✅ Hex line-beyond (`hexLineBeyond`) — CE Bresenham screen-space walk (TS3 FIXED 2026-06-03).
- ✅ Dead `tile_coord()` function removed (TS4 FIXED 2026-06-03).
- 🟡 **Town faction deltas** — per-town rep GVARs synced + displayed with CE tier labels (R2 FIXED 2026-07-28).
  VERIFIED 2026-10-07: CE has no engine-side reaction modifier (`reaction.cc _reaction_influence_` returns 0; reaction is LVAR 0, which scripts manage). The one engine write is `_critter_set_who_hit_me` setting the victim's reaction to −3 when the player hits it, now ported (C19).
- ✅ **Type annotations** (2026-10-07): `Obj.type` is an `ObjType` union, `Obj.pro` is `Proto`, `Obj.anim` is `string | null`, `Obj.extra` is a keyed map, `globalState.proMap` is typed, and `Weapon.weapon` is `WeaponObj | UnarmedWeaponStub`. `Proto.extra` stays deliberately `any` (see `protoTypes.ts`). The pass caught a stale `pro.lightRadius` fallback and a dead `weapon === 'punch'` check.

---

## Phase 7 — Save/Load Completeness ✅ Mostly Done

### 7a. MVAR persistence ✅ Done
### 7b. WorldMap `knownAreas` persisted ✅ Done
### 7c. Timed event queue persistence ✅ Done (2026-06-02)
### 7d. `obj_set_light_level` wired ✅ Done

---

## Phase 8 — Rendering Gaps

### 8a. Egg transparency system ✅ FIXED 2026-06-15/17/18
- CE 4-case `extendedFlags` branch (`isCEOccludingWall`) wired for `'egg'` mode;
  `'alpha'` mode uses `hexDistance` radial check. `extendedFlags` now extracted for
  walls and scenery by `tools/proto.py readWall()`. Cache-busting + `clearAssetCache()`
  console command added.
- Ref: `object.cc:4949 _obj_render()`; `proto.cc protoRead() case OBJ_TYPE_WALL`.

### 8b. Flat object two-pass rendering ✅ RD07 FIXED 2026-07-27 / RD08 FIXED 2026-10-06
- ✅ RD07 FIXED 2026-07-27 — `renderObjects()` now iterates objects twice: first pass renders only `OBJECT_FLAT` (0x8) objects (floor decals, blood pools) so they always draw under critters/items; second pass renders all non-flat objects. Blood pool `Obj` in `critterKill` gets `flags = 0x8`. CE ref: `object.cc:761 _obj_render_pre_roof()`.
- RD08 still missing: post-roof object pass (`_obj_render_post_roof` at full intensity, `object.cc:862`). Objects that must appear above the roof layer (e.g. critters on rooftops) have no dedicated post-roof render path.
- Ref: `object.cc:761 _obj_render_pre_roof()`; `object.cc:862 _obj_render_post_roof()`

### 8c. Object depth sort ✅ FIXED 2026-06-04
- `objectZCompare` now uses `hexIsInFrontOf` (CE `tile.cc:854 tileIsInFrontOf`)
  on tile screen coords. Wall-priority preserved when tiles coincide; hex-y/x
  fallback only on ambiguous cases. NE/SW diagonals no longer mis-sort.
- Ref: `object.cc:761`; `tile.cc tileIsInFrontOf()`

### 8d. Color cycling ✅ FIXED 2026-10-06 (RD10)
- CE `colorCycleEnable/Disable` drives palette rotation for water and fire.
- PNGs were always indexed; the gaps were floor tiles never fetching/binding their cycle mask and the cached floor FBO. See known_bugs RD10.
- Ref: `color.cc colorCycleEnable()`

### 8e. Scroll blocking / border limiting ✅ FIXED 2026-06-04
- `clampCameraPosition` enforces map-edge bounds (RD12) and reverts any
  scroll that would put a misc PID 12 marker (CE OBJECT_SCROLL_BLOCK,
  `0x500000C`) under the viewport center (RD11).
- Ref: `tile.cc tileSetCenter()`; `object.cc:2559 _obj_scroll_blocking_at`

### 8f. Hex click hit-testing ✅ FIXED 2026-10-06 (RD13) — CE `_tile_mask` / `tileFromScreenXY` ported
- CE uses `_tile_mask[512]` (32×16 px, 5 sub-regions) for pixel-precise edges.
- DH2 uses cube-coordinate rounding — imprecise at hex boundaries.
- Ref: `tile.cc:718 tileFromScreenXY()`

### 8g. Elevation transition fade ✅ FIXED 2026-07-27 (RD14)
- `GameMap.changeElevationFaded()` added: instant black overlay (z-index 9000), synchronous `changeElevation()`, 166ms CSS fade-out. CE ref: `map.cc mapSetElevation()` — `fadeOut(2)` (~166ms) → switch → `fadeIn(1)`.

### 8h. Roof tile lighting ✅ VERIFIED CORRECT 2026-07-27 (RD15)
- CE `tile.cc:1256 tileRenderRoofsInRect()` calls `lightGetAmbientIntensity()` — ambient-only, matching DH2. Prior "full intensity" claim was incorrect speculation.

---

## Phase 9 — Remaining Tractable Gaps

All items below have a clear CE reference and bounded scope. Ordered within each
subsystem by severity. Tracks the ~55 open items in `wiki/known_bugs.md` not
covered by Phases 1–8.

### 9a. Inventory / Item mechanics

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| LE1 | ✅ FIXED 2026-06-04 — `Obj.canCarry` enforced at loot drag/Take All and ground pickup. | `item.cc:322 itemAttemptAdd()` | major |
| LE4 | ✅ FIXED 2026-06-04 — `WeaponObj.approxEq` compares ammoPID+rounds; loaded≠unloaded stacks. | `item.cc:357 _item_identical()` | minor |
| LE5 | ~~**Ammo stack merge ignores magazine capacity ceiling.**~~ FIXED 2026-07-27 — `addInventoryItem` enforces `pro.extra.quantity` ceiling and recursively splits overflow. | `item.cc:322 itemAdd()` | minor |
| LE6 | ✅ FIXED 2026-06-04 — `Scripting.pickup` now fires when an item is dropped into a hand slot. | `inventory.cc:4102,4494` | minor |

### 9b. Pathfinding

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| P1 | ✅ FIXED 2026-07-28 — Replaced `PathFinding.js` (4/8-connected grid) with custom hex A* using `hexNeighbors()` (6-connected). | `animation.cc:makePath` | low |
| P7 | ✅ FIXED 2026-06-04 — `hasLineOfSight` blocks on walls+scenery lacking `OBJECT_LIGHT_THRU`; skips hidden. | `object.cc:2583` | minor |
| P5 | ✅ FIXED 2026-06-04 — `recalcPath` marks all 6 neighbours blocked for MULTIHEX (0x800) objects. | `object.cc:2413` | low |
| P6 | ✅ FIXED 2026-06-04 — `hexLinecast` skips dead critters, `OBJECT_SHOOT_THRU`, hidden, non-blocking. | `object.cc:2440` | minor |
| P2 | ✅ FIXED 2026-07-28 — Custom hex A* (`GameMap.hexAStar`) adds +10 step cost on direction change outside combat. | `animation.cc:1838` | low |
| P4 | ✅ FIXED 2026-06-04 — `pathBlocks()` allows closed-unlocked doors; LoF still blocks (`blocks()`). | `animation.cc:1805` | minor |
| P3 | ✅ FIXED 2026-07-28 — Custom hex A* adds +400 (non-gecko) / +100 (gecko) penalty on radioactive goo PID tiles (0x20003D9–0x20003DC). | `animation.cc:1852` | low |
| P8 | ~~**`make_path` / `obj_blocking_at` / `make_straight_path` are stubs.**~~ FIXED 2026-07-27 — `make_straight_path` uses `hexLinecast`; `obj_blocking_at` uses `objectsAtPosition` + `blocks()`. Wired at 0x826E/0x826F. | `sfall_opcodes.cc:937,951` | low |

### 9c. Scripting

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| S11 | ✅ FIXED 2026-06-04 — reverse direction wired through animBatch → `singleAnimation(reversed)`. | `interpreter_extra.cc:3355` | minor |
| S14 | ~~**`reg_anim_animate` delay ignored in non-batch path.**~~ FIXED 2026-07-27 — non-batch path now applies delay via `setTimeout` and respects `anim=0` (stand still). | `animation.cc:1374` | minor |
| S26 | ✅ FIXED 2026-07-27 — CE-faithful timed-event decay: `poisonDecayEvent` scheduled at `10*(505-5*level)` ticks; -2 poison/-1 HP per event; resistance applied on add; save/load restores event for old saves. | `critter.cc critterAdjustPoison, poisonEventProcess` | minor |
| S15 | ✅ FIXED 2026-10-06 — MVE→WebM pipeline stage + `gameMovie.ts` player (subtitles, fades, CE flags), wired to scripts, start-up, menu, new game, ARTIMER events and the Pip-Boy video archive. | `game_movie.cc`, `movie.cc` | minor |
| S27 | ~~**`radiation_dec/inc` stubs.**~~ FIXED 2026-07-27 — `radiation_inc`/`radiation_dec` implemented in `scripting.ts`; wired at 0x80FD/0x80FE. No decay loop (deferred). | `radiation.cc` | minor |
| GTC5 | ✅ FIXED 2026-07-27 — `objectUnjamAll()` + CE-faithful `_scriptsCheckGameEvents`: GVAR_ENEMY_ARROYO triggers AFAILED ending; ARTIMER1-4 fire at days 90/180/270/360; each adjusts GVAR_TOWN_REP_ARROYO -15; ARTIMER4 hides Arroyo/reveals Destroyed Arroyo. `seenMovies` persisted in save. | `scripts.cc:438 _scriptsCheckGameEvents` | minor |
| GTC2 | ✅ FIXED 2026-07-28 — `game_time_advance` now fires `processMidnightForDay()` for each elapsed day during a scripted time skip, matching CE's `queueProcessEvents()` call per day in `opGameTimeAdvance`. Timed-event drainage was already complete (2026-06-02). | `interpreter_extra.cc:2761 opGameTimeAdvance` | minor |
| S28 | ✅ FIXED 2026-10-06 — `obj_can_hear_obj` ported (same elevation + valid tiles + `isWithinPerception`). | `interpreter_extra.cc:2620 opObjectCanHearObject` | minor |
| IW8 | ✅ VERIFIED DONE 2026-07-28 — P5–P18 sprint fully implemented CE's dialogue sub-mode state machine: vendor barter, companion trade, companion control, and customize transitions all wired with CE-accurate return paths. | `game_dialog.cc gameDialogEnter()` | minor |

### 9d. Interface / HUD

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| IW1 | ✅ FIXED 2026-06-04, updated 2026-06-11 — `#indicatorBar` shows all 5 CE badges in correct order (ADDICT/SNEAK/LEVEL/POISONED/RADIATED); LEVEL badge on unspent skill points; radiation threshold corrected to ≥65; bad/good colour coding (red/green). | `interface.cc indicatorBarRefresh` | minor |
| IW2 | ✅ FIXED 2026-06-04 — `drawAP` dims `#attackButton` (opacity+grayscale) when AP < cost or not player turn. | `interface.cc interfaceRenderActionPoints()` | minor |
| IW3 | ✅ FIXED 2026-06-11 — mode cycle is `single → called → burst → reload`; called mode auto-opens `uiCalledShot()`. Target-highlight outlines refresh immediately on cycle. | `interface.cc` | minor |
| IW4 | ✅ FIXED 2026-06-04 — `game_ui_disable/enable` toggle `#bar` visibility in addition to input block. | `interface.cc` | minor |
| IW7 | ✅ FIXED 2026-06-04 — `drawAP` opacity-fade transitions for `apLight` slots. | `interface.cc interfaceRenderActionPoints()` | low |
| IW9 | ✅ FIXED 2026-06-13 — `showInventory()` deducts `4 - 2×quickPocketsRank` AP on first open during combat. | `inventory.cc:570` | minor |
| U3 | ✅ FIXED 2026-06-04 — `captureScreenshot()` draws WebGL canvas to 160×100 JPEG; stored on `SaveGame.screenshot`. | `loadsave.cc` | minor |

### 9e. Config / Preferences

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| CI3 | ✅ FIXED 2026-06-11 — `combatSpeed` range changed to 0–50 (CE: 0=fastest, 50=slowest); animation boost now inverted `fps += (50-speed)*0.2`. | `game_config.h:44` | low |
| CI4 | ✅ FIXED 2026-06-04 — `doAlwaysRun` default = false, matching CE. | `settings.h:38` | low |
| CI5 | **Preferences in localStorage, not fallout2.cfg.** Lost in private browsing. | `settings.cc:118` | minor |
| CI6 | ✅ FIXED 2026-06-11 — `speechVolume` added to `HTMLAudioEngine`, persisted in `SavedPreferences`, slider in prefs panel. | `settings.cc:93` | low |
| CI7 | ✅ FIXED (prior sprint) — `Config.ui.itemHighlight` wired to prefs panel toggle in `uiOptions.ts`; `input.ts` gates hover-highlight on this flag; persisted in `SavedPreferences`. | `game_config.h:37` | low |
| CI8 | ✅ FIXED 2026-06-11 — `target_highlight` is now full 3-state enum `'off'|'targeting-only'|'on'` matching CE 0/1/2; prefs cycle order corrected; legacy boolean load migration preserved. | `game_config.h:111` | low |
| CI9 | ✅ FIXED 2026-07-28 — `textBaseDelay` preference now drives float message expiry via CE formula: `(baseDelay + (baseDelay-1)×0.4 × lineCount) × 1000 ms`. Removed stale `floatMessageDuration` constant. Also see AF16 below (now fixed). | `settings.h:42` | low |
| CI10 | ✅ FIXED 2026-06-11 — `player_speedup` checkbox added to `Config.engine.playerSpeedup`; prefs panel checkbox wired; `critterAnimation.ts` skips player FPS boost when disabled. | `preferences.cc player_speedup` | low |

### 9f. Combat (remaining)

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| C10 | ✅ FIXED 2026-07-27 — `rollHit()` now accepts `critBonus` param (CE ref: `unarmed.cc unarmedFindBestAttack`). Unarmed attack path resolves full `UnarmedMove` object and passes `critBonus` to `rollHit()`; `penetrate` (DT→20%) was already applied in `getUnarmedDamageDone()`. | `unarmed.cc` | minor |
| C8 | ✅ FIXED 2026-06-04 — wander caps by type (5/15/∞ hex) around spawn origin. | `ai.cc aiMoveSteps()` | minor |
| C13 | ✅ FIXED 2026-06-04 (STAY_CLOSE wired); CHARGE remains the default. | `combat_ai.cc` | minor |

### 9g. Worldmap

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| W9 | ✅ FIXED 2026-07-27 — Hotspots offset by `(entrance.x - WM_VIEW_X, entrance.y - WM_VIEW_Y)` = `(-22, -21)` to align with town FRM blit origin. CE ref: `worldmap.cc:5886 wmTownMapInit()`. | `worldmap.cc:5886` | minor |
| W8 | ✅ FIXED 2026-09-13 → 2026-09-2x — 4× speed with fuel, halved encounter rate, local-map car + trunk injection. Script-driven like CE since 2026-10-07 (W14): town scripts place the car, the trunk travels in the party; speed tiers, fuel reductions and out-of-gas ported; metarule 52/53 done. See `wiki/car_system.md` §0. | `worldmap.cc:5984 wmCarUseGas()` | major |
| W10 | ✅ FIXED 2026-07-04 — `.msk` walk masks loaded; `worldPosInvalid()` port halts travel. | `worldmap.cc:1337 wmGrabTileWalkMask()` | minor |

### 9h. Lighting

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| GTC10 | **Day/night ambient light curve is a DH2 invention.** CE has no clock-driven ambient. | `light.cc`, `map.cc:927` | low |
| LD5 | ✅ FIXED 2026-07-27 — `darknessPenalty()` in `hitChance.ts` uses `getObjectLightIntensity` (tile intensity minus player's own lightIntensity); applies -40/-25/-10 tiers when player attacks; PERK_WEAPON_NIGHT_SIGHT (66) bypasses penalty. CE ref: `combat.cc:4447-4464 / object.cc:1748`. | `object.cc:1748` | low |

### 9i. Reputation / Economy

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| R2 | ✅ FIXED 2026-07-28 — `townStanding()` thresholds corrected to match CE (`>= 1` Accepted, `>= -15` Antipathy, `>= -30` Hated, `< -30` Vilified). | `character_editor.cc:4586` | minor |

### 9j. Skills / Locks

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| K4 | **Expanded Lockpick Set / Electronic Lockpick.** CE engine (`skill.cc`) does NOT check tool type — all lockpick bonuses are applied by MAP SCRIPTS via `has_item_pid`. DH2's `useLockpick()` is only a script-absent fallback; the normal CE code path is script-driven and already works in DH2. No engine change needed. | `skill.cc` | minor |
| EL3 | ✅ FIXED 2026-06-04 — `uiElevator` scans hexes within radius 5 of arrival position and sets `frame = 0` / `open = false` on scenery with door PIDs (153, 421, 470). CE ref: `scripts.cc:926 scriptsHandleRequests SCRIPT_REQUEST_ELEVATOR`. | `elevator.cc` | low |
| EL4 | ✅ Not a gap (2026-07-05) — `levels.length` in map JSON losslessly encodes the same info. | `map.cc:81` | low |

### 9k. Endgame

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| EG3 | ✅ FIXED 2026-07-28 — CE formula: base `msPer=16`; if `speechMs > 8*panRange`: `msPer = (speechMs+8*panRange)/panRange`. Total = `msPer*panRange`. | `endgame.cc:337` | low |
| EG4 | ✅ FIXED 2026-07-28 — `playMovie()` now plays `music/akiss`, waits 3s, calls `showCredits()` (parses `credits.txt`; `;`/`@`/`#` format, CSS scroll at ~1px/20ms). CE: `endgame.cc:234`, `credits.cc:creditsOpen`. | `endgame.cc:234` | minor |
| EG5 | ✅ FIXED 2026-07-28 — `playDeathEnding()` now passes `art/intrface/death.png` (interface art #309, CE `DEATH.FRM`) as the background. `loadImageToCanvas` gracefully falls back to black if the asset is absent. CE ref: `main.cc:390 buildFid(OBJ_TYPE_INTERFACE, 309, 0, 0, 0)`. | `critter.cc:912` | low |

### 9l. Asset Pipeline (Python — separate process)

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| PS2 | ✅ FIXED (prior sprint) — `FO1 = False` is set in `tools/proto.py` line 20; critter `damageType` is extracted for all critters except killType 5/10 (Robots/Brahmin), which is the correct FO2 proto structure. | `proto_types.h CritterProtoData.damageType` | major |
| M7 | ✅ FIXED 2026-10-06 — 0-byte maps were a `fomap.py` critter-art crash; CE `artBuildFilePath` ported; mbase34/klacanyn/rndparih re-exported. | `art.cc:615` | major |
| FA3 | ✅ FIXED 2026-10-06 — `actionFrame` exported per direction; attacks resolve on the attacker's action frame (`actions.cc:598`). | `art.h ArtFrame.actionFrame` | major |
| PS3 | 🟡 Pipeline re-FIXED 2026-10-06 (lost in the b282cca revert, see known_bugs §30); runtime does not consume tile protos yet. | `proto_types.h TileProto` | low |
| PS4 | **Wall and misc `extra` fields not parsed.** `WallProto.extra` / `MiscProto.extra` absent. | `proto_types.h` | low |

### 9m. Animation

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| FA6 | ✅ FIXED 2026-07-27 — `canEquip()` now always returns true (CE never blocks equip on FRM availability). `getAnim()` extended to cover run/shoot/weapon-reload. `getAnimation()` weapon path now checks FRM existence and falls back to unarmed skin 'a' when the armed FRM is absent (graceful degradation until the pipeline extracts weapon-armed FRMs). | `art.cc buildFid()`; `critter.cc critterEquipCurrent` | medium |

---

## What is NOT required for 95%

These are real FO2 systems but not on the critical path to a playable main quest run:

- **Subtitles / speech audio playback** — immersion, not correctness
- **Full NPC day-night schedules** — minimal wander (Phase 5d) is enough
- **Perk selection screen** — ✅ already implemented (`uiCharacter.ts:1866 showPerkModal`)
- **Full companion level-up UI** — companions work without it
- ~~**Engine-side town reaction modifiers**~~ — CE has none (C19, 2026-10-07)
- **Color cycling / water animation** — visual only
- **`_tile_mask` pixel-precise hit-testing** — cube rounding sufficient for play

---

## Dependency order summary

```
Infrastructure (wiki, CODEBASE.md, CLAUDE.md)
    └─ Phase 1 (script hooks) ✅
        └─ Phase 2 (dialogue) ✅
            └─ Phase 3 (stub batch — mostly done) ✅/🟡
                └─ Phase 4 (combat correctness — mostly done) ✅/🟡
                    └─ Phase 5 (deferred systems — partially done) ✅/🟡
                        └─ Phase 6 (polish — partially done) ✅/🔴
Phase 7 (save/load completeness) ✅
Phase 8 (rendering gaps) 🔴
Phase 9 (remaining tractable gaps) 🟡/🔴
```

---

## AUDIT FINDINGS
*Forensic comparison of CE `src/interface.cc` + `src/preferences.cc` vs DH2 `src/uiHud.ts` / `src/uiOptions.ts`. Audited 2026-06-11.*

### AF-HUD — interface.cc gaps

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| AF1 | ✅ VERIFIED 2026-10-07 — badges are pre-rendered from `warnbox.png` (FRM 126) + font text, as in CE. **Indicator bar is DOM text, not FRM sprites.** CE renders badge FRMs (e.g. `intrface/idxbadge.frm`) at fixed pixel offsets in the HUD. DH2 uses `<span>` elements above the bar. | `interface.cc indicatorBarDraw()` | low |
| AF2 | ✅ VERIFIED 2026-10-07 — CE packing (connector overlap, enum order) implemented in `renderIndicatorBadges`. **INDICATOR_SLOTS_COUNT = 6, but DH2 has no slot reservation.** CE allocates 6 fixed pixel slots; badges slide into position 0–5. DH2 has no slot concept — badges just flex. | `interface.cc:2890 INDICATOR_SLOTS_COUNT` | low |
| AF3 | ✅ VERIFIED 2026-10-07 — digits come from `numbers.frm` with CE colour bands; step delay now CE's 250/(|Δ|+1). **HP/AC digit sprites use custom backgroundPosition trick, not CE's `buf_to_buf` blit.** Functionally equivalent but doesn't use pre-baked FRM digit sprites from `numeron.frm`. | `interface.cc interfaceRenderHitPoints()` | low |
| AF4 | ✅ VERIFIED 2026-10-07 — green/yellow(bonus move)/red-when-not-your-turn pips match `interfaceRenderActionPoints`. **AP pip sprites hardcode `hlgrn.png`/`hlred.png`; CE picks FRM by AP state per slot.** Missing: "move AP" (yellow) pips correctly matching CE interface — CE uses separate ap_active/ap_move/ap_empty FRMs. DH2 approximates with hlyel. | `interface.cc interfaceRenderActionPoints()` | low |
| AF5 | ✅ FIXED 2026-10-07 — 1×70 px column at bar (463,26), palette 196/14 stripes from the bottom, ratio rounded to even, misc-item charges (`interfaceUpdateAmmoBar`). **Ammo bar widget renders 55 px fill; CE uses a 4-frame FRM strip for each increment.** Cosmetic difference only. | `interface.cc interfaceRenderAmmoBar()` | low |
| AF6 | ✅ FIXED 2026-10-07 — FRM lights plus buttonEnable/Disable (End Turn/End Combat inert on red). **`interfaceBarEndButtonsEnable/Disable` not fully wired.** CE dims End Turn / End Combat buttons via a separate FRM; DH2 uses CSS opacity. | `interface.cc` | low |
| AF7 | **No CE equivalent found — entry based on incorrect premise.** `interfaceRenderItemBars()` does not exist in CE source. The only bar CE renders near the weapon slot is the ammo-fill bar (`interfaceUpdateAmmoBar`), which DH2 implements as `uiUpdateAmmoBar`. No action required. | `interface.cc` | n/a |
| AF8 | ✅ FIXED 2026-10-07 — now shows only CE's to-hit readout with `_colorTable` team colours (CI18); a DOM overlay is the browser stand-in for the cursor blit. **Combat hover info is DOM overlay; CE renders directly into buffer.** Functional parity but no `windowRefresh` integration. | `interface.cc` | low |

### AF-PREFS — preferences.cc gaps

| ID | What | CE Ref | Sev |
|----|------|--------|-----|
| AF9 | ✅ FIXED (prior sprint) — `brightness` slider implemented in `uiOptions.ts`; CSS filter applied to canvas. | `preferences.cc PREF_BRIGHTNESS` | minor |
| AF10 | ✅ FIXED (prior sprint) — `mouseSensitivity` slider implemented in `uiOptions.ts`; applied to mouse delta. | `preferences.cc PREF_MOUSE_SENSITIVITY` | low |
| AF11 | ✅ VERIFIED 2026-10-07 — `prflknbs.png` 2-way knob. **`running` toggle cycles boolean; CE uses a 2-way toggle knob FRM (prflknbs.frm).** DH2 uses a cycle button; cosmetic. | `preferences.cc` | low |
| AF12 | ✅ VERIFIED 2026-10-07 — `prfbknbs.png` knob. **`game_difficulty` uses CE 3-way knob (prfbknbs.frm); DH2 uses a cycle button.** The 4-way rotary knob FRM is not loaded. | `preferences.cc PREF_GAME_DIFFICULTY` | low |
| AF13 | ✅ VERIFIED 2026-10-07 — panel is laid out over `prefscrn.png`. **Preferences background (`prefscrn.frm`) not loaded.** DH2 prefs panel uses a raw `<div>` with inline styles; the 640×480 background FRM is never rendered. | `preferences.cc` | low |
| AF14 | ✅ VERIFIED 2026-10-07 — `prflknbs.png` 2-way knob. **`combat_messages` uses cycle button; CE uses 2-way toggle knob (prflknbs.frm).** | `preferences.cc PREF_COMBAT_MESSAGES` | low |
| AF15 | ✅ FIXED (prior sprint) — DEFAULT button in `uiOptions.ts` resets all sliders to CE defaults via `preferencesSetDefaults()` equivalent. | `preferences.cc preferencesSave()` | low |
| AF16 | ~~**`text_line_delay` absent.**~~ FIXED 2026-07-28 — line delay derived and applied in `gameTick.ts` float-message expiry; see CI9. | `settings.h:43` | low |
| AF17 | ~~**`language_filter` checkbox absent.**~~ FIXED (prior sprint) — `Config.ui.languageFilter` toggle wired to preferences panel secondary-knob at (299,207) in `uiOptions.ts:312`. | `preferences.cc PREF_LANGUAGE_FILTER` | low |

---

## AUDIT FINDINGS — interface.cc (2026-06-13)

Audit scope: `fallout2-ce/src/interface.cc` vs `src/uiHud.ts`, `src/ui.ts`, `src/uiOptions.ts`.
Items already implemented (indicator bar, AP lights, sneaking/addiction/level flags, radiation/poison thresholds) are omitted.

| ID | Gap | CE reference | severity |
|----|-----|--------------|----------|
| IF01 | ~~**HP counter animation absent.**~~ FIXED (prior session) — `drawHP`/`drawAC` use `setInterval` rolling from display value to target with `max(16, 250/|Δ|)` ms delay per step plus color transitions. | `interface.cc interfaceRenderCounter` | med |
| IF02 | ~~**HP color thresholds not animated.**~~ FIXED (prior session) — `_hpColorOffset()` applies white/yellow/red on each intermediate step during counter roll. | `interface.cc interfaceRenderHitPoints` | low |
| IF03 | ~~**End-button lights missing.**~~ FIXED 2026-07-27 — `#endLights` overlay shows `endltgrn.frm` / `endltred.frm` on player/AI turns; cleared on combat end. | `interface.cc interfaceBarEndButtonsRenderGreenLights` | low |
| IF04 | ~~**End-button SFX missing.**~~ FIXED 2026-07-27 — `icombat2` fires at player-turn start, `icombat1` at AI-turn start, `icibcxx1` at combat end (was swapped). | `interface.cc interfaceBarEndButtonsRenderGreenLights` | low |
| IF05 | ~~**Active hand not persisted in save.**~~ FIXED (prior session) — `saveload.ts` serializes and restores `player.activeHand`. | `interface.cc interfaceSave/Load` | low |
| IF06 | ~~**Reload AP cost hardcoded to 2.**~~ FIXED (prior session) — `Weapon.getReloadAPCost()` matches CE: perk 65 → 1 AP, Solar Scorcher → 0 AP, default → 2 AP. | `interface.cc interfaceBarRefreshMainAction / item.cc` | med |
| IF07 | ~~**Called-shot aiming not reachable via action-cycle.**~~ VERIFIED DONE 2026-07-28 — right-click cycles include 'called' mode (= CE PRIMARY_AIMING); bullseye shows on attack button; clicking a target in 'called' mode opens `calledShotSelectHitLocation` equivalent (`playerUse.ts:282`). 'Z' hotkey was never needed — the comment in `input.ts:511` was already commented out. Gap: SECONDARY_AIMING (burst+aimed) not in DH2's cycle, but no FO2 weapons in the base game require it. | `interface.cc interfaceBarRefreshMainAction` | low |
| IF08 | ~~**Ammo bar fill width deviant.**~~ FIXED 2026-07-27 — `uiUpdateAmmoBar` now uses 70 px max to match CE formula. | `interface.cc interfaceBarRefreshMainAction line ~1361` | low |
| IF09 | **No CE equivalent found — entry was based on incorrect premise.** CE has no `intface_hide`/`intface_show` script opcodes. `gInterfaceBarMode` is a fallout2.cfg config value (`[IFACE] IFACE_BAR_MODE`), not a runtime script-toggled flag. `indicatorBarHide()` is called internally when entering char editor / dialogue / pipboy. `game_ui_disable`/`game_ui_enable` (IW4, FIXED 2026-06-04) already cover the hide-HUD use-case from scripts. No action required. CE ref: `interface.cc:261 gInterfaceBarMode`, `svga.cc:137 configGetBool IFACE_BAR_MODE`. | `interface.cc` | n/a |
