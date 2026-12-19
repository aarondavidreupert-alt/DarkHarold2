/*
Copyright 2017 darkf

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

import { notifyGameLoaded, notifyMapReady, recordAction, recordingForSave } from './actionLog.js'
import { restoreAutomap, SavedAutomap, serializeAutomap } from './automapData.js'
import { killCounts } from './critter.js'
import { SCREEN_HEIGHT, SCREEN_WIDTH } from './renderer.js'
import { ensureCycleMask } from './images.js'
import { restoreRadiationEvent } from './radiation.js'
import { StatSet, SkillSet } from './char.js'
import { Point } from './geometry.js'
import globalState from './globalState.js'
import { world } from './state/world.js'
import { uiState } from './state/uiState.js'
import { getMapInfoById, mapIndexOf } from './data.js'
import { services } from './state/services.js'
import { assets } from './state/assets.js'
import { gameStorageName } from './gameProfile.js'
import { heart } from './heart.js'
import { dbg, dbgWarn } from './logger.js'
import type { EventLogEntry } from './eventlog.types.js'
import { SerializedMap } from './map.js'
import {
    Critter,
    deserializeObj,
    PROTO_ID_LIT_FLARE,
    scheduleExplosion,
    scheduleFlareBurnOut,
    SerializedObj,
} from './object.js'
import { refreshStealthState, scheduleTrickle } from './miscItem.js'
import * as Scripting from './scripting.js'
import { scheduleSneakEvent, sneakClear, serializeSkillUsage, deserializeSkillUsage } from './skillUse.js'
import { restoreDrugEvent } from './drugs.js'
import { drawHP, drawAC, uiDrawWeapon } from './hudRefresh.js'
import { getFileJSON } from './util.js'
import { Config } from './config.js'
import { uiLog } from './messageLog.js'
import { scriptSetupDifferences, scriptSetupOf, type ScriptSetup } from './scriptSetup.js'
import { gameReset } from './gameReset.js'
import * as Worldmap from './worldmap.js'
import { isDh1 } from './gameProfile.js'
import type { F1WorldState } from './worldmap/fo1/rules.js'
import { f1WorldLoad, f1WorldSave } from './worldmap/fo1/travel.js'
import { beginMapFade, endMapFade } from './mapFade.js'
import { deserializeSfallGlobals, serializeSfallGlobals } from './sfallGlobalScripts.js'
import {
    applyPreferences,
    currentPreferences,
    savePreferences,
    type SavedPreferences,
} from './uiOptions/preferences.js'
import { scheduleKnockoutEvent } from './combat/results.js'
import { uiPort } from './uiPort.js'
import { Combat, type SavedCombat } from './combat/Combat.js'
import { gameErrorLog, type SavedErrorLog } from './errorLog.js'
import { missingMapImage } from './map/missingImage.js'

// Saving and loading support

let db: IDBDatabase

// Save game metadata + maps
export interface SaveGame {
    sfallGlobals?: [string, number][] // sfall global variables (sfallGlobalScripts.ts); older saves: none
    preferences?: SavedPreferences // CE loadsave.cc handler 17 preferencesSave; older saves: none
    combat?: SavedCombat // CE combatSave: a save made in combat; older saves: none
    errorLog?: SavedErrorLog // DH2 error log of the game (errorLog.ts); older saves: none
    scriptSetup?: ScriptSetup // DH2: the mods and script fixes the save was made with (scriptSetup.ts); older saves: none
    id?: number
    version: number
    name: string
    timestamp: number
    currentMap: string
    currentElevation: number

    // CE ref: loadsave.cc — save thumbnail captured at save time. Stored
    // as a data URL of a downscaled snapshot of the WebGL canvas.
    screenshot?: string

    // In-game tick counter (Fallout 2 ticks, 10 per second). Missing on
    // older saves, so the loader tolerates `undefined`.
    gameTickTime?: number

    // DH2 action recorder ([dh2] record_actions, src/devConsole/recorder.ts): the player's actions
    // since the save loaded before (or NEW GAME) up to this save — src/autocrawler/recording.ts
    // Recording, with `parent` naming that save. Older saves and record_actions=0: none.
    recording?: Record<string, unknown>
    // ...and every piece before that one, back to the chain's start (NEW GAME, a startRecording()
    // snapshot, or the first save loaded without a recording): gzip + base64 chunks, oldest first
    // (src/autocrawler/recording.ts SaveHistory). A save carries its whole history this way.
    history?: Record<string, unknown>

    player: { position: Point; orientation: number; inventory: SerializedObj[] }
    party: SerializedObj[]
    partyLevels?: { [memberIndex: number]: import('./party.js').PartyMemberLevelUpInfo }
    savedMaps: { [mapName: string]: SerializedMap }
    // How the database stores the maps (DH2): each map as JSON text, so a save copies a few
    // strings instead of millions of small objects. readSave() turns it back into savedMaps;
    // saves from before 2026-11-29 have savedMaps only.
    savedMapsJson?: { [mapName: string]: string }
    automapJson?: string // the automap as JSON text, as savedMapsJson (12 ms instead of a 88 ms copy)

    playerState?: {
        stats: ReturnType<StatSet['serialize']>
        skills: ReturnType<SkillSet['serialize']>
        traits: string[]
        perks: string[]
        pendingPerkPick: boolean
        levelUpAvailable?: boolean
        editorLastLevel?: number
        dudeScriptLvars?: { [lvar: number]: any } // obj_dude's LVARs (CE: the dude's script, saved with the objects)
        name: string
        gender: string
        activeHand: string
        gameUIDisabled?: boolean // CE interfaceSave: gInterfaceBarEnabled
        isSneaking: boolean
        sneakWorking?: boolean
        leftHand: SerializedObj | null
        rightHand: SerializedObj | null
        armor: SerializedObj | null
        // Dude conditions (CE saves the dude object: crippled/blind flags, poison,
        // radiation). Optional — older saves start clean after gameReset.
        condition?: { [prop: string]: any }
        gvars: { [k: string]: number }
    }

    // CE ref: map.cc::mapSave — MVARs persist with the map.
    // Structure: { [scriptName: string]: { [idx: string]: any } }
    mvars?: any

    // Discovered worldmap areas (persists Set<number> across save/load).
    knownAreas?: number[]
    areaStates?: ReturnType<typeof Worldmap.serializeAreaStates>
    // DH1: fallout1-ce worldmap.cc save_world_map (WorldGrid, TwnSelKnwFlag, first_visit_flag, ...)
    f1World?: F1WorldState

    // CE ref: game_movie.cc gameMoviesSave — bitmask of triggered story movies.
    // Optional so older saves (without the field) load cleanly.
    seenMovies?: number[]
    // CE: AUTOMAP.DB is part of the save game
    automap?: SavedAutomap
    // CE critter.cc killsSave / killsLoad: kills per kill type
    kills?: [number, number][]
    // CE skill.cc skillsSave / skillsLoad: _timesSkillUsed (last 3 uses per skill)
    skillUsage?: number[][]

    // Structured event log accumulated by logger.eventLogPush. Optional so
    // older saves (without the field) continue to load cleanly.
    eventLog?: EventLogEntry[]

    // Pending timed events (script add_timer_event + drug wear-off timers).
    // CE ref: scripts.cc scriptsSaveProcedureNames — events keyed by object PID.
    // Optional so older saves (without the field) load without error.
    timedEvents?: Scripting.SerializedTimedEvent[]

    // CE ref: worldmap.h wmGenData — car ownership, fuel level, and parked area.
    // Optional so older saves (without the field) load cleanly (no car).
    isInCar?: boolean
    carFuel?: number
    // CE ref: worldmap.cc wmGenData.currentCarAreaId — area index where car is parked.
    currentCarAreaId?: number
    // CE ref: worldmap.cc wmWorldMapSave — wmGenData.worldPosX/Y.
    worldPos?: { x: number; y: number } | null
    // CE wmWorldMap_save: every subtile's state, didMeetFrankHorrigan and the
    // encounter entries' counters
    subtiles?: number[] | null
    currentAreaId?: number
    encounters?: Worldmap.SavedEncounters
    // Name of the specific local map the car is parked on (DH2 addition).
}

// CE ref: loadsave.cc:838 _QuickSnapShot — when the save screen opens, the iso window
// is redrawn and its centre 640x380 stretched to the 224x133 preview
// (LS_PREVIEW_WIDTH/HEIGHT). The WebGL canvas has no preserveDrawingBuffer, so the
// frame is rendered and read back in the same task; reading it later gives a blank.
const PLAYER_CONDITION_PROPS = [
    'dead',
    'crippledLeftArm',
    'crippledRightArm',
    'crippledLeftLeg',
    'crippledRightLeg',
    'isBlinded',
    'poisonLevel',
    'radiationLevel',
    'radiated',
    'addictedState',
]

const LS_PREVIEW_WIDTH = 224
const LS_PREVIEW_HEIGHT = 133
const ISO_W = 640,
    ISO_H = 380
const INTERFACE_BAR_HEIGHT = 99
let pendingSnapshot: string | undefined

export function takeSaveSnapshot(): void {
    pendingSnapshot = undefined
    try {
        const cnv = document.getElementById('cnv') as HTMLCanvasElement | null
        if (!cnv || !services.renderer) {
            return
        }
        services.renderer.render()
        const scale = cnv.width / SCREEN_WIDTH
        const isoH = SCREEN_HEIGHT - INTERFACE_BAR_HEIGHT
        const sx = ((SCREEN_WIDTH - ISO_W) / 2) * scale
        const sy = ((isoH - ISO_H) / 2) * scale
        const thumb = document.createElement('canvas')
        thumb.width = LS_PREVIEW_WIDTH
        thumb.height = LS_PREVIEW_HEIGHT
        const ctx = thumb.getContext('2d')
        if (!ctx) {
            return
        }
        ctx.drawImage(cnv, sx, sy, ISO_W * scale, ISO_H * scale, 0, 0, LS_PREVIEW_WIDTH, LS_PREVIEW_HEIGHT)
        pendingSnapshot = thumb.toDataURL('image/jpeg', 0.8)
    } catch {
        pendingSnapshot = undefined
    }
}

// The snapshot the open save screen previews for an empty slot.
export function getSaveSnapshot(): string | undefined {
    return pendingSnapshot
}

function captureScreenshot(): string | undefined {
    if (pendingSnapshot === undefined) {
        takeSaveSnapshot()
    }
    const shot = pendingSnapshot
    pendingSnapshot = undefined
    return shot
}

/** The game as a save, without storing it (also the action recorder's start snapshot). */
export function gatherSaveData(name: string): SaveGame {
    // Saves the game and returns the savegame

    Scripting.markMapSaved() // CE lsgPerformSaveGame → mapSaveInGame(false): MAP_SAVED
    const curMap = world.gMap!.serialize()

    const p = world.player
    return {
        version: 1,
        name,
        timestamp: Date.now(),
        currentElevation: world.currentElevation,
        currentMap: curMap.name,
        screenshot: captureScreenshot(),
        gameTickTime: world.gameTickTime,
        player: {
            position: p!.position,
            orientation: p!.orientation,
            inventory: p!.inventory.map((obj) => obj.serialize()),
        },
        party: world.gParty.serialize(),
        partyLevels: world.gParty.serializeLevels(),
        // the live map wins over its cache entry: a map entered from the cache keeps the entry
        // (the state when it was left), and spreading the cache last saved that old state
        savedMaps: { ...world.dirtyMapCache, [curMap.name]: curMap },
        playerState: {
            stats: p!.stats.serialize(),
            skills: p!.skills.serialize(),
            traits: p!.traits.slice(),
            perks: p!.perks.slice(),
            pendingPerkPick: p!.pendingPerkPick,
            levelUpAvailable: p!.levelUpAvailable,
            editorLastLevel: p!.editorLastLevel,
            dudeScriptLvars: p!._script ? Scripting.varsForSave(p!._script.lvars) : undefined,
            name: p!.name,
            gender: p!.gender,
            activeHand: p!.activeHand,
            gameUIDisabled: uiState.gameUIDisabled,
            isSneaking: p!.isSneaking,
            sneakWorking: (p as any).sneakWorking ?? false,
            leftHand: p!.leftHand ? p!.leftHand.serialize() : null,
            rightHand: p!.rightHand ? p!.rightHand.serialize() : null,
            armor: p!.armor ? p!.armor.serialize() : null,
            condition: Object.fromEntries(PLAYER_CONDITION_PROPS.map((k) => [k, (p as any)[k]])),
            gvars: Scripting.varsForSave(Scripting.getGlobalVars()),
        },
        mvars: Object.fromEntries(
            Object.entries(Scripting.getMapVars() ?? {}).map(([s, v]) => [s, Scripting.varsForSave(v as object)]),
        ),
        sfallGlobals: serializeSfallGlobals(), // CE loadsave.cc sfall_gl_vars_save
        knownAreas: [...world.knownAreas],
        areaStates: Worldmap.serializeAreaStates(),
        f1World: isDh1() ? f1WorldSave() : undefined,
        seenMovies: [...world.seenMovies],
        automap: serializeAutomap(),
        kills: [...killCounts.entries()],
        skillUsage: serializeSkillUsage(),
        eventLog: globalState.eventLog.slice(),
        timedEvents: Scripting.getTimedEventsSerialized(),
        // CE ref: worldmap.h wmGenData — persist car state across saves.
        isInCar: Worldmap.getIsInCar(),
        carFuel: Worldmap.getCarFuel(),
        currentCarAreaId: Worldmap.getCarAreaId(),
        worldPos: Worldmap.getPlayerWorldPos(),
        subtiles: Worldmap.serializeSquareStates(),
        currentAreaId: Worldmap.getCurrentAreaId(),
        encounters: Worldmap.serializeEncounters(),
        preferences: currentPreferences(),
        errorLog: gameErrorLog.toJSON(), // DH2: this game's errors and warnings (errorLog.ts)
        scriptSetup: scriptSetupOf(Config.scripting), // DH2: mods + script fixes (scriptSetup.ts)
        combat: world.inCombat && world.combat ? world.combat.serializeState() : undefined,
    }
}

