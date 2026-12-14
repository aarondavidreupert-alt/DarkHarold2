// Map transitions as CE makes them: proto_instance.cc useStairs / useLadderUp / useLadderDown (what
// using stairs or a ladder does) and map.cc mapSetTransition / mapHandleTransition (what a transition
// does: the town map, the world map, a map (re)loaded, the dude placed). Pure: player.ts
// (Player.runTransition) carries a transition out, objUse.ts and the exit grids make them;
// tools/portalcheck.mjs checks them against CE.

import { isDh1 } from './gameProfile.js'

export const MAP_MODOC_BEDNBREAKFAST = 19 // map_defs.h
export const MAP_THE_SQUAT_A = 37

export interface MapTransition {
    map: number
    tile: number
    elevation: number
    rotation: number
}

export type PortalUse =
    | { kind: 'fail' } // builtTile -1: the use fails
    | { kind: 'move'; tile: number; elevation: number } // this map: objectSetLocation
    | ({ kind: 'transition' } & MapTransition)

// obj_types.h builtTileGetTile / builtTileGetElevation / builtTileGetRotation
export const builtTileGetTile = (b: number): number => b & 0x3ffffff
export const builtTileGetElevation = (b: number): number => (b & 0xe0000000) >>> 29
export const builtTileGetRotation = (b: number): number => (b & 0x1c000000) >>> 26

/** proto_instance.cc useStairs (stairs: another map when destinationMap > 0) and useLadderUp /
 *  useLadderDown (a ladder: when destinationMap != 0). */
export function portalUse(
    stairs: boolean,
    builtTile: number | undefined,
    destinationMap: number | undefined,
): PortalUse {
    if (builtTile === undefined || builtTile === -1) {
        return { kind: 'fail' }
    }
    const tile = builtTileGetTile(builtTile)
    const elevation = builtTileGetElevation(builtTile)
    const map = destinationMap ?? 0
    if (stairs ? map > 0 : map !== 0) {
        return { kind: 'transition', map, tile, elevation, rotation: builtTileGetRotation(builtTile) }
    }
    return { kind: 'move', tile, elevation }
}

export interface TransitionPlan {
    action: 'townmap' | 'worldmap' | 'load' | 'stay'
    place: boolean // the dude goes to the transition's tile, elevation and rotation
}

/** map.cc mapSetTransition (map 0 → -2) and mapHandleTransition, outside combat. */
export function transitionPlan(t: MapTransition, currentMap: number, currentElevation: number): TransitionPlan {
    const map = t.map === 0 ? -2 : t.map
    if (map === -1) {
        return { action: 'townmap', place: false }
    }
    if (map === -2) {
        return { action: 'worldmap', place: false }
    }
    const action = map !== currentMap || currentElevation === t.elevation ? 'load' : 'stay'
    // (the map index checked is the one loaded by then: the transition's)
    const place =
        t.tile !== -1 &&
        t.tile !== 0 &&
        // (fallout1-ce map.cc map_check_state places the dude on every map)
        (isDh1() || (map !== MAP_MODOC_BEDNBREAKFAST && map !== MAP_THE_SQUAT_A)) &&
        t.elevation >= 0 &&
        t.elevation <= 2
    return { action, place }
}
