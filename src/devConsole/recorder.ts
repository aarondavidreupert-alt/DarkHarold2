// Action recorder (DH2 test tooling, no CE equivalent; README → "Action Recorder",
// wiki/autocrawler.md → "Replay"). Registered for every page load, like exportSave().
//
// With [dh2] record_actions=1 (the default) it runs all the time: a piece of recording starts at
// every save load and every save (its `parent` is that save) and at NEW GAME (with a snapshot of
// the first map), and every save stores the piece up to that moment (`save.recording`). So each
// save knows how the player got there from the save made or loaded before, and the chain of
// parents goes back to NEW GAME — the timeline of the game being played.
//
//   recordingStatus()           what is being recorded now
//   startRecording()            a piece from a snapshot of the game now (reloaded at once), also
//                               with record_actions=0; startRecording({ seed: 7 }) chooses the seed
//   stopRecording()             end the current piece (it becomes __recording); the next load or
//                               NEW GAME starts a new one (record_actions=1)
//   exportRecording()           download __recording as .dh2rec.json.gz ({ gzip: false }: .json;
//                               { save: 'name' }: a save's piece, with its parent save packed in)
//   importRecording()           pick a file, .gz or .json (or importRecording('url'))
//   replayRecording()           replay __recording (or the one passed) and report divergences
//   replaySave('name')          replay a save's piece: load its parent save, replay, compare with it
//   replayHistory('name')       the save's whole history (it carries every piece back to the
//                               chain's start), oldest first
//   replaySinceStart()          the game being played, from its start (NEW GAME or the chain's
//                               oldest save) up to now
//   replaySinceSave()           the game being played since its last save or load
//   replayFromSave('name' | 3)  the game being played since one of its saves: a name (the newest
//                               save of that name in this game) or the slot number in the save window
//   downloadReplayReport()      the last replay's report as JSON
//   __recording                 the current piece, else the last one stopped or imported
//
// The hooks are in src/actionLog.ts (recordAction(), called from the input paths); this module is
// the sink that turns each action into a RecordedEntry (src/autocrawler/recording.ts).

import { gameNow } from '../frameClock.js'
import {
    addGameLoadedListener,
    addMapReadyListener,
    addNewGameListener,
    addReplayStartListener,
    isReplaying,
    setActionSink,
    setFrameListener,
    setSaveRecordingProvider,
    type ActionEntry,
    type SaveRef,
} from '../actionLog.js'
import { getLastReplayReport, loadSnapshot, runReplay, type ReplayOptions, type ReplayReport } from '../autocrawler.js'
import {
    encodeFrameTime,
    historyPieces,
    isSaveHistory,
    packJson,
    type SaveHistory,
    entrySeed,
    gvarDelta,
    gvarHash,
    gvarSnapshot,
    isRecording,
    ObjectLabels,
    playerTile,
    RECORDING_FORMAT,
    RECORDING_VERSION,
    type RecordedEntry,
    type Recording,
} from '../autocrawler/recording.js'
import { Config } from '../config.js'
import { resetLoopSchedule } from '../gameTick.js'
import globalState from '../globalState.js'
import { dbg } from '../logger.js'
import { Obj } from '../object.js'
import { randomDraws, randomSeedAction } from '../random.js'
import { gatherSaveData, saveList, type SaveGame } from '../saveload.js'
import { uiState } from '../state/uiState.js'
import { world } from '../state/world.js'
import { UIMode } from '../uiMode.js'
import { getPlayerWorldPos } from '../worldmap/Worldmap.js'
import { formatKB } from './gameSize.js'

// console commands are free-form globals
const devWindow = window as unknown as Record<string, unknown>

let current: Recording | null = null // the piece being recorded
let last: Recording | null = null // the last one stopped or imported
const labels = new ObjectLabels()
let frameCount = 0 // frames since the start
let startMs = 0
let lastFrameTenths = 0 // the last frame's time since the start in 0.1 ms, rounded (no drift in the sum)
let frameTimes: string[] = []
const FRAME_CHUNK = 4096
let frameChunk = ''
let lastGvars: { [index: string]: number } = {}
let lastMap = ''
let lastElevation = -1
let lastDraws = 0
// what starts the next piece: startRecording()'s snapshot (at the end of its load), NEW GAME (once
// its first map is in)
let pendingManual: { start: SaveGame; seed?: number } | null = null
let pendingNewGame = false
// every piece before the current one, back to the chain's start (what a save stores as `history`)
let history: SaveHistory = { chunks: [], count: 0, minutes: 0 }