export function formatSaveDate(save: SaveGame): string {
    const date = new Date(save.timestamp)
    return `${
        date.getMonth() + 1
    }/${date.getDate()}/${date.getFullYear()} ${date.getHours()}:${date.getMinutes()}:${date.getSeconds()}`
}

// DH2: 'saveMeta' holds what the save window lists (name, date, map, game time, player name,
// screenshot) per save id. A save of a long game is 30-40 MB, and the window read every one of
// them whole to list them, which took seconds (known_bugs CA143).
const META_STORE = 'saveMeta'
export type SaveMeta = Pick<SaveGame, 'id' | 'name' | 'timestamp' | 'currentMap' | 'gameTickTime' | 'screenshot'> & {
    playerState?: { name?: string }
}
function metaOf(save: SaveGame, id?: number): SaveMeta {
    return {
        id: id ?? save.id,
        name: save.name,
        timestamp: save.timestamp,
        currentMap: save.currentMap,
        gameTickTime: save.gameTickTime,
        screenshot: save.screenshot,
        playerState: { name: save.playerState?.name },
    }
}
function hasMetaStore(): boolean {
    return db.objectStoreNames.contains(META_STORE)
}

// The JSON text of each map object a save stored or read, kept with the object: a map left
// behind does not change until it is entered again (then the cache gets a new object), so a
// save reuses its text instead of turning 28 maps into structured-clone objects again (1.2 s
// on a 55 MB game).
const mapJson = new WeakMap<object, string>()
function jsonOfMap(map: SerializedMap): string {
    let text = mapJson.get(map)
    if (text === undefined) {
        text = JSON.stringify(map)
        mapJson.set(map, text)
    }
    return text
}

