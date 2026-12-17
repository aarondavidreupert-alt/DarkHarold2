# Browser import: start DarkHarold2 without the Python pipeline

Status: plan + working prototype (2026-12-17, branch `claude/browser-import`). Measured on the
Steam Fallout 2 1.02 US install, Windows 11, 22 logical cores, Chromium (the desktop app's
browser pane), Node 24, CPython 3.12.

## Goal and rules

The player drops their **own** game files on a page (Fallout 2: `master.dat`, `critter.dat`,
`patch000.dat`, plus the install's `sound/music` folder; Fallout 1: `MASTER.DAT`, `CRITTER.DAT`;
the 1997 demo: `Falldemo.dat`). The browser converts them **once** into the layout the engine
already reads (PNG, JSON, WAV, the raw `.int` / `.msg` / `.txt` files), keeps the result in the
browser's private storage (OPFS) and the engine loads it as before.

- The engine still reads only pre-baked files — no DAT parsing at run time (CLAUDE.md). The
  conversion is a one-time import step, like `tools/setup.py`, just running in the browser.
- No game data in the repo or on a server: nothing is uploaded; the files go from the player's
  disk into the worker and from there into OPFS of the same origin.
- The Python pipeline stays as it is (`tools/` unchanged). The TypeScript import is a second
  front end that writes the same output.

## 1. Which `tools/setup.py` stages a playable start needs

| Stage (`STAGES`) | Needed? | Why / browser import |
|---|---|---|
| `crit_table` | no | CE's critical tables are compiled in (`src/criticalEffects/ceTables.ts`); `lut/criticalTables.json` is no longer read. |
| `extract_dats` | **yes** (as a mount) | The import reads the DATs in place (`src/import/dat.ts`); only what the engine reads raw is copied (`copy_raw`: scripts `.int`, `text/**`, `data/*.txt`, premade characters, `.msk`, `.lip`, fonts `.fon`/`.aaf`, `art/inven/inven.lst`). |
| `export_images` | **yes** | Every sprite sheet + `art/imageMap.json`; also the egg / highlight alpha masks (`export_mask_frms`). |
| `stitch_worldmap` | yes (world map) | `art/worldmap.png`; the first map plays without it, travel needs it. |
| `make_cutouts` | yes (UI) | Two interface cut-outs (load/save plate, Pip-Boy socket). |
| `export_fonts` | yes (UI) | Font atlases + `font*_aaf.woff` (`[dh2] pixel_font`; without it the browser font). |
| `export_pros` | **yes** | `proto/pro.json`. |
| `export_maps` | **yes** | `maps/*.json` + `.images.json`. |
| `convert_lsts` | **yes** | `lut/lst/*.json`. |
| `convert_endgame` | yes (ending) | `lut/endgame.json`, `lut/enddeath.json`. |
| `convert_gam` | **yes** | `data/gvars.json`, `data/maps/*.mvars.json`. |
| `export_audio` | optional | Sound effects + music as WAV. The game runs silent without it. |
| `export_movies` | optional | MVE → WebM needs ffmpeg; skipped movies are skipped as with a missing ffmpeg today. |
| `export_speech` | optional | Talking-head speech ACM → MP3 needs ffmpeg; heads still talk with subtitles. |
| `decompile_scripts` | optional | The VM backend runs the `.int` files; `main.ts` already falls back to it when `data/scripts/obj_dude.lua` is missing (verified in the prototype: "no decompiled scripts … running the .int scripts"). |
| `write_config` | no | Without `fallout2.cfg` the engine uses CE defaults (`loadFallout2Cfg`); options persist in localStorage. |
| `build_mods` | optional | The Unofficial Patch etc.: a second import of the mod `.dat` into `mods/<name>/` — later. |
| `compile_ts` | no | The deployed site ships `js/`. |

## 2. Two ways, measured

### (a) Run the Python tools under Pyodide

Pyodide 0.29 / "314.0.8" (CPython 3.14, numpy 2.4.6, Pillow 12.2.0, fontTools 4.62.1), measured in
Node (same V8 / WebAssembly engine as Chrome) on the unmodified `tools/*.py`:

