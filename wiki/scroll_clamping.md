# Scroll Clamping & Map Edge Rendering

> Console commands named here (`setXyz()`, `...Debug()`) are registered only for `play.html#dev` (`src/devConsole/`).

## CE Reference
- `src/tile.cc` — `tileInit()` (line 290), `tileSetBorder()` (line 462),
  `tileSetCenter()` (line 537, scroll-reject at 574), `_tile_scroll_to()` (line 1947)
- `src/map_defs.h` — grid dimensions
- `src/object.cc:2559` — `_obj_scroll_blocking_at` (misc scroll-blocker objects)
- `src/map.cc` `mapScroll` (32×24 px steps), `isoInit` (both checks on);
  `src/interpreter_extra.cc` `opMoveTo` (both off while moving the player)

## CE's scroll restrictions (2026-10-23 — corrects the section below)

`tileSetCenter` refuses a new centre tile unless the caller passes
`TILE_SET_CENTER_FLAG_IGNORE_SCROLL_RESTRICTIONS`. Besides the fixed grid border it
has two checks, both on during play (`isoInit`), switched off only while a script's
`move_to` moves the player:

1. **Scroll blocking** (`gTileScrollBlockingEnabled`): the step is refused when the new
   centre tile holds a scroll blocker (misc pid `0x500000C`, `art/misc/block`). Mappers
   placed them as a closed, two-tile-thick ring around each playfield, so the centre can
   never cross it, whatever the ring's shape. This *is* the per-map border, and it needs
   no bounding box: blockers outside the ring change nothing.
2. **Scroll limiting** (`gTileScrollLimitingEnabled`): a step that moves the centre further
   from the player is refused once the centre would be ≥ 480 px (x) or ≥ 400 px (y) from
   the player's tile.

No map, script or config value sets a border: the 1440 decompiled scripts never touch
scrolling, and sfall only queries blockers (`obj_blocking_at` type 4).

The bounding-box approach below fails where a map has several blocker groups: 7 of 215
map elevations (`broken2`/1, `desrt13`/1+2, `newr2`/1, `newrst`/0, `sfchina`/0,
`sfchina2`/1). On `newrst` (New Reno Stables) the ring reaches y = 2315 but 58 blockers
outside it reach y = 2723, so the south border sat ~400 px too low.

**DH2 (`[dh2] scroll_bounds=ce`, default; `clampCameraCE` in `src/render/camera.ts`)**
ports both checks. DH2 moves the camera in smaller steps than CE, so the move from the
last accepted centre is walked in 8 px samples (less than a hex, so the ring can't be
skipped), x then y: a refused axis stops and the other still moves (CE refuses a
diagonal step whole). Centring on the player, map load, elevation change and scripted
`tile_set_center` / `move_to` skip the checks (CE: `move_to`, map load).

The black border is where the original 640×380 view's edge is when its centre tile is
the last free hex before the ring: CE draws the centre tile's top-left at
((640−32)/2, (380−16)/2), so the view spans ±320×190 px around that hex's centre
(`hexToScreen` is the hex centre). `computeScrollBlockerBounds` flood-fills the free
hexes (hex neighbours, blockers as walls) into areas; `scrollRingBounds` is the
hex-centre bbox of the area the player stands in, and the border sits 320×190 px
outside it. It lies one hex (x) / two rows (y) inside the outermost blockers (newrst:
reachable x 2944–4912, y 1355–2291; blockers 2912–4944, 1331–2315). An area that
touches the grid edge (ring with a gap) falls back to the blocker groups around the
player (those whose bbox holds them, else all) and the largest closed area inside them;
no blockers, the floor bbox. `scroll_bounds=dh2` keeps the rectangle clamp
described below.

**A ring with open corners** (2026-12-13, known_bugs CA270): an elevation with no closed
area at all takes the bbox of *all* its blocker groups. San Francisco Chinatown (`sfchina`/0)
draws its ring as a rectangle whose corners are left open: three groups (west side, north
side, a south-east V) and no closed area. The groups whose bbox held the player were only
the V, so the border ran 560 px below the north side, through the middle of the town. CE's
centre cannot cross any side, wherever the player is, so the border is the bbox of all
sides: x 2144–5712, y 1007–2507 (hex centres). Only `sfchina`/0 and `broken2`/1 (east side
176 px further out) have several groups and no closed area. Through a corner gap CE's view
can slip out as far as the 480×400 px player limit allows; DH2's black border keeps it
inside the sides. The group / area / choice logic is `src/render/scrollAreas.ts` (pure;
`test/scrollAreas.test.mjs`).