// The record the database keeps: the maps as JSON text (savedMapsJson), the rest as is.
function packSave(save: SaveGame): SaveGame {
    const savedMapsJson: { [mapName: string]: string } = {}
    for (const [name, map] of Object.entries(save.savedMaps)) {
        // the map being played changes every frame: never reuse its text
        savedMapsJson[name] = name === save.currentMap ? JSON.stringify(map) : jsonOfMap(map)
    }
    const out: SaveGame = { ...save, savedMaps: {}, savedMapsJson }
    if (save.automap !== undefined) {
        out.automapJson = JSON.stringify(save.automap)
        delete out.automap
    }
    return out
}

// A record as the rest of the game knows it: savedMaps filled from savedMapsJson.
function readSave(save: SaveGame): SaveGame {
    if (!save?.savedMapsJson && save?.automapJson === undefined) {
        return save
    }
    const savedMaps: { [mapName: string]: SerializedMap } = { ...save.savedMaps }
    for (const [name, text] of Object.entries(save.savedMapsJson ?? {})) {
        const map = JSON.parse(text) as SerializedMap
        mapJson.set(map, text)
        savedMaps[name] = map
    }
    const out: SaveGame = { ...save, savedMaps }
    delete out.savedMapsJson
    if (save.automapJson !== undefined) {
        out.automap = JSON.parse(save.automapJson)
        delete out.automapJson
    }
    return out
}

