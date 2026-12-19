// scripting/mapScriptOwner.ts against fallout2-ce map.cc mapLoad: the map script's owner is a
// hidden misc object put down with objectSetLocation(object, 1, 0, nullptr) — tile 1, elevation 0.
// interpreter_extra.cc opGetObjectElevation returns obj->elevation, so a map script's
// elevation(self_obj) is 0 (enctrp's map_enter_p_proc finds its 16 puzzle doors on it, CA390).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mapScriptOwner, isMapScriptOwner } from '../js/scripting/mapScriptOwner.js'

test('map script owner: tile 1, elevation 0 (CE map.cc mapLoad)', () => {
    const script = {}
    const owner = mapScriptOwner(script)
    assert.equal(owner._script, script)
    assert.equal(owner.elevation, 0)
    assert.equal(owner.position.y * 200 + owner.position.x, 1)
    assert.equal(isMapScriptOwner(owner), true)
})

test('only the map script owner is one', () => {
    assert.equal(isMapScriptOwner(null), false)
    assert.equal(isMapScriptOwner(0), false)
    assert.equal(isMapScriptOwner({ _script: {} }), false)
    assert.equal(isMapScriptOwner({ type: 'scenery', elevation: 0 }), false)
})
