# Lighting System

> Console commands named here (`setXyz()`, `...Debug()`) are registered only for `play.html#dev` (`src/devConsole/`).

Documents the Fallout 2 lighting system — intensity scale, ambient light,
per-object light sources, propagation/blockers, night penalty, time-of-day
transitions, scripting opcodes, visibility interactions, and render integration.
Cross-reference with [wiki/rendering.md §3 (Tile Drawing & Object Order)](rendering.md)
for how tile intensity feeds into the WebGL render pipeline.
See also [wiki/known_bugs.md §LD](known_bugs.md) for open lighting bugs.

Ground-truth references: `raw/fallout2-ce/src/light.cc`, `light.h`,
`object.cc` (`objectSetLight`, `_obj_adjust_light`, `objectGetLightIntensity`,
`_obj_turn_off_light`, `_obj_turn_on_light`, `_obj_light_table_init`),
`obj_types.h` (`OBJECT_HIDDEN`, `OBJECT_LIGHTING`, `OBJECT_LIGHT_THRU`),
`map.cc` (map-load ambient reset), `combat.cc` (night penalty),
`interpreter_extra.cc` (`set_light_level`, `obj_set_light_level`,
`opSetObjectVisibility` opcodes), `combat_ai.cc` (Solar Scorcher / flare AI).

Last audited: 2026-07-02

---

## 1. Light Intensity Scale

Both CE and DH2 express all light values as integers in the range **0 –
65 536** (unsigned 16-bit ceiling). The scale is linear: 65536 = fully
lit, 0 = absolute black. A tile at ambient darkness still has a small
residual value (655, ≈ 1 % of max) rather than zero.

### CE constants (`raw/fallout2-ce/src/light.h`)

| Constant | Value | Notes |
|---|---|---|
| `LIGHT_INTENSITY_MIN` | 16384 (= 65536 / 4) | Lowest ambient `set_light_level` can produce (25 % of max) |
| `LIGHT_INTENSITY_MAX` | 65536 | Full brightness |
| `LIGHT_LEVEL_NIGHT_VISION_BONUS` | 13107 (= 65536 / 5) | Added to ambient per Night Vision perk rank |
| tile floor (unlit default) | 655 | Set by `lightResetTileIntensity()` in `light.cc:134` |

`LIGHT_INTENSITY_MIN` is the floor for the `set_light_level` opcode mapping
(0-100 → `MIN..MAX`), not the floor for tile intensity or the ambient curve.

### DH2 equivalents (`src/gametime.ts`)

| Constant | Value | Notes |
|---|---|---|
| `LIGHT_INTENSITY_MIN` | 16384 | Exact match with CE |
| `LIGHT_INTENSITY_MAX` | 65536 | Exact match |
| `LIGHT_CURVE_NIGHT_FLOOR` | 26214 (= CE `set_light_level(40)`) | the DH2 curve's night floor: CE's outdoor night (known_bugs AG73; was 0.35 × 65536, darker) |
| tile floor | 655 | Set by `Lightmap.light_reset()` (`lightmap.ts:33`) |

The fragment shader uses the **normalized** form (`0.0 – 1.0`) via
`GameTime.getAmbientLightNormalized()` (`gametime.ts:222`).

---

## 2. `light.cc` Tile Intensity API

CE exposes the per-tile intensity array through `light.cc`. The backing store is
`gTileIntensity[ELEVATION_COUNT][HEX_GRID_SIZE]` (`light.cc:20`) — a 3 × 40,000
integer array. All values start at the floor **655** (`lightResetTileIntensity`,
`light.cc:134`).

| Function | Address | Behaviour |
|----------|---------|-----------|
| `lightGetAmbientIntensity()` | 0x47A8F8 | Returns `gAmbientIntensity` (global scalar, not per-tile) |
| `lightSetAmbientIntensity(i, refresh)` | 0x47A908 | Adds Night Vision bonus, clamps to `[MIN, MAX]`, triggers `tileWindowRefresh()` if changed and `refresh=true` |
| `lightGetTileIntensity(elev, tile)` | 0x47A980 | Returns `min(gTileIntensity[elev][tile], 65536)` — **clamped** |
| `lightGetTrueTileIntensity(elev, tile)` | 0x47A9C4 | Returns raw `gTileIntensity[elev][tile]` — **may exceed 65536** when multiple light sources overlap |
| `lightSetTileIntensity(elev, tile, i)` | 0x47A9EC | Direct write — used during map load to inject baked tile data |
| `lightIncreaseTileIntensity(elev, tile, i)` | 0x47AA10 | `gTileIntensity[elev][tile] += i` — called by `_obj_adjust_light` when adding a source |
| `lightDecreaseTileIntensity(elev, tile, i)` | 0x47AA48 | `gTileIntensity[elev][tile] -= i` — called by `_obj_adjust_light` when removing a source |

**"True" vs clamped distinction.** `objectGetLightIntensity()` (`object.cc:1748`)
uses `lightGetTrueTileIntensity` (not the clamped version) to retrieve the tile's
raw accumulated value. This matters when two strong light sources overlap — the raw
sum can exceed 65536, and CE uses the full accumulated value for the self-subtraction
step (§5) before clamping the final result.

DH2 `tile_intensity` (`lightmap.ts:37`) stores raw accumulated values;
`light_add_to_tile` and `light_subtract_from_tile` perform unchecked
addition/subtraction. The normalized upload to GPU (`tile_intensity[i] / 65536`)
will silently clamp values above 1.0 in the shader's `max(tileLight, u_ambient)`.
This matches CE's clamped read path.

---

## 3. Ambient Light

Ambient is the global floor: any tile darker than ambient is rendered at
ambient brightness instead (both CE and DH2: `max(ambient, tileIntensity)`).

### CE — map load and script control

- **Map load** (`raw/fallout2-ce/src/map.cc:927`): every map load calls
  `lightSetAmbientIntensity(LIGHT_INTENSITY_MAX, false)` — ambient is
  always restored to max (fully lit) on every map change. Script
  darkness is re-applied by the new map's `map_enter_p_proc`.
- **`lightSetAmbientIntensity(intensity, shouldUpdateScreen)`**
  (`light.cc:48`):
  1. Adds `perkGetRank(gDude, PERK_NIGHT_VISION) × LIGHT_LEVEL_NIGHT_VISION_BONUS`.
  2. Clamps to `[LIGHT_INTENSITY_MIN, LIGHT_INTENSITY_MAX]`.
  3. If `shouldUpdateScreen` and value changed, calls `tileWindowRefresh()`.
- **No automatic day/night curve.** CE only changes ambient when a script
  calls `set_light_level`. The original game relies on outdoor encounter maps
  and cave maps scripting their own darkness.

### DH2 — map load and day/night curve

- **Map enter** (`src/scripting.ts:2161`): `GameTime.clearLightLevelOverride()`
  clears any script-set override, mirroring CE's reset on map load.
- **Day/night curve** (`src/gametime.ts:181-188`, DH2-only; only on maps whose map script
  sets the light from `game_time_hour` — underground and interior maps keep their fixed level,
  known_bugs CA93):

  ```
  LIGHT_CURVE_NIGHT_FLOOR = 26214 (40 %, CE set_light_level(40))
  
  00:00 ─┐
         │  night (40 %)
  04:00 ─┤
           \_ dawn ramp (4 h)
  08:00 ─┐
         │  day (100 %)
  18:00 ─┤
           \_ dusk ramp (4 h)
  22:00 ─┐
         │  night (40 %)
  24:00 ─┘
  ```

  Implemented as piecewise-linear interpolation in `curveAt()` (`gametime.ts:190`).