The border is chosen once per elevation (the area at or next to the player's hex when
it is first needed) and kept while the player walks: blockers don't block walking, and
choosing it from the player's current hex made the newrst south border jump out when
the player stepped onto a blocker. It is chosen again only when the player stands inside
another closed area (an exit grid or a script put them there).

**Walking (`[dh2] walk_limit=1`, default; DH2 addition — CE has no such limit):** the
path finder (`map/pathfinder.ts`) refuses any step from inside the black border to a
hex outside it, for the player and NPCs alike (`walkBorderBounds`); a mover already
outside may still walk. The walking area also takes in every exit grid that has no hex
inside the border, so all exits stay reachable: of all map elevations only `ncr2`/0
(exit to map 42) and `redwan1`/1 have such an exit.

`[dh2] scroll_player_limit=0` / console `setScrollPlayerLimit(false)` (`play.html#dev`) drops the
480×400 px player limit: the view then goes as far as the ring and the black border
allow. known_bugs RD20.

`[dh2] scroll_return=1` (default; a DH2 addition): scroll blockers do not stop the player
from walking, so the player can cross a blocker line the view cannot (Klamath Downtown's
exit side, or a map transition that arrives beyond one). A view centre in another
blocker-enclosed area than the player may then cross blockers on a step that brings it
closer to the player, never on one away from them; back in the player's area the blockers
hold again, and Home always reaches the player. `=0`: CE, the view stays behind the wall.
An audit of the vanilla maps (2026-11-01) found the view and the player always arrive in
the same area, but six exit-grid targets lie outside the target map's start area
(broken1/2 → broken2, kladwtwn → klacanyn, modgard/modmain → modinn, ncr2 → ncr1), where
walking into the main playfield leaves a CE view behind. known_bugs CA83.

## The core question: where does CE store "map bounds"?

**It doesn't.** This is the key finding of the deep dive. CE has *no* per-map
playfield rectangle. There is exactly one, universal, map-independent scroll
bound, derived purely from the grid dimensions and the (fixed) window size.

### Grid dimensions (`map_defs.h`)
```c
#define SQUARE_GRID_WIDTH  (100)   // floor / roof tile grid
#define SQUARE_GRID_HEIGHT (100)
#define HEX_GRID_WIDTH     (200)   // object / movement / scroll grid
#define HEX_GRID_HEIGHT    (200)
```
Every F2 map is the same size: a 100×100 square-tile floor and a 200×200 hex
grid. There is no stored width/height per map — the dimensions are compile-time
constants.

### Border calculation (`tileSetBorder`, tile.cc:462)
Computed **once at map load**, in hex-tile space, from the *original* iso window
(640×380) regardless of the real resolution — CE's own comment:
> "keep borders for original resolution"

```c
int v1 = tileFromScreenXY(-320, -240, 0);
int v2 = tileFromScreenXY(-320, ORIGINAL_ISO_WINDOW_HEIGHT + 240, 0);
gTileBorderMinX = abs(hexGridWidth - 1 - v2 % hexGridWidth - _tile_x) + 6;
gTileBorderMinY = abs(_tile_y - v1 / hexGridWidth) + 7;
gTileBorderMaxX = hexGridWidth - gTileBorderMinX - 1;
gTileBorderMaxY = hexGridHeight - gTileBorderMinY - 1;
```
So the border is `[MinX..MaxX] × [MinY..MaxY]` = the full 200×200 hex grid minus a
viewport-sized inset (plus a 6/7-tile pad). **Identical for every map.**

