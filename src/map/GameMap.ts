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

import { pathfinderFindPathPoints } from './pathfinder.js'
import { Config } from '../config.js'
import { getCurrentMapInfo, mapIndexOf } from '../data.js'
import * as Events from '../events.js'
import {
    hexDistance,
    hexFromScreen,
    hexInDirection,
    hexInDirectionDistance,
    hexLine,
    hexNeighbors,
    hexToScreen,
    hexesInRadius,
    HEX_GRID_SIZE,
    Point,
} from '../geometry.js'
import globalState from '../globalState.js'
import { world } from '../state/world.js'
import { services } from '../state/services.js'
import * as Lightmap from '../lightmap.js'
import { dbg, dbgWarn } from '../logger.js'
import { Critter, deserializeObj, dudeStandAtMapLoad, Obj, zsortMap } from '../object.js'
import { critterKill } from '../critter.js'
import { centerCamera } from '../renderer.js'
import { computeMapContentBounds, computeObjectContentBounds, computeScrollBlockerBounds } from '../render/camera.js'
import * as Scripting from '../scripting.js'
import { fromTileNum, hexToTile, toTileNum } from '../tile.js'
import { arrayRemove } from '../util.js'

// Representation of game map and its serialized forms

// TODO: Spatial type
type Spatial = any

export interface SerializedSpatial {
    script: string
    tileNum: number
    // CE Script.sp.radius — the map data's `range`. (Saves before 2026-10-18 wrote an
    // always-0 `radius` instead; they fall back to 0 = exact tile.)
    range?: number
    radius?: number
    lvars?: { [lvar: number]: any }
}

export interface SerializedMap {
    name: string
    mapID: number
    numLevels: number

    mapScript: /* SerializedScript */ any
    objects: /* SerializedObj */ any[][]
    spatials: SerializedSpatial[][]

    floorMap: string[][]
    roofMap: string[][]

    mapObj: any // required?

    // CE ref: map.cc gMapHeader.lastVisitTime — ticks when player last left this map (0 = never)
    lastVisitTime?: number
}

export class GameMap {
    name: string | null = null
    startingPosition!: Point
    startingElevation!: number
    numLevels!: number

    currentElevation = 0 // current map elevation

    floorMap: string[][] | null = null // Floor tilemap
    roofMap: string[][] | null = null // Roof tilemap

    mapScript: any = null // Current map script object
    objects: Obj[][] | null = null // Map objects on all levels
    spatials: any[][] | null = null // Spatials on all levels

    // CE ref: map.cc gMapHeader.lastVisitTime — ticks when player last left this map (0 = never)
    lastVisitTime: number = 0

    private _removalQueue: Obj[] = []

    mapObj: any = null
    mapID!: number
    // CE map.cc mapLoad: the random encounter set up (wmSetupRandomEncounter) once the map
    // script's map_enter_p_proc has run — doEnterNewMap runs it there, then clears it
    encounterSetup: (() => void) | null = null

    // Cached isOutdoor() result for the current map+elevation.
    // Reset whenever we (re)load a map or change elevation.
    /** @internal — exposed for mapLoader.ts; do not access externally. */
    _isOutdoorCached: boolean | null = null
    /** @internal — exposed for mapLoader.ts; do not access externally. */
    _isOutdoorCachedElevation: number = -1

    getObjects(level?: number): Obj[] {
        // While a map loads `objects` is null (mapLoader clears it); input handlers such as
        // the mouse-move hover test can still ask — nothing is there yet.
        if (!this.objects) {
            return []
        }
        return this.objects[level === undefined ? this.currentElevation : level] ?? []
    }

    getSpatials(level?: number): any[] {
        return this.spatials![level === undefined ? this.currentElevation : level]
    }

    getObjectsAndSpatials(level?: number): Obj[] {
        return this.getObjects().concat(this.getSpatials())
    }

    addObject(obj: Obj, level?: number): void {
        const elevation = level === undefined ? this.currentElevation : level
        this.objects![elevation].push(obj)
        obj.elevation = elevation // (its spatial checks and move_to read it)
        // CE ref: objAddToMap (obj.cc) — purely spatial placement; does NOT fire map_enter_p_proc.
        // map_enter_p_proc is fired once per map load by scriptsExecMapEnterProc, not on every add.
        // Calling enterMap() here causes infinite recursion when move_to is used inside map_enter_p_proc.
    }

    removeObject(obj: Obj): void {
        this._removalQueue.push(obj)
    }

    /** Destroyed this tick (destroy_object), still waiting in the removal queue. */
    isBeingRemoved(obj: Obj): boolean {
        return this._removalQueue.includes(obj)
    }

    // Drain the deferred removal queue. Called once per heartbeat tick from main.ts
    // after all per-frame script/animation updates have run. Draining at the end of
    // the tick prevents index drift when a script removes objects during iteration.
    drainRemovalQueue(): void {
        if (this._removalQueue.length === 0) {
            return
        }
        const toRemove = this._removalQueue
        this._removalQueue = []
        for (const obj of toRemove) {
            let found = false
            for (let level = 0; level < this.numLevels; level++) {
                const objects = this.objects![level]
                for (let i = 0; i < objects.length; i++) {
                    if (objects[i] === obj) {
                        dbg('object', 'drainRemovalQueue: removing index %d (%o)', i, obj)
                        objects.splice(i, 1)
                        found = true
                        break
                    }
                }
                if (found) {
                    break
                }
            }
            if (!found) {
                dbgWarn('object', 'drainRemovalQueue: object not found on map')
            }
        }
    }