function withTransaction(f: (trans: IDBTransaction) => void, finished?: () => void) {
    const trans = db.transaction(hasMetaStore() ? ['saves', META_STORE] : 'saves', 'readwrite')
    if (finished) {
        trans.oncomplete = finished
    }
    trans.onerror = (e: any) => {
        dbgWarn('saveload', 'Database error: ' + (<any>e.target).errorCode)
    }
    f(trans)
}

function getAll<T>(store: IDBObjectStore, callback?: (result: T[]) => void) {
    const out: T[] = []

    store.openCursor().onsuccess = function (e) {
        const cursor = (<any>e.target).result
        if (cursor) {
            out.push(cursor.value)
            cursor.continue()
        } else if (callback) {
            callback(out)
        }
    }
}

export function saveList(callback: (saves: SaveGame[]) => void): void {
    withTransaction((trans) => {
        getAll<SaveGame>(trans.objectStore('saves'), (saves) => callback(saves.map(readSave)))
    })
}

/** One save by id (null when there is none), without reading the others: every save holds
 *  every visited map, so reading all of them to find one ran a long game out of memory. */
export function getSave(id: number, callback: (save: SaveGame | null) => void): void {
    withTransaction((trans) => {
        const req = trans.objectStore('saves').get(id)
        req.onsuccess = () => callback(req.result ? readSave(req.result as SaveGame) : null)
        req.onerror = () => callback(null)
    })
}

/** What the save window lists, without reading the saves themselves. The index is filled from
 *  the saves once (a database from before it, or one it misses entries of). */
export function saveMetaList(callback: (metas: SaveMeta[]) => void): void {
    if (!hasMetaStore()) {
        saveList((saves) => callback(saves.map((s) => metaOf(s))))
        return
    }
    withTransaction((trans) => {
        const metaStore = trans.objectStore(META_STORE)
        const saves = trans.objectStore('saves')
        getAll<SaveMeta>(metaStore, (metas) => {
            saves.count().onsuccess = (e) => {
                const count = Number((e.target as IDBRequest).result)
                if (count === metas.length) {
                    callback(metas)
                    return
                }
                dbg('saveload', `[SaveLoad] building the save index (${count} saves)`)
                getAll<SaveGame>(saves, (all) => {
                    metaStore.clear()
                    const built = all.map((sv) => metaOf(sv))
                    for (const m of built) {
                        metaStore.put(m)
                    }
                    callback(built)
                })
            }
        })
    })
}

export function debugSaveList(): void {
    saveList((saves: SaveGame[]) => {
        dbg('saveload', 'Save List:')
        for (const savegame of saves) {
            dbg('saveload', '  -', savegame.name, formatSaveDate(savegame), savegame)
        }
    })
}

export function debugSave(): void {
    save('debug', undefined, () => {
        dbg('saveload', '[SaveLoad] Done')
    })
}