| Workload | native CPython | Pyodide | ratio |
|---|---|---|---|
| dat2: patch000.dat, all 489 files | 0.045 s | 0.050 s | 1.1× |
| dat2: master.dat fully unpacked (543 MB) | 2.83 s | 3.26 s (MEMFS 4.10 s) | 1.15–1.45× |
| frmpixels.exportFRM, 200 FRMs → PNG | 2.22 s | 2.88 s | 1.3× |
| fomap.exportMap, 5 maps | 2.46 s | 2.38 s | ~1.0–1.4× |
| acmDecoder, 20 sfx | 1.12 s | 1.60 s | 1.4–2.1× |
| int2lua, 20 scripts | 1.31 s | 1.36 s | 1.0–1.5× |

- **Download**: 17.8 MB raw / ~10 MB Brotli (pyodide.asm.wasm 9.2 MB, stdlib 2.4 MB, numpy 2.8 MB,
  Pillow 1.0 MB, fontTools 1.1 MB), plus the `tools/*.py` sources. **Cold start** 3–4 s.
- **Does not run as is**: `multiprocessing.Pool` (`exportImagesPar`), threads, `subprocess`
  (ffmpeg for movies / speech). Parallel work means N workers, each with its own Pyodide
  (~3 s and ≥150 MB each).
- **Memory**: the three DATs in MEMFS + a full unpack: ~750 MB process peak; the wasm heap
  itself stays small (155 MB).
- **Estimate**: the native pipeline's single-process time × 1.3–1.5. Native times of the stages
  (this machine, `tools/setup.py --stages <one>`): extract_dats 16 s, export_images 138 s
  (2 processes, ~260 s of CPU), stitch_worldmap 2 s, make_cutouts 1 s, export_fonts 3 s,
  export_pros 52 s, export_maps 56 s, decompile_scripts 57 s, export_audio 342 s. Without audio
  and Lua that is ~330 s of CPU → **~7–8 min in one Pyodide worker, ~3 min with 4 workers**,
  plus the OPFS writes. With audio add another 7–8 min.

### (b) Port the needed stages to TypeScript (the prototype)

`src/import/` (21 files, ~170 kB source, compiled into `js/import/`, no runtime dependency):