    // skipDestroyProc: the destroying script is the object's own (CE scriptExecProc skips a running
    // program, see destroy_object)
    destroyObject(obj: Obj, skipDestroyProc = false): void {
        // CE object.cc / opDestroyObject: _combat_delete_critter — out of the turn order
        if (obj.type === 'critter' && world.inCombat) {
            world.combat?.removeCombatant(obj as Critter)
        }
        if (!skipDestroyProc) {
            Scripting.destroy(obj)
        }
        this.removeObject(obj)
        // CE objectDestroy → _obj_turn_off_light / tileWindowRefresh: a light source (any intensity, radius 0
        // lights its own tile), or a wall /
        // scenery that shaped the light, leaves the lightmap at once
        if (
            Config.engine.doFloorLighting &&
            ((obj.lightIntensity ?? 0) > 0 || obj.type === 'wall' || obj.type === 'scenery')
        ) {
            Lightmap.rebuildLight()
        }
    }

    hasRoofAt(pos: Point, elevation?: number): boolean {
        if (elevation === undefined) {
            elevation = this.currentElevation
        }

        const tilePos = hexToTile(pos)
        return this.mapObj.levels[elevation].tiles.roof[tilePos.y][tilePos.x] !== 'grid000'
    }

    // Heuristic: is the current elevation an "outdoor" map?
    //
    // Fallout 2 map files don't flag indoor vs outdoor, but indoor maps
    // (buildings, caves, vaults) tile their whole ceiling with roof art,
    // while outdoor maps (desert, town exteriors, worldmap encounters)
    // leave the roof layer mostly 'grid000' (no roof). We count the ratio
    // of non-'grid000' roof tiles on the current elevation: if more than
    // half the roof tiles are empty, it's outdoor.
    //
    // Used by the lighting system to decide whether a script's
    // set_light_level override should be honored. Indoor maps often dim
    // themselves to 40% in map_enter_p_proc for atmosphere; that looks
    // fine in a cave but pins the ambient below noon brightness outside.
    isOutdoor(): boolean {
        if (!this.mapObj || !this.mapObj.levels || !this.mapObj.levels[this.currentElevation]) {
            return false
        }
        if (this._isOutdoorCached !== null && this._isOutdoorCachedElevation === this.currentElevation) {
            return this._isOutdoorCached
        }

        const roof = this.mapObj.levels[this.currentElevation].tiles.roof
        let total = 0
        let empty = 0
        for (let y = 0; y < roof.length; y++) {
            const row = roof[y]
            for (let x = 0; x < row.length; x++) {
                total++
                if (row[x] === 'grid000') {
                    empty++
                }
            }
        }

        const result = total > 0 && empty / total > 0.5
        this._isOutdoorCached = result
        this._isOutdoorCachedElevation = this.currentElevation
        dbg(
            'map',
            `[lighting] isOutdoor(${this.name}, elev ${this.currentElevation}) = ${result} ` +
                `(${empty}/${total} empty roof tiles)`,
        )
        return result
    }

    updateMap(): void {
        // CE ref: scripts.cc:2601 scriptsExecMapUpdateScripts — iterates ALL script lists
        // regardless of elevation, so off-floor critters still tick.
        if (!this.objects) {
            return
        } // no map loaded yet
        // CE destroy_object removes the object at once: one destroyed and still waiting in the
        // removal queue gets no map update (Anna's ghost dropped her bones twice)
        const destroyed = new Set(this._removalQueue)
        const allObjs: Obj[] = (this.objects as Obj[][])
            .reduce((acc, level) => acc.concat(level), [])
            .filter((o) => !destroyed.has(o))
        if (this.spatials) {
            ;(this.spatials as any[][]).forEach((level) => level.forEach((s: any) => allObjs.push(s)))
        }
        Scripting.updateMap(this.mapScript, allObjs, this.currentElevation)
    }