// entries that don't reseed the RNG: map loads (reseeded when the load ends, below), and a
// Move Items quantity / timer (asked for inside an action that already reseeded)
const NO_RESEED = new Set(['map', 'amount', 'timer'])

function onFrame(): void {
    const now = Math.round((gameNow() - startMs) * 10) // the frame's time, as the logic reads it
    frameChunk += encodeFrameTime(now - lastFrameTenths)
    lastFrameTenths = now
    frameCount++
    if (frameChunk.length >= FRAME_CHUNK) {
        frameTimes.push(frameChunk)
        frameChunk = ''
    }
}

function makeEntry(t: string): RecordedEntry {
    const rec = current!
    const entry: RecordedEntry = {
        t,
        ms: Math.round(performance.now() - startMs),
        f: frameCount,
        k: world.gameTickTime - rec.startTick,
        pl: playerTile(),
    }
    const map = world.gMap?.name ?? ''
    if (map !== lastMap) {
        entry.mp = lastMap = map
    }
    const elevation = world.currentElevation
    if (elevation !== lastElevation) {
        entry.el = lastElevation = elevation
    }
    const gvars = gvarSnapshot()
    const delta = gvarDelta(lastGvars, gvars)
    if (delta) {
        entry.gv = delta
    }
    lastGvars = gvars
    if (world.inCombat) {
        entry.cb = 1
    }
    const draws = randomDraws - lastDraws
    if (draws) {
        entry.rn = draws
    }
    // on the world map: where the party is (the replay waits for it, travel runs on real time)
    if (uiState.uiMode === UIMode.worldMap) {
        const pos = getPlayerWorldPos()
        if (pos) {
            entry.wx = Math.round(pos.x)
            entry.wy = Math.round(pos.y)
        }
    }
    return entry
}

function push(entry: RecordedEntry): RecordedEntry {
    const rec = current!
    rec.entries.push(entry)
    if (!NO_RESEED.has(entry.t)) {
        randomSeedAction(entrySeed(rec.seed, rec.entries.length - 1))
    }
    lastDraws = randomDraws
    return entry
}

/** The sink behind recordAction(): objects become labels, items their PID. */
function sink(action: ActionEntry): ActionEntry | null {
    if (!current || isReplaying()) {
        return null
    }
    const entry = makeEntry(action.t)
    for (const key of Object.keys(action)) {
        const v = action[key]
        if (key === 't' || v === undefined) {
            continue
        }
        if (key === 'o') {
            entry.o = v instanceof Obj ? labels.label(v) : null
        } else if (key === 'item') {
            entry.ip = v instanceof Obj ? v.pid : null
        } else {
            entry[key] = v
        }
    }
    return push(entry)
}

// ─── Pieces ─────────────────────────────────────────────────────────────────

function snapshotNow(name: string): SaveGame {
    const start = JSON.parse(JSON.stringify(gatherSaveData(name))) as SaveGame
    delete start.screenshot
    delete start.id
    return start
}

/** Start a piece here and now (the game must be running: the end of a load, a NEW GAME's map). */
function beginPiece(
    origin: 'load' | 'save' | 'newGame' | 'manual',
    from: { start?: SaveGame; parent?: SaveRef },
    seed?: number,
    before: SaveHistory = { chunks: [], count: 0, minutes: 0 },
): void {
    const s = seed ?? (Date.now() % 0x7ffffffe) + 1
    history = before
    current = {
        format: RECORDING_FORMAT,
        version: RECORDING_VERSION,
        created: new Date().toISOString(),
        backend: Config.scripting.backend,
        seed: s,
        origin,
        ...from,
        startTick: world.gameTickTime,
        frames: '',
        entries: [],
    }
    frameCount = 0
    frameTimes = []
    frameChunk = ''
    startMs = performance.now()
    lastFrameTenths = 0
    labels.reset()
    lastGvars = gvarSnapshot()
    lastMap = world.gMap?.name ?? ''
    lastElevation = world.currentElevation
    randomSeedAction(entrySeed(s, -1))
    resetLoopSchedule() // the replay restarts the loop's schedule at the same point
    lastDraws = randomDraws
    setActionSink(sink)
    setFrameListener(onFrame)
    dbg('saveload', `[Recorder] recording (${origin}) from ${lastMap}, seed ${s}`)
}