- **`getAmbientLight()` semantics** (`gametime.ts:210`): returns
  `min(curveValue, scriptOverride)`. The script override acts as a brightness
  *ceiling* — scripts can only darken the area further; the time-of-day curve
  still provides night-time darkness regardless. `set_light_level(100)` = no
  ceiling = curve governs as normal (CE's "reset to default" pattern). Cave /
  vault scripts (`set_light_level(20)`) cap the ambient at their level at all
  times of day.


- **Night Vision perk**: not applied to ambient in DH2 (CE gap — see §10 #3).

> 2026-12-08 (known_bugs AG73): the curve's night floor is CE's outdoor night, `set_light_level(40)` = 26214; the top is
> 65536 (`set_light_level(100)`). Interiors were checked in game: the ambient is CE's `opSetLightLevel` value — the
> tanker (sftanker, `set_light_level(60)`) is 55705 = 85 %, because CE maps 51–100 onto the upper half (40960 + level ×
> 24576 / 100), so its 60 is brighter than the caves' 50 (40960, 62.5 %) — and the drawn pixels follow CE
> `_setIntensityTableColor`. A bright tanker is CE's.
>
> `[dh2] light_dim` (default 5, 0 = CE): the shaders get the ambient light darkened on a straight line
> (`getAmbientLightNormalized`): full light stays full, the outdoor night drops by that many percent of full light
> (40 % → 35 %), so caves (62.5 % → 59.4 %) and the tanker (85 % → 83.75 %) are drawn a little darker. Only the picture: `getAmbientLight` — the darkness to-hit penalty, flares, the Solar Scorcher —
> stays CE's.

---

## 4. Per-Object Light Sources

Objects act as point lights: they illuminate the tiles around them in a
radius of up to 8 hexes with linearly decreasing intensity.

### CE — object light fields and setup

- Every `Object` has `lightDistance` (int, max 8) and `lightIntensity`
  (int, 0–65536), read from the PRO at load time (`object.cc:929`):
  `objectSetLight(obj, proto->lightDistance, proto->lightIntensity, nullptr)`.
- The player is initialized with `lightDistance=4, lightIntensity=65536`
  (`object.cc:345`).
- **`objectSetLight(obj, lightDistance, lightIntensity, rect)`**
  (`object.cc:1721`):
  1. Calls `_obj_turn_off_light` to subtract current contribution.
  2. Stores clamped distance (max 8) and new intensity.
  3. Calls `_obj_turn_on_light` → `_obj_adjust_light` to add new contribution.

Full call chain when a light source changes:

```
objectSetLight(obj, distance, intensity, rect)
  → _obj_turn_off_light(obj, rect)         // subtract current contribution
      → _obj_adjust_light(obj, isSub=1)    // lightDecreaseTileIntensity for each affected tile
  → obj->lightDistance = min(distance, 8)
  → obj->lightIntensity = intensity
  → _obj_turn_on_light(obj, rect)          // add new contribution
      → _obj_adjust_light(obj, isSub=0)    // lightIncreaseTileIntensity for each affected tile
```

- **`objectGetLightIntensity(obj)`** (`object.cc:1748`): returns
  `max(ambient, tileIntensity)`, subtracting the object's own contribution
  from the tile if the object is the player. See §5 for full formula.

### DH2 — object light fields

| Field | Default | Source |
|---|---|---|
| `Obj.lightRadius` | 0 | `object.ts`; player=4 (`player.ts:76`) |
| `Obj.lightIntensity` | 655 | `object.ts`; player=65536 (`player.ts:77`) |

Values are read from map JSON at load time (`object.ts`) via
`mobj.lightRadius` / `mobj.lightIntensity`.

### Propagation algorithm

Both CE and DH2 implement the same algorithm (DH2 port in `lightmap.ts:68`):

```
light_per_dist = (lightIntensity − 655) / (lightRadius + 1)

Ring 0 (origin tile):   lightIntensity           (full)
Ring 1 (adjacent):      lightIntensity − 1×step
Ring 2:                 lightIntensity − 2×step
…
Ring N (N ≤ lightRadius): lightIntensity − N×step
```

A 36-entry lookup table pre-computes the intensity for each of 36 positions
in the diamond-shaped light cone, expanded 6 times (one per hex direction).
The index array `_light_distance[36]` (both: `[1,2,3,4,5,6,7,8,2,3,…]`)
controls which ring each of the 36 cells belongs to.

CE source: `_obj_adjust_light` (`object.cc:3963`), `_obj_light_table_init`
(`object.cc:3433`).
DH2: `obj_adjust_light` (`lightmap.ts:68`), `obj_light_table_init`
(`lightmap.ts:365`).

### DH2 light rebuild strategy

DH2 separates static from dynamic lights to avoid rebuilding the full map
every frame:

| Function | When called | What it does |
|---|---|---|
| `bakeStaticLight()` | map load, elevation change | Resets `tile_intensity`, applies all non-critter objects, copies result to `staticTileIntensity` |
| `rebuildDynamicLight()` | once per render frame | Copies `staticTileIntensity` → `tile_intensity`, then adds critter lights |
| `resetLight()` | map load | Calls `light_reset()` + `obj_light_table_init()` |

Source: `lightmap.ts:553-583`.

### Moving-light smoothing (`Config.engine.playerLightSmooth`, DH2 extension)

`obj_adjust_light` stamps a critter's cone at its **integer** hex (`obj.position`),
which only updates on tile arrival — so a walking critter's own light (mainly the
player's default radius-4 torch, `player.ts:76`) snaps tile-to-tile while the
sprite glides smoothly via `obj.shift`. This is **CE-faithful** (CE also stamps
per-tile on arrival). The egg mask, by contrast, tracks the animated foot, so the
light can visibly lag the character on dark maps.

`playerLightSmooth` (`setPlayerLightSmooth()`, default `'egg-split'`; **`'dh2'`
propagation only**) optionally splits the moving critter's cone across the tiles
under its animated position so the lightmap centre tracks the sprite. Occlusion is
preserved (each partial stamp runs the real propagation); the split is cheap (a
radius-4 cone, 2–3 tiny stamps/frame while walking). `obj_adjust_light` gained
`(posOverride, scale)` params — `scale` multiplies the *applied* amount (not
`lightIntensity`, which would distort the `−655` falloff), so weighted stamps sum
to the full cone.

| Mode | How the cone is placed | Notes |
|------|------------------------|-------|
| **`ce`** | one stamp at `obj.position` | CE-faithful tile-snap. |
| **`blend`** | 2 stamps: current path hex `(1−t)` + next path hex `t`, `t` = frame progress within the walk step (`Critter.getWalkLerp`) | Linear along the logical path. |
| **`egg-split`** (default) | barycentric split (`worldToHexBarycentric`) across the tiles under the animated foot `hexToScreen(position) + shift` | Tracks the sprite exactly (same position basis as the egg); reuses the hex-lerp axial triangle. Default: single render-position source of truth, no path/frame dependency (also smooths non-path movement). |

Both smooth modes reduce to `ce` when idle (foot = tile centre → single stamp) and
crossfade with a tiny mid-step brightness dip (~10 % for a radius-4 torch), reading
as smooth translation. The `hex-lerp` floor interpolation (`alignment.md §7`) then
finishes the visual blend — but note it only smooths the grid *spatially*; the
*motion* smoothness comes from the fractional stamp here, not the interpolation.

---

## 4a. `_obj_adjust_light` Entry Guards

CE's `_obj_adjust_light` (`object.cc:3963`) is the single function that applies
or removes a light source from the tile intensity array. It has four early-exit
conditions that DH2 does not fully replicate:

```c
// object.cc:3963-3983
if (obj == nullptr)                          return -1;
if (obj->lightIntensity <= 0)                return -1;
if ((obj->flags & OBJECT_HIDDEN) != 0)       return -1;   // (A)
if ((obj->flags & OBJECT_LIGHTING) == 0)     return -1;   // (B)
if (!hexGridTileIsValid(obj->tile))          return -1;
```

### (A) `OBJECT_HIDDEN` guard

When an object is hidden via `set_obj_visibility`, CE sets `OBJECT_HIDDEN`
(`obj_types.h:46 = 0x01`) on the object. `_obj_adjust_light` bails immediately,
so **hidden objects contribute no light**. DH2's `obj_adjust_light` has no
`visible` check:

```typescript
// lightmap.ts:68 — DH2 obj_adjust_light
function obj_adjust_light(obj: Obj, isSub: boolean = false) {
    var pos = obj.position
    var lightModifier = isSub ? light_subtract_from_tile : light_add_to_tile
    lightModifier(toTileNum(obj.position), obj.lightIntensity)
    // … no check for obj.visible
```

`bakeStaticLight()` (`lightmap.ts:564`) iterates all non-critter objects
unconditionally and calls `obj_adjust_light` on each. An object with
`obj.visible = false` (set by `set_obj_visibility`) still radiates light in DH2.

### (B) `OBJECT_LIGHTING` guard

`OBJECT_LIGHTING = 0x20` (`obj_types.h:61`) is a flag set on objects that are
meant to emit light. CE bails if this flag is absent — objects without it never
contribute to the lightmap even if their `lightIntensity > 0`.

DH2 does not check this flag anywhere. Any object with `lightRadius > 0`
contributes light regardless of whether the PRO data had the LIGHTING flag set.

---

## 4b. `_obj_light_table_init` — Parity-Dependent Offset Table

`_obj_light_table_init()` (`object.cc:3433`) precomputes `_light_offsets[2][6][36]`
— a table of tile-number deltas from an origin tile to each of the 36 cells in the
light diamond, for two parity values (even-x and odd-x origin tiles).

```c
for (int s = 0; s < 2; s++) {           // s = origin parity (0 = even, 1 = odd)
    int v4 = gCenterTile + s;
    for (int i = 0; i < 6; i++) {       // i = rotation / hex direction
        int v15 = 8;                     // cells along this arm
        int* p = _light_offsets[v4 & 1][i];
        for (int j = 0; j < 8; j++) {   // j = arm step (lateral offset)
            int tile = tileGetTileInDirection(v4, (i+1) % 6, j);
            for (int m = 0; m < v15; m++) {
                *p++ = tileGetTileInDirection(tile, i, m+1) - v4;
            }
            v15--;
        }
    }
}
```

This is called once during `objectInit()` with `gCenterTile` as the seed. The
resulting table contains signed tile-number offsets valid for the current map's
200-wide grid. Offsets are parity-dependent because the hex grid's neighbor-offset
table differs for even-x and odd-x tiles (see [wiki/tile_system.md §5](tile_system.md)).

DH2's `obj_light_table_init()` (`lightmap.ts:365`) mirrors this logic. It is called
lazily on the first `obj_adjust_light()` invocation (init guard at `lightmap.ts:76`).

**CE caveat**: `gCenterTile` is the viewport center tile, not the object's tile. The
offsets are relative to `gCenterTile`, not to the object. When the table is used, each
offset is added to the object's tile number to get the destination tile. This means the
table must be regenerated whenever `gCenterTile` changes significantly — CE does this in
`tileSetCenter()`. DH2 initialises the table once and never regenerates it, which is
correct because the offsets are stable within a 200-wide grid regardless of `gCenterTile`.

---

## 5. `objectGetLightIntensity` — Self-Subtraction Formula

`objectGetLightIntensity(obj)` (`object.cc:1748`) computes the effective light level
at an object's location — used for the night to-hit penalty and the `obj_is_visible`
opcode:

```c
int ambientIntensity   = lightGetAmbientIntensity();
int tileIntensity      = lightGetTrueTileIntensity(obj->elevation, obj->tile);

if (obj == gDude) {
    tileIntensity -= gDude->lightIntensity;   // subtract player's own contribution
}

if (tileIntensity >= ambientIntensity)
    return min(tileIntensity, LIGHT_INTENSITY_MAX);   // tile is brighter than ambient
else
    return ambientIntensity;                           // ambient floor
```

The **self-subtraction** prevents the player from always appearing "well-lit" due to
their own torch. Without it, `objectGetLightIntensity(gDude)` would always return
near-max regardless of ambient.

DH2: `getObjectLightIntensity` (`src/combat/hitChance.ts`) is the port — the tile intensity minus the dude's own light (for the dude), clamped to ambient … 65536. It feeds the darkness penalty and the Ghost perk (`skills.ts`, CE `perk.cc perkGetSkillModifier`: +20 Sneak when the value is above 45875, CE's own comparison).

---

## 6. Light Blockers

> 2026-12-06: `npm run lightcheck` (wiki/autocrawler.md §30) compares the whole floor light with CE on random maps (2.4 million tiles, the same). The light-source test is now CE's — intensity above 0, `OBJECT_LIGHTING` as the map or objectSetLight gives it, distance 0 lighting the tile alone (known_bugs AG35); the "lightRadius > 0 && lightIntensity > 655" model below is gone. The opaque non-wall `edi` path is live (E, SE, SW arms).

During propagation, each cell in the 36-cell cone is tested against objects
on that tile. Walls and opaque objects stop light from reaching tiles behind
them.

### CE — blocking logic (`object.cc:4532-4603`)

For each destination tile:

1. If `v14 != 0` (blocked by shadow accumulation), skip the tile entirely.
2. Otherwise iterate objects on the tile. For each non-hidden object:
   - **`OBJECT_LIGHT_THRU` flag** (`0x20000000` in `flags`): if set, object
     does not block light (`isLightBlocked = 0`); otherwise `isLightBlocked = 1`.
   - **Wall objects** with `OBJECT_FLAT` unset: apply direction-dependent blocking
     based on PRO `extendedFlags`:
     - Bit 27 (`0x8000000`) or Bit 30 (`0x40000000`): N/S wall — blocks all
       directions except W, NW, and conditional NE (index < 8) / SW (index > 15).
     - Bit 28 (`0x10000000`): pass-through N/S — blocks all except NE and NW.
     - Bit 29 (`0x20000000`): E/W wall — blocks all except NE, E, W, NW, and
       conditional SW.
     - Default (no flags): blocks all except NE, E, and conditional NW (index ≤ 7).
   - **Non-wall opaque objects** (`isLightBlocked=1`) in rotation range E–SW
     (`rotation >= 2 && rotation <= 4`): set `edi = 0` (additional blocker).
3. If `edi != 0` (not additionally blocked), `adjustLightIntensity(tile, v28[index])`.
4. Regardless, `_light_blocked[rotation][index] = v14` is recorded for the
   shadow-accumulation pass used by farther cells.

Closed doors block light because they lack the `OBJECT_LIGHT_THRU` flag.

### DH2 — blocking logic (`lightmap.ts`)

DH2 mirrors CE's wall direction logic (all four `dir`/`i` branches match CE's
`rotation`/`index` conditions):

