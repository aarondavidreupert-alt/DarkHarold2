// Script opcodes: tiles, movement, map loading and start positions, the world map, movies and the game UI (CE op_tile_num, op_move_to, op_load_map, op_play_gmovie, ...).
// Methods of the Script class (scripting.ts), kept here by topic and installed on its prototype
// there; vmBridge.ts and the Lua prelude call them as before (wiki/code_quality.md Q16).

import type { Script } from '../../scripting.js'
import { Critter, Obj, zsortObject } from '../../object.js'
import * as Endgame from '../../endgame.js'
import { scriptMovieFlags, gameMoviePlay } from '../../gameMovie.js'
import * as Worldmap from '../../worldmap.js'
import { arrayRemove } from '../../util.js'
import { centerCamera } from '../../renderer.js'
import { fromTileNum, toTileNum } from '../../tile.js'
import { getCenterTile } from '../../render/camera.js'
import { world } from '../../state/world.js'
import { uiState } from '../../state/uiState.js'
import { hexDirectionTo, hexDistance, hexInDirection } from '../../geometry.js'
import { lookupMapName, setMapMusicOverride } from '../../data.js'

import { uiPort } from '../../uiPort.js'
import { isDh1 } from '../../gameProfile.js'
import { trackScene } from '../../sceneWait.js'
import { F1_GVAR_LOAD_MAP_INDEX } from '../../worldmap/fo1/rules.js'
import {
    currentMapID,
    inMapEnter,
    isLoadingGame,
    info,
    isGameObject,
    isMapScriptOwner,
    isSpatial,
    log,
    requestScript,
    scriptingState,
    setGameUiDisabled,
    setGlobalVar,
    startTransitionPrefetch,
    warn,
} from '../../scripting.js'

