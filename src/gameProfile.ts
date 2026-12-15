// The game this page runs: DH2 (Fallout 2, the default) or DH1 (Fallout 1 on the same
// engine, wiki/dh1_plan.md). play.html#game=dh1 picks DH1 for the page load; the query
// string stays the ?<map> shortcut (init.ts), e.g. play.html?v13ent#game=dh1.
//
// DH1's converted data is under games/dh1/ in the same layout as DH2's in the project root
// (tools/setup.py --game dh1): gamePath() puts that folder in front of a game-data path, and
// modAssets.ts assetUrl applies it to every asset load. The engine's own files (js/, shaders/,
// lib/, ui.css, lut/color*.json) stay shared. Browser storage gets a name per game
// (gameStorageName), so DH1's saves, caches and automaps never mix with DH2's.
//
// DH1 demo (dh1demo, play.html#game=dh1demo): the 1997 Fallout demo (Scrapheap, Max Stone) as a game
// of its own: Fallout 1's rules (isDh1), its own saves and storage, DH1's converted data with the
// demo's own files over it - games/dh1demo/manifest.json lists them, laid over games/dh1/ like a
// mod (modAssets.ts initModAssets, overlayRoot). tools/setup.py --game dh1demo builds it.
//
// No game or DOM imports: loaded by the unit tests in Node (location is absent there: DH2).

export type GameId = 'dh2' | 'dh1' | 'dh1demo'

/** The folder of each game's converted data, '' = the project root. */
export const GAME_ROOTS: { readonly [id in GameId]: string } = { dh2: '', dh1: 'games/dh1/', dh1demo: 'games/dh1/' }

/** A game's own files over its GAME_ROOTS data (with a manifest.json as a mod folder has), or null. */
const OVERLAY_ROOTS: { readonly [id in GameId]: string | null } = { dh2: null, dh1: null, dh1demo: 'games/dh1demo/' }

/** play.html#game=dh1 (also #dev&game=dh1): DH1; #game=dh1demo: the DH1 demo; anything else DH2. */
export function gameFromHash(hash: string): GameId {
    const m = /(?:^#|&)game=(dh1|dh1demo)(?:&|$)/.exec(hash)
    return m ? (m[1] as GameId) : 'dh2'
}

let current: GameId = typeof location !== 'undefined' ? gameFromHash(location.hash) : 'dh2'

/** The game this page runs. */
export function game(): GameId {
    return current
}

/** Fallout 1's game: DH1 or the DH1 demo, which plays by the same rules. */
export function isDh1(): boolean {
    return current === 'dh1' || current === 'dh1demo'
}

/** The current game's own folder over its data (OVERLAY_ROOTS), or null. */
export function overlayRoot(): string | null {
    return OVERLAY_ROOTS[current]
}

/** For the unit tests: run as another game. */
export function setGame(id: GameId): void {
    current = id
}

// The paths that are game data (written by the pipeline from the user's install): the rest
// of the project (engine code, shaders, ui.css, the committed lut/color*.json) is shared.
const GAME_DATA =
    /^(?:art|proto|maps|data|audio|mods)\/|^lut\/(?:lst|pro)\/|^lut\/(?:endgame|enddeath|criticalTables)\.json(?:\?|$)|^fallout\.cfg(?:\?|$)/i

/** `path` in the current game's data folder: unchanged for DH2 and for shared files. */
export function gamePath(path: string): string {
    const root = GAME_ROOTS[current]
    return root === '' || !GAME_DATA.test(path) ? path : root + path
}

/** A browser storage name (IndexedDB database, localStorage key) of the current game:
 *  DH2 keeps its existing names, DH1 gets "<name>-dh1". */
export function gameStorageName(name: string): string {
    return current === 'dh2' ? name : `${name}-${current}`
}

/** The map a new game starts on: CE main.cc main_load_new("V13Ent.map") in Fallout 1
 *  (fallout1-ce), "artemple.map" in Fallout 2 (fallout2-ce main.cc); the 1997 demo's only map is
 *  Scrapheap (junkdemo.map, the header's map script JunkDemo, "Map Script for Junkdemo.Map"). */
export function startMapName(): string {
    return current === 'dh1demo' ? 'junkdemo' : current === 'dh1' ? 'v13ent' : 'artemple'
}