```typescript
// LightThru — read from the object instance flags (correct)
isLightBlocked = (curObj.flags & 0x20000000 /* LightThru */) ? 0 : 1

// Wall orientation — read from the wall proto's extendedFlags (same bit
// constants as CE, same field CE uses: proto->wall.extendedFlags):
const flags = curObj.pro.extra?.extendedFlags ?? 0
// flags & 0x8000000 || flags & 0x40000000  → N/S wall
// flags & 0x10000000                        → pass-through N/S
// flags & 0x20000000                        → E/W wall
// else                                      → default wall
```

> **Fixed 2026-07-02 (LD11):** DH2 previously read the orientation from
> `curObj.pro.flags` (the common PRO *header* flags), where these bits are
> absent — so every wall used the `else` (default) branch. Correct for the
> default/NE-SW family (NW-SE walls looked clean) but wrong for W-E walls, which
> bled light in alternating stripes along the face. Now reads
> `pro.extra.extendedFlags` (the field CE uses and the egg occlusion already
> read). Default-class walls are unchanged; W-E walls now block correctly.

**Gap**: the non-wall opaque-object `edi=0` path is commented out in DH2
(`lightmap.ts`), meaning opaque scenery (non-wall, non-flat) does not
cast shadows in DH2 while it does in CE.