export function save(name: string, slot = -1, callback?: (id: number) => void): void {
    recordAction({ t: 'save', n: name })
    const save = gatherSaveData(name)
    // the action recorder's piece and history (none when off); its next piece starts from this save
    const recorded = recordingForSave({ name: save.name, timestamp: save.timestamp })
    if (recorded) {
        save.recording = recorded.recording
        if (recorded.history) {
            save.history = recorded.history
        }
    }

    const dirtyMapNames = Object.keys(world.dirtyMapCache)
    dbg(
        'saveload',
        `[SaveLoad] Saving ${1 + dirtyMapNames.length} maps (current: ${
            world.gMap!.name
        } plus dirty maps: ${dirtyMapNames.join(', ')})`,
    )

    // a slot is a save's numeric id; anything else (a name passed as the slot) makes a new save —
    // a string id went into 'saves' and its index entry got NaN, an invalid key (the put threw)
    if (!Number.isInteger(slot) || slot < 0) {
        slot = -1
    }
    if (slot !== -1) {
        save.id = slot
    }

    let savedId = slot
    withTransaction(
        (trans) => {
            const req = trans.objectStore('saves').put(packSave(save))
            req.onsuccess = () => {
                savedId = Number(req.result)
                if (hasMetaStore()) {
                    trans.objectStore(META_STORE).put(metaOf(save, savedId))
                }
            }

            dbg('saveload', "[SaveLoad] Saving game data as '%s'", name)
        },
        () => callback?.(savedId),
    )
}

// DH2 addition (no CE equivalent): store a save that came from outside the database (a file
// written by the importSave() console command) as a new entry; its old id is dropped.
export function putSave(save: SaveGame, callback?: (id: number) => void): void {
    const entry: SaveGame = { ...save }
    delete entry.id
    let savedId = -1
    withTransaction(
        (trans) => {
            const req = trans.objectStore('saves').put(packSave(readSave(entry)))
            req.onsuccess = () => {
                savedId = Number(req.result)
                if (hasMetaStore()) {
                    trans.objectStore(META_STORE).put(metaOf(entry, savedId))
                }
            }
        },
        () => callback?.(savedId),
    )
}

// DH2 addition (CE has no delete): remove a saved game from the database.
export function deleteSave(id: number, callback?: () => void): void {
    withTransaction((trans) => {
        trans.objectStore('saves').delete(id)
        if (hasMetaStore()) {
            trans.objectStore(META_STORE).delete(id)
        }
    }, callback)
}

