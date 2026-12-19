# DH1 — Fallout 1 on the DarkHarold2 engine (plan)

Decided 2026-12-14. **DH1** is Fallout 1 played on the DH2 engine: one engine, two game profiles
(`dh2` = Fallout 2, `dh1` = Fallout 1), no fork. The player's own Fallout 1 install is converted by
the pipeline, like DH2's Fallout 2 install. Ground truth for DH1 is
[fallout1-ce](https://github.com/alexbatalov/fallout1-ce), cited (file + function) the way DH2
cites fallout2-ce.

**Rule sets are switchable**, as DH2's `[dh2]` switches already are: DH1 plays by Fallout 1's
rules by default, and a `[dh1]` setting swaps them, as a whole or per system, for Fallout 2's
(or for other rule sets later). The content (maps, scripts, protos, art) always stays Fallout 1's.

Status (2026-12-14): Phase 0 done — fallout1-ce vendored as `raw/fallout1-ce`, the differences checked in
[fallout1.md](fallout1.md). Phase 1 done — `tools/setup.py --game dh1` converts a Fallout 1 install
into `games/dh1/`. Phase 2 (engine boot) done: `play.html#game=dh1` starts Fallout 1 from `games/dh1/`, main
menu → premade → OVRINTRO → V13ENT at the vault door with F1's starting kit.
Phase 3 (F1 rules) done: skills, character, perks, traits, combat, AI, barter, drugs, party, the karma
panel, the Pip-Boy quests / holodisks / water clock and "Tell me about"; what is left is listed under Phase 3.
Phase 4 (F1 world map) done: travel, encounters, the town maps and the world-map events (water, Vats,
Master), listed under Phase 4. Phase 5 (story and endings) done: F1's end slides, ending movie and death
scene, no time limit, the opcode scan of all 952 F1 scripts. Phase 6 (checks) done 2026-12-15: `parity`,
`smoke` and `storycrawl` take `--game dh1`, `npm run dh1check` runs the three and joins `npm run checks`.

## Findings (2026-12-14)

The Steam install (`steamapps/common/Fallout`):

- `MASTER.DAT`, `CRITTER.DAT` — **DAT1** (big-endian directory tree, LZSS). The pipeline reads only
  DAT2 (`tools/dat2.py`).
- The loose `DATA/` folder is broken (files of 13–14 Mar 2026 hold DAT directory text, fallout1.md
  "The install"); only the music and the hi-res patch files there are genuine. The pipeline reads the DATs.
- 56 % of the F1 archive files are byte-identical in Fallout 2 (fallout1.md "The install").
- The hi-res patch (`f1_res.dll`, `falloutwHR.exe`) is installed: ignored, DH2 scales the view itself.

Already in the code:

- `tools/fomap.py` reads map version 19 (FO1) "partially"; `tools/proto.py` has an `FO1` switch
  (critter protos without `damageType`); `int2lua.py` knows some F1 leftovers.
- Every asset load goes through `assetUrl()` (`src/modAssets.ts`): one place to put a per-game data
  root in front.

Fallout 2-only today: world map (`src/worldmap/`, `worldmap.txt` / `city.txt`), elevators
(`ceElevators.ts`), the car, `party.txt`, `quests.txt`, skill table and skill cost
(`skills.ts` notes F1 differs), perks / traits, endgame, start map, `[dh2]` / `fallout2.cfg`.

## Rule-set switch

Modelled on `[dh2] profile=ce` (`src/uiOptions/ceProfile.ts`): one key sets a whole rule set, a
key written per system still wins.

```
[dh1]
rules=fo1            ; fo1 (default) | fo2 — every system below at once
rules_skills=fo2     ; per system, wins over rules=
rules_character=...  ; level cap, skill points per level, perk rate, stat limits, traits (Night Person)
rules_perks=...      ; the perk table (64 F1 perks / 119 F2)
rules_combat=...     ; hit chance, damage, criticals, Fast Shot, unarmed moves
rules_barter=...     ; the price formula
rules_items=...      ; drugs (dose limit)
rules_party=...      ; F2: companions level up (party.txt)
rules_worldmap=...   ; no effect: DH1 always has Fallout 1's world map (Phase 4; F2's world map
                     ; reads worldmap.txt / city.txt, which F1 has no counterpart of)
```

The DH2 comfort switches (`autosave_minutes`, `inventory_drag_drop`, ...) apply to DH1 with the
same defaults, and `profile=ce` sets them to CE's as in DH2.

In code (as built in Phase 3): `src/rules/ruleSet.ts` `rulesFor(system)` / `fo1Rules(system)` (DH2:
always `fo2`); the F1 rules are pure functions and tables in `src/rules/fo1/` (Node-safe, unit-tested);
each system asks once at its entry point and calls them, the F2 code stays where it was, unchanged. Tables
other code indexes (perks, traits, critical tables) are put in place once at boot (`src/rules/install.ts`,
after `fallout.cfg`). Content facts that are not rules (Fallout 1's GVAR numbers, `karmavar.txt` missing)
follow the game (`isDh1()`), not the rule set.

## Phases

**0 — Reference and diff doc**

- Vendor fallout1-ce `src/` as `raw/fallout1-ce` (as `raw/fallout2-ce`, VENDORED.md).
- `wiki/fallout1.md`: per system, what F1 does differently, with fallout1-ce file + function
  (pattern of `CE_PARITY_AUDIT.md`). Every later phase works from it.

**1 — Pipeline** — done 2026-12-14

- `pipenv run python tools/setup.py "<Fallout 1 install>" --game dh1` writes `games/dh1/` (`data/`,
  `art/`, `proto/`, `maps/`, `lut/`, `audio/`; git-ignored). setup_check tells a DAT1 from a DAT2
  `master.dat` and stops on the wrong `--game`.
- `tools/dat1.py`: DAT1 reader (fallout1-ce `db.cc`, `lzss.cc`), one process per CPU — both archives
  (25 243 files) in about 45 s. From the install's loose `DATA\` only the music (`copy_music`, `fallout.cfg`).
- `export_pros` sets `proto.FO1` (critter PROs without `damageType`); `fomap.py` reads F1 stairs as map,
  then tile; the world map is `intrface.lst` entry 135 (`worldmap.frm`) copied to `art/worldmap.png`.
- `int2lua.py decompile_file(game="dh1")`: `F1_INTRINSICS` (0x80B2, 0x80CF, 0x80E1, 0x80E2, 0x80E5,
  0x80E6, 0x8109 as fallout1-ce `intextra.cc` registers them), no F2 script fixes / added procedures.
- Skipped for DH1, said in the log: `crit_table`, `make_cutouts`, `convert_endgame`, `write_config`
  (Phase 2), `build_mods`. `compile_ts` runs in the project root.
- First run on the Steam install: 72 maps, 4306 protos, 7924 PNGs, 883 WAV, 1646 speech MP3, 13 movies
  (`raekills.mve` is not in the DATs), 23 LSTs, 10 fonts, `gvars.json`; **938 of 952 scripts decompile**.
  The 14 left as `.int`: 10 use the interpreter-library `say*` dialogue (barstow, barter, dumar, guard,
  guardemo, initiate, lorrian, ration, sammy2, surf — Phase 2 runtime), 2 underflow in old
  `do_dialogue` code (gatedemo, sammy), 2 call `critter_damage` with 2 arguments (prison, glow4w~1; not
  in scripts.lst). No warnings, no failed map. 1.7 GB.
- DH2 unchanged: old and new `int2lua.py` give the same Lua for all 1443 F2 scripts, old and new
  `fomap.py` the same JSON for all 155 F2 maps.
- Not done: converting only what differs from DH2's assets (56 % are identical); a game choice in
  `tools/pipeline_gui.py`.

**2 — Engine boot with profile**

- `play.html?game=dh1` (later: a choice in the launcher). Game id in `globalState`; `assetUrl()`
  prefixes `games/dh1/`.
- Saves, IndexedDB, localStorage namespaced per game; `fallout.cfg` + `[dh1]`; F1 main menu (no
  Options button), premade characters (`src/premade.ts`: F1 `.gcd` has no `damageType`), start map
  V13ENT, start date 5 Dec 2161.
- Scripting per profile: the bridge maps 0x80E5 / 0x80E6 (barter no-ops) and 0x8109 (`town_map`) to F1's
  handlers; F1 `metarule` cases; the old intlib `say*` dialogue; F1 elevator table.
- Milestone: walk Vault 13 and Shady Sands, talk, fight — still with F2 rules (`rules=fo2`).

Done 2026-12-14 (`play.html#game=dh1`; the query string stays the `?<map>` shortcut, e.g.
`play.html?v13ent#game=dh1`):

- `src/gameProfile.ts` (Node-safe): the game of the page, `gamePath()` — game data (`art/`, `proto/`,
  `maps/`, `data/`, `audio/`, `mods/`, `lut/lst/`, `fallout.cfg`) under `games/dh1/`, engine files
  (`js/`, `shaders/`, `lib/`, `ui.css`, `lut/color*.json`) shared; `assetUrl()` applies it.
  `gameStorageName()`: IndexedDB (`darkfo`, `darkfo-cache`, `darkfo-automap`) and localStorage
  (preferences, premade edits, splash) get a `-dh1` name. `fallout.cfg` read with fallout2.cfg's loader.
- Start: map `v13ent` (`main.cc main_load_new`), 5 Dec 2161 07:21 (`scripts.cc GAME_TIME_START_*`),
  `.gcd` premades without `damageType`, the vault suit from the start (`proto_dude_update_gender`), no
  Pip-Boy gate, F1 movie list and flags (`gmovie.cc`, `op_play_gmovie`): IPLOGO + INTRO at boot,
  OVRINTRO before the start map; F1 main menu (5 buttons on the right, `mainmenu.cc`); 5 splash screens.
- Map table from `map.msg` + compiled `CityMusic` (`src/fo1/mapTable.ts`; F1 has no `maps.txt`: every map
  saved, bodies age); F1 elevator table (`src/fo1/elevators.ts`, `elevator.cc retvals`, `elevator_select`).
- Scripting: `src/scripting/opcodes/fo1.ts` — `reaction_roll`, `animate_jump`, `turn_on/off_objs_in_area`,
  `barter_offer`, `barter_asking`, `town_map`; the VM bridge maps 0x80B2 / 0x80CF / 0x80E1 / 0x80E2 /
  0x80E5 / 0x80E6 / 0x8109 to them in DH1 (`vmBridge.ts F1_BRIDGE_OPS`), Lua calls them by name.
  `metarule` cases 13–16 / 22 have F2's numbers and meanings.
- Pipeline: `lut/lst/sound_sfx_sndlist.json` built from `sound/sfx/*.acm` (F1 ships no `sndlist.lst`:
  `sfxlist.cc` writes it on first start).
- Engine fixes found on the way (known_bugs M13, M14): a new game no longer enters its start map as a
  second visit (`METARULE_FIRST_RUN`); `override_map_start` in `map_enter_p_proc` centres the view.

Open in DH1 after Phase 2:

- No world map (`town_map` logs; `worldmap.txt` / `city.txt` are F2's) — Phase 4 (done).
- The interpreter-library `say*` dialogue (0x804D, 0x804E, 0x8052–0x8054) for the 10 scripts left as `.int`
  (Phase 5: no map, proto or script reaches them).
- The F2 rules everywhere (skills, perks, party, …) — Phase 3. Interface art F1 lacks (`invmaup.png`, …)
  404s; DH1 does not fall back to F2's files.
- The view on wide windows stops at the scroll blockers (`wiki/scroll_clamping.md`), as in DH2.

**3 — `GameRules` layer, F1 rules** (fallout1.md "Character rules", "Combat", "Items")

- Skills (table, formula, cap 200, 1 SP), level cap 21, perks (64, cap 7) and traits (Night Person,
  Skilled), karma panel, party (no level-ups, no `party.txt`), hit chance, damage (ammo: open conflict),
  criticals without the sfall patches, AI packets, barter, drugs; Pip-Boy quests / holodisks / water
  days compiled in; no car.
- "Tell me about" in dialogue (F1 only).
- One unit test per difference, expected values from fallout1-ce (cited).

Done 2026-12-14 (`test/rulesFo1.test.mjs`, 13 tests):

- Skills (`rules/fo1/skills.ts`, `skill.cc skill_data` / `skill_level` / `skill_inc_point`): table, `(s1+s2)·mod/2`,
  cap 200, cost 1, +20 on all four tags; `trait_adjust_skill` (Skilled +10, Gifted −10, Good Natured),
  `perk_adjust_skill` (Medic / Mr. Fixit / Speaker +20, Master Thief +10, Ghost ≤ 45875); `skill_result`
  rolls the own skill (no best party member, no Steal +30); Healer 2 / 5 per rank; Repair always msg 553.
- Character (`rules/fo1/character.ts`): level cap 21, `UpdateLevel` skill points (no Skilled +5) and perks
  while fewer than 7; `stat_pc_set` lowers no level; `stat_data` limits; Night Person on PE / IN
  (`trait_adjust_stat`, by `game_time_hour`); trait 13 is Night Person.
- Perks (`rules/fo1/perks.ts`, generated from `perk.cc perk_data`): 64 perks with F1 ranks, levels, the
  one skill requirement; descriptions `perk.msg` 201 + id.
- Combat (`rules/fo1/combat.ts`): `determine_to_hit_func` range (`mult·PE` for all, no Scope Range,
  Sharpshooter −2 per rank, the line-of-fire count without the range too), AC without ammo modifier or
  floor; `compute_damage` without ammo modifiers (the open conflict, CE as CLAUDE.md asks), bypass DT =
  DR = 0, the vanilla formula whatever `damage_formula` says, no no-knockback flag; criticals without the
  sfall patches; `attack_crit_failure` (no 6-day grace, invulnerable by pid, DAM_HURT_SELF +1d5, no
  invalid-flag strip); Fast Shot −1 AP on every weapon attack; punch and kick only.
- AI packets: F1 `ai.txt` taunt ranges (start to the next start, groin to `last_msg`).
- Barter (`rules/fo1/barter.ts`): `barter_compute_value`, the reaction modifier −25 / 0 / +50 and
  `reaction_get` (sets the merchant's LVARs 0–2 the first time).
- Drugs: no dose limit (`rules_items`); Fallout 1's addiction GVARs 189–194 (content). Party: no
  `party.txt`, no level-ups. Karma panel: `editor.cc ListKarma` (DH1 content).
- Checked in the browser: DH1 skills match the F1 formula for the premade, 64 perks from `perk.msg`,
  trait 13 Night Person, hit chance and barter quote run.

Done 2026-12-14, Phase 3 finished (`test/fo1Content.test.mjs`, 5 tests; 400 tests in all):

- Combat: reload 2 AP (`item_w_mp_cost`); `pick_death` with F1's explode pids (`deathAnim.ts f1PickDeath`);
  invulnerable by pid only (`results.ts critterIsInvulnerable`: `F1_INVULNERABLE_PID`, the F2 proto flag
  is not read — Fallout 1's protos set only CRITTER_BARTER).
- AI (`combatai.cc`, behind `rules_combat=fo1`): `ai_danger_source` (whoever hit it while alive, then the
  nearest attacker it perceives — no `attack_who`, no path check); `ai_check_drugs` (biped, below half
  the max HP, 2 AP, a carried Stimpak / Super Stimpak, nothing from the floor, never a reason to run);
  `ai_try_attack` (no wield of the best weapon first, no team-safety check, too low a chance: all AP
  toward the target or run away); no distance preferences; `combat_ai`'s tail (disengage beyond
  max_dist; no target: run when hit this turn, a party member goes within 5 hexes of the dude).
- Pip-Boy (`src/fo1/pipboy.ts`): `sthreads` (33 quests, pipboy.msg 700 + 10 × location), `holodisks`
  (18, title 400 + i, text 1000 × (i + 1)) in `questData.ts`; the water note `pip_note` / `pip_days_left`
  (pip2.frm, notenums.frm, `uiPipBoy/shell.ts`); midnight `gtime_q_process`: GVAR_VAULT_WATER − 1 until the
  chip is home, BOIL1 ≤ 100, BOIL2 ≤ 50, BOIL3 at 0 and back to the main menu (`gameTick.ts f1WaterEvents`).
  Fixed on the way: DH1 ran Fallout 2's midnight checks — F1's GVAR 7 (FOLLOWERS_INVADED) would have
  ended the game as "Arroyo destroyed", and from day 90 the ARTIMER movie ids would have played F1's
  BOIL movies.
- "Tell me about" (`src/fo1/tellMeAbout.ts`, `src/uiTellMeAbout.ts`): the ASK ABOUT button (593,116,
  key A), `talk_to_pressed_about` (reaction not bad; map 35: proto.msg 904), the lsgbox window,
  `about_lookup_word` / `about_lookup_name` / the random 980–999, the old reply back on close.
- Perk effects outside the tables checked against fallout1-ce: Survivalist, Ranger, Mysterious Stranger
  and Fortune Finder are read nowhere in F1's engine (Explorer, Scout, Pathfinder only by the world map);
  Smooth Talker raises IN for `giQ_Option` as in F2; Lifegiver, Educated, Tag!, Mutate and the addiction
  perks (53–57) as in F2. The F2 world-map effects (Ranger, Fortune Finder, Mysterious Stranger) wait for
  Phase 4.
- Checked in the browser: STATUS with the quests and a holodisk, the note "150 days left", the water
  clock and BOIL1 at 100 days, "Tell me about" with Curtis (Khans → obj_dude.msg 16100, other words a
  random 980–999, Escape restores the reply), a fight in Shady Sands with the F1 AI.

Open after Phase 3:

- (Done in Phase 4: the world map's "water ran out" check, the Vats / Master countdowns; F1 has no car.)
- The ammo-modifier conflict (fallout1.md "Damage") still needs the F1 1.2 exe checked.
- Not copied: `ListStatLines` reads GVAR 0 for a location without quests (a location with none shows
  when the reputation is above 0) — a vanilla slip, the empty locations stay hidden.

**4 — F1 world map** — done 2026-12-14

- `src/worldmap/fo1/tables.ts`: worldmap.cc's compiled-in tables (WorldTerraTable, the encounter tables,
  city_location, cityXgvar, ElevXgvar, xlate_town_table, TownHotSpots, RandEnctNames, spcl_map_name, ...)
  and worldmap_walkmask.cc's walk mask (run-length coded), generated from the vendored source.
- `rules.ts` (Node-safe): CalcTimeAdder (Outdoorsman, Pathfinder), the travel line (world_move_step, with
  its quirk: a shallow line never reaches the target's row), the walk mask, the encounter roll (3d6 by
  the square's level, every travelled day), the special encounters (3d6 − 5 + LK + 2 · Explorer, once
  each), UpdVisualArea (Scout: two rings; the coast), UpdateTownStatus, LoadTownMap's crater maps.
- `travel.ts`: the saved state (WorldGrid, TwnSelKnwFlag, first_visit_flag, encounter_specials, our_town
  / section, position — saves keep it as `f1World`), worldmap_script_jump (after an exit grid, a ladder
  or `load_map`, the party walks to the new map's town: time and healing, no encounters),
  partyMemberRestingHeal (a travelled day).
- `F1Worldmap.ts`: world_map and town_map in a 640 × 480 window (DOM, as DH2's world map): the town
  buttons, the town / world toggle, the travel at 24 frames a second (mountains half speed, towns faster
  and without time), the queue's events on the way (one that stops it drops the party into the town or
  terrain), the drop button (hover over the party: a terrain map, or the town), the encounter's
  blinking marker, the hover texts (map.msg 500 +, worldmap.msg 1000 +), the date, the town map's
  entrances (worldmap.msg 200 + 10 · town + entrance).
- CheckEvents: the vault's water at 0 (BOIL3, the end — shared with the midnight check, gameTick.ts
  `f1WaterDeath`); GVAR_VATS_COUNTDOWN / GVAR_COUNTDOWN_TO_DESTRUCTION after 240 s (VEXPLD / CATHEXP,
  10000 experience, reputation +5 / +10, both blown: back to Vault 13).
- Callers: exit grids -1 (town map, then world map) and -2 (world map), `world_map` (scripts.cc
  SCRIPT_REQUEST_WORLD_MAP: town map, then world map), `town_map` (SCRIPT_REQUEST_TOWN_MAP: the world
  map). Fixed on the way: `load_map` wrote F2's GVAR_LOAD_MAP_INDEX (27) in DH1 (F1: 32); the Modoc /
  Squat exceptions of the dude's placement are F2's only.
- Perks: Explorer, Scout and Pathfinder work as in fallout1-ce; Ranger, Fortune Finder and Mysterious
  Stranger have no world-map effect in DH1 (F1's engine reads them nowhere; F2's world map does not run).
  No car in F1 (USEDCAR.MAP is a special encounter).
- Checked in the browser: travel from Vault 13 (time, fog, line), the drop into DESERT1 (map index 1),
  the Vault 15 button, arrival, its town map and entrance (VAULTENT, index 0), the script jump after a
  map change (9 days back to Vault 13), the Vats countdown, save and load of the state.
- Tests: `test/fo1Worldmap.test.mjs` (the walk mask against the source, the tables, CalcTimeAdder, the
  line, the encounter rolls, UpdVisualArea, UpdateTownStatus, the crater maps).
- Open: the hover and section texts use a browser font (F1's font 101 is not drawn); the world map's
  mouse cursors at the screen edges (mouse_table2 / 3) are not shown; F1's gamma keys (+ / −) and the
  pause / quit keys there are not wired.

**5 — Story and endings** — done 2026-12-15

- The water and the Vats / Master events: Phase 3 / 4. The invasions are the scripts' alone (fallout1-ce
  reads no `*_INVADED` variable outside the ending): vault13.gam's `*_INVADED_DATE` days, counted down
  by childmem / jchidmem / vconcomp / mstmerch, checked by the map scripts (v13cave `Invasion`); the
  Master's army movies (DIPEDV, OVRRUN) are `play_gmovie` in master / lt.
- The end slides (`src/fo1/endgame.ts`, Node-safe, `test/fo1Endgame.test.mjs`): endgame.cc
  endgame_slideshow's decision tree over 21 GVARs — the desert pan (nar_10 / 11), Necropolis, the
  Followers, Shady Sands, Junktown, the Brotherhood, the Hub, the Raiders, the pan back (nar_40); art
  311–327 by intrface.lst, each with its own palette (the pipeline exports them so). It ends with
  GVAR_CALM_REBELS_2 = 0, which v13cave waits for before the Overseer's scene; F2's movie does not follow.
- endgame_movie (obj_dude after the Overseer): the "maybe" music, after 3 s WALKM / WALKW by gender,
  the credits, then the main menu — no "Continue playing?" (F1 sets quit = 2).
- The death scene (main.cc main_death_scene): DEATH.FRM, one of nar_3 … nar_6 at random, no text, no death
  endings. No 13-year limit (F2's `gameTimeAddTicks` ending is off in DH1).
- Fixed for both games: METARULE_SIGNAL_END_GAME (metarule 13) right after `play_gmovie` or
  `endgame_movie` reloaded the page before the movie played — CE blocks the script in those opcodes;
  `src/sceneWait.ts` now lets metarule 13 wait (F1: master / lt after DIPEDV + OVRRUN, childrn after
  CATHEXP / BOIL3, obj_dude after the ending).
- Opcode scan: all 952 F1 `.int` files use 200 opcodes; each has a handler in DH1's VM but the five intlib
  `say*` ops of 10 scripts, which no map object, proto or `create_object_sid` (the random encounters'
  `Critter_script` included) uses.
- Checked in the browser: the slides (pan, SEQ2B for the fixed pump, the rest skipped by key), CALM_REBELS_2
  back to 0, the death scene, the ending with a metarule 13 right after it (the credits ran, then the main
  menu), 14 years without an ending.
- Also (2026-12-15): F1's loot window has the lists outside and the body views inside (inventry.cc
  INVENTORY_LOOT_*), Done on the art's own button, no Take All button (the A key).
- Open: the Overseer's scene and the whole run to the ending need a save at the end of the game (not
  played through); the music under a movie in a tab without a user gesture is the browser's autoplay rule.

**6 — Checks** (done 2026-12-15)

- `smoke`, `storycrawl`, `luadiff` take `--game dh1`; DH1 checks join `npm run checks`.
- CI runs the unit tests only (no game data there), as today.
- `npm run parity -- --game dh1` (`tools/luadiff.html#game=dh1`): the 54 converted scripts of v13ent, vault13,
  shadye and shadyw, baseline `54 scripts, 22840 runs (0 cut short), 0 differing procedures, 0 runs where the VM
threw`. `--scripts a,b|all [--seeds N]` runs other scripts without a baseline: all 938 converted F1 scripts at
  5 seeds gave 80575 runs (1 cut short), 0 differing procedures, 1 run where the VM threw.
  `src/lua/luaDiff.ts` loads the scripts through `assetUrl` now (games/dh1/, mod copies).
- `npm run smoke -- --game dh1`: v13ent, vault13, shadyw, junkent, hubdwntn, brohd12, mbent boot without page
  errors. The 404s it lists are play.html's `<img>` / ui.css art requested at the project root before
  `overrideStylesheets` points them to games/dh1/ (harmless; with DH2's data present they load F2's copy once).
- `npm run storycrawl -- --game dh1`: vault13, shadyw, junkent, hubdwntn, VM = Lua (1180 trace lines).
  It found one bug, fixed for both games: `proto_data(obj_pid(dude_obj), 1)` (the dude's name: CE proto.cc
  protoGetName / F1 proto_name answer pid 0x1000000 with the dude's name) returned 0, so Medic (Vault 13) and
  Lars (Junktown) stopped their dialogue.
- `npm run dh1check` (`tools/dh1check.mjs`): parity, smoke and storycrawl with `--game dh1` (~90 s); exit 2
  without games/dh1/, so `npm run checks` counts it as skipped there.
- The F1 scripts int2lua does not convert (since the DH1 demo: barter, gatedemo, glow4w~1, prison, sammy, surf
  — a cut-off .int — and townmap; the `say*` ones decompile now) are used by no map, proto or scripts.lst entry a
  map reaches; they would run on the VM.
- The other `*check` tools compare DH2 against fallout2-ce (F2 data and formulas) and stay DH2-only.
- junkdemo (the 1997 demo's Scrapheap, a re-dressed Junktown) names 17 demo scripts the full game does not
  ship (ScoutC, DemoGen, Pez, ...). A spatial with a missing script stopped the map load; it now loads without
  that script, as objects already did (CE scripts.cc exec_script_proc: loadProgram fails → -1). Fixed for
  both games (2026-12-16). In DH1 the demo's NPCs stand without their scripts; the DH1 demo has them.

## DH1 demo (2026-12-15; on its own 2026-12-19)

The 1997 Fallout demo (Scrapheap, one map) as a game of its own: `play.html#game=dh1demo`.

- Build: `python tools/setup.py <the demo's folder> --game dh1demo`. The folder holds `Falldemo.dat` (DAT1); the
  full game is not needed (2026-12-19). setup.py runs DH1's stages on it into `games/dh1demo/`: art, protos,
  maps, sounds, music, fonts, palette, text (`text/game` and `text/dialog` → `text/english/`, fallout1-ce
  `message.cc message_make_path`), lists, `vault13.gam`, the premade characters and the 22 scripts with their
  Lua. Skipped: the world map (the demo has none) and speech (none in the DAT).
- Engine: `src/gameProfile.ts` — `dh1demo` has its own data root `games/dh1demo/`, Fallout 1's rules
  (`isDh1()`), its own saves and storage (`gameStorageName`) and the start map junkdemo. The earlier overlay
  over DH1's data (2026-12-15, `OVERLAY_ROOTS`, a manifest laid in `modAssets.ts`) is gone: the demo's
  scripts.lst, protos and map belong together, and the demo's map is now read itself.
- The demo's formats are older than what fallout1-ce reads; each was found from the files, checked against the
  full game's file of the same name:
  - `junkdemo.map`, map version 16 (`tools/fomap.py`): the header, tiles and spatials read as 19's; each map
    script entry is 10 words longer (after the 11 words 19 also has), and each object lacks 19's `field_80`
    (the scripts.lst index after `sid`, `object.cc obj_read_obj`). Every block's check count matches and the
    objects read to the end of the file. Compared with the full game's version-19 junkdemo: the same tiles,
    the same 4 spatials, 1945 objects at the same positions. 922 objects lack the flat flag (0x08) that the
    full game's map sets; their protos do not set it either, so the demo's objects keep the map's flags.
  - Protos (`tools/proto.py DEMO`): items and scenery have no sound byte after their common fields; critters end
    after `bodyType` (no XP value, no kill type); drugs are 9 words, read as three (stat, amount) pairs, the
    last three words 0 in every demo drug (an inference: the demo's Stimpak is (35, 12), HP +12).
  - Premade characters (`src/premade.ts parseGcd`, 412 bytes): the critter data ends after `bodyType`, then the
    name, three tagged skills and two traits; no fourth tag slot, no character points.
  - Sounds (`tools/convertAudio.py convertRawDir`): no ACM; `.snd` effects are raw unsigned 8-bit mono, `.mus`
    music raw 16-bit little-endian mono, at 22050 Hz (Fallout 1's ACM rate; the files carry none).
- Missing from the demo: `scrname.msg` and `worldmap.msg`. `src/data.ts loadMessage` reads a missing message
  file as empty, with a warning (fallout1-ce `critter_init` would stop): the critters keep their proto names.
  Some interface art (`barter`, `invmaup`, `ebut_out`, `gaj000`) and a few SFX (`ib1p1xx1`, `icombat1`,
  `iciboxx1`) are not in the DAT either: not drawn, not played.
- Dialogue: ten demo scripts talk through the interpreter library's own dialogue (`sayStart`, `sayReply`,
  `sayOption`, … — fallout1-ce `int/intlib.cc`, `int/dialog.cc`, whose `dialogReply` / `dialogMessage` /
  `dialogGo` CE leaves unfinished). They use it as the game dialogue is used (a procedure per reply, IQ tests
  as ifs), so `tools/int2lua.py SAY_TRANSLATED` writes them as `gsay_start` / `gsay_reply` / `gsay_option` /
  `gsay_message` / `gsay_end`. `sayOption("", proc)` (after each reply: the dumb dude's way on) becomes an
  option of message list -1, as CE `game_dialog.cc gameDialogRenderOptions` draws one: "Go on" (proto.msg
  655) when first and INT < 4, else a blank line (`dialogue.ts addBlankOption`).
- `DEMO_INTRINSICS`: the demo's compiler knew `critter_damage` with two arguments (democomp.int).
- Checked (2026-12-19, `games/dh1` moved away): the build from `Falldemo.dat` alone reads every proto, the map
  and all 23 scripts (Lua); in the browser the main menu, the character selector with the demo's premade, the
  map, a dialogue (Lex, four nodes) and a fight (a hit, the turns, the end of combat) work. With `games/dh1`
  back, DH1's junkdemo converts as before and `npm run dh1check` passes.
- Open: the demo's start is not checked against the demo's exe (the main menu and the character selector are
  DH1's); the sample rate of its sounds is inferred.

**Story run** (2026-12-15, `agent/JOURNAL_DH1.md`)

- Played through `dh2agent` from a new game to the water chip's return (Vault 13 → Shady Sands → Vault 15 →
  Necropolis → Vault 12 → Overseer), no dev-console shortcuts.
- Fixed: F1 scripts that handle talk / use / damage in `start()` (fallout1-ce `scripts.cc
scr_build_lookup_table` / `exec_script_proc`: a missing procedure runs `start` with `script_action` set;
  87 scripts, Aradesh included); F1 ladders and stairs move only by script (`protinst.cc obj_use`, DH2's F2
  portal code put the dude on hex 0); the agent API drives the F1 world map.
- Open: `drainRemovalQueue: object not found on map` (34× on hotel / watrshd, maybe objects destroyed
  twice on map exit); a 10mm JHP stack in the radscorpion cave (caves, ~144,150) has no path to its hex;
  Aradesh offers no radscorpion completion topic with all seven visible scorpions dead (not checked against
  CE); SFX `whc1xxx1` missing (mountn1). Not yet played: the Military Base, the Cathedral and the ending.
- Fixed later in the run: `override_map_start` moves the dude at once (`intextra.cc`); random encounter
  maps are not kept (`map.cc map_save_in_game` / `automap.cc YesWriteIndex`); `cur_map_index` is the
  entered map in `map_enter_p_proc` (`op_cur_map_index`); a map image that fails to load no longer blocks
  the map load.
- Open (pipeline, `tools/fomap.py`): a map's `.images.json` lists the `roofFlags` keys as tiles (`getImageList`
  walks every value of `tiles`): `lagunrun.images.json` asks for `art/tiles/4`, `,` … — eleven 404s, harmless
  since the load fix.
- Fixed (second run, 2026-12-16): the map left for the F1 world map kept running there — its map update
  every 600 ticks (the Glow added radiation all the way) and its scripts' timers, of which one due every
  second held the queue (one event time per travel step, `worldmap.cc world_map`), so RadAway, radiation
  effects and midnight did not come while travelling. `src/gameTick.ts leaveMapForWorldmap`: as
  `map.cc map_save_in_game(true)` at world map entry, `queue_leaving_map` and one map update 600 ticks
  ahead, not queued again (`scripts.cc scr_map_q_process`, `map_data.name` cleared).
- Fixed (second run, 2026-12-16): combat hung when `critter_dmg` hit a critter walking in its combat turn
  (a Vats trap under Ian): clearing the walk (`register_clear`) dropped the move's callback. In fallout1-ce
  `anim_set_end` calls `combat_anim_finished` and the turn goes on after the hit or death animation; the
  opcode now passes the move's callback to `critterDamage` (and on to `critterKill`), in combat only.
- Open: at world map entry `map_save_in_game(true)` also runs `map_exit_p_proc` and unloads the map; DH2
  runs the exit procs only when the next map loads (`mapLoader.ts`), so they come later than in CE.

## Open questions

- Launcher: URL parameter first; a game choice screen later?
- Which further rule sets beyond `fo1` / `fo2` (e.g. a mix as Fallout Fixt or a mod defines it)?
- F1 damage ignores the ammo modifiers in fallout1-ce: check against the F1 1.2 exe (fallout1.md "Damage").
- Fallout Et Tu (no licence) as a cross-check only: its F2-format tables of F1's world map, quests and
  endings (fallout1.md "Fallout Et Tu").