### Roofs do not block or interact with light, in either engine

Roof tiles are a separate static rendering layer (`TileMap`'s roof grid,
toggled by `Config.ui.showRoof`/`hideRoofWhenUnder`), not entries in
`globalState.gMap.getObjects()`. The light-blocking pass above only ever
iterates real game objects at a tile (walls, scenery, critters, items) — it
has no concept of "is this tile covered by a roof" at all, and neither does
CE (`object.cc:4532-4603` walks the same per-tile object list, never the
roof layer). This is not a gap: CE never modeled sunbeams-through-broken-
roofs or indoor/outdoor light falloff based on roof coverage — a building's
interior is dim only because indoor maps script `set_light_level` low in
`map_enter_p_proc` (§8), not because the engine detected a roof overhead.
DH2 should not add roof-aware light blocking unless explicitly asked —
doing so would be inventing a feature beyond CE, per `CLAUDE.md`'s
"follow the originals" rule.

---

## 7. Night Penalty (Combat To-Hit)

CE applies a to-hit penalty when the **player** attacks a target in low light.

### CE formula (`raw/fallout2-ce/src/combat.cc:4447-4463`)

```
lightIntensity = objectGetLightIntensity(defender)
               = max(ambientIntensity, tileIntensity at defender's tile)

if weapon has PERK_WEAPON_NIGHT_SIGHT:
    lightIntensity = 65536  // bypass penalty

if lightIntensity ≤ 26214  (40 % of MAX)  →  toHit −= 40
if lightIntensity ≤ 39321  (60 % of MAX)  →  toHit −= 25
if lightIntensity ≤ 52428  (80 % of MAX)  →  toHit −= 10
```

Only applies when `attacker == gDude` (player-controlled).
AI-controlled attackers are not penalized.

### DH2 status

Implemented: `darknessPenalty` in `src/combat/hitChance.ts` (−40 / −25 / −10 at ≤ 40 / 60 / 80 % light) for the dude's attacks; Night Sight weapons skip it.

---

## 8. Time-of-Day Lighting

### CE

No automatic curve. CE sets ambient to max on every map load
(`map.cc:927`) and relies on individual map scripts calling `set_light_level`
in `map_enter_p_proc` to darken the area. There is no tick-by-tick ambient
transition in CE.

The only time-related check is in AI logic:
- Solar Scorcher: only "has ammo" if ambient > 95 % of max
  (`combat_ai.cc:1772`).
- AI flare use: triggered if ambient < 85 % of max (`combat_ai.cc:2907`).

### DH2

DH2 adds a custom piecewise-linear day/night curve (documented in §3).
The curve runs continuously — ambient changes each frame as `getHour()` ticks
forward. This is a DH2 extension; CE has no equivalent.

Script `set_light_level` calls are blended with the curve via
`max(curveValue, scriptOverride)` rather than replacing it outright
(`gametime.ts:212`).

---

## 9. `set_obj_visibility` Opcode and Lighting Interaction

| Item | CE | DH2 |
|------|----|----|
| Opcode | `0x80E3` | `0x80E3` |
| Args | `obj, invisible_flag (0/1)` | same |
| CE handler | `opSetObjectVisibility` (`interpreter_extra.cc:2080`) | — |
| DH2 handler | — | `Script.set_obj_visibility` (`scripting.ts:1213`) |
| Wired | Yes — `vmBridge.ts:133` | Yes (same line) |

### CE behaviour (`interpreter_extra.cc:2080`)

When `invisible != 0` (hide):
1. If object is not already hidden and game is not loading:
2. `objectDisableOutline` + `objectClearOutline` (combat only)
3. `objectHide(obj, &rect)` → sets `OBJECT_HIDDEN | OBJECT_NO_SAVE`, subtracts from lightmap via `_obj_turn_off_light`
4. If critter: also sets `OBJECT_NO_BLOCK`
5. `tileWindowRefreshRect` to redraw

When `invisible == 0` (show):
1. `objectShow(obj, &rect)` → clears `OBJECT_HIDDEN | OBJECT_NO_SAVE`, adds back to lightmap via `_obj_turn_on_light`
2. If critter: clears `OBJECT_NO_BLOCK`
3. `tileWindowRefreshRect`

### DH2 behaviour (`scripting.ts:1504`)

```typescript
set_obj_visibility(obj: Obj, visibility: number) {
    obj.visible = !visibility
    if (Config.engine.doFloorLighting) Lightmap.rebuildLight()
}
```

**FIXED** (`wiki/known_bugs.md` LD4): toggling `obj.visible` now triggers
`Lightmap.rebuildLight()` → `bakeStaticLight()`, a full re-bake of
`tile_intensity` from `staticTileIntensity`'s baseline. `obj_adjust_light`
(§4a) already bails when `obj.visible === false`, so a hidden object is
excluded from the rebake — its light contribution is correctly removed.
Hidden critters need no explicit rebake call: `rebuildDynamicLight()` runs
every frame and re-evaluates `obj.visible` for every critter via the same
guard. Residual difference from CE: DH2's rebuild re-bakes **every**
static object's contribution from scratch rather than CE's targeted
`_obj_turn_off_light`/`_obj_turn_on_light` (subtract/add just the one
object) — functionally equivalent end state, just more CPU work per call.

Differences vs CE that remain:
- **No `OBJECT_NO_BLOCK`** — CE removes critters from pathfinding when hidden.
  DH2 leaves the collision flag unchanged.
- **No `OBJECT_NO_SAVE`** — CE tags hidden objects to skip save serialisation.
  DH2 serialises `obj.visible` in the save JSON.

---

## 10. Scripting Opcodes

### Full table

| Opcode | Name | Args | CE handler | DH2 method | DH2 wired |
|--------|------|------|-----------|-----------|-----------|
| `0x80E9` | `set_light_level` | `level` (0–100) | `opSetLightLevel` `interpreter_extra.cc:2233` | `Script.set_light_level` `scripting.ts:1570` | Yes — `vmBridge.ts:111` |
| `0x8107` | `obj_set_light_level` | `obj, intensity, distance` | `opSetObjectLightLevel` `interpreter_extra.cc:3058` | `Script.obj_set_light_level` `scripting.ts:1577` | **FIXED** — `vmBridge.ts:115` |

There is no `get_light_level`, `ambient_light`, or `get_obj_light_level`
opcode in CE or DH2.

### `set_light_level` — 0–100 mapping

CE `interpreter_extra.cc:2241-2264`:
```
intensities[0] = LIGHT_INTENSITY_MIN   (16384)
intensities[1] = (MIN + MAX) / 2       (40960)
intensities[2] = LIGHT_INTENSITY_MAX   (65536)

level == 50  →  intensities[1]
level  > 50  →  intensities[1] + level × (MAX − MID) / 100
level  < 50  →  intensities[0] + level × (MID − MIN) / 100
```

DH2 `gametime.ts:244-253`:
```typescript
const mid = (LIGHT_INTENSITY_MIN + LIGHT_INTENSITY_MAX) / 2 // 40960
if (data === 50) intensity = mid
else if (data > 50) intensity = Math.trunc(mid + data * (LIGHT_INTENSITY_MAX - mid) / 100)
else intensity = Math.trunc(LIGHT_INTENSITY_MIN + data * (mid - LIGHT_INTENSITY_MIN) / 100)
```