    changeElevation(level: number, updateScripts = false, isMapLoading = false) {
        if (!this.mapObj.levels[level]) {
            dbgWarn('map', `changeElevation: elevation ${level} does not exist`)
            return
        }
        const oldElevation = this.currentElevation
        this.currentElevation = level
        world.currentElevation = level // TODO: Get rid of this global
        // Invalidate outdoor detection cache — roof layer differs per elevation.
        this._isOutdoorCached = null
        this._isOutdoorCachedElevation = -1
        this.floorMap = this.mapObj.levels[level].tiles.floor
        this.roofMap = this.mapObj.levels[level].tiles.roof
        // Floor bbox kept for diagnostics only (window.mapContentBounds).
        computeMapContentBounds(this.floorMap)
        // the blocker ring and exit grids, before placeParty's paths ([dh2] walk_limit)
        computeScrollBlockerBounds(this.getObjects(level))
        //this.spatials = this.mapObj.levels[level]["spatials"]

        // If we're in combat, end it since we're moving off of that elevation
        if (world.inCombat) {
            world.combat!.forceEnd()
        }

        // CE map change / mapSetElevation: animationStop ends every running animation. The party's
        // too: a companion still walking its old path would walk it on the new map after
        // placeParty — to the old map's tiles, across the map from the player (CA154)
        for (const obj of world.gParty.getPartyMembersAndPlayer()) {
            if (obj === world.player) {
                dudeStandAtMapLoad(obj) // CE mapSetElevation: _dude_stand(gDude, rotation, gDude->fid)
            } else if (obj.type === 'critter') {
                ;(obj as Critter).clearAnim()
            }
        }

        // Remove player & party (unless we're loading a new map, in which case they're not present)
        // and place them on the new map
        for (const obj of world.gParty.getPartyMembersAndPlayer()) {
            if (!isMapLoading) {
                arrayRemove(this.objects![oldElevation], obj)
            }

            // Only add the member once, in case changeElevation is called multiple times
            if (this.objects![level].indexOf(obj) === -1) {
                this.objects![level].push(obj)
            }
            obj.elevation = level
        }

        // CE places the party once, before map_enter_p_proc (partyMemberRestore); a
        // re-entry at the same elevation mustn't undo scripts' move_to on party members
        // (e.g. the car trunk, which its script parks next to the car).
        if (isMapLoading || level !== oldElevation) {
            this.placeParty()
        }

        // draw order: the arrays come from the map file / a save in their own order, and
        // the party was just appended (Obj.ts zsortMap, [dh2] object_sort)
        zsortMap(this.objects)

        // Object bbox (diagnostics); the scroll blockers were read above.
        computeObjectContentBounds(this.getObjects())

        // set up renderer data
        services.renderer.initData(
            this.roofMap!,
            this.floorMap!,
            this.getObjects(),
            this.mapObj.levels[level].tiles.roofFlags ?? null,
        )

        if (updateScripts) {
            // TODO: we need some kind of active/inactive flag on scripts to toggle here,
            // since scripts should already be loaded
            //loadObjectScripts(gObjects)
            Scripting.updateMap(this.mapScript, this.getObjectsAndSpatials(), level)
        }

        // rebuild the lightmap
        if (Config.engine.doFloorLighting) {
            Lightmap.resetLight()
            Lightmap.rebuildLight()
        }

        centerCamera(world.player!.position)

        Events.emit('elevationChanged', { elevation: level, oldElevation, isMapLoading })
    }

    // DH2: a black overlay while the elevation switches underneath, faded out over 166 ms.
    // CE map.cc mapSetElevation switches with no fade — [dh2] elevation_fade=0.
    changeElevationFaded(level: number, updateScripts = false): void {
        if (typeof document === 'undefined' || !Config.ui.elevationFade) {
            this.changeElevation(level, updateScripts, false)
            return
        }
        const overlay = document.createElement('div')
        Object.assign(overlay.style, {
            position: 'fixed',
            top: '0',
            left: '0',
            width: '100%',
            height: '100%',
            background: 'black',
            opacity: '1',
            pointerEvents: 'none',
            zIndex: '9000',
        })
        document.body.appendChild(overlay)
        this.changeElevation(level, updateScripts, false)
        requestAnimationFrame(() => {
            overlay.style.transition = 'opacity 166ms linear'
            overlay.style.opacity = '0'
            overlay.addEventListener('transitionend', () => overlay.remove(), { once: true })
        })
    }

    // CE ref: party_member.cc _partyMemberSyncPosition — visible critter members go
    // to alternating sides of the player (rotation +4, then +2) at distance 1, 1, 2, 2,
    // 3, … via _objPMAttemptPlacement. Non-critters (the car trunk) and hidden members
    // stay where they are; their scripts place them.
    placeParty() {
        const dude = world.player
        if (!dude) {
            return
        }
        const clockwise = (dude.orientation + 2) % 6
        const counterClockwise = (dude.orientation + 4) % 6
        let n = 0
        let distance = 2
        for (const member of world.gParty.getPartyMembers()) {
            if (member.type !== 'critter' || GameMap.isHiddenObj(member)) {
                continue
            }
            const rotation = n % 2 !== 0 ? clockwise : counterClockwise
            const tile = hexInDirectionDistance(dude.position, rotation, Math.trunc(distance / 2))
            member.position =
                Config.ui.partyPlacement === 'near'
                    ? (this.nearPartyPlacement(dude, tile, rotation) ?? this.attemptPartyPlacement(dude, tile))
                    : this.attemptPartyPlacement(dude, tile)
            dbg('object', 'placed %o @ %o', member, member.position)
            distance++
            n++
        }
    }

    // CE proto_instance.cc:2184 _obj_attempt_placement: the tile when it's free, else a
    // free tile at distance 2..6 the dude can walk to — the loop runs on after a find,
    // so the last examined tile is kept, as in CE — and, when that ends farther than
    // radius + 2, any free neighbour (reachable or not). Returns the tile to use.
    attemptPlacement(tile: number, elevation: number, radius: number): number {
        if (tile === -1) {
            return -1
        }
        const dude = world.player
        let newTile = tile
        if (this.blockingObjectAt(tile, elevation, 0, null) !== null) {
            let dist = radius >= 1 ? radius : 1
            let attempts = 0
            const from = fromTileNum(tile)
            while (dist < 7) {
                attempts++
                if (attempts >= 100) {
                    break
                }
                for (let rotation = 0; rotation < 6; rotation++) {
                    newTile = toTileNum(hexInDirectionDistance(from, rotation, dist))
                    if (
                        this.blockingObjectAt(newTile, elevation, 0, null) === null &&
                        dist > 1 &&
                        dude &&
                        this.recalcPath(dude.position, fromTileNum(newTile), false, dude).length > 0
                    ) {
                        break
                    }
                }
                dist++
            }
            if (radius !== 1 && dist > radius + 2) {
                for (let rotation = 0; rotation < 6; rotation++) {
                    const candidate = toTileNum(hexInDirection(from, rotation))
                    if (this.blockingObjectAt(candidate, elevation, 0, null) === null) {
                        newTile = candidate
                        break
                    }
                }
            }
        }
        return newTile
    }

