# Fallout 1 vs Fallout 2 — what DH1 must do differently

Phase 0 of [dh1_plan.md](dh1_plan.md), 2026-12-14. Every row compares fallout1-ce (`raw/fallout1-ce/src/`,
F1 functions in `game/`, `int/`, `plib/`) with fallout2-ce (`raw/fallout2-ce/src/`); "DH2" names the TS
that hard-codes Fallout 2 today. Written from five side-by-side source reads, an opcode scan of the 952
F1 scripts and a byte comparison of the F1 and F2 archives. **"unverified"** marks what was not
checked. fallout2-ce has sfall fixes compiled in (`// SFALL`), so "F2" below means CE, not the 1.02 exe.

## Summary

| System | Difference | DH1 work |
|---|---|---|
| Archives | DAT1 (big-endian, LZSS) instead of DAT2 | `tools/dat1.py` |
| Protos, maps, art, sound, fonts, .int, .msg, .gam | Same formats (critter PRO / .gcd without `damageType`; ladder / stairs fields) | flags in existing converters |
| F2's `data/*.txt` tables | Do not exist: world map, towns, maps, quests, holodisks, karma, endgame, elevators, party are compiled into the exe | port as TS tables from fallout1-ce |
| Character | Other skill table and formula, cap 200, 1 SP per point, level cap 21, 64 perks (cap 7), Night Person, Skilled +10 | `GameRules` |
| Combat | No ammo modifiers in damage (**check against the exe**), no unarmed moves, other barter formula, simpler AI | `GameRules` |
| Criticals | Same tables for the 15 shared kill types; no sfall patches | `GameRules` |
| World map | Own module: 28×30 grid, 12 towns, one check per travelled day, encounter maps by terrain | `src/worldmap/fo1/` |
| Party | No party.txt, level-ups, control panels | `GameRules` |
| Story | Engine-driven water countdown and Vats / Cathedral events, hard-coded ending slideshow, no death endings | DH1 modules |
| Scripting | Same opcodes; 0x80E5 / 0x80E6 / 0x8109 mean other things; old `say*` dialogue; "Tell me about" | bridge per profile, dialogue UI |

## The install