**FIXED**: DH2 now reproduces CE's exact piecewise two-segment ramp
(`intensities[0..2]` = MIN/MID/MAX, `Math.trunc` matching C++'s integer
truncation). The "simpler linear remap" this section previously described
no longer exists in the code — not separately tracked in
`wiki/known_bugs.md`'s LD table; recorded here only.

### `obj_set_light_level` — per-object light

CE `interpreter_extra.cc:3071`: converts `intensity` from 0–100 percentage
to the raw scale via `(lightIntensity * 65636) / 100` (note: typo `65636`
rather than `65536` in the original — a known bug, ≈ 0.15 % brightness
error at max).

DH2 `scripting.ts:1577-1588` (**FIXED**, `wiki/known_bugs.md` LD3/LD6):

```typescript
obj.lightRadius = distance
obj.lightIntensity = Math.round(intensity * 65536 / 100)
if (Config.engine.doFloorLighting) Lightmap.rebuildLight()
```

Stores `lightRadius`/`lightIntensity` and now calls `Lightmap.rebuildLight()`
(→ `bakeStaticLight()`) immediately, so the change is visible the same frame
rather than waiting for the next map load. DH2 deliberately uses `65536`
(not CE's `65636` typo) — a knowing departure from byte-for-byte CE
fidelity that fixes CE's own bug rather than reproducing it. If a critter
is the target, the explicit rebake is redundant but harmless:
`bakeStaticLight()` skips critters by design, and `rebuildDynamicLight()`
re-reads the critter's (now-updated) `lightRadius`/`lightIntensity` from
the object itself on the very next frame regardless.

The opcode is now wired in `vmBridge.ts:115`
(`0x8107: bridged("obj_set_light_level", 3, false)`), so the bytecode
reaches the handler.

---

## 11. Torch Flicker — Not Present

Fallout 2 CE has no torch-flicker effect. There is no time-based variation of
`lightIntensity` or `lightDistance` for any object type in the CE codebase. All
light is static between script calls. Objects with animated fire FRMs (candles,
campfires) appear to flicker because the sprite animates — the light radius does
not change.

DH2 likewise has no flicker. The `rebuildDynamicLight()` function
(`lightmap.ts:576`) is called every render frame but only reapplies static
critter-light values — it does not animate them.

---

## 12. Render Integration

### CE — palette darkening

CE is a software-rendered game. Each object's draw call receives a
`lightIntensity` integer (`object.cc:796,835`):

```cpp
lightIntensity = std::max(ambientIntensity,
    lightGetTileIntensity(elevation, obj->tile));
_obj_render_object(obj, &rect, lightIntensity);
```

Inside `_obj_render_object`, the lightIntensity selects entries from a
pre-baked colour-shift table (`intensityColorTable`) that remaps each
256-colour palette entry to a darker shade. There is no per-pixel
calculation; darkness is baked into palette lookup.

### DH2 — WebGL shader

DH2 uses a real-time fragment shader for all lighting (`shaders/fragment.glsl`):

```glsl
float tileLight = texture2D(u_tileIntensity, uv).r;  // 0..1 from R8 texture
float light     = max(tileLight, u_ambient);           // enforce ambient floor
gl_FragColor    = vec4(texel.rgb * light, texel.a);   // multiply into RGB
```

Key uniforms:

| Uniform | Unit | Value | Set by |
|---------|------|-------|--------|
| `u_ambient` | — | `GameTime.getAmbientLightNormalized()` (0–1) | `setTileLighting(true)` (`webglrenderer.ts`) |
| `u_tileIntensity` | 5 | 200×200 R8 texture — `Lightmap.tile_intensity` normalized to 0–255 | uploaded each frame (`webglrenderer.ts`) |
| `u_camera` | — | `globalState.cameraPosition.{x,y}` | `setTileLighting` |
| `u_zoom` | — | current zoom factor | `setTileLighting` |

For world draws (`lit=true`), the fragment shader recovers the hex-grid tile
for the current fragment from `gl_FragCoord` + `u_camera` + `u_zoom`, then
samples `u_tileIntensity` to get per-tile intensity, finally takes
`max(tileLight, u_ambient)`. UI draws (`lit=false`) receive `u_ambient=1.0`
which makes the max always 1.0 — no darkening.

The tile-intensity texture is uploaded once per frame in
`renderLitFloorCPU()` / `renderLitFloorGPU()` after
`Lightmap.rebuildDynamicLight()` has run (`webglrenderer.ts`).

Cross-reference: [wiki/rendering.md §3 (Tile Drawing & Object Order)](rendering.md)
documents the GPU floor-lighting FBO path and `floorLightingMode` flag.

### Surface shading model — uniform per-tile multiply, no per-pixel normals

Both engines light **whole sprites**, not surfaces. A wall, a floor tile, a
critter, and a piece of scenery are each a single flat pre-rendered sprite
with no normal/depth data — there is nothing for a "light hits this face at
this angle" calculation to operate on, in either CE or DH2. The only input
to lighting is which hex the sprite's object sits on; the whole sprite is
darkened by one scalar (CE: palette-table lookup; DH2: `texel.rgb * light`
in the fragment shader). A wall doesn't have a separately-lit "outward"
face — the entire wall sprite gets the intensity of its own tile, same as
the floor under it. This is a deliberate inheritance from Fallout's
isometric sprite pipeline, not a DH2 shortcut, and a "modern" lighting
proposal should not try to add per-pixel/normal-based surface shading
without explicit sign-off — it would be a stylistic divergence from "faithful
F2 gameplay" (`CLAUDE.md`), not a bug fix.

Tile-to-tile smoothing already exists at two different granularities
depending on backend:
- **CPU path** (`renderLitFloorCPU`): reproduces CE's actual per-vertex
  triangle interpolation (`Lighting.computeFrame()`) — light is a smooth
  gradient across each tile's diamond, exactly matching the original engine.
- **GPU path** (`renderLitFloorGPU`/`compositeFloorWithLighting`): samples
  `tileIntensityTexture` with `gl.LINEAR` filtering (`webglContext.ts:371`),
  bilinearly blending the 200×200 per-tile intensity grid — visually softer
  than CE's exact triangle gradient but cheaper (one texture sample vs. a
  per-vertex computation), and avoids CE's hard tile-edge seams.

Neither path applies any smoothing to *walls/objects/critters* — those
sample `u_tileIntensity` once for their own occupied tile (flat shading per
sprite), matching CE exactly; only the floor gets the smoothed/interpolated
treatment in both engines.

---

## 13. Known Gaps vs CE

