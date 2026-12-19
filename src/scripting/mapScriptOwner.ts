// The map script's owner object (CE map.cc mapLoad). No game imports: test/mapScriptOwner.test.mjs loads it in Node.
import type { Script } from '../scripting.js'

/** CE map.cc mapLoad: the map script's owner is a hidden misc object (OBJECT_HIDDEN | OBJECT_NO_SAVE)
 *  placed with objectSetLocation(object, 1, 0) — tile 1, elevation 0. A map script's
 *  elevation(self_obj) is 0 and its tile_num(self_obj) 1 (enctrp / encfite find their doors on
 *  elevation(self_obj), rndbess creates its brahmin there). It is no game object otherwise. */
export interface MapScriptOwner {
    _script: Script
    isMapScriptOwner: true
    elevation: number
    position: { x: number; y: number }
}
export function mapScriptOwner(script: Script): MapScriptOwner {
    return { _script: script, isMapScriptOwner: true, elevation: 0, position: { x: 1, y: 0 } }
}
export function isMapScriptOwner(obj: unknown): obj is MapScriptOwner {
    return typeof obj === 'object' && obj !== null && (obj as { isMapScriptOwner?: unknown }).isMapScriptOwner === true
}