    // CE ref: proto_instance.cc:2244 _objPMAttemptPlacement + worldmap.cc
    // wmEvalTileNumForPlacement (not blocked, and reachable from the player): if the
    // wanted tile fails, spiral out from the player (direction v%6, step 1) up to 100
    // steps, giving up (back to the wanted tile) once more than 8 hexes away.
    // [dh2] party_placement=near (default; not in CE): CE's tile when it is free and close, else
    // the free tile nearest the dude — his neighbours first, then the ring around them — that he
    // reaches in a few steps. CE's fallback (attemptPartyPlacement) spirals out up to 8 hexes and
    // takes any reachable tile, which put companions inside the next building.
    private nearPartyPlacement(dude: Obj, tile: Point, startRotation: number): Point | null {
        const free = (p: Point, maxSteps: number): boolean => {
            if (this.blockingObjectAt(toTileNum(p), dude.elevation, 0, dude) !== null) {
                return false
            }
            const path = this.recalcPath(dude.position, p, false, dude)
            return path.length > 0 && path.length - 1 <= maxSteps
        }
        const ring = hexDistance(dude.position, tile)
        if (ring <= 2 && free(tile, ring + 1)) {
            return tile
        }
        for (let r = 1; r <= 2; r++) {
            for (let i = 0; i < 6; i++) {
                // the six directions, starting with CE's for this member, so they still fan out
                const p = hexInDirectionDistance(dude.position, (startRotation + i) % 6, r)
                if (free(p, r + 1)) {
                    return p
                }
            }
        }
        // a cramped arrival (a corridor, an exit grid by the map edge): any tile of the rings
        // out to 4 that the dude walks to in a few steps, before CE's spiral (which takes any
        // reachable tile up to 8 hexes away, behind a wall or across a street)
        const rings = hexesInRadius(dude.position, 4)
            .map((p) => ({ p, r: hexDistance(dude.position, p) }))
            .sort((a, b) => a.r - b.r)
        for (const { p, r } of rings) {
            if (free(p, r + 2)) {
                return p
            }
        }
        return null
    }

    private attemptPartyPlacement(dude: Obj, tile: Point): Point {
        const ok = (p: Point): boolean => {
            if (this.blockingObjectAt(toTileNum(p), dude.elevation, 0, dude) !== null) {
                return false
            }
            return this.recalcPath(dude.position, p, false, dude).length > 0
        }
        if (ok(tile)) {
            return tile
        }
        let cur = dude.position
        for (let v = 1; v <= 100; v++) {
            cur = hexInDirection(cur, v % 6)
            if (ok(cur)) {
                return cur
            }
            if (hexDistance(dude.position, cur) > 8) {
                return tile
            }
        }
        return cur
    }

    // CE loadsave.cc lsgLoadGameInSlot → mapLoadSaved → mapLoad: with _loadingGame set,
    // every script's start (scriptsExecStartProc), then map_enter_p_proc and
    // map_update_p_proc run for the restored map — the scripts re-apply what they don't
    // save (the Lighting macro's light level …) and skip their setup through
    // is_loading_game; create / destroy / kill / visibility opcodes refuse meanwhile.
    // The map music starts as on any map load (wmMapMusicStart).
    runLoadGameProcs(): void {
        if (!Config.engine.doLoadScripts) {
            return
        }
        Scripting.setLoadingGame(true)
        try {
            // CE mapLoad: the map script's program loads (its start) at its map_enter_p_proc, before
            // scriptsExecStartProc starts the rest — list by list, the map script's first. Started
            // after the objects, the map script's start undid what theirs exported: sfchina's start
            // set i_gun_merchant back to -1 after Mai Da Chiang's start, and his tables opened as
            // containers after every load (CA247)
            Scripting.startMapScripts(this.mapScript, this.spatials!.flat(), this.objects!.flat())
            // CE loadsave.cc _master_load_list: _SlotMap2Game (the map with its map_enter_p_proc,
            // where override_map_start moves the dude) runs before _obj_load_dude, which puts the
            // dude back on the saved tile and rotation (object.cc). So a map script's
            // override_map_start — the Toxic Caves call it on every entry — doesn't move the
            // player on a load: the saved position (saveload.ts) stays.
            Scripting.enterMap(this.mapScript, this.getObjectsAndSpatials(), this.currentElevation, this.mapID, false)
            this.objects!.forEach((level) => {
                for (const obj of level.slice()) {
                    if (level.includes(obj)) {
                        obj.enterMap()
                    }
                }
            })
            this.spatials!.forEach((level) =>
                level.forEach((spatial) => Scripting.objectEnterMap(spatial, this.currentElevation, this.mapID)),
            )
            Scripting.updateMap(this.mapScript, this.getObjectsAndSpatials(), this.currentElevation)
        } finally {
            Scripting.setLoadingGame(false)
        }
        this.playMapMusic()
    }