export function load(id: number): void {
    // Load stored savegame with id
    beginMapFade() // CE lsgLoadGameInSlot → mapLoadSaved: the view is blank while loading
    globalState.backgroundMapLoad = false // a loaded game's map plays its music

    withTransaction((trans) => {
        trans.objectStore('saves').get(id).onsuccess = function (e) {
            // no such slot (an id that was never saved or was deleted): CE lsgLoadGameInSlot
            // fails and the game goes on as it was — not a crash with the view left blank
            if (!(<any>e.target).result) {
                dbgWarn('saveload', `[SaveLoad] no save #${id}`)
                endMapFade()
                return
            }
            const save: SaveGame = readSave((<any>e.target).result)
            const savedMap = save.savedMaps[save.currentMap]

            dbg('saveload', "[SaveLoad] Loading save #%d ('%s') from %s", id, save.name, formatSaveDate(save))
            recordAction({ t: 'load', n: save.name, ts: save.timestamp })

            // Apply the save state. Called directly (same-location) or after
            // images finish loading (cross-location) via the isLoading gate.
            const applyState = () => {
                // Loading a save never resumes a live combat from the current session
                // (CE loadsave.cc tears combat down via gameReset before reading).
                // (Restored 2026-10-06; lost in b282cca.)
                if (world.inCombat) {
                    world.combat?.forceEnd()
                }
                world.inCombat = false
                world.combat = null
                // CE ref: loadsave.cc _PrepLoad — gameReset() before the save is read, so
                // nothing the save doesn't carry survives from the current session.
                gameReset()

                // MVARs before the map: CE mapLoadSaved reads the map's MVARs before its scripts
                // run their start procs (gsreactr's start read map_var with none set and threw).
                // Older saves lack the field; those get the .mvars.json defaults on first use.
                if (save.mvars !== undefined) {
                    Scripting.setMapVars(save.mvars)
                }

                // the scripts' startup code waits for runLoadGameProcs (CE scr_load_all_scripts),
                // whatever the last map load left this switch at (the main menu's map left it on)
                Scripting.setDeferObjectStart(true)
                world.gMap!.deserialize(savedMap)
                dbg('saveload', '[SaveLoad] Finished map deserialization')

                // Restore game clock (older saves omit this field).
                if (typeof save.gameTickTime === 'number') {
                    world.gameTickTime = save.gameTickTime
                }

                world.player!.position = save.player.position
                world.player!.orientation = save.player.orientation
                world.player!.inventory = save.player.inventory.map((obj) => deserializeObj(obj))

                if (save.playerState) {
                    const ps = save.playerState
                    const p = world.player
                    p!.stats = StatSet.deserialize(ps.stats)
                    p!.skills = SkillSet.deserialize(ps.skills)
                    p!.traits = ps.traits.slice()
                    p!.perks = ps.perks.slice()
                    p!.pendingPerkPick = ps.pendingPerkPick
                    p!.levelUpAvailable = ps.levelUpAvailable ?? false
                    // (older saves granted the points at the level-up itself)
                    p!.editorLastLevel = ps.editorLastLevel ?? p!.stats.getBase('Level')
                    Scripting.setPendingDudeLvars(ps.dudeScriptLvars ?? null) // obj_dude reattaches at map entry
                    p!.name = ps.name
                    p!.gender = ps.gender
                    p!.stats.setBase('Gender', ps.gender === 'female' ? 1 : 0) // (older saves: 0, AG78)
                    p!.activeHand = ps.activeHand as 'leftHand' | 'rightHand'
                    Scripting.setGameUiDisabled(ps.gameUIDisabled ?? false) // CE interfaceLoad
                    p!.isSneaking = ps.isSneaking
                    ;(p as any).sneakWorking = ps.sneakWorking ?? false
                    p!.leftHand = ps.leftHand ? (deserializeObj(ps.leftHand) as any) : undefined
                    p!.rightHand = ps.rightHand ? (deserializeObj(ps.rightHand) as any) : undefined
                    p!.armor = ps.armor ? deserializeObj(ps.armor) : null
                    for (const k of PLAYER_CONDITION_PROPS) {
                        if (ps.condition?.[k] !== undefined) {
                            ;(p as any)[k] = ps.condition[k]
                        }
                    }
                    Scripting.setGlobalVars(ps.gvars)
                    // CE ref: item.cc:353 itemAdd() stealthBoyTurnOn — restore stealthActive
                    // after hand slots are deserialized (Stealth Boy II may have been active).
                    refreshStealthState(p as unknown as Critter)
                }

                world.gParty.deserialize(save.party)
                world.gParty.deserializeLevels(save.partyLevels)

                deserializeSfallGlobals(save.sfallGlobals) // CE sfall_gl_vars_load

                // Restore discovered worldmap areas.
                if (Array.isArray(save.knownAreas)) {
                    world.knownAreas = new Set(save.knownAreas)
                }
                Worldmap.deserializeAreaStates(save.areaStates)
                if (isDh1()) {
                    f1WorldLoad(save.f1World) // fallout1-ce worldmap.cc load_world_map
                }

                // Restore car state. CE ref: worldmap.h wmGenData.isInCar / wmGenData.carFuel /
                // wmGenData.currentCarAreaId. Older saves lack these fields; default to no car.
                Worldmap.setIsInCar(save.isInCar ?? false)
                Worldmap.setCarFuel(save.carFuel ?? 0)
                Worldmap.setCarAreaId(save.currentCarAreaId ?? -1)
                if (save.worldPos) {
                    Worldmap.setPlayerWorldPos(save.worldPos.x, save.worldPos.y)
                }
                Worldmap.deserializeSquareStates(save.subtiles)
                Worldmap.setCurrentAreaId(save.currentAreaId ?? -1)
                Worldmap.deserializeEncounters(save.encounters)
                // CE preferencesLoad: the save's preferences apply (_JustUpdate_) and become
                // the settings (_SavePrefs(0)); saves from before 2026-10-25 have none
                if (save.preferences) {
                    applyPreferences(save.preferences)
                    savePreferences()
                }

                // Restore seen-movie set (CE ref: game_movie.cc gameMoviesLoad).
                if (Array.isArray(save.seenMovies)) {
                    world.seenMovies = new Set(save.seenMovies)
                }
                restoreAutomap(save.automap) // the save's automap (none in older saves)
                killCounts.clear()
                for (const [type, n] of save.kills ?? []) {
                    killCounts.set(type, n)
                }
                deserializeSkillUsage(save.skillUsage)
                gameErrorLog.restore(save.errorLog) // DH2 error log (older saves: none)
                world.player?.updateNativeLook() // CE loadsave.cc:1772
                // the worn armor's look: gameReset left the dude in the native look and the
                // armor came back without it (CE saves the dude's fid with the armor's art)
                if (world.player?.armor) {
                    uiPort.applyArmorArt(world.player.armor)
                    world.player.setIdleArt()
                }

                // Restore the structured event log. Older saves may have the field
                // under the old name (combatLog) — accept either; fall back to empty.
                globalState.eventLog = Array.isArray(save.eventLog ?? (save as any).combatLog)
                    ? ((save.eventLog ?? (save as any).combatLog) as EventLogEntry[]).slice()
                    : []

                // Restore timed events (script timers + drug wear-off timers).
                // CE ref: scripts.cc scriptsSaveProcedureNames / scriptsLoadProcedureNames.
                // Older saves without this field are silently skipped.
                if (Array.isArray(save.timedEvents)) {
                    // CE queueLoad: the owner by object id (objectFindById); old saves by PID
                    // (objectFindById walks every elevation: a timer of an object one floor down was
                    // lost, npm run savecheck)
                    const gm = world.gMap!
                    const mapObjects = [0, 1, 2].flatMap((e) => [...gm.getObjects(e), ...(gm.spatials?.[e] ?? [])])
                    const byUid = new Map<number, any>()
                    // (items too, in inventories and bags: a lit flare in a hand; uid -1 is only the dude's)
                    const visited = new Set<any>()
                    const carrier = new Map<any, any>() // an item's critter (CE objectGetOwner)
                    const addByUid = (o: any, owner: any = null) => {
                        if (!o || visited.has(o)) {
                            return
                        }
                        visited.add(o)
                        if (o.uid !== -1) {
                            byUid.set(o.uid, o)
                        }
                        if (owner) {
                            carrier.set(o, owner)
                        }
                        const own = o.type === 'critter' ? o : owner
                        for (const it of o.inventory ?? []) {
                            addByUid(it, own)
                        }
                        addByUid(o.leftHand, own)
                        addByUid(o.rightHand, own)
                    }
                    for (const o of mapObjects) {
                        addByUid(o)
                    }
                    addByUid(world.player)
                    if (world.player) {
                        byUid.set(world.player.uid, world.player)
                    }
                    for (const ev of save.timedEvents) {
                        const obj =
                            ev.objUid != null
                                ? (byUid.get(ev.objUid) ?? null)
                                : ev.objPid !== null
                                  ? (mapObjects.find((o) => o.pid === ev.objPid) ?? null)
                                  : null
                        const { ticks, userdata } = ev
                        if (
                            typeof userdata === 'string' &&
                            (userdata.startsWith('drug:') || userdata.startsWith('withdrawal:'))
                        ) {
                            // CE ref: item.cc drugEffectEventRead / withdrawalEventRead. Old-format
                            // drug events (pre-2026-10-06 'drug:<name>') don't parse and are dropped.
                            const user = (obj ?? world.player) as Critter | null
                            if (user && user.type === 'critter') {
                                restoreDrugEvent(user, ticks, userdata)
                            }
                        } else if (userdata === 'sneak') {
                            // CE ref: critter.cc:1194 sneakEventProcess — restore periodic sneak roll timer.
                            const playerForSneak = world.player
                            if (playerForSneak && playerForSneak.isSneaking) {
                                Scripting.timeEventList.push({
                                    obj: playerForSneak,
                                    ticks,
                                    userdata,
                                    fn: () => {
                                        if (playerForSneak.isSneaking) {
                                            scheduleSneakEvent(playerForSneak)
                                        }
                                    },
                                    leaveMap: () => sneakClear(playerForSneak),
                                })
                            }
                        } else if (typeof userdata === 'string' && userdata.startsWith('radiation:')) {
                            // CE ref: critter.cc radiationEventRead — restore sickness / recovery event.
                            const player = world.player as Critter | null
                            if (player && !player.dead) {
                                restoreRadiationEvent(player, ticks, userdata)
                            }
                        } else if (userdata === 'poison') {
                            // CE ref: critter.cc poisonEventProcess — restore poison decay timer.
                            const player = world.player as Critter | null
                            if (player && !player.dead) {
                                Scripting.timeEventList.push({
                                    obj: player,
                                    ticks,
                                    userdata,
                                    fn: () => Scripting.poisonDecayEvent(player),
                                    leaveMap: 'keep',
                                })
                            }
                        } else if (userdata === 'knockout') {
                            // CE queue.cc knockout event: the critter wakes up when it runs out
                            if (obj && obj.type === 'critter' && !obj.dead) {
                                scheduleKnockoutEvent(obj as Critter, ticks)
                            }
                        } else if (userdata === 'flare') {
                            // CE queue.cc flare event: the lit flare burns out when it runs out
                            if (obj && obj.pid === PROTO_ID_LIT_FLARE) {
                                scheduleFlareBurnOut(obj, ticks)
                            }
                        } else if (userdata === 'trickle') {
                            // CE queue.cc EVENT_TYPE_ITEM_TRICKLE: a switched-on Stealth Boy / Geiger
                            if (obj && obj.miscOn) {
                                scheduleTrickle(obj, carrier.get(obj) ?? null, ticks)
                            }
                        } else if (userdata === 'explosion' || userdata === 'explosionFailure') {
                            // CE queue.cc explosion events: the armed explosive goes off
                            if (obj) {
                                scheduleExplosion(obj, ticks, userdata === 'explosionFailure')
                            }
                        } else if (obj?._script) {
                            const script = obj._script
                            Scripting.timeEventList.push({
                                obj,
                                ticks,
                                userdata,
                                script: true,
                                fn: () => Scripting.timedEvent(script, userdata),
                            })
                        }
                    }

                    // CE ref: critter.cc critterAdjustPoison — if player loaded with poisonLevel>0
                    // but no timed poison event (old save format), re-arm the decay event now.
                    const playerForPoison = world.player as Critter | null
                    if (playerForPoison && !playerForPoison.dead && (playerForPoison.poisonLevel ?? 0) > 0) {
                        const hasEvent = Scripting.timeEventList.some(
                            (e) => e.obj === playerForPoison && e.userdata === 'poison',
                        )
                        if (!hasEvent) {
                            const delay = 10 * (505 - 5 * playerForPoison.poisonLevel)
                            Scripting.timeEventList.push({
                                obj: playerForPoison,
                                ticks: delay,
                                userdata: 'poison',
                                fn: () => Scripting.poisonDecayEvent(playerForPoison),
                                leaveMap: 'keep',
                            })
                        }
                    }

                    // CE ref: critter.cc sneakEventProcess — if player loaded with isSneaking=true
                    // but no sneak timer (old save format), re-arm the sneak event now.
                    const playerForSneak2 = world.player
                    if (playerForSneak2 && playerForSneak2.isSneaking) {
                        const hasSneakEvent = Scripting.timeEventList.some(
                            (e) => e.obj === playerForSneak2 && e.userdata === 'sneak',
                        )
                        if (!hasSneakEvent) {
                            scheduleSneakEvent(playerForSneak2)
                        }
                    }

                    dbg('saveload', '[SaveLoad] Restored %d timed events', save.timedEvents.length)
                }

                world.gMap!.changeElevation(save.currentElevation, false)

                // populate dirty map cache out of non-current saved maps
                world.dirtyMapCache = { ...save.savedMaps }
                delete world.dirtyMapCache[savedMap.name]
                // CE map.cc _map_save_in_game: a random encounter map (maps.txt saved=No) is
                // never kept once left — older DH2 saves still carry them
                for (const name of Object.keys(world.dirtyMapCache)) {
                    if (getMapInfoById(mapIndexOf(name))?.saved === false) {
                        delete world.dirtyMapCache[name]
                    }
                }

                // CE mapLoad during a game load: start / map_enter / map_update with
                // _loadingGame set (metarule 22), then the map music.
                notifyMapReady() // the action recorder names the restored map's objects
                Scripting.ensureDudeScript() // obj_dude with its saved LVARs (setPendingDudeLvars)
                world.gMap!.runLoadGameProcs()

                const p = world.player!
                drawHP(p.getStat('HP'))
                drawAC(p.armorClass())
                uiDrawWeapon()

                // CE loadsave.cc: the load ends combat and puts the mouse back in move mode
                // (combat.cc _combat_end_due_to_load → gameMouseSetMode(MOVE)); a save made in
                // combat resumes it (combatLoad) with the hex cursor — the crosshair left there
                // made a click on the ground do nothing
                uiState.cursorMode = 'move'
                if (save.combat) {
                    Combat.restore(save.combat)
                }

                Scripting.startSfallGlobalScripts() // CE loadsave.cc: sfall_gl_scr_exec_start_proc
                dbg('saveload', '[SaveLoad] Finished loading map %s', savedMap.name)
                endMapFade()
                // the action recorder starts a new piece here (it names this save as its parent)
                notifyGameLoaded(
                    { name: save.name, timestamp: save.timestamp },
                    save as unknown as Record<string, unknown>,
                )
                // DH2: a save made under other mods / script fixes says so (scriptSetup.ts): a mod's
                // scripts may number their variables differently, a fix changes what a script did
                for (const msg of scriptSetupDifferences(save.scriptSetup, scriptSetupOf(Config.scripting))) {
                    dbgWarn('saveload', msg)
                    uiLog(msg)
                }
            }

            const changingMap = world.gMap?.name !== save.currentMap
            if (!changingMap) {
                applyState()
                return
            }

            // Cross-location load: clear stale WebGL textures so getTextureFromHack
            // re-uploads from globalState.images instead of serving old map's textures.
            services.renderer.clearTileCache()

            // Load the new map's images into globalState.images before the first
            // render frame, using the same isLoading gate as loadNewMap. This
            // prevents the floor FBO from being baked with null (missing) tiles
            // when images haven't been loaded in this session yet.
            let mapImages: string[]
            try {
                mapImages = getFileJSON('maps/' + save.currentMap + '.images.json') ?? []
            } catch {
                mapImages = []
            }
            const toLoad = mapImages.filter((img) => assets.images[img] === undefined)

            if (toLoad.length === 0) {
                applyState()
                return
            }

            globalState.isLoading = true
            assets.loadingAssetsTotal = toLoad.length
            assets.loadingAssetsLoaded = 0
            assets.loadingLoadedCallback = applyState

            for (const img of toLoad) {
                ensureCycleMask(img)
                heart.graphics.newImage(
                    img + '.png',
                    (r: HTMLImageElement) => {
                        assets.images[img] = r
                        assets.loadingAssetsLoaded++
                    },
                    () => missingMapImage(img),
                )
            }
        }
    })
}

export function saveLoadInit(): void {
    // version 2 (2026-11-21): the save index store (saveMetaList)
    const request = indexedDB.open(gameStorageName('darkfo'), 2)

    request.onupgradeneeded = function () {
        const db = request.result
        if (!db.objectStoreNames.contains('saves')) {
            db.createObjectStore('saves', { keyPath: 'id', autoIncrement: true })
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
            db.createObjectStore(META_STORE, { keyPath: 'id' })
        }
    }

    request.onsuccess = function () {
        db = request.result

        db.onerror = function (e) {
            dbgWarn('saveload', 'Database error: ' + (<any>e.target).errorCode)
        }

        dbg('saveload', 'Established DB connection')
    }
}