| # | CE behaviour | DH2 status | Location |
|---|---|---|---|
| 1 | Night to-hit penalty (−10/−25/−40) when the dude attacks into darkness | **FIXED** — `hitChance.ts darknessPenalty` (Night Sight weapons exempt); `getObjectLightIntensity` now clamps after subtracting the dude's own light, as CE (C46) | `combat.cc attackDetermineToHit`, `object.cc objectGetLightIntensity` |
| 2 | `obj_set_light_level` (0x8107) changes tile intensity at runtime — CE calls `objectSetLight()` which triggers the full turn-off/turn-on cycle and refreshes the screen rect | **FIXED** — wired at `vmBridge.ts:115`; `scripting.ts:1577-1588` sets `obj.lightRadius`/`obj.lightIntensity` then calls `Lightmap.rebuildLight()`, a full re-bake (`bakeStaticLight()` + `rebuildDynamicLight()`) rather than CE's targeted turn-off/turn-on subtract-add — functionally equivalent for static objects, costs a full rebake instead of an O(36) delta | `scripting.ts:1577`, `vmBridge.ts:115` |
| 3 | Night Vision perk adds 20 %/rank to ambient | **FIXED** — `gametime.ts` (`LIGHT_LEVEL_NIGHT_VISION_BONUS`) | `light.cc lightSetAmbientIntensity` |
| 4 | No built-in day/night curve — only script-driven ambient | DH2 adds a custom curve (`gametime.ts:181`). This is a DH2 extension beyond CE. | `gametime.ts` |
| 5 | `set_light_level` always applied (indoor and outdoor) | **FIXED 2026-07-01** — outdoor-map guard removed; `setLightLevelOverride()` now honors the call on all map types, matching CE. Previously dropped on outdoor maps (e.g. SID 219 `Kladwtwn.int` — Klamath Downtown). | `gametime.ts:232` |
| 6 | CE `set_light_level` maps 0-100 through piecewise ramp (`intensities[3]`) | **FIXED** — DH2 now matches the piecewise ramp exactly (`gametime.ts:244-253`); see `known_bugs.md` LD7 | `gametime.ts:244` |
| 7 | Non-wall opaque objects aren't lit from E / SE / SW, and the first opaque object on a tile decides | **FIXED 2026-10-17** (C46) — ported in `lightmap.ts`; the dude now carries OBJECT_LIGHT_THRU (CE `objectsInit`) so he casts no shadow | `object.cc _obj_adjust_light`, `objectsInit` |
| 8 | Per-elevation tile intensity | Equivalent — DH2 rebakes the current elevation's lights on every elevation change; lights never cross elevations | `lightmap.ts` |
| 9 | Solar Scorcher / flare AI thresholds (0.95×MAX / 0.85×MAX) | **FIXED 2026-10-17** (C46) — `aiHaveAmmo` (scorcher needs ambient > 95 %), `takeThrownItem` lights a thrown flare when ambient < 85 % and INT ≥ 3 (`_cAIPrepWeaponItem`) | `combat_ai.cc aiHaveAmmo, _cAIPrepWeaponItem` |
| 10 | `obj_set_light_level` converts `(v * 65636) / 100` | **FIXED 2026-10-17** (C46) — CE's constant kept literally, distance capped at 8, intensity 0 clears the light (`objectSetLight`) | `interpreter_extra.cc opSetObjectLightLevel` |
| 11 | **Hidden objects do not emit light** — `_obj_adjust_light` bails when `OBJECT_HIDDEN` is set; CE `objectHide`/`objectShow` call `_obj_turn_off_light`/`_obj_turn_on_light` | **FIXED** — `obj_adjust_light` bails on `obj.visible === false` (`lightmap.ts:68-74`), and `set_obj_visibility` now calls `Lightmap.rebuildLight()` after flipping `obj.visible` (`scripting.ts:1504-1513`); see `known_bugs.md` LD1/LD4 | `lightmap.ts:68`; `scripting.ts:1504` / `object.cc:3973`; `interpreter_extra.cc:2096-2119` |
| 12 | `OBJECT_LIGHTING` (runtime flag: set when a light with intensity > 0 is turned on) | Equivalent in effect — DH2 objects default to intensity 655 (the baseline), so `lightRadius > 0 && lightIntensity > 655` selects the objects that actually add light | `object.cc _obj_turn_on_light` |
| 13 | `objectGetLightIntensity` subtracts the dude's own light | **FIXED** — `hitChance.ts getObjectLightIntensity` | `object.cc:1748` |
| 14 | Flares | **FIXED 2026-10-17** (C46) — using a flare lights it (`_obj_use_flare`: lit flare PID 205, 8 hexes at full intensity, burns out after 72000 ticks or on leaving the map); a lit flare in a hand lights its holder (`_invenWieldFunc`); thrown / dropped it lights the floor | `proto_instance.cc _obj_use_flare`; `queue.cc flareEventProcess`; `inventory.cc _invenWieldFunc` |

<!-- audited: 2026-10-17 -->

---

## 14. Derived Lighting Mode (DH2 Inference)

> **Disclosure: everything in this section is DH2's own inference, produced by
> reverse-engineering the literal 36-case switch in `lightmap.ts` (§4b, §6) during
> a chat-based audit session — it is not sourced from CE comments, debug symbols,
> decompiler metadata, or any other reference material.** Where this section says
> "verified," it means "hand-checked against the literal switch-case text quoted
> below," not "confirmed against CE's original source by an independent source."
> Treat every claim in §14.2-§14.4 as a working hypothesis, and use
> `lightingDebug()` (§14.6) to check it empirically against your own map data
> before trusting it for anything beyond visual comparison.

### 14.1 Why the literal switch resists a one-line description

`obj_adjust_light`'s 36-case `switch(i)` (`lightmap.ts:168-287`) is a hand-unrolled
decompiler dump — there are no case labels, comments, or named intermediate
variables (just `v26`..`v34`), and the boolean expressions mix `&`/`|` without any
indentation grouping that maps onto an obvious geometric meaning. Cases 0-7 are a
single term each; cases 8-14 are two-term `&` expressions; from case 15 onward, the
expressions grow into multi-term `|`-of-`&` chains (case 32, for example, is four
named intermediates feeding a five-term final OR). Reading the switch top-to-bottom
gives no hint that it's actually implementing one consistent algorithm — it reads
like 36 unrelated special cases, which is what prompted calling it "unreadable" in
the conversation that led to this write-up. §14.2-14.4 is the result of working out
that it *is* one consistent algorithm (a memoized shadowcast), just one whose
encoding stops being a simple pattern partway through.

### 14.2 The 36-entry table is a triangular wedge between two compass directions

`light_distance` (`lightmap/lightTable.ts:37-38`) is the key to the structure:

```
[1,2,3,4,5,6,7,8,  2,3,4,5,6,7,8,  3,4,5,6,7,8,  4,5,6,7,8,  5,6,7,8,  6,7,8,  7,8,  8]
 \_______row 0_____/\____row 1___/\___row 2___/\__row 3__/\_row 4__/\row5_/\row6/\row7
   (8 entries)        (7 entries)   (6 entries)  (5)        (4)      (3)    (2)   (1)
```

Eight rows of lengths 8,7,6,5,4,3,2,1 (= 36 total). This is exactly the shape of a
right triangle, and `obj_light_table_init()`'s nested loop (`lightTable.ts:81-144`)
confirms it geometrically: the outer loop walks `distance` steps in `dir`, the inner
loop walks `column` steps in `nextDir = (dir+1)%6` starting from that point — i.e.
each table index `i` addresses one cell in the **triangular wedge of hexes between
two adjacent compass directions**, the same wedge shape `case 8`'s formula
(`light_blocked(36*nextDir) & light_blocked(36*dir)`) telegraphs by being the first
case to reference `nextDir` at all (row 1, the first row whose cells aren't on the
`dir` axis itself).

Mapping index `i` (0-35) to `(row r, column c)`:

```
rowStart(r) = 8r − r(r−1)/2      // cumulative index where row r begins
row r has (8 − r) entries, columns c = 0 .. (7 − r)
i = rowStart(r) + c
true hex distance from the light source = r + 1 + c
```

This matches `light_distance` exactly — e.g. row 0 (`r=0`, indices 0-7) gives
distances `1..8` (`c+1`); row 1 (`r=1`, indices 8-14) gives distances `2..8`
(`c+2`); row 2 (`r=2`, indices 15-20) gives distances `3..8`. Column `c=0` is
always the cell lying on the `dir` axis itself; increasing `c` walks laterally
toward the `nextDir` axis.

### 14.3 Predecessor rule verified for rows 0-1 (cases 0-14)