    doEnterNewMap(isFirstRun: boolean): void {
        // Tell scripts they've entered the new map

        const objectsAndSpatials = this.getObjectsAndSpatials()
        const overridenStartPos = Scripting.enterMap(
            this.mapScript,
            objectsAndSpatials,
            this.currentElevation,
            this.mapID,
            isFirstRun,
        )

        if (overridenStartPos) {
            // Starting position was overridden by map_enter_p_proc -- use the new one
            dbg('map', 'Starting position overriden to %o', overridenStartPos)
            world.player!.position = overridenStartPos.position
            world.player!.orientation = overridenStartPos.orientation
            // FO2-CE ref: map.cc mapSetupEnter() — elevation from override_map_start is validated
            // against the number of map levels before use. Maps with fewer levels than the script
            // expects (e.g. modinn exported with 2 levels but script targets elevation 2) must not
            // corrupt currentElevation — keep the pre-load value instead.
            const newElev = overridenStartPos.elevation
            if (this.mapObj.levels[newElev]) {
                this.currentElevation = world.currentElevation = newElev
            } else {
                dbgWarn(
                    'map',
                    `override_map_start: elevation ${newElev} out of bounds (map has ${this.numLevels} levels), ignoring`,
                )
            }
        }

        // CE map.cc mapLoad: a random encounter is set up right after the map script's
        // map_enter_p_proc (wmSetupRandomEncounter), before the dude is placed and before every
        // other script's start and map_enter_p_proc (scriptsExecStartProc, scriptsExecMapEnterProc):
        // the encounter's critters get theirs (team, AI packet) like the map's own (CA245)
        const encounterSetup = this.encounterSetup
        this.encounterSetup = null
        encounterSetup?.()

        // place party again, so if the map script overrided the start position we're in the right place
        this.placeParty()
        // the player and the party moved after changeElevation's sort (override_map_start,
        // placeParty): draw order at their new tiles, else the walls between drew over them (CA65)
        zsortMap(this.objects)
        if (overridenStartPos) {
            // CE interpreter_extra.cc opOverrideMapStart: tileSetCenter(tile) — the view follows
            // the moved dude (changeElevation centred it on the header's start)
            centerCamera(world.player!.position)
        }

        Scripting.startMapScripts(this.mapScript, this.spatials!.flat(), this.objects!.flat()!)

        // Tell objects' scripts that they're now on the map. CE ref: scripts.cc
        // scriptsExecMapUpdateScripts builds the script list first and skips scripts
        // removed meanwhile — map_enter procs create and destroy objects, and a live
        // forEach would skip the entries shifted down by a removal.
        // TODO: Does this apply to all levels or just the current elevation?
        this.objects!.forEach((level) => {
            for (const obj of level.slice()) {
                if (level.includes(obj)) {
                    obj.enterMap()
                }
            }
        })
        this.spatials!.forEach((level) =>
            level.forEach((spatial) => Scripting.objectEnterMap(spatial, this.currentElevation, this.mapID)),
        )

        Scripting.updateMap(this.mapScript, objectsAndSpatials, this.currentElevation)
    }

    /** @internal — used by mapLoader.ts via the prototype. */
    playMapMusic(): void {
        // The startup map DH2 loads behind the intro movies and the main menu stays silent:
        // CE has no map loaded there (main.cc), so no map music plays over the movies.
        if (globalState.backgroundMapLoad) {
            return
        }
        const curMapInfo = getCurrentMapInfo()
        dbg('audio', '[Music] curMapInfo:', curMapInfo)
        dbg('audio', '[Music] music field:', curMapInfo?.music)
        services.audioEngine.stopAll()
        // CE map.cc mapLoad starts the looping wind2; wmMapMusicStart replaces it only when
        // maps.txt gives the map music, so a map without a music= entry keeps the wind.
        const music = curMapInfo?.music || 'wind2'
        dbg('audio', '[Music] calling playMusic with:', music)
        services.audioEngine.playMusic(music)
    }

    // Tile → objects index for the current elevation, alive only inside withTileIndex().
    // objectsAtPosition scans every object on the level; a light bake calls it for each
    // tile each light reaches, which on maps of ~3000 objects cost seconds per map load.
    private _tileIndex: Map<number, Obj[]> | null = null

    private static tileKey(p: Point): number {
        return (p.y + 1000) * 4000 + (p.x + 1000)
    }

    /** Run `fn` with objectsAtPosition answered from an index built once. Only for work
     *  that neither moves, adds nor removes objects meanwhile (the light bake), or the
     *  index would be stale. Nested calls reuse the outer index. */
    withTileIndex<T>(fn: () => T): T {
        if (this._tileIndex) {
            return fn()
        }
        const index = new Map<number, Obj[]>()
        for (const obj of this.getObjects()) {
            if (!obj.position) {
                continue
            }
            const key = GameMap.tileKey(obj.position)
            const list = index.get(key)
            if (list) {
                list.push(obj)
            } else {
                index.set(key, [obj])
            }
        }
        this._tileIndex = index
        try {
            return fn()
        } finally {
            this._tileIndex = null
        }
    }

    objectsAtPosition(position: Point): Obj[] {
        if (this._tileIndex) {
            return (this._tileIndex.get(GameMap.tileKey(position)) ?? []).slice()
        }
        return this.getObjects().filter((obj: Obj) => obj.position.x === position.x && obj.position.y === position.y)
    }