/** The current piece as it stands, with its end state (what a save stores, or stopRecording). */
export function pieceSoFar(): Recording | null {
    const rec = current
    if (!rec) {
        return null
    }
    return {
        ...rec,
        entries: rec.entries.slice(),
        frames: frameTimes.join('') + frameChunk,
        end: {
            ms: Math.round(performance.now() - startMs),
            f: frameCount,
            k: world.gameTickTime - rec.startTick,
            mp: world.gMap?.name ?? '',
            el: world.currentElevation,
            pl: playerTile(),
            gvHash: gvarHash(gvarSnapshot()),
        },
    }
}

function endPiece(): Recording | null {
    const rec = pieceSoFar()
    setActionSink(null)
    setFrameListener(null)
    current = null
    if (rec) {
        last = rec
    }
    return rec
}

/** A map finished loading: its objects get their labels, and the RNG its seed for the load. */
function onMapReady(): void {
    if (pendingNewGame && !isReplaying()) {
        // NEW GAME's first map: start once its map_enter procs ran (the load callback runs right
        // after this notification, before the next frame)
        pendingNewGame = false
        queueMicrotask(() => {
            if (Config.engine.recordActions && !current && !isReplaying()) {
                beginPiece('newGame', { start: snapshotNow('new game') })
            }
        })
        return
    }
    if (!current || isReplaying()) {
        return
    }
    labels.reset()
    const entry = makeEntry('map')
    entry.mp = lastMap = world.gMap?.name ?? ''
    entry.el = lastElevation = world.currentElevation
    push(entry)
    randomSeedAction(entrySeed(current.seed, current.entries.length - 1))
    lastDraws = randomDraws
}

/** A save finished loading: a new piece starts here (its parent is that save). */
function onGameLoaded(ref: SaveRef, loaded?: Record<string, unknown>): void {
    if (isReplaying()) {
        return
    }
    if (current) {
        endPiece()
    }
    if (pendingManual) {
        const { start, seed } = pendingManual
        pendingManual = null
        beginPiece('manual', { start }, seed)
    } else if (Config.engine.recordActions) {
        beginPiece('load', { parent: { name: ref.name, timestamp: ref.timestamp } }, undefined, historyAfter(loaded))
    }
}

/** The history a piece starting at `loaded` continues: the save's own history plus its piece (or,
 *  for a save without one, the save itself as the chain's start). The new piece is compressed in
 *  the background; a save made before that stores it as `pending`. */
function historyAfter(loaded: Record<string, unknown> | undefined): SaveHistory {
    if (!loaded) {
        return { chunks: [], count: 0, minutes: 0 }
    }
    const save = loaded as unknown as SaveGame
    const base: SaveHistory = isSaveHistory(save.history) ? save.history : { chunks: [], count: 0, minutes: 0 }
    const piece = save.recording && isRecording(save.recording) ? save.recording : rootPiece(save)
    const h: SaveHistory = {
        chunks: base.chunks.slice(),
        pending: [...(base.pending ?? []), piece],
        count: base.count + 1,
        minutes: base.minutes + (piece.end?.ms ?? 0) / 60000,
    }
    const toPack = h.pending!
    void packJson(toPack).then((chunk) => {
        if (h.pending === toPack) {
            h.chunks.push(chunk)
            h.pending = undefined
        }
    })
    return h
}

/** A save loaded without a recording (older, or made with record_actions=0) starts the chain: a piece
 *  with no actions whose start is the save itself, and whose end is the game as the load left it
 *  (after the load procedures — where the next piece starts; called at the end of the load). */