Cases 0-7 (row 0, the `dir`-axis cells) are single terms — case `n` (n=1..7)
just reads `light_blocked(36*dir + (n-1))`, i.e. "blocked iff the cell one step
closer along the same axis was blocked." Case 0 (the cell adjacent to the source)
is hardcoded `isLightBlocked = 0` (always initially open — the source itself can't
self-shadow).

Cases 8-14 (row 1) are consistently two-term `&` expressions. Hand-checked against
the literal text:

| case | (r,c) | predecessors (r−1,c) and (r,c−1) | literal formula |
|---|---|---|---|
| 8 | (1,0) | (0,0)→idx0 via `dir`, (0,0)→idx0 via `nextDir` | `light_blocked(36*nextDir) & light_blocked(36*dir)` |
| 9 | (1,1) | (0,1)→idx1, (1,0)→idx8 | `light_blocked(36*dir+1) & light_blocked(36*dir+8)` |
| 10 | (1,2) | (0,2)→idx2, (1,1)→idx9 | `light_blocked(36*dir+2) & light_blocked(36*dir+9)` |
| 13 | (1,5) | (0,5)→idx5, (1,4)→idx12 | `light_blocked(36*dir+5) & light_blocked(36*dir+12)` |

In every checked case, `isLightBlocked` for cell `(r,c)` is exactly
`blocked(r−1,c) & blocked(r,c−1)` — bitwise AND of "blocked," which is logically
the same as "OR of reachable": the cell is lit if *either* of its two nearer
neighbors (one step closer to source along `dir`, one step closer along the lateral
axis) was itself open. This is a textbook two-predecessor dynamic-programming
shadowcast — the same shape as Pascal's-triangle predecessor relationships, applied
to hex-grid visibility instead of binomial coefficients.

### 14.4 Rule breaks down at row 2+ (case 16 onward)

Case 15 (row 2, `c=0`, the `dir`-axis cell again) still fits the pattern:
`light_blocked(36*nextDir+1) & light_blocked(36*dir+8)` — predecessors at
`(1,1)`→idx9 reached via `nextDir`, and `(1,0)`→idx8 reached via `dir`.

Case 16 (row 2, `c=1`) is where the simple rule stops predicting the literal text:

```
case 16:
  isLightBlocked = light_blocked(36*dir+15) & light_blocked(36*dir+9) | light_blocked(36*dir+8);
```

The simple rule predicts predecessors `(1,1)`→idx9 and `(2,0)`→idx15 — and both do
appear, AND'd together as expected. But there's a third OR'd term,
`light_blocked(36*dir+8)`, referencing idx8 = `(1,0)`. `(1,0)` is **not** a direct
Pascal's-triangle predecessor of `(2,1)` under the simple rule — it's a
*grandparent*: it's the `(r,c−1)`-predecessor of `(2,0)`, i.e. a second-order
lookahead. Every case from 16 onward (checked through case 35, the last one) has at
least one extra term of this shape — a reference to a cell that is two (or more)
steps back along some path, not just one.

The most plausible interpretation: CE's algorithm isn't a strict two-predecessor DP
after row 1 — it's closer to a **permissive/diagonal shadowcast**, the same family
of technique used by many roguelike FOV algorithms, where light is allowed to slip
past a single blocking corner cell if an alternate route around it stays open. The
extra grandparent terms are exactly what that kind of "look one cell further back"
permissiveness would produce. This is a reasonable design for 1998-era Fallout 2 —
hand-unrolling a recursive algorithm into 36 static cases trades source readability
for guaranteed-O(1) runtime cost per light source, which matters when several
torches/critters rebuild their light cones every frame.

**The practical consequence**: a generic algorithm built only from the row 0-1
two-predecessor rule, extrapolated naively to all rows, is **not** guaranteed to
bit-match literal CE/DH2 output beyond hex distance 2. Any "derived" reimplementation
must be labeled as such and checked empirically, not assumed correct.

### 14.5 The `'derived'` light-propagation mode

`src/lightmap/lightDerived.ts` implements `obj_adjust_light_derived()`, a DH2-original
generalization of the §14.3 predecessor rule using **real hex-grid adjacency**
(`hexNeighbors`/`hexDistance` from `src/geometry.ts`) instead of the artificial
`(dir, i)` wedge-index lookup:

- Same light-source physics as the literal mode — isotropic point light, linear
  falloff per hex-distance step (`light_per_dist`), `obj.lightIntensity` capped to
  `65536` as a side effect (mirroring the literal mode's behavior exactly).
- Cells are visited in increasing hex-distance order via real BFS over
  `hexNeighbors()`, rather than the precomputed 36-entry table.
- A cell is lit if **any** of its hex neighbors strictly closer to the source was
  itself open (not blocked) — the natural generalization of the verified row 0-1
  "OR of reachable predecessors" rule (§14.3) to arbitrary hex distance, using
  however many actually-closer neighbors a hex has (1 or 2, depending on whether
  it's on a `dir` axis or off-axis) rather than hardcoding exactly two.
- The same `OBJECT_LIGHT_THRU` flag check as the literal mode (`lightmap.ts:309`)
  determines whether a cell that does receive light also blocks propagation past it.

**Known, deliberate simplification**: the literal mode's wall-facing-direction
partial-block logic (the `edi` computation in `lightmap.ts:319-333`, which lets a
wall's *near* side receive light even when its *far* side is blocked, based on the
wall's PRO `extendedFlags` and the literal `(dir, i)` indices) does not generalize
cleanly to BFS coordinates and was not reimplemented. `'derived'` mode treats any
non-flat, non-`LightThru` wall as fully opaque from both sides. This is the single
largest known source of divergence from `'dh2'` mode near walls — expect
`lightingDebug()` to flag wall-adjacent tiles most often.

This mode does **not** close known-gap #7 (non-wall opaque-scenery shadowing,
§13) by virtue of being more "correct" — it's a different, unverified algorithm,
not a fix. Gap #7 remains open for the literal `'dh2'` code path.

### 14.7 The `'naive'` light-propagation mode — distance-only baseline

`src/lightmap/lightNaive.ts` implements `obj_adjust_light_naive()`: the same
isotropic point-light physics and linear falloff (`light_per_dist`, `lightIntensity`
capped to `65536`) as the other two modes, but with **no occlusion logic at all**.
Every hex within `obj.lightRadius` of the source is lit purely as a function of
`hexDistance(source, hex)` — walls, scenery, and the `OBJECT_LIGHT_THRU` flag are
never consulted.

This exists only as a comparison baseline, to make the cost/benefit of
shadowcasting visible side-by-side: distance falloff is identical across all
three modes (`'dh2'`, `'derived'`, `'naive'`) and is the trivial part of the
calculation. The entire 36-case literal switch (§14.1-14.4) and the BFS predecessor
rule in `'derived'` mode (§14.5) exist solely to compute occlusion — `'naive'`
mode removes that entirely. Expect light to visibly bleed through walls into
adjacent rooms/corridors whenever `'naive'` is active — that is the deliberate,
expected trade-off being demonstrated, not a bug to fix. `'naive'` is not intended
for normal play and is not a candidate default.

### 14.8 Comparing modes live

```js
setLightPropagationMode('derived')   // switch the live light-propagation algorithm
setLightPropagationMode('naive')     // switch to the distance-only baseline (no occlusion)
setLightPropagationMode('dh2')       // switch back to the literal CE-ported table (default)
lightingDebug()                      // rebakes the map under all three modes and lists every
                                      // tile within 10 hexes of the player whose resulting
                                      // intensity differs, e.g.:
                                      //   tile pos=21718 (18,108) dh2=43210 derived=39850 naive=51200 (DIFF)
lightingDebug(20)                    // widen the comparison radius
```

`Config.engine.lightPropagationMode` (`'dh2' | 'derived' | 'naive'`, default
`'dh2'`) controls the live mode; `setLightingMode('gpu'|'cpu')` is unrelated — it
switches the floor *rendering* backend (§12), not propagation/blocking.

### 14.8.1 Light-source debug overlay

A camera-aware overlay that draws every active light source on the current
elevation directly on the 2D text canvas, so you can see *where* the sources
are while comparing propagation/object-lighting modes. It reads
`obj.lightRadius` / `obj.lightIntensity` directly (the same
`lightRadius > 0 && lightIntensity > 655` guard as `obj_adjust_light()`), **not**
the baked `tile_intensity` array, so it is independent of both mode switches and
survives them without needing to be re-enabled.

```js
showLightSources(true)         // enable: colour-coded dot (white=player,
                                // orange=critter, yellow=item/scenery) + an
                                // r=<radius> i=<intensity> + type/name label per source
showLightSources(false)        // hide it (no per-frame cost when off)
setLightOverlayMode('ellipse') // (default) radius as a perspective-correct dashed ellipse
setLightOverlayMode('tiles')   // radius as filled floor hexes, like the 'beta' egg overlay
setLightOverlayMode('none')    // no radius shape — just the centre point + its data
setLightOverlayRadius(1.5)     // scale the ellipse's screen radius to calibrate it against
                                // where the floor visibly goes dark (default 1.0; ellipse only)
```

Implementation: `src/render/webglDebugOverlay.ts`
(`WebGLRenderer.prototype.drawLightSourceOverlay`), called at the end of
`Renderer.render()`. Sources live on the hex grid (no Z in CE), so each dot is
projected through the same `hexToScreen` → `worldToScreen` path the renderer
uses for sprites — *not* the square-tile `tileToScreen` transform.

The three radius modes:
- **`ellipse`** — a ground circle of hex-distance N projects to an *ellipse*
  under the isometric camera, so the ring's vertical semi-axis is squashed by
  the floor-tile aspect ratio (`TILE_HEIGHT / TILE_WIDTH`), axes aligned to the
  tile diamond. Horizontal semi-axis is a first-order estimate
  (`lightRadius × 32px × zoom × scale`); `setLightOverlayRadius` calibrates the
  hex-UV alignment.
- **`tiles`** — fills every hex within `lightRadius` (hex distance, occlusion
  ignored) as a translucent 32×16 floor rhombus, reusing the `hexesInRadius` +
  egg-overlay geometry. Shows the discrete tile coverage.
- **`none`** — draws only the centre point and its `r=`/`i=` label.

### 14.8.2 Tile inspector (`inspect` key, default `i`)

The numeric counterpart to the overlay above. Hover a tile and press `i`: it
dumps a formatted block to the console **and** the clipboard
(`navigator.clipboard.writeText`, satisfied by the keydown user-gesture) with
the tile index / world coords / elevation, the raw + normalized
`tile_intensity`, the light sources whose `lightRadius` reaches the tile (the
same `lightRadius > 0 && lightIntensity > 655` filter as the overlay, matched by
hex distance — inferred, since CE stores only accumulated intensity per tile,
not contributing sources), the egg/occlusion state, and every object on the hex
with its `pid`/`art`/`flags`/`extendedFlags`/light fields. `extendedFlags` is
read from `pro.extra` and always shown (`n/a` if absent) — its silent omission
caused the LD11 wall-occlusion bug. Implementation:
`buildTileInspectorReport()` in `src/input.ts`, on the `Config.controls.inspect`
handler. Use it to read the exact intensity a wall fragment should sample and
confirm which source produced it.

### 14.9 Object sprite lighting — fixed-Y bilinear path (LD10) — 2026-07-01

**Problem**: DH2's fragment shader called `getWorldTileLight()` per-fragment,
converting `gl_FragCoord` to a world coordinate and sampling `u_tileIntensity`
there. Two rendering bugs resulted:

1. **Tall sprites had dark upper pixels** — a wall or critter sprite whose top
   extends above its own tile would have its upper fragments map to world
   positions in unlit hexes above the object. CE applies one intensity value
   uniformly to the entire sprite (`object.cc:835`).
2. **Light leaked through walls** — `u_tileIntensity` uses `gl.LINEAR` (bilinear)
   filtering; a fragment near a wall boundary blended the lit hex on the far side
   into the dark hex on the near side, producing a visible halo behind walls.

**Fix** (`shaders/fragment.glsl`, `src/render/webglContext.ts`,
`src/render/webglDraw.ts`, `src/config.ts`, `src/main.ts`):

New uniform `highp float u_objectBaseY` in `fragment.glsl` (default `−1.0`):
- **`u_objectBaseY >= 0`** (object sprite path): `getWorldTileLight()` uses
  `gl_FragCoord.x` for `world_x` (per-fragment horizontal variation → smooth
  bilinear gradient matching the floor) but this fixed value for `world_y`
  (anchored to the object's tile, not wherever the fragment happens to land
  vertically). This fixes both bugs simultaneously: no dark tops, no wall bleed.
- **`u_objectBaseY < 0`** (default): full per-fragment path — both `world_x`
  and `world_y` derived from `gl_FragCoord`, used for floor tiles and UI draws.
  `u_tileIntensity` stays `gl.LINEAR` for the floor's smooth per-hex wash.

`getWorldTileLight()` in the shader now selects `world_y` in one place:

```glsl
float world_y = (u_objectBaseY >= 0.0)
    ? u_objectBaseY
    : u_camera.y + (u_resolution.y - gl_FragCoord.y / dpr) / zoom;
```

**Three selectable modes** (`Config.engine.objectLightingMode`, default `'tile-y'`):

| Mode | `u_objectBaseY` value | Texture filter |
|------|-----------------------|----------------|
| `'tile-y'` | World-Y of `obj.position` via inverse hex formula: `12·ty + 8.4 + 6·tx`. Guaranteed to sample the object's exact tile in `u_tileIntensity`. | LINEAR (horizontal gradient intentional) |
| `'foot-y'` | `renderInfo.y + renderInfo.frameHeight` — bottom of sprite bounding box. | LINEAR |
| `'off'` | −1 (full per-fragment, original path) | **NEAREST** switched per-draw (prevents bilinear wall bleed); restored to LINEAR after each object draw so floors are unaffected |

The inverse hex formula is derived by solving `getWorldTileLight()`'s `hex_y`/`hex_x`
equations for `world_y` at tile centre `(tx, ty)`:

```
hex_y = world_x/64 + world_y/16 − 75.7
hex_x = 150 − (world_x/32 − world_y/24)

solving for world_y → world_y = 12·ty + 8.4 + 6·tx
```

Toggle live:
```js
setObjectLightingMode('tile-y')  // default — correct tile anchor
setObjectLightingMode('foot-y')  // bottom-of-sprite anchor
setObjectLightingMode('off')     // original per-fragment (no bleed; dark tops)
```

**CE anchor**: `object.cc:835` — `lightIntensity = std::max(ambientIntensity, lightGetTileIntensity(elevation, objectListNode->obj->tile))`. The DH2 `'tile-y'` mode approximates this (one effective intensity per object tile), but extends it with per-column horizontal bilinear blending so walls catch the smooth gradient the floor has. CE uses a palette darkening table instead — exact per-pixel bilinear is a DH2 extension.

**LD5 note**: CE's `objectGetLightIntensity()` subtracts `gDude->lightIntensity` before the ambient clamp (`object.cc:1753-1754`), but this function is only called from `combat.cc:4450` and `perk.cc:659` (gameplay, not render). The render path at `object.cc:835` does not subtract. The gameplay path is `getObjectLightIntensity` (above), so LD5 is fixed too.

**Gap status**: LD10 FIXED 2026-07-01; LD5 FIXED (gameplay `getObjectLightIntensity`). <!-- audited: 2026-10-18 -->
See `wiki/known_bugs.md §LD`.