### Scroll rejection (`tileSetCenter`, tile.cc:574)
Every scroll request converts the candidate centre tile to `tile_x`/`tile_y`
and rejects the move if it falls outside the border:
```c
if (tile_x <= gTileBorderMinX || tile_x >= gTileBorderMaxX
 || tile_y <= gTileBorderMinY || tile_y >= gTileBorderMaxY) {
    return -1;  // scroll rejected
}
```
Plus `gTileScrollBlockingEnabled`: individual misc objects (PID `0x500000C`,
type=misc pidID=12) act as invisible per-tile scroll blockers.

### Why the original game shows no black at the edges
CE lets you scroll all the way to the grid-edge inset. In the *original* game
this never reveals black, because **the map artists paint floor tiles across the
entire playable region** — right out to (and past) where the grid clamp stops
you. The clamp edge and the painted-floor edge coincide by construction. There
is no "playfield rectangle" because the floor fill *is* the playfield.

## Why DH2 diverges

DH2 consumes the same maps but the extraction (`tools/fomap.py`) exposes the
floor as a `100×100` array of tile names. Tile **index 0 → `grid000`** (the
mapper's empty/grid filler, `tiles.lst[0]`). Genuinely painted tiles are
anything ≠ `grid000`.

Two facts make CE's uniform clamp look wrong in DH2:

1. **DH2 windows are larger than 640×380** and support zoom-out, so the fixed
   640×380 border inset leaves a visible black margin CE never showed.
2. **The painted floor does not tightly bound the buildings.** On outdoor maps
   the desert floor is painted far past the settlement — e.g. Arroyo Village's
   floor spans nearly the full grid width (world-space bbox ≈ x[864..7520]),
   while the actual walkable village is a small cluster in the middle. So the
   non-`grid000` floor bbox is *correct as the painted-tile extent* but far too
   generous as a "keep the camera on the buildings" bound.

This is the crux of every failed attempt so far: **the floor-tile bbox is the
wrong signal for a tight playfield.** It faithfully reproduces CE (scroll to the
painted edge), which is exactly the "borders too far out" behaviour.

## What signal *does* bound the playfield automatically?

There is no CE-authoritative tight rectangle — "tight borders around the
buildings" is a DH2 aesthetic choice, not an F2 feature. But the map data does
carry a much better automatic proxy than the floor:

- **Object bounding box** — scenery, walls, and critters (`level.objects[].position`,
  hex coords 0..199) cluster on the actual playfield. Buildings, fences, NPCs and
  loot all sit where the player goes; the surrounding painted desert has no
  objects. The bbox of object hex positions, converted to world space and padded
  by a viewport half-extent, is the best zero-calibration estimate of the
  playfield.

Proposed automatic bound (pending empirical validation, see below):
```
playfield = worldBBox(objects) expanded by (viewHalfW, viewHalfH)
clampCentre to [playfield.min .. playfield.max]
```
Fallbacks, in precedence order:
1. `window.scrollLimits` (live console override / calibration)
2. per-map `MAP_SCROLL_LIMITS` (hand-calibrated, current source of truth)
3. object-bbox estimate (proposed automatic)
4. `CE_CENTER_BOUNDS` (full grid — pure CE behaviour)

### Validation still owed
The object-bbox hypothesis was **not** numerically confirmed this session: the
Bash/PowerShell safety classifier was unavailable for the active model
(Opus 4.8), so `tools`-style extraction scripts could not run. The analysis
script is saved at `scratchpad/floorstat.js` and prints, per map, the floor
distribution, the non-`grid000` floor tile-bbox, and the object tile-bbox. Run it
(any map, e.g. `node floorstat.js`) once the classifier is back — or under
Sonnet, where the classifier is available — and compare the object-bbox against
the four hand-calibrated `MAP_SCROLL_LIMITS` entries. If object-bbox+pad lands
close to the calibrated centre bounds, wire it into `getActiveScrollLimits()` as
tier 3 and the per-map table can be retired for most maps.

## DH2 Implementation (current state)

### Automatic bounds (default path)

`getActiveScrollBarBounds()` selects bar-edge coords using this precedence:

1. `window.scrollLimits` — live `blackBar()` editor override (edge coords)
2. `MAP_BAR_BOUNDS[mapName]` — hand-calibrated edge coords (currently empty — see below)
3. `scrollBlockerBounds` expanded by (290, 172) — CE-authoritative ring, when present
   and not anomalously wide (w < 3500 && h < 2500; wider rings = city multi-district maps)
4. `mapContentBounds` — interior floor tile bbox, excluding `grid000` and `edg*` tiles,
   inset by (130, 60). Fallback for outdoor maps whose blocker rings exceed the width
   threshold.
5. `null` — no overlay drawn (only for maps with no floor tiles at all)

`getActiveScrollLimits()` (for the scroll clamp) derives from the same chain but
insets the bar bounds by (320, 190) = reference half-viewport to get centre coords.
Falls back to `CE_CENTER_BOUNDS` (full 200×200 grid) if no bar bounds are available.

### Per-map override table (`src/render/camera.ts`)

`MAP_BAR_BOUNDS` — **edge** world coords, calibrated via `blackBar()` in-game.
Currently empty: auto-detection (scroll blockers → floor bbox fallback) handles all
shipped maps. Add an entry only when a specific map's auto result feels wrong:
```typescript
const MAP_BAR_BOUNDS: Record<string, typeof CE_CENTER_BOUNDS> = {
    // e.g. arvillag: { minX: 1047, maxX: 5812, minY: 514, maxY: 2593 },
}
```
Note: these are **bar-edge** coords (where the black bars sit), not viewport-centre
clamp coords. `getActiveScrollLimits()` insets them by (320, 190) automatically.

### Scroll clamp — `clampCameraPosition()`
Clamps the viewport **centre** (camera top-left + half view) to the active
limits. Rejects moves whose centre hex is a misc `pidID=12` scroll blocker
(CE ref `object.cc:2559`). That rejection keeps the pre-clamp centre, which can
already be past the limits when the clamp target sits on the blocker ring, so
`[dh2] scroll_limit=1` (default, `Config.ui.scrollLimitToBorder`) clamps the
centre once more to the black border (`getActiveScrollBarBounds()`): the border
reaches the middle of the screen at most (known_bugs RD19). `scroll_limit=0`
drops that last clamp. Bails out entirely while `window.borderDebug` is set
so calibration can scroll freely. Called from mouse-edge scroll (`gameTick.ts`),
arrow/WASD (`input.ts`), `centerCamera()`, and the zoom wheel (`main.ts`).

### Black edge overlay — `renderScrollBorderOverlay()` (`src/render/webglDraw.ts`)
CE ref `tileRefreshGame` `bufferFill(0)`. Draws four screen-parallel bars on the
2D `textCtx` overlay, filling the margin between the active bar bounds
(`getActiveScrollBarBounds()`) and the screen edges. Solid `#000000` normally;
`rgba(128,128,128,0.5)` while `window.borderDebug` (calibration) is on so the
placement is visible against the map. The diamond-corner triangles inside the
bounds are left to the WebGL `clearColor (0,0,0,1)` showing through.

### WebGL black background
`clearColor(0,0,0,1)` in `WebGLRenderer.init()`, restored after the floor-FBO
pass (`webglLighting.ts`); `clear()` clears colour+depth each frame. This is what
fills the un-rendered (non-content) region black behind the overlay.

### Console calibration helpers (`camera.ts`, registered on `window`)
- `scrollDebug()` — prints copyable JSON: object bbox, auto clamp, active clamp,
  camera position, zoom, screen size, and bar pixel widths for the current frame;
  also the map, the player's hex, the view-centre hex (marked `(blocker)` when it holds a
  scroll blocker) and `reach`: how far (world px) the view can scroll up / down / left /
  right from where it is now.