function rootPiece(save: SaveGame): Recording {
    const start: SaveGame = { ...save }
    delete start.id
    delete start.screenshot
    delete start.recording
    delete start.history
    return {
        format: RECORDING_FORMAT,
        version: RECORDING_VERSION,
        created: new Date(save.timestamp).toISOString(),
        backend: Config.scripting.backend,
        seed: 1,
        origin: 'load',
        start,
        startTick: save.gameTickTime ?? 0,
        frames: '',
        entries: [],
        end: {
            ms: 0,
            f: 0,
            k: 0,
            mp: world.gMap?.name ?? save.currentMap,
            el: world.currentElevation,
            pl: playerTile(),
            gvHash: gvarHash(gvarSnapshot()),
        },
    }
}

/** The history as a save stores it (none before the chain has more than this piece). */
function historyForSave(): SaveHistory | undefined {
    if (history.count === 0) {
        return undefined
    }
    return {
        chunks: history.chunks.slice(),
        ...(history.pending ? { pending: history.pending.slice() } : {}),
        count: history.count,
        minutes: Math.round(history.minutes * 10) / 10,
    }
}

/** Make `rec` the current __recording (an imported bug report's piece). */
export function setLastRecording(rec: Recording): void {
    last = rec
}

function onNewGame(): void {
    if (current) {
        endPiece()
    }
    pendingNewGame = Config.engine.recordActions
}

// ─── Saves ──────────────────────────────────────────────────────────────────

function listSaves(): Promise<SaveGame[]> {
    return new Promise((resolve) => saveList(resolve))
}

/** A save: the newest (no argument), the newest with that name, or that id. */
export async function findSave(which?: string | number): Promise<SaveGame | undefined> {
    const saves = await listSaves()
    const pool =
        which === undefined
            ? saves
            : typeof which === 'number'
              ? saves.filter((s) => s.id === which)
              : saves.filter((s) => s.name === which)
    return pool.reduce<SaveGame | undefined>((a, b) => (!a || b.timestamp > a.timestamp ? b : a), undefined)
}

export async function findSaveByRef(ref: SaveRef): Promise<SaveGame | undefined> {
    return (await listSaves()).find((s) => s.name === ref.name && s.timestamp === ref.timestamp)
}

/** A piece ready to replay: its own start, or its parent save as the start. */
export async function withStart(rec: Recording): Promise<Recording | null> {
    if (rec.start) {
        return rec
    }
    const parent = rec.parent ? await findSaveByRef(rec.parent) : undefined
    if (!parent) {
        console.log(
            `[Recorder] the parent save '${rec.parent?.name}' (${new Date(rec.parent?.timestamp ?? 0).toLocaleString()}) ` +
                'is not in this browser (overwritten, deleted, or on another machine: exportRecording({ save }) packs it in)',
        )
        return null
    }
    const start: SaveGame = { ...parent }
    delete start.id
    delete start.recording
    delete start.history
    return { ...rec, start }
}

// ─── Commands ───────────────────────────────────────────────────────────────

function describe(rec: Recording): string {
    const minutes = (rec.end?.ms ?? 0) / 60000
    const from = rec.parent
        ? `save '${rec.parent.name}' (${new Date(rec.parent.timestamp).toLocaleString()})`
        : rec.origin === 'newGame'
          ? 'NEW GAME'
          : `a snapshot (${rec.start?.currentMap ?? '?'})`
    return `${rec.entries.length} entries, ${minutes.toFixed(1)} min, from ${from}, ${formatKB(JSON.stringify(rec).length)}`
}

function recordingStatus(): Recording | null {
    const rec = pieceSoFar()
    if (!rec) {
        console.log(
            `[Recorder] not recording (record_actions=${Config.engine.recordActions ? 1 : 0}; ` +
                'the next load / NEW GAME starts a piece, or startRecording())',
        )
        return null
    }
    console.log(`[Recorder] recording: ${describe(rec)}`)
    return rec
}

async function startRecording(options: { seed?: number } = {}): Promise<boolean> {
    if (!world.gMap || !world.player || globalState.isLoading || world.inCombat) {
        console.log('[Recorder] start a game first (and not in combat or while a map loads)')
        return false
    }
    if (current) {
        endPiece()
    }
    // the start is a load of the game as it is, so a replay starts from the very same load
    pendingManual = { start: snapshotNow('recording start'), seed: options.seed }
    if (!(await loadSnapshot(pendingManual.start)) || !current) {
        pendingManual = null
        console.log('[Recorder] the snapshot did not load')
        return false
    }
    console.log(`[Recorder] recording from ${lastMap} (seed ${current.seed}); stopRecording() to stop`)
    return true
}