    critterAtPosition(position: Point): Critter | null {
        return (this.objectsAtPosition(position).find((obj) => obj.type === 'critter') as Critter) || null
    }

    // CE object flags (obj_types.h). OBJECT_HIDDEN is 0x01 — DH2 also tracks
    // script-driven hiding as `visible === false` (set_obj_visibility).
    static isHiddenObj(o: Obj): boolean {
        return o.visible === false || ((o.flags ?? 0) & 0x01) !== 0
    }

    // CE ref: sfall_opcodes.cc:914-934 BlockType / get_blocking_func — dispatches to one
    // of the per-tile blocking predicates in object.cc:
    //   0 BLOCK  → object.cc:2387 _obj_blocking_at
    //   1 SHOOT  → object.cc:2440 _obj_shoot_blocking_at
    //   2 AI     → object.cc:2496 _obj_ai_blocking_at (stateful: the first critter is
    //              remembered in `aiState.moveBlockObj`; only a second obstacle blocks)
    //   3 SIGHT  → object.cc:2583 _obj_sight_blocking_at
    //   4 SCROLL → CE get_blocking_func's default branch, i.e. _obj_blocking_at
    // (Restored + extended to all 5 types 2026-10-06; the 2-type version was lost in b282cca.)
    blockingObjectAt(
        tile: number,
        elevation: number,
        blockType: number,
        excludeObj?: Obj | null,
        aiState?: { moveBlockObj: Obj | null },
    ): Obj | null {
        if (tile < 0 || tile >= 40000) {
            return null
        }
        const pos = fromTileNum(tile)
        const objs = this.getObjects(elevation)
        const at = (p: Point) => objs.filter((o) => o.position && o.position.x === p.x && o.position.y === p.y)
        const NO_BLOCK = 0x10,
            MULTIHEX = 0x800,
            LIGHT_THRU = 0x20000000,
            SHOOT_THRU = 0x80000000
        const isBlockerType = (o: Obj) => o.type === 'critter' || o.type === 'scenery' || o.type === 'wall'
        const flagsOf = (o: Obj) => (o.flags ?? 0) >>> 0
        const neighbourMultihex = (pred: (o: Obj) => boolean): Obj | null => {
            for (const nb of hexNeighbors(pos)) {
                for (const o of at(nb)) {
                    if ((flagsOf(o) & MULTIHEX) !== 0 && pred(o)) {
                        return o
                    }
                }
            }
            return null
        }

        if (blockType === 3) {
            for (const o of at(pos)) {
                if (o === excludeObj || GameMap.isHiddenObj(o)) {
                    continue
                }
                if ((flagsOf(o) & LIGHT_THRU) !== 0) {
                    continue
                }
                if (o.type === 'scenery' || o.type === 'wall') {
                    return o
                }
            }
            return null
        }

        if (blockType === 1) {
            const centre = (o: Obj) => {
                const f = flagsOf(o)
                if (o === excludeObj || GameMap.isHiddenObj(o)) {
                    return false
                }
                // CE: (flags & NO_BLOCK) == 0 || (flags & SHOOT_THRU) == 0
                if ((f & NO_BLOCK) !== 0 && (f & SHOOT_THRU) !== 0) {
                    return false
                }
                // SFALL fix kept by CE: corpses don't block line of fire.
                if (o.type === 'critter') {
                    return !(o as Critter).dead
                }
                return o.type === 'scenery' || o.type === 'wall'
            }
            const multihex = (o: Obj) => {
                if (o === excludeObj || GameMap.isHiddenObj(o) || (flagsOf(o) & NO_BLOCK) !== 0) {
                    return false
                }
                if (o.type === 'critter') {
                    return !(o as Critter).dead
                }
                return o.type === 'scenery' || o.type === 'wall'
            }
            for (const o of at(pos)) {
                if (centre(o)) {
                    return o
                }
            }
            return neighbourMultihex(multihex)
        }

        const plain = (o: Obj) =>
            o !== excludeObj && !GameMap.isHiddenObj(o) && (flagsOf(o) & NO_BLOCK) === 0 && isBlockerType(o)

        if (blockType === 2) {
            const state = aiState ?? { moveBlockObj: null }
            const check = (o: Obj): boolean => {
                if (!plain(o)) {
                    return false
                }
                if (state.moveBlockObj !== null || o.type !== 'critter') {
                    return true
                }
                state.moveBlockObj = o
                return false
            }
            for (const o of at(pos)) {
                if (check(o)) {
                    return o
                }
            }
            return neighbourMultihex(check)
        }

        // BLOCK (0) and the SCROLL (4) fallback.
        for (const o of at(pos)) {
            if (plain(o)) {
                return o
            }
        }
        return neighbourMultihex(plain)
    }

    // CE ref: animation.cc _make_straight_path_func + sfall_opcodes.cc:937
    // op_make_straight_path — screen-space Bresenham from source's tile toward `to`,
    // returning the first obstacle reported by blockingObjectAt(). The start tile is
    // checked (excluding `source` itself); the walk stops on reaching `to`'s row/column
    // without testing it. In SHOOT mode (CE a6 == 32) OBJECT_SHOOT_THRU obstacles are
    // ignored. Runs at `source`'s own elevation.
    straightPathBlockingObject(source: Obj, to: Point, blockType: number): Obj | null {
        return this.straightPathObstacle(source, source.position, to, blockType, null)
    }