- `scrollLog()` — one console line whenever a scroll is refused (`scroll blocker` with the
  centre hex and the blocker hex it would enter, `player limit` with dx / dy from the player,
  `grid border`, `black border`) and when a map load or move_to centres the view, and a
  warning with the call stack when the view centre crosses a scroll-blocker wall (its
  blocker-enclosed area changes; only centring without the checks — map load, elevation
  change, move_to — may do that); `scrollDebug()` shows the player's and the centre's area
  ids as `areas`, and `history`: the last 40 view-centre hex changes (hex, area, how, the
  calling function, the player's hex and area), recorded whether or not the log is on. It stays on across reloads (localStorage) until
  `scrollLog(false)`. A repeated line is printed once.
- Smooth scrolling (`scroll_mode=dh2`) walks a move in 8 px samples. A sample is refused only
  when it enters another blocker hex, so a centre that starts on a blocker (the view centred on
  a player standing on one) can step off it, as CE's 32×24 px step can; and a refused sample may
  slide up to half a hex across its axis onto a free hex, where CE's grid-aligned step would land
  (a zig-zag blocker wall, arbridge's camera corridor; known_bugs CA80).
- `blackBar('W'|'E'|'N'|'S')` — enters edit mode for the named bar edge (West/East/
  North/South). Grey semi-transparent bars appear and scroll clamping is disabled so
  you can reach any position. Keys while in edit mode:
  - `PageUp` → bar moves outward (more map visible), step = 20 world units
  - `PageDown` → bar moves inward (less map visible), step = 20 world units
  - `Shift` → fine mode: step = 5 world units
  - Prints current `window.scrollLimits` JSON after every step.
- `blackBar()` (no argument) — exits edit mode; bars go solid black and clamping
  re-enables. Prints the final `window.scrollLimits` value to copy into `MAP_BAR_BOUNDS`.
- `borderSave()` — prints `mapName: { current scrollLimits }` for copy-paste.
- `clearBorder()` — deletes `window.scrollLimits` and exits edit mode; auto bounds
  are restored immediately.

**Read-only diagnostic properties** (set automatically on every map load / elevation change):
- `window.objectContentBounds` — world-space bbox of all placed objects on the
  current elevation (scenery, walls, critters, etc.). The raw object extent before
  any inset; used as the seed for `blackBar()` when no `scrollLimits` are set yet.
- `window.scrollBlockerBounds` — world-space bbox of misc `pidID=12` scroll-blocker
  objects only. `null` if none exist on this elevation. Used as tier-3 bar bounds
  (expanded by 290, 172) when narrower than 3500×2500.
- `window.mapContentBounds` — interior floor tile bbox, excluding `grid000` and `edg*`
  tiles, already inset by (130, 60). This is the tier-4 fallback bar bound. Inspect
  this to see what the auto-detection chose for the current map.

**Calibration workflow** (for a map whose auto result is wrong):
1. Load the map in-game.
2. `blackBar('W')` → use PageUp/Down until the west bar looks right → repeat for
   `'E'`, `'N'`, `'S'`.
3. `blackBar()` → copy the printed JSON.
4. Add an entry to `MAP_BAR_BOUNDS` in `camera.ts`:
   ```typescript
   mapfilename: { minX: <W edge>, maxX: <E edge>, minY: <N edge>, maxY: <S edge> }
   ```
5. Recompile (`npx tsc`) and verify in-game.

## Known Gaps vs CE
- **Not CE-faithful by design.** CE scrolls to the painted-floor / grid-edge
  bound (borders "far out"). DH2 deliberately tightens to the playfield for a
  cleaner presentation. Accept this divergence.
- **Automatic bounds are empirically calibrated, not derived.** The (130, 60)
  interior inset for the floor bbox fallback and the (290, 172) expansion from
  scroll blocker rings are tuned to match tested maps; not guaranteed for all.
- **Reference margin approximation.** DH2 uses plain 640×380 half-extents as the
  clamp margin; CE adds a 6–7 tile pad. Tunable via
  `ORIGINAL_ISO_WINDOW_WIDTH/HEIGHT`.
- **Scroll-blocker objects** (misc pidID=12): DH2 checks the viewport-centre hex;
  CE checks the candidate centre tile. Low impact; no shipped DH2 map uses them.

<!-- audited: 2026-08-25 -->
<!-- deep-dive: 2026-07-09 — CE has no per-map bounds; uniform grid-edge clamp. -->
<!-- 2026-08-25: updated to reflect MAP_BAR_BOUNDS (was MAP_SCROLL_LIMITS), corrected console helpers (blackBar/borderSave/clearBorder replacing old setBorder/grabBorderEdge/borderCalib), updated auto-detection precedence chain. -->
