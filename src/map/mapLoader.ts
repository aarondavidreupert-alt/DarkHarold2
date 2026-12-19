/*
Copyright 2014 darkf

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

// Map loader: loadMap / loadNewMap / loadMapByID attached to GameMap.prototype.
// Split out of map.ts. See wiki/ts-split-refactor.md → "Per-file split
// proposals" §9.

import { notifyMapReady } from '../actionLog.js'
import { ensureCycleMask } from '../images.js'
import { Config } from '../config.js'
import { getMapInfoById, lookupMapName, mapDeadBodiesAge, mapIndexOf } from '../data.js'
import { itemDropAll } from '../critter.js'
import * as Events from '../events.js'
import { Point } from '../geometry.js'
import globalState from '../globalState.js'
import { world } from '../state/world.js'
import { assets } from '../state/assets.js'
import { heart } from '../heart.js'
import { dbg, dbgWarn } from '../logger.js'
import { missingMapImage } from './missingImage.js'
import {
    createObjectWithPID,
    dudeStandAtMapLoad,
    Critter,
    Obj,
    objectUnjamAll,
    objFromMapObject,
    zsortMap,
    zsortObject,
} from '../object.js'
import { randomBetween } from '../random.js'
import { centerCamera } from '../renderer.js'
import { setMapScrollLimits } from '../render/camera.js'
import * as Scripting from '../scripting.js'
import { fromTileNum } from '../tile.js'
import { getFileJSON } from '../util.js'
import { showAlert } from '../uiDialog.js'
import { GameMap } from './GameMap.js'
import { globalScriptsMapProc } from '../sfallGlobalScripts.js'
import { takeWorldmapEntryPending, worldmapExitEntry } from './worldmapEntry.js'

const TICKS_PER_HOUR = 36000
const KILL_TYPE_RAT = 7
const KILL_TYPE_MANTIS = 12
const KILL_TYPE_ROBOT = 10
const CRITTER_NO_DROP = 0x40
const CRITTER_NO_HEAL = 0x200
const CRITTER_FLAT = 0x800
const PID_BLOOD = 0x5000004

// Put `obj` on `at`'s tile and elevation (z-ordered when that is the current one).
function placeOnLevel(gMap: GameMap, obj: Obj, at: Obj): void {
    const level = at.elevation ?? gMap.currentElevation
    obj.elevation = level
    gMap.addObject(obj, level)
    if (level === gMap.currentElevation) {
        obj.move({ ...at.position }, gMap.getObjects().length - 1, false)
    } else {
        obj.position = { ...at.position }
    }
}

// CE map.cc mapLoadSaved: a revisited map unjams its locks after a day and ages its
// critters (_map_age_dead_critters).
export function mapLoadSavedAging(gMap: GameMap): void {
    const now = world.gameTickTime
    if (now < gMap.lastVisitTime) {
        return
    }
    if (Math.trunc((now - gMap.lastVisitTime) / TICKS_PER_HOUR) >= 24) {
        objectUnjamAll()
    }
    mapAgeDeadCritters(gMap, now)
}

// CE map.cc _map_age_dead_critters: on maps with dead_bodies_age, the living critters
// (not the dude or the party) stop fleeing and heal 14 HP per 3 hours away
// (_critter_heal_hours; not robots or CRITTER_NO_HEAL); after more than 6 days the
// dead ones drop their items (unless CRITTER_NO_DROP) and turn into a blood / bones
// pile (misc 0x5000004: random 0-3, +3 most critters, +6 flat ones; a frame past the
// art's last is refused by objectSetFrame and stays 0). (CE's second
// aging step, > 14 days, can never be reached — the > 6 days test comes first.)
function mapAgeDeadCritters(gMap: GameMap, now: number): void {
    if (!gMap.name || !mapDeadBodiesAge(gMap.name)) {
        return
    }
    const hours = Math.trunc((now - gMap.lastVisitTime) / TICKS_PER_HOUR)
    if (hours === 0) {
        return
    }
    const party = world.gParty
    const protoFlags = (c: Critter): number => c.pro?.extra?.flags ?? 0
    const critters: Critter[] = []
    for (let level = 0; level < (gMap.objects?.length ?? 0); level++) {
        for (const o of gMap.objects![level]) {
            if (o.type === 'critter') {
                critters.push(o as Critter)
            }
        }
    }
    for (const c of critters) {
        if (c.isPlayer || party?.isPartyMember(c) || c.dead) {
            continue
        }
        c.fleeing = false
        if (c.killType === KILL_TYPE_ROBOT || (protoFlags(c) & CRITTER_NO_HEAL) !== 0) {
            continue
        }
        const maxHp = c.getStat('Max HP')
        const hp = c.getStat('HP')
        if (hp < maxHp) {
            c.stats.setBase('HP', Math.min(maxHp, hp + 14 * Math.trunc(hours / 3)))
        }
    }
    if (hours <= 6 * 24) {
        return
    }
    // objectFindFirst order: by tile, then elevation (each pile's frame is a random draw, AG40)
    const tileOf = (c: Critter) => c.position.y * 200 + c.position.x
    const byTile = critters
        .filter((c) => c.position)
        .sort((a, b) => tileOf(a) - tileOf(b) || (a.elevation ?? 0) - (b.elevation ?? 0))
    for (const c of byTile) {
        if (c.isPlayer || !c.dead) {
            continue
        }
        if (c.killType === KILL_TYPE_ROBOT || (protoFlags(c) & CRITTER_NO_HEAL) !== 0) {
            continue
        }
        if ((protoFlags(c) & CRITTER_NO_DROP) === 0) {
            itemDropAll(c)
        }
        const blood = createObjectWithPID(PID_BLOOD)
        let frame = randomBetween(0, 3)
        if ((protoFlags(c) & CRITTER_FLAT) !== 0) {
            frame += 6
        } else if (c.killType !== KILL_TYPE_RAT && c.killType !== KILL_TYPE_MANTIS) {
            frame += 3
        }
        if (frame < (assets.imageInfo?.[blood.art]?.numFrames ?? 9)) {
            blood.frame = frame
        }
        placeOnLevel(gMap, blood, c)
        // objectDestroy — at once (nothing iterates the map yet), no destroy_p_proc
        for (const level of gMap.objects ?? []) {
            const i = level.indexOf(c)
            if (i !== -1) {
                level.splice(i, 1)
                break
            }
        }
    }
}

// Spatial type — duplicated from GameMap.ts to avoid exposing it on the barrel.
type Spatial = any

declare module './GameMap.js' {
    interface GameMap {
        loadMap(
            mapName: string,
            startingPosition?: Point,
            startingElevation?: number,
            loadedCallback?: () => void,
        ): void
        loadNewMap(
            mapName: string,
            startingPosition?: Point,
            startingElevation?: number,
            loadedCallback?: () => void,
        ): void
        loadMapByID(
            mapID: number,
            startingPosition?: Point,
            startingElevation?: number,
            startingOrientation?: number,
            afterPlace?: () => void,
        ): void
    }
}

GameMap.prototype.loadMap = function (
    mapName: string,
    startingPosition?: Point,
    startingElevation?: number,
    loadedCallback?: () => void,
): void {
    // Fleeing to a map exit mid-combat is valid in CE: reaching an exit grid
    // (object.cc:1399-1432) makes combat.cc's turn loop quit (combat.cc:3186-3196)
    // before mapHandleTransition() (map.cc:1244-1256) loads the new map, so you
    // are never in combat on arrival. Reproduce that end state here.
    // (Restored 2026-10-06; lost in b282cca.)
    if (world.inCombat) {
        world.combat?.forceEnd()
        world.inCombat = false
        world.combat = null
    }

    // CE ref: map.cc:1427 _map_save_in_game — the party is taken off the map, then
    // scriptsExecMapExitProc runs map_exit_p_proc for the map script and every other
    // script on it (scripts.cc scriptsExecMapUpdateScripts), and only then is the map
    // saved. (The car's script removes the car this way when you drive off.)
    // CE _map_save_in_game: _queue_leaving_map first
    if (this.name !== null && this.objects !== null) {
        Scripting.queueLeavingMap()
    }
    if (Config.engine.doLoadScripts && this.name !== null && this.objects !== null) {
        if (this.mapScript?.map_exit_p_proc !== undefined) {
            this.mapScript.self_obj = Scripting.mapScriptOwner(this.mapScript)
            this.mapScript.map_exit_p_proc()
        }
        globalScriptsMapProc('map_exit_p_proc') // CE scriptsExecMapUpdateScripts
        const party = new Set<Obj>(world.gParty.getPartyMembersAndPlayer())
        const scripted = [...this.objects.flat(), ...((this.spatials ?? []) as any[]).flat()].filter(
            (o: any) => o && !party.has(o) && o._script?.map_exit_p_proc !== undefined,
        )
        for (const obj of scripted) {
            if (obj.type !== undefined && obj.type !== 'spatial' && !this.objects.some((l) => l.includes(obj))) {
                continue
            } // destroyed meanwhile
            Scripting.objectRunProc(obj, 'map_exit_p_proc')
        }
    }
    // destroy_object only queues the removal (drained per tick); objects the exit
    // procs destroyed must be gone before the snapshot below.
    if (this.objects !== null) {
        this.drainRemovalQueue()
    }

    // CE map.cc _map_save_in_game: a random encounter map (maps.txt saved=No) is not kept
    // when it is left ("Not saving RANDOM encounter map.") — the next encounter there starts
    // from the map file, without the critters of the ones before (40 geckos on cave5)
    const notSaved = this.name !== null && getMapInfoById(mapIndexOf(this.name))?.saved === false
    if (notSaved) {
        delete world.dirtyMapCache[this.name!]
    }
    if (Config.engine.doSaveDirtyMaps && this.name !== null && this.objects !== null && !notSaved) {
        // if a map is already loaded, save it to the dirty map cache before loading
        dbg('map', `[Main] Serializing map ${this.name} and committing to dirty map cache`)
        Scripting.markMapSaved() // CE mapSaveInGame: MAP_SAVED
        world.dirtyMapCache[this.name] = this.serialize()
    }

    if (mapName in world.dirtyMapCache) {
        // Previously loaded; load from dirty map cache
        dbg('map', `[Main] Loading map ${mapName} from dirty map cache`)

        const enterCached = () => {
            Events.emit('loadMapPre')

            const map = world.dirtyMapCache[mapName]
            // the scripts start in doEnterNewMap (CE scriptsExecStartProc), after their LVARs are back
            Scripting.setDeferObjectStart(true)
            this.deserialize(map)
            mapLoadSavedAging(this)

            // Set position and orientation
            if (startingPosition !== undefined) {
                world.player!.position = startingPosition
            }
            // Use default map starting position
            else {
                world.player!.position = map.mapObj.startPosition
            }

            world.player!.orientation = map.mapObj.startOrientation

            // Set elevation: none / -1 is the map header's (CE map.cc mapLoad: gEnteringElevation
            // == -1 → gMapHeader.enteringElevation); out of bounds clamps to it as well
            const headerElev = Number(this.mapObj.startElevation) || 0
            const requestedElev =
                startingElevation === undefined || startingElevation < 0 ? headerElev : Number(startingElevation) || 0
            const safeElev = this.mapObj.levels[requestedElev]
                ? requestedElev
                : this.mapObj.levels[headerElev]
                  ? headerElev
                  : 0
            if (safeElev !== requestedElev) {
                dbgWarn(
                    'map',
                    `loadMap (dirty cache): starting elevation ${requestedElev} out of bounds (map has ${this.numLevels} levels), using ${safeElev}`,
                )
            }
            this.currentElevation = world.currentElevation = safeElev

            // Change to our new elevation (sets up map state)
            this.changeElevation(this.currentElevation, false, true)

            // Enter map
            this.doEnterNewMap(false)

            // Change elevation again — no script update: doEnterNewMap already ran CE
            // mapLoad's one scriptsExecMapUpdateProc
            this.changeElevation(this.currentElevation, false, false)

            // Done
            this.playMapMusic()
            dbg('map', `[Main] Loaded from dirty map cache`)
            loadedCallback && loadedCallback()

            world.player?.updateNativeLook() // CE map.cc:999
            Events.emit('loadMapPost')
        }

        // The map's images, as loadNewMap loads them: a cached map visited in an earlier
        // session (a loaded save's dirty maps) has none in this page yet, so its tiles and
        // sprites were skipped as untextured — black floor. Same isLoading gate as loadNewMap
        // and saveload.ts load(); the map is entered once they are in.
        let mapImages: string[]
        try {
            mapImages = getFileJSON('maps/' + mapName + '.images.json') ?? []
        } catch {
            mapImages = []
        }
        const toLoad = mapImages.filter((img) => assets.images[img] === undefined)
        if (toLoad.length === 0) {
            notifyMapReady() // the action recorder (as finishLoadingIfReady does when images load)
            enterCached()
            return
        }
        dbg('map', `[Main] loading ${toLoad.length} images for cached map ${mapName}`)
        globalState.isLoading = true
        assets.loadingAssetsTotal = toLoad.length
        assets.loadingAssetsLoaded = 0
        assets.loadingLoadedCallback = enterCached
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
    } else {
        dbg('map', `[Main] Loading map ${mapName} from clean load`)
        this.loadNewMap(mapName, startingPosition, startingElevation, loadedCallback)
    }
}

GameMap.prototype.loadNewMap = function (
    mapName: string,
    startingPosition?: Point,
    startingElevation?: number,
    loadedCallback?: () => void,
) {
    function load(file: string, callback?: (x: HTMLImageElement) => void) {
        if (assets.images[file] !== undefined) {
            return
        } // don't load more than once
        assets.loadingAssetsTotal++
        ensureCycleMask(file)
        heart.graphics.newImage(
            file + '.png',
            (r: HTMLImageElement) => {
                assets.images[file] = r
                assets.loadingAssetsLoaded++
                if (callback) {
                    callback(r)
                }
            },
            () => missingMapImage(file),
        )
    }

    this.name = mapName.toLowerCase()
    setMapScrollLimits(this.name)

    Events.emit('loadMapPre')

    globalState.isLoading = true
    assets.loadingAssetsTotal = 1 // this will remain +1 until we load the map, preventing it from exiting early
    assets.loadingAssetsLoaded = 0
    assets.loadingLoadedCallback = loadedCallback || null

    // clear any previous objects/events
    this.objects = null
    this.mapScript = null
    this._isOutdoorCached = null
    this._isOutdoorCachedElevation = -1
    Scripting.reset(this.name)

    // reset player animation status (to idle) — CE mapLoad: _dude_stand(gDude, rotation, gDude->fid)
    dudeStandAtMapLoad(world.player!)

    dbg('map', 'loading map ' + mapName)

    let mapImages: string[]
    try {
        mapImages = getFileJSON('maps/' + mapName + '.images.json') ?? []
    } catch (e) {
        dbgWarn('map', `[Map] No images file for ${mapName}:`, e)
        mapImages = []
    }
    for (let i = 0; i < mapImages.length; i++) {
        load(mapImages[i])
    }
    dbg('map', 'loading ' + mapImages.length + ' images')

    let map: any
    try {
        map = getFileJSON('maps/' + mapName + '.json')
    } catch (e) {
        // A missing or empty map JSON (failed/incomplete asset extraction)
        // must not crash the engine uncaught — that leaves isLoading=true
        // forever, freezing input (see input.ts:49/176) and the autocrawler
        // (which waits on isLoading with a timeout instead of failing fast).
        dbgWarn('map', `[Map] FAILED to load maps/${mapName}.json — aborting map load:`, e)
        globalState.isLoading = false
        showAlert(`Could not load map "${mapName}".\nThe map data file may be missing or corrupt.`)
        return
    }
    this.mapObj = map
    // CE map.cc mapLoad: gMapHeader.index = wmMapMatchNameToIdx(gMapHeader.name) — the
    // maps.txt index by name; the .MAP header's own field is stale (denbus2 has -1, so every
    // Den script saw cur_map_index -1 there: Lara's gang never counted itself)
    const byName = mapIndexOf(this.name)
    this.mapID = byName >= 0 ? byName : map.mapID
    this.numLevels = (map.levels ?? []).length

    // none / -1: the map header's entering elevation (CE map.cc mapLoad); one the map
    // lacks would leave the previous map's elevation in place (changeElevation refuses it)
    const headerElevation = Number(map.startElevation) || 0
    let elevation =
        startingElevation === undefined || startingElevation < 0 ? headerElevation : Number(startingElevation) || 0
    if (!(map.levels ?? [])[elevation]) {
        dbgWarn(
            'map',
            `loadMap: starting elevation ${elevation} out of bounds (map has ${(map.levels ?? []).length} levels), using ${headerElevation}`,
        )
        elevation = headerElevation
    }

    if (Config.engine.doLoadScripts) {
        // the map's index for cur_map_index from the start (fallout1-ce intextra.cc
        // op_cur_map_index reads map_get_index_number() live)
        Scripting.init(mapName, this.mapID)
        // the scripts start in doEnterNewMap (CE scriptsExecStartProc); the map script's
        // startup code runs before its map_enter_p_proc, the first proc it gets
        Scripting.setDeferObjectStart(true)
        try {
            // CE map.cc mapLoad: the header's script (fomap.py `script`; null = the map has
            // none — the random-encounter maps share RndDsrt / RndCoast / RndMnt). A map JSON
            // from before the field: the script named after the map, as DH2 did before.
            const scriptName: string | null = map.script === undefined ? mapName : map.script
            this.mapScript = scriptName ? Scripting.loadScript(scriptName) : null
            Scripting.setMapScript(this.mapScript)
        } catch (e) {
            this.mapScript = null
            dbgWarn('map', 'ERROR LOADING MAP SCRIPT:', (e as Error).message)
        }
    } else {
        this.mapScript = null
    }

    // warp to the default position (may be overridden by map script)
    world.player!.position = startingPosition || map.startPosition
    world.player!.orientation = map.startOrientation
    // [dh2] worldmap_entry=exit: from the world map, at its exit grid (map/worldmapEntry.ts)
    if (takeWorldmapEntryPending() && !startingPosition && Config.ui.worldmapEntry === 'exit') {
        const entry = worldmapExitEntry(map, elevation)
        if (entry) {
            world.player!.position = entry.position
            world.player!.orientation = entry.orientation
        }
    }

    if (Config.engine.doSpatials) {
        this.spatials = map.levels.map((level: any) => level.spatials)

        if (Config.engine.doLoadScripts) {
            // initialize spatial scripts
            this.spatials!.forEach((level: any) =>
                level.forEach((spatial: Spatial) => {
                    // A missing .int leaves the spatial without a script, as for objects (Obj.loadScript):
                    // CE scripts.cc exec_script_proc returns -1 when loadProgram fails ("script load
                    // failed"), the map loads on. F1's junkdemo (Scrapheap) names demo scripts the full
                    // game does not ship (ScoutC); an uncaught throw here stopped the map load.
                    let script: Scripting.Script | null = null
                    try {
                        script = Scripting.loadScript(spatial.script)
                    } catch (e) {
                        dbgWarn('map', `load script failed for spatial ${spatial.script}:`, (e as Error).message)
                    }
                    if (script === null) {
                        dbgWarn('map', 'load script failed for spatial ' + spatial.script)
                    } else {
                        spatial._script = script
                        // no need to initialize here because spatials only use spatial_p_proc
                    }

                    spatial.isSpatial = true
                    spatial.position = fromTileNum(spatial.tileNum)
                }),
            )
        }
    } // TODO: Spatial type
    else {
        this.spatials = map.levels.map((_: any) => [] as Spatial[])
    }

    // Load map objects. Note that these need to be loaded *after* the map so that object scripts
    // have access to the map script object.
    this.objects = new Array(map.levels.length)
    for (let level = 0; level < map.levels.length; level++) {
        this.objects[level] = (map.levels[level].objects ?? []).map((obj: any) => {
            const o = objFromMapObject(obj)
            o.elevation = level
            return o
        })
    }

    // change to our new elevation (sets up map state)
    this.changeElevation(elevation, false, true)

    // TODO: when exactly are these called?

    if (Config.engine.doLoadScripts) {
        // party member NPCs get the new map script
        world.gParty.getPartyMembers().forEach((obj: Critter) => {
            obj._script!._mapScript = this.mapScript
        })

        const placedAt = { ...world.player!.position }
        this.doEnterNewMap(true)
        elevation = this.currentElevation
        // [dh2] party_placement=near: a map_enter_p_proc that moved the dude (override_map_start —
        // most town maps entered from the world map) left the party at the map's start, far away
        // (CE does the same: _map_place_dude_and_mouse places them before scriptsExecMapEnterProc);
        // they join the dude where he now stands
        const p = world.player!.position
        if (Config.ui.partyPlacement === 'near' && (p.x !== placedAt.x || p.y !== placedAt.y)) {
            this.placeParty()
        }

        // no script update here: doEnterNewMap ran CE mapLoad's one scriptsExecMapUpdateProc
        this.changeElevation(this.currentElevation, false, true)
    }

    // CE ref: map.cc:362 mapSetElevation — only fires scriptsExecMapUpdateProc, NOT map_enter_p_proc
    dbg(
        'map',
        'loaded (' +
            map.levels.length +
            ' levels, ' +
            this.getObjects().length +
            ' objects on elevation ' +
            elevation +
            ')',
    )

    // load some testing art
    load('art/critters/hmjmpsat')
    load('img/hex_outline') // DH2's hex cursor outline (not game art)

    // load cursor assets
    load('art/intrface/stdarrow')
    load('art/intrface/actarrow')
    load('art/intrface/acrshair')
    load('art/intrface/crossuse')
    // the primary-action icons the arrow shows after a 250 ms rest (uiContextMenu.ts
    // primaryActionIcon, CE gameMouseRefresh): look, talk (critters), use / get, rotate (dude)
    load('art/intrface/lookn')
    load('art/intrface/talkn')
    load('art/intrface/usegetn')
    load('art/intrface/rotaten')
    load('art/intrface/scrnorth')
    load('art/intrface/scrsouth')
    load('art/intrface/screast')
    load('art/intrface/scrwest')
    load('art/intrface/scrneast')
    load('art/intrface/scrnwest')
    load('art/intrface/scrseast')
    load('art/intrface/scrswest')

    assets.loadingAssetsTotal-- // we should know all of the assets we need by now

    // clear audio and use the map music
    this.playMapMusic()

    dbg(
        'map',
        `[lighting] map '${mapName}' loaded — doFloorLighting=${Config.engine.doFloorLighting}, ` +
            `floorLightingMode=${Config.engine.floorLightingMode}`,
    )

    world.player?.updateNativeLook() // CE map.cc:999
    Events.emit('loadMapPost')
}

GameMap.prototype.loadMapByID = function (
    mapID: number,
    startingPosition?: Point,
    startingElevation?: number,
    startingOrientation?: number,
    afterPlace?: () => void, // DH2: runs once the dude stands on the transition tile
): void {
    const mapName = lookupMapName(mapID)
    if (mapName !== null) {
        // CE mapHandleTransition (an exit grid's transition): after the map loaded — and its
        // scripts ran, so a script's override_map_start doesn't win — the dude goes to the
        // transition's tile and elevation and takes its rotation — an exit grid's, or the builtTile's
        // of stairs and ladders (proto_instance.cc useStairs / useLadderUp; the ghost farm's map
        // script moved the dude from the ladder to the farm's entrance, known_bugs CA141)
        const place =
            startingPosition === undefined
                ? undefined
                : () => {
                      const player = world.player
                      if (!player) {
                          return
                      }
                      if (
                          startingElevation !== undefined &&
                          this.currentElevation !== startingElevation &&
                          this.mapObj?.levels?.[startingElevation]
                      ) {
                          this.changeElevation(startingElevation, false)
                      }
                      if (player.position.x !== startingPosition.x || player.position.y !== startingPosition.y) {
                          player.position = { ...startingPosition }
                          zsortObject(player) // draw order at the new tile (CA65)
                      }
                      if (startingOrientation !== undefined) {
                          player.orientation = startingOrientation
                      }
                      // CE mapHandleTransition → mapSetElevation → _partyMemberSyncPosition: the party
                      // goes next to the dude at his new tile — it stayed by the map's default start,
                      // so Smoke turned up away from the player in Arroyo (known_bugs CA74)
                      this.placeParty()
                      zsortMap(this.objects)
                      centerCamera(player.position)
                      afterPlace?.()
                      // CE objectSetLocation: set down on an exit grid, the dude takes it — a new
                      // transition, handled by the next game tick's mapHandleTransition (AG18)
                      setTimeout(() => {
                          if (world.player === player && this === world.gMap) {
                              player.checkExitGrid()
                          }
                      }, 0)
                  }
        this.loadMap(mapName, startingPosition, startingElevation, place)
    } else {
        dbgWarn('map', "couldn't lookup map name for map ID " + mapID)
    }
}