    // Full CE _make_straight_path_func(obj, from, to, NULL, &obstacle, a6, callback):
    // walks from `from` (not necessarily `source`'s tile) and skips `prev`, the value
    // *obstaclePtr held on entry — combat loops pass the last obstacle so the walk
    // continues past it. Shoot mode (blockType 1 ⇔ CE a6 == 32) ignores SHOOT_THRU.
    // `passFlags` (DH2, [dh2] sight_through): objects with any of these flags don't stop the line.
    straightPathObstacle(
        source: Obj,
        from: Point,
        to: Point,
        blockType: number,
        prev: Obj | null,
        passFlags = 0,
    ): Obj | null {
        const elev = source.elevation
        const shoot = blockType === 1
        const aiState = { moveBlockObj: null as Obj | null }
        const test = (p: Point): Obj | null => {
            const o = this.blockingObjectAt(toTileNum(p), elev, blockType, source, aiState)
            if (o === null || o === prev) {
                return null
            }
            if (shoot && (((o.flags ?? 0) >>> 0) & 0x80000000) !== 0) {
                return null
            }
            if (passFlags !== 0 && (((o.flags ?? 0) >>> 0) & passFlags) !== 0) {
                return null
            }
            return o
        }

        const first = test(from)
        if (first) {
            return first
        }

        const fromSc = hexToScreen(from.x, from.y)
        const toSc = hexToScreen(to.x, to.y)
        // CE starts and ends at the hex centres: tileToScreenXY (the hex's top-left) + (16, 8).
        // DH2's hexToScreen already is the centre (the hex spans −16…15, −9…6 around it), so
        // CE's +16 / +8 on top of it put both ends into the next hex: the line tested the
        // neighbours' tiles and could miss the target's own (known_bugs CA77). The centre is
        // hexToScreen − (0, 1) (the hex spans −9…6 around it, top-left + 8 = −1; AG37), as
        // Combat.straightPathNodes has it.
        let tileX = fromSc.x,
            tileY = fromSc.y - 1
        const toX = toSc.x,
            toY = toSc.y - 1
        const stepX = Math.sign(toX - tileX),
            stepY = Math.sign(toY - tileY)
        const ddx = 2 * Math.abs(toX - tileX),
            ddy = 2 * Math.abs(toY - tileY)
        let prevTile = from

        if (ddx <= ddy) {
            let middle = ddx - ddy / 2
            while (true) {
                const cur = hexFromScreen(tileX, tileY)
                if (tileY === toY) {
                    return null
                }
                if (middle >= 0) {
                    tileX += stepX
                    middle -= ddy
                }
                tileY += stepY
                middle += ddx
                if (cur.x !== prevTile.x || cur.y !== prevTile.y) {
                    const o = test(cur)
                    if (o) {
                        return o
                    }
                    prevTile = cur
                }
            }
        } else {
            let middle = ddy - ddx / 2
            while (true) {
                const cur = hexFromScreen(tileX, tileY)
                if (tileX === toX) {
                    return null
                }
                if (middle >= 0) {
                    tileY += stepY
                    middle -= ddx
                }
                tileX += stepX
                middle += ddy
                if (cur.x !== prevTile.x || cur.y !== prevTile.y) {
                    const o = test(cur)
                    if (o) {
                        return o
                    }
                    prevTile = cur
                }
            }
        }
    }

    /// Draws a line between a and b, returning the first object hit
    hexLinecast(a: Point, b: Point): Obj | null {
        // CE ref: object.cc:2440 _obj_shoot_blocking_at — skips OBJECT_SHOOT_THRU
        // (0x80000000), OBJECT_HIDDEN, dead critters, and non-blocking objects.
        let line = hexLine(a, b)
        if (line === null) {
            return null
        }
        line = line.slice(1, -1)
        const SHOOT_THRU = 0x80000000
        for (let i = 0; i < line.length; i++) {
            const objs = this.objectsAtPosition(line[i])
            for (const o of objs) {
                const flags = o.flags ?? 0
                if (GameMap.isHiddenObj(o)) {
                    continue
                }
                if ((flags & SHOOT_THRU) !== 0) {
                    continue
                }
                if (o.type === 'critter' && (o as any).dead) {
                    continue
                }
                if (!o.blocks()) {
                    continue
                }
                return o
            }
        }
        return null
    }

    // CE animation.cc _make_path → pathfinderFindPath (src/map/pathfinder.ts). The goal
    // tile must be free unless `isGoalBlocking` is false (CE a5); `mover` (default: the
    // player) decides door use and goo cost and doesn't block itself.
    // walkLimit false: a script's walk (animate_move_obj_to_tile, reg_anim moves) ignores the
    // [dh2] walk_limit border — CE has none, and NPCs leaving by the map edge need it (CA188)
    recalcPath(start: Point, goal: Point, isGoalBlocking?: boolean, mover?: Obj, walkLimit = true) {
        if (
            start.x < 0 ||
            start.x >= HEX_GRID_SIZE ||
            start.y < 0 ||
            start.y >= HEX_GRID_SIZE ||
            goal.x < 0 ||
            goal.x >= HEX_GRID_SIZE ||
            goal.y < 0 ||
            goal.y >= HEX_GRID_SIZE
        ) {
            return []
        }
        return pathfinderFindPathPoints(
            mover ?? world.player ?? null,
            start,
            goal,
            isGoalBlocking !== false,
            false,
            walkLimit,
        )
    }