function stopRecording(): Recording | null {
    const rec = endPiece()
    if (!rec) {
        console.log('[Recorder] not recording')
        return null
    }
    const bytes = JSON.stringify(rec).length
    const snapshot = rec.start ? JSON.stringify(rec.start).length : 0
    const minutes = (rec.end?.ms ?? 0) / 60000
    const perHour = minutes > 0 ? Math.round(((bytes - snapshot) / minutes) * 60) : 0
    console.log(
        `[Recorder] ${describe(rec)} (snapshot ${formatKB(snapshot)}, actions ~${formatKB(perHour)} per hour, ` +
            'before gzip); exportRecording() to save it',
    )
    return rec
}

/** Download a recording: gzip by default (a start snapshot is most of it and packs ~20:1),
 *  `{ gzip: false }` for plain JSON, `{ save }` a save's piece with its parent save packed in. */
async function exportRecording(
    options: { gzip?: boolean; recording?: Recording; save?: string | number } = {},
): Promise<void> {
    let rec: Recording | null = options.recording ?? null
    if (options.save !== undefined) {
        const save = await findSave(options.save)
        if (!save?.recording || !isRecording(save.recording)) {
            console.log(`[Recorder] save ${JSON.stringify(options.save)} has no recording`)
            return
        }
        rec = await withStart(save.recording)
    } else if (!rec) {
        rec = last
        if (rec?.parent && !rec.start) {
            rec = await withStart(rec)
        }
    }
    if (!rec) {
        console.log('[Recorder] nothing to export (stopRecording() first, or { save: name })')
        return
    }
    const gzip = options.gzip !== false
    let blob = new Blob([JSON.stringify(rec)], { type: 'application/json' })
    if (gzip) {
        blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob()
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const map = rec.start?.currentMap ?? 'recording'
    a.download = `${map}_${rec.created.replace(/[:.]/g, '-')}.dh2rec.json${gzip ? '.gz' : ''}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    console.log(`[Recorder] exported ${rec.entries.length} entries (${formatKB(blob.size)}) as ${a.download}`)
}

/** A recording file's text: gzip (by its magic bytes) or plain JSON. */
async function recordingText(data: Blob): Promise<string> {
    const head = new Uint8Array(await data.slice(0, 2).arrayBuffer())
    if (head[0] !== 0x1f || head[1] !== 0x8b) {
        return data.text()
    }
    return new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

function download(data: unknown, name: string): void {
    if (!data) {
        console.log('[Recorder] nothing to download')
        return
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function pickFile(): Promise<Blob> {
    return new Promise((resolve, reject) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = '.json,.gz,application/json,application/gzip'
        input.onchange = () => {
            const file = input.files?.[0]
            if (!file) {
                reject(new Error('no file chosen'))
            } else {
                resolve(file)
            }
        }
        input.click()
    })
}

async function importRecording(url?: string): Promise<Recording | null> {
    let data: Blob
    if (url) {
        const response = await fetch(url, { cache: 'no-cache' })
        if (!response.ok) {
            console.log(`[Recorder] ${url}: HTTP ${response.status}`)
            return null
        }
        data = await response.blob()
    } else {
        data = await pickFile()
    }
    const rec: unknown = JSON.parse(await recordingText(data))
    if (!isRecording(rec)) {
        console.log('[Recorder] not a DarkHarold2 recording')
        return null
    }
    last = rec
    console.log(`[Recorder] imported ${describe(rec)}; replayRecording() to replay`)
    return rec
}

async function replayRecording(
    rec: Recording | null = last,
    options: ReplayOptions = {},
): Promise<ReplayReport | null> {
    if (!rec) {
        console.log('[Recorder] nothing to replay: importRecording() first, or replaySave()')
        return null
    }
    const ready = await withStart(rec)
    if (!ready) {
        return null
    }
    const report = await runReplay(ready, options)
    dbg('script', '[Recorder] replay report', report)
    return report
}

/** Replay the piece a save carries: load its parent save, replay, compare with the save. */
async function replaySave(which?: string | number, options: ReplayOptions = {}): Promise<ReplayReport | null> {
    const save = await findSave(which)
    if (!save) {
        console.log(`[Recorder] no save ${which === undefined ? '' : JSON.stringify(which)}`)
        return null
    }
    if (!save.recording || !isRecording(save.recording)) {
        console.log(`[Recorder] save '${save.name}' has no recording (record_actions was off, or an older save)`)
        return null
    }
    console.log(`[Recorder] replaying save '${save.name}': ${describe(save.recording)}`)
    return replayRecording(save.recording, options)
}

/** A save's whole history, oldest piece first, from the save alone: its `history` and its own
 *  piece. Each piece starts from its own snapshot, else its real parent save while it is still
 *  stored (`{ useSaves: false }`: never), else the state the replay of the piece before ended in —
 *  as if that moment had been saved and loaded. */
async function replayHistory(
    which?: string | number,
    options: ReplayOptions & { useSaves?: boolean } = {},
): Promise<ReplayReport[]> {
    const save = await findSave(which)
    if (!save) {
        console.log(`[Recorder] no save ${which === undefined ? '' : JSON.stringify(which)}`)
        return []
    }
    const pieces = await historyPieces(isSaveHistory(save.history) ? save.history : undefined)
    if (save.recording && isRecording(save.recording)) {
        pieces.push(save.recording)
    }
    if (pieces.length === 0) {
        console.log(`[Recorder] save '${save.name}' has no recorded history`)
        return []
    }
    return replayPieces(pieces, options, `history of '${save.name}'`)
}

/** Replay pieces one after the other, oldest first. Each starts from its own snapshot, else its
 *  real parent save while it is still stored (`{ useSaves: false }`: never), else the state the
 *  replay of the piece before ended in — as if that moment had been saved and loaded. */
async function replayPieces(
    pieces: Recording[],
    options: ReplayOptions & { useSaves?: boolean },
    what: string,
): Promise<ReplayReport[]> {
    const reports: ReplayReport[] = []
    let replayed: SaveGame | null = null // the state the last piece's replay ended in
    for (let i = 0; i < pieces.length; i++) {
        const piece = pieces[i]
        let rec: Recording | null = null
        let from = 'its snapshot'
        if (piece.start) {
            rec = piece
        } else {
            const real = options.useSaves !== false && piece.parent ? await findSaveByRef(piece.parent) : undefined
            if (real) {
                rec = await withStart(piece)
                from = `save '${real.name}'`
            } else if (replayed) {
                rec = { ...piece, start: replayed }
                from = 'the replayed state'
            }
        }
        if (!rec) {
            console.log(
                `[Recorder] ${what} ${i + 1}/${pieces.length}: no start (its parent save is gone, nothing replayed before)`,
            )
            break
        }
        console.log(`[Recorder] ${what} ${i + 1}/${pieces.length}: ${describe(piece)}, from ${from}`)
        const report = await runReplay(rec, options)
        reports.push(report)
        // what the next piece's parent save held: a chain's start with no actions is that save
        // itself (its replay ran the load procedures on top); else the game at the end of this
        // piece, the moment that save was made
        replayed =
            piece.entries.length === 0 && piece.start ? piece.start : snapshotNow(piece.parent?.name ?? 'replayed')
        if (options.stopOnDivergence && report.firstDivergence) {
            break
        }
    }
    const diverging = reports.filter((r) => r.divergences.length > 0).length
    console.log(`[Recorder] ${what}: ${reports.length}/${pieces.length} pieces replayed, ${diverging} with divergences`)
    return reports
}

// ─── The game being played ──────────────────────────────────────────────────

/** The timeline of the game being played, oldest piece first: its history and the piece so far. */
async function timeline(): Promise<Recording[]> {
    const pieces = await historyPieces(historyForSave())
    const now = pieceSoFar()
    if (now) {
        pieces.push(now)
    }
    if (pieces.length === 0) {
        console.log('[Recorder] nothing recorded in this game (record_actions=0, or a replay ran since)')
    }
    return pieces
}

/** Where a save is in the timeline: the piece that starts from it (-1: not in this game). */
function pieceFrom(pieces: Recording[], save: SaveGame): number {
    for (let i = pieces.length - 1; i >= 0; i--) {
        const ref = pieces[i].parent
        if (ref && ref.name === save.name && ref.timestamp === save.timestamp) {
            return i
        }
    }
    return -1
}

/** The game being played from its start (NEW GAME, or the oldest save of its chain) up to now. */
async function replaySinceStart(options: ReplayOptions & { useSaves?: boolean } = {}): Promise<ReplayReport[]> {
    const pieces = await timeline()
    return pieces.length ? replayPieces(pieces, options, 'since start') : []
}

/** The game being played since its last save or load. */
async function replaySinceSave(options: ReplayOptions = {}): Promise<ReplayReport[]> {
    const pieces = await timeline()
    const now = pieces[pieces.length - 1]
    if (!now) {
        return []
    }
    const from = now.parent ? `save '${now.parent.name}'` : 'the start (no save yet)'
    return replayPieces([now], options, `since ${from}`)
}

/** The game being played since one of its saves: `'name'` (the newest save of that name in this
 *  game) or its slot number in the save window (1 = the top). */
async function replayFromSave(
    which: string | number,
    options: ReplayOptions & { useSaves?: boolean } = {},
): Promise<ReplayReport[]> {
    const pieces = await timeline()
    if (!pieces.length) {
        return []
    }
    const saves = await listSaves()
    let save: SaveGame | undefined
    let at = -1
    if (typeof which === 'number') {
        // the save window lists the saves by id (uiSaveLoad.ts)
        save = saves.slice().sort((x, y) => (x.id ?? 0) - (y.id ?? 0))[which - 1]
        at = save ? pieceFrom(pieces, save) : -1
    } else {
        for (const s of saves.filter((x) => x.name === which)) {
            const i = pieceFrom(pieces, s)
            if (i > at) {
                save = s
                at = i
            }
        }
        save ??= saves.find((x) => x.name === which)
    }
    if (!save) {
        console.log(`[Recorder] no save ${JSON.stringify(which)}`)
        return []
    }
    if (at < 0) {
        console.log(
            `[Recorder] save '${save.name}' (${new Date(save.timestamp).toLocaleString()}) is not in the timeline ` +
                'of the game being played (another game, a branch left by a load, or made before saves started ' +
                'pieces of their own)',
        )
        return []
    }
    return replayPieces(pieces.slice(at), options, `from save '${save.name}'`)
}

export function registerRecorderCommands(): void {
    // the recorder itself: always listening; it records while record_actions=1 or after startRecording()
    addGameLoadedListener(onGameLoaded)
    addNewGameListener(onNewGame)
    addMapReadyListener(onMapReady)
    addReplayStartListener(() => {
        if (current) {
            endPiece() // the replay replaces this game
        }
    })
    setSaveRecordingProvider((saving) => {
        const piece = pieceSoFar()
        if (!piece) {
            return null
        }
        const h = historyForSave()
        if (saving && Config.engine.recordActions && !isReplaying()) {
            // the game goes on from this save as from a load: a new piece starts here, so every
            // save is a point a replay can start from (replayFromSave)
            endPiece()
            const saved = { recording: piece, ...(h ? { history: h } : {}) }
            beginPiece('save', { parent: saving }, undefined, historyAfter(saved as unknown as Record<string, unknown>))
        }
        return {
            recording: piece as unknown as Record<string, unknown>,
            ...(h ? { history: h as unknown as Record<string, unknown> } : {}),
        }
    })

    devWindow.recordingStatus = recordingStatus
    devWindow.startRecording = startRecording
    devWindow.stopRecording = stopRecording
    devWindow.exportRecording = exportRecording
    devWindow.importRecording = importRecording
    devWindow.replayRecording = replayRecording
    devWindow.replaySave = replaySave
    devWindow.replayHistory = replayHistory
    devWindow.replaySinceStart = replaySinceStart
    devWindow.replaySinceSave = replaySinceSave
    devWindow.replayFromSave = replayFromSave
    devWindow.downloadReplayReport = () => download(getLastReplayReport(), `replay_${Date.now()}.json`)
    Object.defineProperty(window, '__recording', { get: () => pieceSoFar() ?? last, configurable: true })
}