- **The loose `Fallout\DATA\` folder of the Steam install checked here is broken** (see File formats). Repair it
  (Steam "verify files") before playing F1 itself; the DH1 pipeline reads the DATs anyway.
- **56 % of the F1 archives are byte-identical in Fallout 2** (14 268 of 25 243 files, same lowercase path,
  compared against `master.dat` + `critter.dat` + `patch000.dat` of the F2 Steam install):

| Folder | F1 files | same bytes in F2 |
|---|---|---|
| art/critters | 5459 | 5272 |
| art/tiles | 1602 | 1350 |
| art/walls | 1218 | 1033 |
| art/scenery | 924 | 834 |
| art/intrface | 323 | 287 |
| art/items, inven, skilldex, misc, backgrnd | 470 | 443 |
| proto/tiles, walls, scenery, items, misc | 4019 | 3916 |
| proto/critters | 313 | 0 (412 vs 416 bytes) |
| sound/sfx | 864 | 856 |
| sound/speech | 6395 | 41 |
| art/heads | 331 | 1 |
| maps, scripts, text | 1763 | 222 |

  F1-only content is above all the speech, the talking heads, about 250 tiles, the maps, scripts and text.
  The pipeline can therefore convert only what differs and reuse DH2's PNGs for the rest — a speed-up,
  not a requirement (DH1 must also build from an F1 install alone).

## Fallout Et Tu

[Fallout Et Tu](https://github.com/rotators/Fo1in2) (Rotators) runs F1 on the F2 engine with sfall. Useful as
a map, **not as a source**: the repository has no licence, so nothing of it is copied into DH1.
- It ports F1's compiled-in tables to F2's text files (`mods/fo1_base/data/`: WORLDMAP.TXT, CITY.TXT,
  Maps.txt, party.txt, quests.txt, holodisk.txt, karmavar.txt, endgame.txt, enddeath.txt) and keeps
  ~1100 reworked script sources (`Mapper/source/scripts/`) — a cross-check for DH1's tables and for a
  `rules=fo2` mode.
- Its installer extracts only 5456 files from F1's MASTER.DAT (speech, tiles, heads, walls, some scenery,
  movies; `Tools/UndatUI/undat_files.txt`) and takes the rest from F2: the same picture as the table above.
- It keeps its choices switchable in `config/fo1_settings.ini` (`Perks.ini`, `Skills.ini`, `Elevators.ini`,
  `CriticalOverrides.ini`, a `fo1_barter_formula` mod), the same idea as DH1's `[dh1] rules`.

## File formats and pipeline

**The loose `Fallout\DATA\` folder of this install is broken**: about 25 240 files dated 13–14 Mar 2026 hold slices of DAT directory text (e.g. `proto/critters/00000001.pro` starts "RT\ITEMS.ART\MISC…"; 494 of 495 sampled differ from the DAT copy) — an earlier extraction gone wrong. Genuine loose files (9 Mar): `SOUND/MUSIC/*.ACM` (19), `MAPS/*.edg`, `art/intrface/HR_*.FRM` (hi-res patch), `TEXT/ENGLISH/GAME/ScrnSet.msg`, `fallout.cfg`. The pipeline reads the DATs and takes from `DATA\` only the music (or files it validates); the install itself should be repaired (Steam "verify files") since F1's own engine also loads `DATA\` first.

### DAT1 (`plib/db/db.cc db_init_database`, `db_read_to_buf`; `plib/assoc/assoc.cc`; `plib/db/lzss.cc lzss_decode_to_buf`)
- Big-endian, directory table at the start: dirCount, 3 more u32, dirCount names (1-byte length + text); per directory a 16-byte header (fileCount, …), per file name + flags, offset, unpacked length, packed length. Root listed as `"."`. Uppercase, backslashes.
- `flags & 0xF0`: 0x20 stored; 0x40 chunked (BE u16 header per chunk, 0x8000 = raw `n & 0x7FFF` bytes, else `n` bytes LZSS); 0x10 / 0 one LZSS stream. LZSS: 4 KB ring of spaces, start 4078, flag bit 1 = literal, else offset `lo | (hi & 0xF0) << 4`, length `(hi & 0xF) + 3`.
- F2 DAT2: little-endian, tree at the end, zlib (`dfile.cc`). MASTER.DAT 65 dirs / 19 784 files; CRITTER.DAT 5 459 files.
- Patches: `master_patches` / `critter_patches` = `data`, loose files win. No patchNNN.dat. Music only loose (`DATA\SOUND\MUSIC`); `raekills.mve` named in `gmovie.cc movie_list` but not in the DAT.

### Protos
- Item, scenery, wall, tile, misc PROs byte-identical in layout (F1 `proto.cc proto_read_item_data` … · F2 `protoItemDataRead` …).
- Critter: F1 `critter.cc critter_read_data` has no `damageType`: 412 bytes (F2 416). `tools/proto.py` with `FO1 = True` reads all 4306 F1 PROs correctly (needs a flag in `exportPRO.py` / `setup.py`); `convertPRO.py` always reads `damageType`.

### Maps (version 19)
- Header, vars, tiles, scripts, objects and inventories as F2 (`map.cc map_read_MapData`, `scripts.cc scr_load`, `object.cc obj_read_obj` · `mapHeaderRead`, `scriptLoadAll`, `objectRead`). F1 accepts only 19. Map vars from `maps\<name>.GAM`.
- Per-type data (`proto.cc proto_read_protoUpdateData` · `objectDataRead`): ladders store 1 int (tile) in F1, 2 in F2; stairs: F1 map then tile, F2 tile then map (`fomap.py` labels them the same — vanilla F1 values are all −1 / 0).
- Map index → file: `map.msg` (`map.cc map_get_name_idx`, `map_match_map_number`), not maps.txt.
- `tools/fomap.py`: all 72 F1 maps parse without warnings.

### Art
- FRM, fid layout, art names and aliases identical (`art.cc art_readFrameData`, `art_get_name`, `art_alias_fid`). critters.lst `name,alias` (no run flag; `convertLST.py` treats it as optional). heads.lst same. F1 has no `art\<language>\` lookup. World map one FRM (intrface 135), no stitching.

### Scripts, data, text
- scripts.lst, `.int`, `.gam`, `.msg` same formats. F1 `data\`: only ai.txt, badwords.txt, vault13.gam, mapper2.lbm, kill13b.acm. All of F2's `data\*.txt` tables are compiled into the F1 exe (see World map, Pip-Boy, Character, Endgame, Elevators, Party): DH1 ports them as static TS tables from fallout1-ce, cited.

### Config, sound, fonts, premades
- `fallout.cfg` (`gconfig.cc gconfig_init`): the same sections and keys as fallout2.cfg; Steam sets `music_path1/2 = data\sound\music\`.
- Sound / speech / LIP / SFX / movies / subtitles: same locations and formats (`gsound.cc`, `lip_sync.cc`, `gmovie.cc`).
- Fonts: same AAF / FON (F1 has no font4.fon); `color.pal` same layout; extra endgame / death palettes in `art\intrface\*.PAL`.
- Premade `.gcd`: 428 bytes (no `damageType`); **`src/premade.ts` skips 4·4 bytes, F1 needs 3·4**. `.bio` plain text.

### Pipeline changes
Done 2026-12-14 (dh1_plan.md Phase 1): `tools/dat1.py`, `setup.py --game dh1` (`extract_dats`, `copy_music` from `fallout.cfg`, `export_pros` with FO1, the world map from `worldmap.frm`), `fomap.py` stairs order, `int2lua.py` `F1_INTRINSICS`. `parse_gam.py`, `exportFonts.py`, `exportImagesPar.py`, `convertLST.py`, `convertAudio.py`, `convertSpeech.py`, `convertMovies.py`: unchanged.

## Character rules

Same in both: SPECIAL 1–10; derived formulas (F1 `stat.cc stat_recalc_derived` = F2 `critterUpdateDerivedStats`: HP 15+ST+2EN, AP AG/2+5, AC AG, Melee max(ST−5,1), Carry 25+25ST, Seq 2PE, Heal max(EN/3,1), Crit LK, RadRes 2EN, PoisRes 5EN); HP per level EN/2+2 (+4 per Lifegiver rank) (F1 `stat_pc_add_experience`, F2 `pcAddExperienceWithOptions`); XP curve 1000·n(n−1)/2 (F1 table `stat_pc_min_exp`, F2 `pcGetExperienceForLevel`); Swift Learner +5 %/rank; radiation levels and effects; poison tick (F2 adds only messages 3002/3003, `critterAdjustPoison`).

### Stats (F1 `stat.cc stat_data`, `pc_stat_data` · F2 `gStatDescriptions`, `gPcStatDescriptions`)

| | F1 | F2 | DH2 today |
|---|---|---|---|
| Level cap | 21 (`PC_LEVEL_MAX`) | 99 | `src/player.ts:334,402`, `src/skills.ts:185` |
| Max HP / AC / Carry max | INT_MAX | 999 | `src/skills.ts:147,153,156` |
| AP min/max | 0 / INT_MAX | 1 / 99 | `src/skills.ts:152` |
| Melee / Sequence / Healing max | INT_MAX | 500 / 60 / 30 | `src/skills.ts:155,157,159` |
| Rad / Poison resist max | 100 | 95 | `src/skills.ts:176-177` |
| Age | 16–35 | 16–101 | `src/skills.ts:178` |
| Stat getter extras | `stat_level`: blind PE−5, AC + unspent AP | `critterGetStat` adds over-carry AP penalty, HtH Evade, Gain-SPECIAL perks, Adrenaline Rush, Mirrored Shades, implants | — |
| Lowering XP | `stat_pc_set` stores only | `pcSetExperience` lowers level and HP | `src/player.ts:326-340` |
| Party level-ups | none | `_partyMemberIncLevels` | — |
| Karma panel | `editor.cc ListKarma`: "Karma: <number>", then `karma_var_table[9]` (Berserker, Champion, Childkiller, 6 addictions) | karma.txt / genrep.txt titles, 15 town reputations | `src/uiCharacter/` |

### Skills (F1 `skill.cc skill_data`, `skill_level` · F2 `gSkillDescriptions`, `skillGetValue`)

F1 formula: `default + (s1+s2)·mod/2` (two stats) or `default + s1·mod`; F2: `default + mod·(s1[+s2])`.

| Skill | F1 | F2 |
|---|---|---|
| Small Guns | 35 + AG | 5 + 4·AG |
| Big Guns / Energy Weapons | 10 + AG | 2·AG |
| Unarmed | 65 + (AG+ST)/2 | 30 + 2·(AG+ST) |
| Melee | 55 + (AG+ST)/2 | 20 + 2·(AG+ST) |
| Throwing | 40 + AG | 4·AG |
| First Aid | 30 + (PE+IN)/2 | 2·(PE+IN) |
| Doctor | 15 + (PE+IN)/2 | 5 + PE + IN |
| Sneak | 25 + AG | 5 + 3·AG |
| Lockpick / Traps | 20 + (PE+AG)/2 | 10 + PE + AG |
| Steal | 20 + AG | 3·AG |
| Science | 25 + 2·IN | 4·IN |
| Repair | 20 + IN | 3·IN |
| Speech | 25 + 2·CH | 5·CH |
| Barter | 20 + 2·CH | 4·CH |
| Gambling | 20 + 3·LK | 5·LK |
| Outdoorsman | 5 + (EN+IN)/2 | 2·(EN+IN) |

DH2: `src/skills.ts:110-131`, formula `src/char.ts:108-166`.

- Skill cap 200 (`SKILL_LEVEL_MAX`) vs 300 — `src/skills.ts:43`, `src/char.ts:165,181`, `src/object/Obj.ts:415`, `src/uiCharacter/viewer.ts:770`.
- Cost per point: F1 always 1 (`skill_inc_point`); F2 `skillsGetCost` 1–6 — `src/skills.ts:226-240`.
- Tag: +20 on all 4 tags incl. Tag! in F1; F2 no +20 on the Tag! slot — `src/char.ts:145-149`.
- SP per level: F1 `editor.cc UpdateLevel` 5 + 2·IN + 2·Educated − 5 Gifted, no Skilled +5 — `src/player.ts:406-412`.
- F1 `skill_result`: own skill only; F2 `skillRoll` uses the best party member (not Steal), Steal +30 sneaking.
- Healer perk +2..+5 per rank (F2 +4..+10) — `src/skillUse.ts:258-260`.
- Repair: F1 always msg 553 "You cannot repair that"; F2 repairs robots — `src/skillUse.ts`.
- Same: 3 uses / 24 h for First Aid / Doctor, times, skill-use XP, steal formula, difficulty modifier.
- Lockpick / Traps / Science / Outdoorsman effects outside skill.cc: unverified.

### Perks (F1 `perk.cc perk_data` 64 entries · F2 `gPerkDescriptions` 119)

No F1-only perks. 55 F2-only (Adrenaline Rush, Gain SPECIAL perks, HtH Evade, Pack Rat, …, quest / implant perks). DH2: `src/perks/perks.data.ts`.

| Perk | F1 | F2 |
|---|---|---|
| Bonus HtH Attacks | r1 L6 AG6 | L15 |
| Bonus Move | r3 | r2 |
| Bonus Rate of Fire | L9 | L15 |
| Faster Healing | +1 / rank | +2 |
| Night Vision, Survivalist, Ranger, Quick Pockets | r3 | r1 |
| Rad Resistance, Healer, Action Boy, Lifegiver | r3 | r2 |
| Sharpshooter | r2 L6 (range −2 / rank) | r1 L9 (PE +2) |
| Master Trader | L9 Barter 60 | L12 Barter 75 |
| Slayer / Sniper | L18 | L24 |
| Silent Death | Sneak 80 | Sneak 80 + Unarmed 80 |
| Dodger | r2 AG4 | r1 AG6 |
| Snakeater | r1 | r2 |
| Mr. Fixit / Medic / Master Thief / Speaker | no skill req.; Speaker L12 | skill reqs; Speaker L9 |
| Heave Ho! | none | ST ≤ 9 |
| Pickpocket | L9 Sneak 80 | L15 Steal 80 |
| Scout | PE8 | PE7 |
| Mysterious Stranger | L6 LK7 | L9 LK4 |
| Mental Block, Friendly Foe, Scrounger, Flower Child, Animal Friend | selectable | never offered (min level 310) |

- Skill bonuses (F1 `perk_adjust_skill` vs F2 `perkGetSkillModifier`, DH2 `src/skills.ts:282-311`): Medic / Mr. Fixit +20 vs +10; Speaker +20 Speech and Barter vs Speech; Master Thief +10 Sneak/Lock/Steal/Traps vs +15 Lock/Steal; Ghost +20 when light ≤ 45875 in F1 (F2 tests > 45875); no Ranger / Survivalist Outdoorsman bonus in F1.
- No engine code in F1 for Survivalist, Ranger, Mysterious Stranger, Fortune Finder, Smooth Talker (script-driven or inert: unverified).
- Every 3 levels (4 with Skilled) in both; F1 stops offering at 7 perks (`editor.cc PerkCount`), F2 at 37 — `src/player.ts:415`.

### Traits (`trait.cc`)
- Slot 13: Night Person (F1) vs Sex Appeal (F2). F1 `trait_adjust_stat`: PE / IN −1 in daytime, +1 at night — `src/uiCharacter/descriptions.ts:116,188,464`, `src/scripting/opcodes/critter.ts:207`.
- Skilled: F1 +10 all skills (`trait_adjust_skill`) + perk every 4 levels; F2 +5 SP / level — `src/player.ts:408`, `src/skills.ts TRAIT_SKILL_MODIFIERS`.
- Fast Shot: F1 −1 AP on every attack (`item.cc`); F2 only weapons with range > 2 — `src/critter/Weapon.ts:381`.
- Others same.

### Character creation (`editor.cc` vs `character_editor.cc`)
- Same: 5 points, 3 tags + 2 traits, three premade slots (combat / stealth / diplomat; F1's are other characters, from `.gcd` / `.bio`).
- F1 start dude: `main.cc` loads `premade\combat.gcd`; new-game reset `premade\player.gcd` (`proto.cc`).

## Combat

fallout2-ce bakes in sfall fixes (`// SFALL`): a strict "F2 vanilla" set differs from CE there too.

### Hit chance (F1 `combat.cc determine_to_hit_func` · F2 `attackDetermineToHit`)
- Range: F1 `−mult·PE` for everyone; F2 `−mult·(PE−2)` for the player — `src/combat/hitChance.ts:110`. F1 only Long Range (mult 4, else 2); no Scope Range.
- Sharpshooter: F1 distance −2 per rank after the PE clamp; F2 (sfall) +2 PE per rank.
- `determine_to_hit_no_range`: F1 still applies the −10 per critter in the line of fire; F2 (sfall) skips it.
- Ammo AC mod: F1 none, `−AC` unclamped; F2 `AC + ammo mod`, ≥ 0 — `hitChance.ts:229-233`.
- F1 has no Weapon Handling, no Night Sight weapon.
- Same: light −40 / −25 / −10, called-shot penalties (halved for melee), multihex +15, blind −25, prone +40, difficulty ±20, cap 95, One Hander, Accurate; aim rules (`item_w_called_shot` / `critterCanAim`); burst (`compute_spray`).

### Damage (F1 `compute_damage` · F2 `attackComputeDamage`; DH2 `src/combat/damage.ts`)
- **F1 applies no ammo modifiers** (no DR mod, no multiplier / divisor; read in `proto.cc`, unused in combat): per bullet `(dmg + 2·BonusRangedDmg) · critMult/2 · diff% − DT`, then `−DR%`. F2: DR + ammo DR mod, `· critMult·ammoMult / ammoDiv / 2`. **Open conflict:** fallout1-ce has no accessor for the ammo fields at all (F2's `item_w_ac_adjust`, `item_w_dr_adjust`, `item_w_dam_mult`, `item_w_dam_div` do not exist in F1 `item.cc`; the fields are only read and written in `proto.cc`), yet F1 players know ammo types (AP / JHP) to matter. Check against the F1 1.2 exe before DH1 ships this rule; until then DH1 follows CE, as CLAUDE.md asks.
- Bypass armour: F1 DT = DR = 0; F2 keeps 20 %. Penetrate: F1 DT = 0; F2 20 %. F1 drops Finesse's +30 DR when bypassing.
- F2-only: Living Anatomy, Pyromaniac, unarmed hit-mode bonus, Glovz / YAAM modes. Difficulty 75 / 100 / 125 % same.
- Knockback: F1 damage / 10 (/ 5 Knockback perk); F2 adds `CRITTER_NO_KNOCKBACK`, Stonewall, a distance cap.
- Death anims (`actions.cc pick_death` · `_pick_death`, DH2 `src/critter/deathAnim.ts`): F1 hard-codes pids 0x1000017 / 0x1000032 / 0x1000031 for "exploded to nothing" (F2 `CRITTER_SPECIAL_DEATH`); no Molotov / Pyromaniac / Flameboy thresholds; punch of any damage type and any throw → melee death.
- Explosives: same 30–50 / 40–80; F2 adds Demolition Expert.

### Criticals
- F1 15 kill types (man … plant); F2 adds gecko, alien, giant ant, big bad boss (19).
- Tables identical for the 15 shared types (810 rows `crit_succ_eff` vs `gCriticalHitTables`), player table and `cf_table` too. F2-CE patches them at runtime (`criticalsInit`, DH2 `src/criticalEffects/sfallPatches.ts`): DH1 rules skip the patches.
- F1: no "no critical failures in the first 6 days" (DH2 `src/combat/combatAttack.ts:315`); `DAM_HURT_SELF` = +1d5 to the attacker (F2 never applies it); no `DAM_DROP` stripping (`_attackFindInvalidFlags`); invulnerable by pid 0x1000008 (F2 proto flag).

### AP, unarmed, combat end
- **No unarmed special moves in F1**: punch / kick only, 3 AP, 1 … melee + 2 (`item_w_damage`, `item_w_mp_cost`). DH2 `src/unarmed.ts`.
- Fast Shot −1 AP on every attack (F2 range > 2). Reload always 2 AP (F2 Fast Reload, Solar Scorcher). No extra-ammo cost (`_item_w_compute_ammo_cost`).
- Same: `compare_faster`, `combat_should_end`. `combat_over`: F1 no NPC reload at the end, no script-object reset; `combat_add_noncoms` no `combatai_notify_friends`.

### AI (F1 `combatai.cc` · F2 `combat_ai.cc`; DH2 `src/aiPackets.ts`, `src/combat/combatAi*.ts`)
- ai.txt: F1 reads packet_num, max_dist, min_to_hit, min_hp, aggression, hurt_too_much, secondary_freq, called_freq, font, color, outline_color, chance, `*_start` taunts, last_msg. No `*_end`, area_attack_mode, run_away_mode, best_weapon, distance, attack_who, chem_use, disposition, body_type, general_type.
- Drugs (`ai_check_drugs`): biped, HP < max / 2, AP ≥ 2, Stimpak / Super Stimpak only, only without a target.
- Loop: flee on flag / hurt_too_much / min_hp; disengage beyond max_dist; flee from unseen attackers; party within 5 hexes. Weapon (`ai_best_weapon`): ranged > thrown > rest, else higher cost. No armour search, friendly-fire retarget, `aiAttemptWeaponReload`. Same: reload in `ai_try_attack`, called shots by INT 7 / 5 / 3.

## Items
- Drugs (`item_d_take_drug`): no 4-dose stacking limit (F2 `_drug_effect_allowed`, DH2 `src/drugs.ts`); addictions Nuka, Buffout, Mentats, Psycho, Radaway, alcohol (no Jet / Tragic). Addiction chance, withdrawal, effects same.
- Radiation, poison: same (`src/radiation.ts` reusable).
- Books (`protinst.cc obj_use_book`): same five, same points / time; no Comprehension; points via `skill_inc_point`.
- **Barter** (`inventry.cc barter_compute_value`): `mod = 100 + playerBarter − npcBarter + barter_mod (+25 Master Trader)`, clamped 10–300; price `100·(cost − caps) / mod + caps`. F2: `(160 + npc) / (160 + bestParty) · 2·(cost − caps) · …`. No carry-weight check. DH2 `src/uiBarter/quote.ts:43`.
- Armour perks only Powered / Combat Armor. No car items.
- Many F1 perk checks are player-only (`perk_level(PERK)`); F2 `perkGetRank(critter, …)`. F1 critter proto flags: none of F2's no-steal / no-drop / no-knockback / invulnerable / special-death.

## Scripting

- **The loose `DATA\SCRIPTS\*.int` of the Steam install are not scripts** (sampled files hold slices of DAT text): the pipeline must take scripts from `MASTER.DAT` (verify for the other loose folders too).
- All 952 F1 scripts parse with the F2 `.int` layout. Same 264 opcode numbers in both (`intrpret.cc`, `intlib.cc`, `intextra.cc initIntExtra` · `interpreter*.cc`). Handlers that differ:

| Op | F1 | F2 | Impact |
|---|---|---|---|
| 0x80B2 | `op_reaction_roll` (3 args, pushes 0) | `opMarkAreaKnown` | unused by F1 |
| 0x80CF | `op_animate_jump` | `opTileInTileRect` | unused |
| 0x80E1 / 0x80E2 | `op_turn_off/on_objs_in_area` | `opMetarule3` / `opSetMapMusic` | unused (F1 has no metarule3) |
| 0x80E5 | `op_barter_offer` (pops 3, no-op) | `opWorldmapCitySetPos` | barter.int 5× |
| 0x80E6 | `op_barter_asking` (pops 3, no-op) | `opSetExitGrids` (5) | barter.int 13×: stack breaks |
| 0x8109 | `op_town_map` (0 args) | `_op_inven_cmds` (3, pushes) | TownMap.int: stack breaks |
| 0x8153 | `op_terminate_combat` sets quit only | also disengages the caller | small |
| 0x813C | `op_critter_mod_skill` via `skill_inc_point` | `skillAddForce` | small |

- metarule: F1 only 13 SIGNAL_END_GAME, 14 FIRST_RUN, 15 ELEVATOR, 16 PARTY_COUNT, 22 IS_LOADGAME (same meaning); F1 elevator ids need the F1 table.
- Missing in DH2's VM: intlib `say*` (0x804D sayend, 0x804E saystart, 0x8052, 0x8053, 0x8054) — old dialogue in ~10 scripts, several in scripts.lst (barter, Barstow, Dumar, GateDemo, GuarDemo, Surf, guard); CE has them (`intlib.cc op_say*`, `dialog.cc`). Whether a map uses them: unchecked.
- Procedures: F1 24 (`procTableStrs`); F2 adds push, is_dropping, combat_is_starting, combat_is_over. Script types and queue events same (F1 lacks event 13). scripts.lst: 959 lines, same `local_vars=` suffix (DH2 `src/data.ts` parses it), mixed case, duplicates (guard, elder).
- Ops F1 uses that no F2 script does (bridged, never exercised): 80E0, 8108, 8111, 8114, 811B, 8144, 8148, 814F.
- int2lua: 937 / 952 decompile. Failures: 10 `say*` scripts, townmap (0x8109), prison / glow4w~1 (`critter_damage` with 2 args, not in scripts.lst), gatedemo / sammy (`start_gdialog` in old code). Needs F1 overrides for 0x80E5, 0x80E6, 0x8109.
- Dialogue: **"Tell me about"** exists only in F1 (`gdialog.cc talk_to_pressed_about`, `about_loop`, `about_process_string`: typed word looked up in msg 1000–1099, then `600·map + 1000…`, reply id + 100, else random 980–999) — new UI and logic. F2-only: party control windows. Same: barter in dialogue, review, mood / fidgets (F1 `reaction_roll` / `reaction_influence` are stubs), talking heads (`lip_sync.cc`).

## World map

F1 `worldmap.cc` (3771 lines) + `worldmap_walkmask.cc` (1513 lines, compiled-in `WALKMASK_MASK_DATA[1500][133]`, a 1-bit mask 1064 px × 1500) vs F2 `worldmap.cc` (6674 lines, reads worldmap.txt / city.txt / maps.txt). DH2's `src/worldmap/` (~3200 lines) is built on F2's data files: DH1 gets its own module (~1–1.5k TS lines + tables), not a worldmap.txt shim.

Compiled into F1 `worldmap.cc`:
- `WorldTerraTable[30][28]` (0 desert, 1 mountain, 2 city, 3 coast), `WorldEcountChanceTable[30][28]` (0–3), `WorldEcounTable[30][28]` (written to `GVAR_WORLD_TERRAIN` when an encounter map loads).
- 12 towns (`City` enum VAULT_13 … CATHEDRAL) + special town-map slots 12–14; `city_location[12]` (50 px squares); `cityXgvar[12]` (GVARs 67–78 "known"); `ElevXgvar[12][7]` (GVARs 558–600, entrances known); `TownHotSpots[15][7]` (x, y, map, file); town-map art FRM 156 + town; `BttnYtab`.
- `Map` enum, 66 maps; `xlate_town_table[66]`; `CityMusic[66]`.
- `RandEnctNames[4][3]` (DESERT1-3, MOUNTN1-2, CITY1, COAST1-2); `spcl_map_name[6]` (FOOT, TALKCOW, USEDCAR, TARDIS, FSAUSER, COLATRUK) with `SpclEncRange[6]`; `OceanSeeXTable[30]`; art ids `wmapids` / `tmapids`, world map FRM 135.
- 1400 px wide (`WM_WORLDMAP_WIDTH`), 28×30 squares of 50 px, `VIEWPORT_MAX_X/Y` 950/1058.

Travel (`CalcTimeAdder`): `wmap_day = 60 + 60·min(Outdoorsman,100)/100` steps per day; `time_adder = 864000 / wmap_day` ticks per step, × (1 − 0.25·Pathfinder). Bresenham line (`world_move_init`, `world_move_step`), walkmask blocks below x = 1064. Mountain: a step every 2 frames (time every frame); city: one extra step every 4 frames; desert / coast: a step per frame. F2: `wmPartyWalkingStep`, terrain difficulty from worldmap.txt, the car.

Encounters (`world_map`): one check per `wmap_day` steps (once per travelled day; also `partyMemberRestingHeal(24)`). 3d6 against the square's chance: 0 → < 6, 1 → < 7, 2 → < 9, 3 → < 10. None in a town square (`InCity`). Special: `3d6 − 5 + LK + 2·Explorer ≥ 18`, d100 picks one of six, each once (`encounter_specials` bitmask, saved by `save_world_map`). The engine only loads a terrain map (`roll_random(0,2)` of `RandEnctNames`) and sets `GVAR_WORLD_TERRAIN`; the critters presumably come from the encounter map's scripts (unverified). DH2's `encounters.ts` / `encounterData.ts` do not apply.

Other: `LoadTownMap` swaps CHILDEAD.MAP after `GVAR_MASTER_BLOWN`, MBDEAD.MAP after `GVAR_VATS_BLOWN`; `UpdateTownStatus`. `worldmap_script_jump` (from `map.cc` exit grids) travels silently and advances the clock. No car (USEDCAR is a special encounter only). Encounter maps not saved: `automap.cc YesWriteIndex` / `defam[66][3]` (F2: maps.txt).

## Party

F1 `party.cc` (865 lines) vs F2 `party_member.cc` (1697). No party.txt: fixed `partyMemberList[20]`; the real limit is in the NPC scripts (unverified). No potential-member list, no `PartyMemberDescription`, no combat-control settings, no level-ups (`_partyMemberIncLevels`), no armour appearance change, no best-skill lookups (`partyMemberGetBestSkill`). Dialogue: barter only (F2 adds the control / custom panels, FRMs 390 / 391 / 419). Join: id `pid + 18000`, team 0, as F2. Healing on world-map travel: `partyMemberRestingHeal(24)` per travelled day. DH2: `src/party.ts:32-160` reads party.txt and levels members.

## Elevators

F1 `elevator.cc`: 12 elevators (BOS main / surface, Master upper / lower, Military Base upper / lower, Glow upper / lower, Vault 13, Necropolis, Sierra 1 / 2), ≤ 4 levels; tables `intotal`, `btncnt`, `retvals`, `keytable`. Entries 0–7 match F2 (and `src/ceElevators.ts`); 8–11 differ (Vault 13 map 6, Necropolis / Sierra 1 map 9, Sierra 2 map 43 FRM 152). Selection: script `metarule(METARULE_ELEVATOR, type)` (`intextra.cc`) → `scripts_request_elevator` → `elevator_select` (`scripts.cc`), current floor by matching the map in `retvals` (+ a Glow-lower hack for map 42). F2 `scriptsRequestElevator` looks for elevator scenery within 5 tiles. DH2 `src/elevatorUse.ts` is F2-style.

## Pip-Boy

Same four sections (`pipboy.cc` 2492 lines). Always available (no vault-suit gate, F2 `pipboy.cc` / `src/config.ts:319`); refused in combat only. Quests compiled in: `sthreads[12][9]` GVARs, text pipboy.msg 700 + 10·loc; `GVAR_FIND_WATER_CHIP` always shown (F2: quests.txt). Holodisks: `holodisks[18]`, text pipboy.msg 1000·n + 1000 … (F2: holodisk.txt). Water days: `pip_note` panel at (32, 83), `GVAR_VAULT_WATER` via `pip_days_left`, hidden after the chip (`FIND_WATER_CHIP == 2`) or at 0. Archives: movies from `MOVIE_VEXPLD` on that `gmovie_has_been_played` (`PipArchives`). Rest allowed per map: `critter.cc critter_can_obj_dude_rest` hard-codes maps (F2: maps.txt flags). DH2: `src/questData.ts`, `src/uiPipBoy/tabs/status.ts`.

## Time and story

- Start 5 Dec 2161 07:21 (`scripts.cc GAME_TIME_START_*`). No 13-year limit (F1 `inc_game_time` only adds; F2 `gameTimeAddTicks` ends the game).
- Water (engine): `scripts.cc gtime_q_process` at midnight decrements `GVAR_VAULT_WATER` while `FIND_WATER_CHIP != 2`: ≤ 100 BOIL1, ≤ 50 BOIL2, 0 BOIL3 and quit = 2; `worldmap.cc CheckEvents` repeats the BOIL3 check. Start value from scripts / vault13.gam (unverified, 150 known).
- Army: script-driven — the `*_INVADED_DATE` days (vault13.gam 148–154) counted down by childmem / jchidmem / vconcomp / mstmerch, the `*_INVADED` flags set by the map scripts (v13cave `Invasion`), DIPEDV + OVRRUN from master / lt with `play_gmovie`, then METARULE_SIGNAL_END_GAME (checked 2026-12-15, dh1_plan.md Phase 5).
- `worldmap.cc CheckEvents`: `(game_time − GVAR_VATS_COUNTDOWN) / 10 > 240` (likewise `COUNTDOWN_TO_DESTRUCTION`) → VEXPLD / CATHEXP, +10000 XP, reputation, `VATS_BLOWN` / `MASTER_BLOWN`; both blown → `worldmap_script_jump(0)` to Vault 13.
- Ending: `endgame.cc` (900 lines), no endgame.txt / enddeath.txt. `endgame_slideshow` (op 0x8146): a GVAR decision tree, narration nar_10 … nar_40, FRMs 311–326 (Necropolis, Followers, Shady Sands, Junktown, Brotherhood, Hub, Raiders). `endgame_movie` (op 0x8148): WALKM / WALKW, credits.txt, quit.
- Death: `main.cc main_death_scene` — FRM 309, death.pal, random nar_3 … nar_6. No death endings (F2 `endgameSetupDeathEnding`).
- DH2: `src/gameTick.ts:603 scriptsCheckGameEvents` (Arroyo timer), `src/endgame.ts`, `src/endgame/deathEndings.ts`. DH1: `src/fo1/endgame.ts` (the slides' tree, the death narrators), the F1 branches of `src/endgame.ts`.

## Game start

Boot: IPLOGO, INTRO (F2 adds CREDITS). Main menu (`mainmenu.cc`): 5 buttons Intro, New Game, Load, Credits, Exit (F2 adds Options); background FRM 140, buttons 299 / 300, music 07desert. New game: `select_character()` with 3 premades (`premade\combat`, `stealth`, `diplomat`; names and bios from the data files), then OVRINTRO (F2: ELDER), then `main_load_new("V13Ent.map")` (F2 artemple.map); start from the map header. DH2: `src/init.ts:71,154,175` ('artemple'), `src/uiMainMenu.ts` (Options).

## Interface

- Dialogue FRMs 8, 9, 95–99, 102, 103, 111, 115, 116, 238 (F2 adds 390 / 391 / 419, lacks 99 / 111 / 238).
- Karma folder from `karma_var_table[9]` (F2 karmavar.txt / genrep.txt / town reputations).
- Take-all in loot exists (FRM 437, `inventry.cc`). Options: one `options.cc` (F2 splits off `preferences.cc`).
- Automap `defam[66][3]` compiled in; map ids from `map.msg` + header `field_34` (`map_match_map_number`), `city_vs_city_idx_table[66][5]` (F2: maps.txt; DH2 `src/data.ts`).
- `intface.cc` vs `interface.cc`, skilldex, loadsave: close, not diffed in detail.

## Movies, music, ambient

`gmovie.cc` 14 movies: iplogo, mplogo, intro, vexpld, cathexp, ovrintro, boil3, ovrrun, walkm, walkw, dipedv, boil1, boil2, raekills; `art\cuts\*.mve`, subtitles `text\<lang>\cuts\*.sve` with subtitle.pal. F2 has 17 (DH2 `src/gameMovie.ts`). Music per map: `CityMusic[66]` (`PlayCityMapMusic`; F2 maps.txt). Ambient: no maps.txt list; `gsound.cc gsnd_build_ambient_sfx_name` exists, presumably script-driven (unverified; DH2 `src/data.ts:363`).