    serialize(): SerializedMap {
        return {
            name: this.name!,
            mapID: this.mapID,
            numLevels: this.numLevels,
            mapObj: {
                levels: this.mapObj.levels.map((level: any) => ({ tiles: level.tiles })),
                startPosition: this.mapObj.startPosition,
                startOrientation: this.mapObj.startOrientation,
            },

            // roof/floor maps
            roofMap: this.roofMap!,
            floorMap: this.floorMap!,

            mapScript: this.mapScript ? this.mapScript._serialize() : null,
            // The party (player, companions, the car trunk) travels with the player, so
            // it isn't part of the map snapshot — otherwise a revisit restores a second
            // copy next to the one that walked in (CE removes the party before mapSave).
            objects: this.objects!.map((level: Obj[]) => {
                const party = new Set<Obj>(world.gParty.getPartyMembersAndPlayer())
                return level
                    .filter((obj): obj is Obj => obj !== null && !party.has(obj) && !(obj as any)._transient)
                    .map((obj) => obj.serialize())
            }),
            // FO2-CE ref: map.cc mapSave — spatials persist their LVARs across saves
            spatials: this.spatials
                ? this.spatials.map((level) =>
                      level.map((s: Spatial): SerializedSpatial => ({
                          script: s.script,
                          tileNum: s.tileNum,
                          range: s.range ?? 0,
                          lvars: s._script ? Scripting.varsForSave(s._script.lvars) : undefined,
                      })),
                  )
                : [[], [], []],
            // CE ref: map.cc gMapHeader.lastVisitTime — record exit tick so days_since_visited works
            lastVisitTime: world.gameTickTime,
        }
    }

    deserialize(obj: SerializedMap): void {
        this.name = obj.name
        // the maps.txt index by name, as mapLoad (saves before 2026-11-10 hold the stale header
        // value, e.g. denbus2's -1)
        const byName = mapIndexOf(obj.name)
        this.mapID = byName >= 0 ? byName : obj.mapID
        this.numLevels = obj.numLevels
        this.mapObj = obj.mapObj
        // No map script is current while the saved one loads, so it is its own map script
        // (Scripting.loadScript) and its startup code's exports land on it, not on the map
        // script current before the load: CE frees the old programs and their exported
        // variables first (scripts.cc _scr_remove_all_force → _exportClearAllVariables), and
        // the new map program's opExportVariable (interpreter.cc, export.cc
        // externalVariableCreate) makes each one again, 0 (CA254).
        Scripting.setMapScript(null)
        this.mapScript = obj.mapScript ? Scripting.deserializeScript(obj.mapScript) : null
        // The restored map script is the current one before the objects' scripts load: they (and
        // the map script itself) took the map script current at that moment — the map just left —
        // so map_var / set_map_var used that map's MVARs. Back in the Vault City courtyard from
        // Downtown, Andy read Downtown's MVAR 4 (Skeeve dead) as "Auto-Doc fixed" (CA146).
        if (this.mapScript) {
            this.mapScript._mapScript = this.mapScript
        }
        Scripting.setMapScript(this.mapScript)
        this.objects = obj.objects.map((level, levelIdx) =>
            level.map((o) => {
                const deserialized = deserializeObj(o)
                deserialized.elevation = levelIdx
                return deserialized
            }),
        )
        this.lastVisitTime = obj.lastVisitTime ?? 0
        // CE critterIsDead is HP <= 0 (there is no separate flag). A critter saved with HP
        // at or below 0 but without DH2's `dead` flag (saves written while a kill was
        // lost) stood up again with 0 HP — "Dead" on examine, yet walking and fighting,
        // and killing it again could hang the combat. It comes back as a corpse: the
        // kill_critter path (no animation, no destroy_p_proc, no XP).
        for (const level of this.objects) {
            for (const o of level) {
                if (o instanceof Critter && !o.isPlayer && !o.dead && o.stats.getBase('HP') <= 0) {
                    dbgWarn(
                        'map',
                        `[Deserialize] ${o.name} (${o.uid}) has ${o.stats.getBase('HP')} HP: restored as dead`,
                    )
                    critterKill(o, undefined, false)
                }
            }
        }
        // Restore spatials: re-load scripts from names, then reapply saved LVARs.
        // FO2-CE ref: map.cc mapLoad — spatials are always re-initialized from map data
        if (Array.isArray(obj.spatials)) {
            this.spatials = obj.spatials.map((level, elevation) =>
                level.map((s: SerializedSpatial) => {
                    const spatial: Spatial = {
                        script: s.script,
                        tileNum: s.tileNum,
                        range: s.range ?? s.radius ?? 0,
                        elevation,
                        isSpatial: true,
                        position: fromTileNum(s.tileNum),
                    }
                    const scr = Scripting.loadScript(s.script)
                    if (scr) {
                        if (s.lvars) {
                            scr.lvars = s.lvars
                        }
                        spatial._script = scr
                    }
                    return spatial
                }),
            )
        } else {
            this.spatials = [[], [], []]
        }
        this.roofMap = obj.roofMap
        this.floorMap = obj.floorMap
        computeMapContentBounds(this.floorMap)
        this.currentElevation = 0 // TODO

        //this.mapObj = {levels: [{tiles: {floor: this.floorMap, roof: this.roofMap}}]} // TODO: add dimension to roofMap

        // TODO: reset scriptingEngine?
    }
}
