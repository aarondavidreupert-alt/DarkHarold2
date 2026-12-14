# DH1 — Fallout 1 on the DarkHarold2 engine (plan)

Decided 2026-12-14. **DH1** is Fallout 1 played on the DH2 engine: one engine, two game profiles
(`dh2` = Fallout 2, `dh1` = Fallout 1), no fork. The player's own Fallout 1 install is converted by
the pipeline, like DH2's Fallout 2 install. Ground truth for DH1 is
[fallout1-ce](https://github.com/alexbatalov/fallout1-ce), cited (file + function) the way DH2
cites fallout2-ce.

**Rule sets are switchable**, as DH2's `[dh2]` switches already are: DH1 plays by Fallout 1's
rules by default, and a `[dh1]` setting swaps them, as a whole or per system, for Fallout 2's
(or for other rule sets later). The content (maps, scripts, protos, art) always stays Fallout 1's.

Status: Phase 0 done (2026-12-14): fallout1-ce vendored as `raw/fallout1-ce`, the differences checked in
[fallout1.md](fallout1.md). Nothing else is implemented yet.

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
rules_perks=...
rules_party=...      ; F2: companions level up, armour, party size by CH
rules_worldmap=...   ; encounter / travel rules (the F1 map and towns stay)
```

The DH2 comfort switches (`autosave_minutes`, `inventory_drag_drop`, ...) apply to DH1 with the
same defaults, and `profile=ce` sets them to CE's as in DH2.

In code: a `GameRules` interface with one implementation per rule set
(`src/rules/fo1/`, `src/rules/fo2/`); the current F2 code moves behind `fo2` unchanged. Systems
read the rule set through the interface, never `if (game === 'dh1')`.

## Phases

**0 — Reference and diff doc**
- Vendor fallout1-ce `src/` as `raw/fallout1-ce` (as `raw/fallout2-ce`, VENDORED.md).
- `wiki/fallout1.md`: per system, what F1 does differently, with fallout1-ce file + function
  (pattern of `CE_PARITY_AUDIT.md`). Every later phase works from it.

**1 — Pipeline** (Python changes: need the user's OK per file)
- `tools/dat1.py` (DAT1 + LZSS, fallout1.md "DAT1"); from `DATA/` only the music.
- Optional: convert only files that differ from DH2's already converted ones (56 % are identical).
- `setup.py --game dh1` writes to `games/dh1/` (same layout: `art/`, `maps/`, `proto/`, `lut/`,
  `data/`); `proto.py` FO1 flag (reads all 4306 F1 protos), `fomap.py` ladder / stairs fields (all 72
  maps parse), world map as one FRM, `decompile_scripts` with F1 meanings for 0x80E5 / 0x80E6 / 0x8109
  (937 / 952 scripts decompile today), `fallout.cfg`. Fonts, audio, movies, `.gam`: unchanged.
- Condition: DH2's output stays byte-identical (run before / after).

**2 — Engine boot with profile**
- `play.html?game=dh1` (later: a choice in the launcher). Game id in `globalState`; `assetUrl()`
  prefixes `games/dh1/`.
- Saves, IndexedDB, localStorage namespaced per game; `fallout.cfg` + `[dh1]`; F1 main menu (no
  Options button), premade characters (`src/premade.ts`: F1 `.gcd` has no `damageType`), start map
  V13ENT, start date 5 Dec 2161.
- Scripting per profile: the bridge maps 0x80E5 / 0x80E6 (barter no-ops) and 0x8109 (`town_map`) to F1's
  handlers; F1 `metarule` cases; the old intlib `say*` dialogue; F1 elevator table.
- Milestone: walk Vault 13 and Shady Sands, talk, fight — still with F2 rules (`rules=fo2`).

**3 — `GameRules` layer, F1 rules** (fallout1.md "Character rules", "Combat", "Items")
- Skills (table, formula, cap 200, 1 SP), level cap 21, perks (64, cap 7) and traits (Night Person,
  Skilled), karma panel, party (no level-ups, no `party.txt`), hit chance, damage (ammo: open conflict),
  criticals without the sfall patches, AI packets, barter, drugs; Pip-Boy quests / holodisks / water
  days compiled in; no car.
- "Tell me about" in dialogue (F1 only).
- One unit test per difference, expected values from fallout1-ce (cited).

**4 — F1 world map** (the largest piece)
- `src/worldmap/fo1/`, a port of fallout1-ce's world map (towns and encounter tables are, as far
  as known, compiled into the exe rather than read from text files — Phase 0 confirms).

**5 — Story and endings**
- Water-chip time limit and invasion timers where the engine takes part (mostly scripts), F1
  endgame and movies; an opcode scan over all F1 scripts (as the 1288-script scan for F2).

**6 — Checks**
- `smoke`, `storycrawl`, `luadiff` take `--game dh1`; DH1 checks join `npm run checks`.
- CI runs the unit tests only (no game data there), as today.

## Open questions
- Launcher: URL parameter first; a game choice screen later?
- Which further rule sets beyond `fo1` / `fo2` (e.g. a mix as Fallout Fixt or a mod defines it)?
- F1 damage ignores the ammo modifiers in fallout1-ce: check against the F1 1.2 exe (fallout1.md "Damage").
- Fallout Et Tu (no licence) as a cross-check only: its F2-format tables of F1's world map, quests and
  endings (fallout1.md "Fallout Et Tu").