| Module | Port of | Checked against the Python output (whole vanilla F2) |
|---|---|---|
| `dat.ts` | `dat2.py` (+ DAT1 / LZSS for Fallout 1 and the demo, fallout1-ce db.cc / lzss.cc) | F2 DATs and F1 `MASTER.DAT` (19 784 entries, 477 MB) unpack without an error |
| `frm.ts`, `images.ts`, `png.ts` | `frmpixels.py`, `exportImagesPar.py`, `pal.py` | imageMap 12 715 / 12 715 entries equal; 500 sampled sheets pixel-equal |
| `masks.ts`, `worldmap.ts`, `cutouts.ts` | `export_mask_frms.py`, `stitchWorldmap.py`, `makeCutouts.py` | pixel-equal (incl. Pillow's ellipse rasteriser) |
| `fonts.ts` | `exportFonts.py` incl. the fontTools WOFF (glyf, cmap, COLRv1/CPAL) | 10 atlases pixel-equal, JSON equal, 5 WOFF table-equal and rendering-equal in Chromium |
| `protos.ts` | `exportPRO.py`, `proto.py` | `pro.json` value- and key-order-equal (7 650 protos) |
| `lst.ts`, `gam.ts`, `endgame.ts` | `convertLST.py`, `parse_gam.py`, `convertEndgame.py` | 24 / 157 / 2 files equal |
| `maps.ts` | `fomap.py` + `setup.py export_maps` | 153 / 153 maps equal, `.images.json` set-equal |
| `audio.ts` | `acmDecoder.py`, `acmMono.py`, `convertAudio.py` | 1 382 / 1 382 WAV byte-equal |
| `importer.ts`, `worker.ts`, `opfs.ts`, `page.ts` | `setup.py` main | — |
| `swServe.ts` (+ `/sw.js`) | — (the server) | see 3 |

Timings — Node, one thread, everything in memory:

| Stage | TS (Node) | Python native |
|---|---|---|
| DAT directories (master + critter + patch000) | 0.05–0.15 s | (part of extract 16 s) |
| export_images (12 715 sheets) | 68 s | 138 s with 2 processes |
| export_pros | 5.8 s | 52 s |
| export_maps (153) | 8.6 s | 56 s |
| convert_lsts + gam + endgame | 0.3 s | ~2 s |
| fonts + worldmap + cutouts + masks | ~1.1 s | ~6 s |
| export_audio (1 382 files) | 6–9 s | 342 s |

**In the browser** (Chromium, one dedicated worker, from the three dropped DATs into OPFS,
music not dropped; complete run with every required stage plus sound effects):

| Stage | time | files | MB written |
|---|---|---|---|
| read the archive directories | 0.05–0.11 s | 30 262 entries | — |
| copy_raw | 13 s | 4 622 | 23.9 |
| export_images (+ masks) | 88–92 s | 12 716 | 242.6 |
| export_pros | 5.8 s | 1 | 2.0 |
| convert_lsts / gam / endgame | 0.5 s | 183 | 0.4 |
| export_maps | 5.3 s | 306 | 110.6 |
| export_audio (sfx; music when dropped) | 5.1 s | 1 361 | 72.4 |
| stitch_worldmap + make_cutouts + export_fonts | ~2 s | 28 | 2.2 |
| **total** | **~2 min** (123 s; 184 s on a busy machine) | ~19 200 | **~457 MB** OPFS |

Three full runs: 121 s, 123 s, 184 s (the last while other sessions loaded the CPU — export_images
133 s instead of 88 s). Music adds 21 files, ~300 MB of WAV (Python's audio/ is 380 MB with them).

Where the time goes: `copy_raw` writes 4 622 small files at ~3 ms each — the OPFS per-file cost
(open + sync access handle + close), not the bytes. `export_images` is ~70 % PNG deflate
(`CompressionStream`) and ~30 % OPFS writes. Both parallelise: the DAT `File` objects can be
posted to N workers, each takes every N-th image (no shared state but the image map, merged at
the end) — expected ~25–30 s with 4 workers.

### Comparison

| Criterion | (a) Pyodide | (b) TypeScript port |
|---|---|---|
| Import time (F2, no movies / speech / Lua) | ~7–8 min one worker, ~3 min with 4 (estimate) + OPFS | **~2 min measured** one worker; ~45 s expected with 4 |
| Import time with sound | +7–8 min | **+5 s** |
| Peak memory | ~750 MB per worker (DATs in MEMFS) | DATs read in place with `Blob.slice`; per file only its bytes (largest sheet ~50 MB) |
| Extra download | ~10 MB Brotli (17.8 MB raw), every first visit | **0** (the ~170 kB source compiles into `js/import/`, loaded only by `import.html`) |
| Movies / speech | no (subprocess / ffmpeg) | not yet; WebCodecs or a small MVE decoder later |
| Lua scripts | int2lua runs (1.0–1.5×) | **not ported**: VM backend (`.int`) instead |
| Maintenance | **one** code base: a pipeline fix lands in both | two implementations of the same converters; drift risk |
| Correctness risk | none beyond Pyodide quirks | every port checked value / pixel / byte-equal against Python on the full vanilla data |

### Recommendation

**(b) the TypeScript port**, with a parity check as the guard against drift:

1. The TS port is 3–4× faster on one core and needs no 10 MB runtime; for audio it is ~60×
   faster (the Python ACM decoder is the slowest stage of the whole pipeline).
2. The maintenance cost is real but small: the converters change rarely (the last format
   changes were the sheet grid and `actionFrame`); each port is a file of 80–850 lines.
   A `npm run importcheck` (local, needs the game data, like `parity`) runs both on the
   install and diffs the output — the Node checks of this prototype, made permanent. A change to
   `tools/*.py` then fails the check until the TS side follows.
3. Lua stays the Python pipeline's job for now: the browser import runs the VM backend, which
   both backends share (`Script`), so gameplay is the same. Porting `int2lua.py` (2 255 lines)
   is the largest single piece and can come later — or that one stage can run under Pyodide on
   demand, only when the player asks for the Lua backend (int2lua needs no numpy/Pillow:
   Pyodide core alone, ~6 MB).

Pyodide remains the fallback for any stage that is not worth porting (int2lua above).

## 3. How the engine loads from the browser storage

**Service worker** (`/sw.js` → `js/import/swServe.js`, prototype): registered by
`import.html`, scope = the site root. For a same-origin `GET` / `HEAD` under `art/`, `proto/`,
`maps/`, `lut/`, `data/`, `audio/` or `fallout2.cfg` it looks the path up in OPFS
`dh2import/<path>` (lower case) and answers from there; everything else — `js/`, `shaders/`,
the tracked `lut/color_*.json`, a file the import lacks — goes to the network unchanged.
`Last-Modified` is the import time, so `main.ts fileStamp` / `cachedJSON` and the art version
(`setArtVersion`) change after a new import exactly as after a pipeline re-run.

So **no engine code changes** (except the one prefetch below): `assetUrl()`, the `getFile*` helpers, `<img>`, CSS `url()`,
`fetch`, `new Audio`, and the synchronous XHRs of `fileCache.ts` all hit the service worker.
Verified in the prototype: `play.html` served from a checkout with **no** `art/`, `proto/`,
`maps/`, `data/`, `audio/` loads its interface art, texts, `.lst` tables, `gvars.json`, fonts
and the map from OPFS (network log: those requests answered by the worker, `X-DH2-Import: 1`).

Limits of the service worker way:
- **Synchronous XHRs bypass the service worker in Chromium** (tested: `open(…, false)` on a file
  the worker serves returns the plain server's 404). The engine already loads almost everything
  asynchronously first (`fileCache.ts prefetchAssets`, `map/prefetch.ts`, code_quality Q13); in the
  test the only blocking request was `data/scripts/obj_dude.int` after the Lua → VM fallback
  (the boot prefetch had asked for the `.lua`). Fixed in `main.ts` (the `.int` is prefetched when the
  backend falls back). Any other synchronous read would fail under the import: `npm run smoke` with
  `SMOKE_SYNC_XHR=1` counting **0** blocking requests is the condition — worth a CI-style check
  per map (`storycrawl`) before the import ships.
- A hard reload (Shift+F5) bypasses the worker for that load. The engine then sees the plain
  server. A one-line check in `play.html` (`navigator.serviceWorker.controller` missing while an
  import exists → `location.reload()`) closes that; not done in the prototype.
- The first visit of `play.html` must come after the worker is installed (it is, once
  `import.html` ran; `clients.claim()` takes over open pages).
- Private browsing / storage eviction: the page asks `navigator.storage.persist()`. Quota is
  ample (Chrome: 6.4 GB in the test profile; the import needs ~0.5 GB, ~0.8 GB with music).

**Alternative: a resolver in `assetUrl()`** (`blob:` URLs from OPFS). Rejected: `assetUrl` is
synchronous while OPFS is async, so every asset would need a pre-built path → blob URL table
(~19 000 entries) before boot; the synchronous `getFile*` XHRs cannot read OPFS at all; CSS
`url()` in `ui.css` would need rewriting like `overrideStylesheets`. The service worker needs
none of that.

## 4. Prototype

- `import.html` — drop zone (files or the whole install folder; `.dat` files sorted in CE load
  order, `f2_res.dat` / `sfall.dat` skipped as in `setup.py`, `sound/music/*.acm` and loose
  `data/**` files laid over the archives as CE's data folder), options (sound, a map subset),
  progress, timings, storage use, "Delete the import", "Play".
- Test aid: `import.html#src=<url>,<url>&autostart` fetches same-origin files instead of a drop
  (the automated browser cannot drop files). Used with a local junction to the install, never
  committed.
- Fallout 1 / the demo: `dat.ts` reads DAT1; the stages are F2's. A `dh1` / `dh1demo` profile
  import needs the DH1 output layout (`games/dh1/…`, `wiki/dh1_plan.md`) — the demo was not the
  prototype target because `dh1demo` still needs the full Fallout 1 data
  (branch `claude/fallout-1-integration-plan-91b292`, 2026-12-17) and no `Falldemo.dat` was at hand.

## 5. Effort for the full feature

| Step | Effort |
|---|---|
| Parallel image stage (N workers) + batched OPFS writes | 0.5 day |
| `npm run importcheck` (TS vs Python output on the install; local like `parity`) | 0.5 day (the agent check scripts exist) |
| `play.html` guard for a hard reload; link to `import.html` from the main menu when nothing is installed | 0.5 day |
| Mods (`build_mods`: a mod `.dat` → `mods/<name>/` + manifest) | 1 day |
| DH1 / `dh1demo` output layout and profile switch on the import page | 1–2 days (after the DH1 branch lands) |
| Movies (MVE → WebM) and speech (ACM → MP3/WAV): WebCodecs `AudioEncoder`/`VideoEncoder` + an MVE decoder port | 3–5 days (optional; speech as WAV is easy: `audio.ts` already decodes ACM) |
| Lua: int2lua under Pyodide on demand, or a TS port | 1 day (Pyodide) / 5+ days (port) |

The `src/import/` modules import no game or DOM code (they run in a worker and in Node), so
they fall under `npm run cycles` and the lint ratchet like the rest of `src/`.