export const mapOpcodes = {
    // tiles
    tile_distance_objs(this: Script, a: Obj, b: Obj) {
        if (!isSpatial(a) && !isSpatial(b) && (!isGameObject(a) || !isGameObject(b))) {
            warn('tile_distance_objs: ' + a + ' or ' + b + ' are not game objects')
            return null
        }
        // CE opTileDistanceBetweenObjects: 9999 across elevations
        if (!isSpatial(a) && !isSpatial(b) && a.elevation !== b.elevation) {
            return 9999
        }
        return hexDistance(a.position, b.position)
    },
    tile_distance(this: Script, a: number, b: number) {
        if (a === -1 || b === -1) {
            return 9999
        }
        return hexDistance(fromTileNum(a), fromTileNum(b))
    },
    tile_num(this: Script, obj: Obj) {
        // CE opGetObjectTile: obj->tile — a map script's hidden owner stands on tile 1 (mapScriptOwner)
        if (!isSpatial(obj) && !isGameObject(obj) && !isMapScriptOwner(obj)) {
            warn('tile_num: not a game object: ' + obj, undefined, this)
            return null
        }
        return toTileNum(obj.position)
    },
    tile_contains_pid_obj(this: Script, tile: number, elevation: number, pid: number): any {
        const pos = fromTileNum(tile)
        const objects = world.gMap!.getObjects(elevation)
        for (let i = 0; i < objects.length; i++) {
            if (objects[i].position.x === pos.x && objects[i].position.y === pos.y && objects[i].pid === pid) {
                return objects[i]
            }
        }
        return 0 // it's not there
    },
    // CE interpreter_extra.cc tileIsVisible: near the view's centre tile — the tile-number
    // difference within 5 columns (% 200) or 5 rows (/ 200); CE's own loose test, kept
    tile_is_visible(this: Script, tile: number) {
        const c = getCenterTile()
        const d = Math.abs(c.y * 200 + c.x - tile)
        return d % 200 < 5 || Math.trunc(d / 200) < 5 ? 1 : 0
    },
    // CE ref: sfall_opcodes.cc:951 op_obj_blocking_at — first blocking object at
    // (tile, elevation) for block type 0=BLOCK/1=SHOOT/2=AI/3=SIGHT/4=SCROLL
    // (see GameMap.blockingObjectAt); SHOOT drops OBJECT_SHOOT_THRU obstacles.
    obj_blocking_at(this: Script, tile: number, elevation: number, blockingType: number): Obj | null {
        if (!world.gMap) {
            return null
        }
        const o = world.gMap.blockingObjectAt(tile, elevation, blockingType, null)
        if (o && blockingType === 1 && (((o.flags ?? 0) >>> 0) & 0x80000000) !== 0) {
            return null
        }
        return o
    },
    // CE ref: sfall_opcodes.cc:937 op_make_straight_path — screen-space straight line
    // from obj's tile to dest, returning the first obstacle (animation.cc
    // _make_straight_path_func; see GameMap.straightPathBlockingObject).
    make_straight_path(this: Script, obj: Obj, destTile: number, blockingType: number): Obj | null {
        if (!isGameObject(obj) || !world.gMap) {
            return null
        }
        return world.gMap.straightPathBlockingObject(obj, fromTileNum(destTile), blockingType)
    },
    tile_num_in_direction(this: Script, tile: number, direction: number, distance: number) {
        if (distance === 0) {
            //warn("tile_num_in_direction: distance=" + distance)
            return -1
        }
        let newTile = hexInDirection(fromTileNum(tile), direction)
        for (
            let i = 0;
            i < distance - 1;
            i++ // repeat for each further distance
        ) {
            newTile = hexInDirection(newTile, direction)
        }
        return toTileNum(newTile)
    },
    // CE opTileInTileRect: only ul and lr count — lr.x <= x <= ul.x, ul.y <= y <= lr.y, inclusive
    tile_in_tile_rect(this: Script, ul: number, ur: number, ll: number, lr: number, t: number) {
        void ur
        void ll
        const x = t % 200,
            y = Math.trunc(t / 200)
        return x >= lr % 200 && x <= ul % 200 && y >= Math.trunc(ul / 200) && y <= Math.trunc(lr / 200) ? 1 : 0
    },
    // CE opTileContainsObjectWithPid: the objects on that tile of the given elevation
    tile_contains_obj_pid(this: Script, tile: number, elevation: number, pid: number) {
        const p = fromTileNum(tile)
        return world
            .gMap!.getObjects(elevation)
            .some((o) => o.pid === pid && o.position?.x === p.x && o.position?.y === p.y)
            ? 1
            : 0
    },
    rotation_to_tile(this: Script, srcTile: number, destTile: number) {
        // CE interpreter_extra.cc opGetRotationToTile → tile.cc tileGetRotationTo: the screen-space
        // angle in 60° sectors, never -1 (the same tile gives ROTATION_SE). DH2 took the neighbour
        // hex nearest to dest, which differs from CE's sector for some far tiles.
        return hexDirectionTo(fromTileNum(srcTile), fromTileNum(destTile))
    },
    move_to(this: Script, obj: Obj, tileNum: number, elevation: number): number {
        if (!isGameObject(obj)) {
            warn('move_to: not a game object: ' + obj)
            return -1
        }
        // CE opMoveTo → objectSetLocation(object, tile, elevation): the object's own
        // elevation decides; a critter leaving its elevation leaves combat; returns the tile
        const isPlayer = obj instanceof Critter && obj.isPlayer
        const fromElevation = isPlayer ? world.currentElevation : (obj.elevation ?? world.currentElevation)
        if (elevation !== fromElevation) {
            info('move_to: moving to elevation ' + elevation)
            // CE objectSetLocation (object.cc ~1411-1490) moves the dude to the tile before
            // mapSetElevation → _partyMemberSyncPosition, so the party gathers at the new tile
            // (ladders), not at the old tile's coordinates on the new elevation.
            if (isPlayer) {
                obj.position = fromTileNum(tileNum)
            }
            if (isPlayer) {
                world.gMap!.changeElevationFaded(elevation, true)
            } else {
                const levels: Obj[][] = world.gMap!.objects ?? []
                if (levels[fromElevation]) {
                    arrayRemove(levels[fromElevation], obj)
                }
                if (levels[elevation] && !levels[elevation].includes(obj)) {
                    levels[elevation].push(obj)
                }
                obj.elevation = elevation
                if (obj.type === 'critter' && world.inCombat) {
                    world.combat?.removeCombatant(obj as Critter)
                }
            }
        }
        obj.position = fromTileNum(tileNum)
        // CE objectSetLocation re-inserts the object by its new tile (draw order, CA65)
        zsortObject(obj)

        if (isPlayer) {
            centerCamera(obj.position)
        }
        return tileNum
    },
    // CE interpreter_extra.cc opSetMapStart — map_set_elevation, tile_set_center and
    // mapSetStart(tile, elevation, rotation).
    set_map_start(this: Script, x: number, y: number, elevation: number, rotation: number) {
        const gMap = world.gMap
        if (!gMap) {
            return
        }
        if (elevation !== gMap.currentElevation) {
            gMap.changeElevation(elevation, true)
        }
        centerCamera({ x, y })
        gMap.mapObj.startPosition = { x, y }
        gMap.mapObj.startOrientation = rotation
        gMap.mapObj.startElevation = elevation
    },
    override_map_start(this: Script, x: number, y: number, elevation: number, rotation: number) {
        log('override_map_start', [x, y, elevation, rotation])
        info(`override_map_start: ${x}, ${y} / elevation ${elevation}`)
        // CE opOverrideMapStart moves the dude at once (rotation, location, view centre).
        // In the map script's map_enter_p_proc the map loader places the party from it;
        // anywhere else the player moves now.
        if (inMapEnter) {
            scriptingState.overrideStartPos = { position: { x, y }, orientation: rotation, elevation }
            // The rest of map_enter_p_proc already sees the dude there (CE obj_move_to_tile
            // runs at once): Fallout 1's caravan maps (carenctr Place_Caravan) put the driver
            // and the guards at tile_num / elevation(dude_obj) right after this call — on the
            // header's start elevation they were out of reach of the player. A loaded game
            // keeps its saved position (the loader ignores the override there).
            const dude = world.player
            const levels: Obj[][] | null = world.gMap?.objects ?? null
            if (dude && levels?.[elevation] && !isLoadingGame()) {
                if (dude.elevation !== elevation) {
                    arrayRemove(levels[dude.elevation] ?? [], dude)
                    if (!levels[elevation].includes(dude)) {
                        levels[elevation].push(dude)
                    }
                    dude.elevation = elevation
                }
                dude.position = { x, y }
                dude.orientation = rotation
            }
            return
        }
        const player = world.player
        if (!player) {
            return
        }
        player.orientation = rotation
        this.move_to(player, 200 * y + x, elevation)
    },
    // game
    load_map(this: Script, map: number | string, startLocation: number) {
        log('load_map', [map, startLocation])
        info('load_map: ' + map)
        // CE interpreter_extra.cc opLoadMap: the entrance goes to GVAR_LOAD_MAP_INDEX (27),
        // which the new map's map_enter_p_proc reads to place the player; a negative
        // map index does nothing.
        // The load is a map transition (mapSetTransition → mapHandleTransition), which
        // puts the worldmap party on the new map's area (wmTeleportToArea).
        // CE mapSetTransition only records it: the main loop changes maps after the
        // script returns and any dialogue has closed (processMapTransition), not
        // in the middle of the running script
        // (DH1: fallout1-ce intextra.cc op_load_map — Fallout 1's GVAR_LOAD_MAP_INDEX is 32)
        const loadMapIndex = isDh1() ? F1_GVAR_LOAD_MAP_INDEX : 27
        if (typeof map === 'string') {
            setGlobalVar(loadMapIndex, startLocation)
            scriptingState.pendingMapTransition = map.split('.')[0].toLowerCase()
            startTransitionPrefetch(scriptingState.pendingMapTransition)
        } else if (map >= 0) {
            setGlobalVar(loadMapIndex, startLocation)
            scriptingState.pendingMapTransition = map
            startTransitionPrefetch(lookupMapName(map))
        }
    },
    // CE ref: interpreter_extra.cc opMarkAreaKnown — type 0 (town): state
    // CITY_STATE_INVISIBLE (-66) hides it, anything else shows it
    // (wmAreaSetVisibleState force) and sets the visited state (1 known, 2 visited);
    // type 1: wmMapMarkVisited(mapIdx) marks the area containing that map visited.
    mark_area_known(this: Script, areaType: number, areaID: number, state: number) {
        log('mark_area_known', [areaType, areaID, state])
        if (areaType === 0) {
            if (state === -66) {
                Worldmap.setAreaVisible(areaID, false)
            } else {
                Worldmap.setAreaVisible(areaID, true)
                Worldmap.setAreaVisitedState(areaID, state)
            }
        } else if (areaType === 1) {
            // CE wmMapMarkVisited(mapIdx): saved maps mark their area visited
            const name = lookupMapName(areaID)
            if (name) {
                Worldmap.markMapVisited(name)
            }
        }
    },
    wm_area_set_pos(this: Script, area: number, x: number, y: number) {
        // CE ref: worldmap.cc wmAreaSetPos() — updates world-map marker position
        if (!world.mapAreas) {
            warn('wm_area_set_pos: mapAreas not loaded')
            return
        }
        const areaKey = String(area)
        if (!world.mapAreas[areaKey]) {
            warn('wm_area_set_pos: unknown area ' + area)
            return
        }
        // CE wmAreaSetWorldPos: refused (-1) off the 1400 × 1500 world map
        if (x < 0 || x >= 1400 || y < 0 || y >= 1500) {
            warn(`wm_area_set_pos: ${x}, ${y} is off the map`)
            return
        }
        world.mapAreas[areaKey].worldPosition = { x, y }
        Worldmap.updateAreaMarkerPos(areaKey, x, y)
    },
    // CE opWorldmap (0x8108) — scriptsRequestWorldMap
    world_map(this: Script) {
        // CE scriptsRequestWorldMap: in combat _game_user_wants_to_quit = 1 — the fight ends
        if (world.inCombat) {
            world.combat?.end()
        }
        // CE scriptsRequestWorldMap. DH1: fallout1-ce scripts.cc SCRIPT_REQUEST_WORLD_MAP — the town map
        // of our_town, then the world map
        requestScript('worldMap', () => uiPort.uiWorldMap(isDh1()))
    },
    // CE opSetMapMusic (0x80E2) — worldmap.cc wmSetMapMusic: override maps.txt music.
    set_map_music(this: Script, mapIndex: number, music: string) {
        setMapMusicOverride(mapIndex, String(music))
        // … and the current map's music changes at once (backgroundSoundDelete + wmMapMusicStart)
        if (mapIndex === currentMapID) {
            ;(world.gMap as any)?.playMapMusic?.()
        }
    },
    play_gmovie(this: Script, movieID: number) {
        // CE: interpreter_extra.cc:3581 opPlayGameMovie — per-movie flags table,
        // map updates and dialogue disabled while it plays (DH2: the movie sets a
        // modal uiMode, which pauses tickGame). CE blocks the script until the movie
        // ends; DH2's VM can't block, so the script continues behind the modal overlay.
        info('play_gmovie: movie ' + movieID)
        // (tracked: a METARULE_SIGNAL_END_GAME after it waits for it, sceneWait.ts)
        void trackScene(gameMoviePlay(movieID, scriptMovieFlags(movieID)))
    },
    endgame_slideshow(this: Script) {
        // CE: interpreter_extra.cc:opEndgameSlideshow (0x8146) → scriptsRequestEndgame
        info('endgame_slideshow: requested')
        requestScript('endgame', () => {
            trackScene(Endgame.playSlideshow()).catch((e: unknown) => {
                info('endgame_slideshow error: ' + String(e))
            })
        })
    },
    endgame_movie(this: Script) {
        // CE: interpreter_extra.cc:opEndgameMovie (0x8148)
        info('endgame_movie: starting')
        trackScene(Endgame.playMovie()).catch((e: unknown) => {
            info('endgame_movie error: ' + String(e))
        })
    },
    // CE game.cc gameUiDisable / gameUiEnable — in-world input stops (input.ts) and
    // interfaceBarDisable: the bar stays on screen with its buttons and the message
    // log's scroll buttons disabled (new messages still arrive)
    game_ui_disable(this: Script) {
        setGameUiDisabled(true)
    },
    game_ui_enable(this: Script) {
        setGameUiDisabled(false)
    },
    // CE opGameUiIsDisabled (0x8135)
    game_ui_is_disabled(this: Script) {
        return uiState.gameUIDisabled ? 1 : 0
    },
    // CE opMakeDayTime (0x80D1) — an empty function in CE.
    make_daytime(this: Script) {},
}
