// tools/spatialcheck.mjs (the spatial checker's CE reference) against fallout2-ce scripts.cc
// scriptsExecSpatialProc and animation.cc (its only caller is _object_move), worked out by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceSpatials } from '../tools/spatialcheck.mjs'

// a spatial of radius 2 at 20100 and one of radius 0 at 20104, both on elevation 0, one on 1
const spatials = [
    { tile: 20100, elevation: 0, radius: 2, script: 'a' },
    { tile: 20104, elevation: 0, radius: 0, script: 'b' },
    { tile: 20100, elevation: 1, radius: 5, script: 'c' },
]
const walk = (tile, o = {}) => ({ tile, elevation: 0, move: 'walk', hidden: false, flat: false, ...o })

test('scripts.cc scriptsExecSpatialProc: its tile, its radius, radius 0, the elevation', () => {
    assert.deepEqual(ceSpatials(spatials, walk(20100)), [0])
    // two hexes along the row (tile.cc: 20100 → 20102 is distance 2): inside radius 2
    assert.deepEqual(ceSpatials(spatials, walk(20102)), [0])
    // the radius-0 spatial fires on its own tile only
    assert.deepEqual(ceSpatials(spatials, walk(20104)), [1])
    assert.deepEqual(ceSpatials(spatials, walk(20103)), [])
    assert.deepEqual(ceSpatials(spatials, walk(20100, { elevation: 1 })), [2])
})

test('scriptsExecSpatialProc guards and animation.cc: only a walking step', () => {
    assert.deepEqual(ceSpatials(spatials, walk(20100, { hidden: true })), [])
    assert.deepEqual(ceSpatials(spatials, walk(20100, { flat: true })), [])
    assert.deepEqual(ceSpatials([{ tile: 5, elevation: 0, radius: 3 }], walk(5)), []) // tile < 10
    assert.deepEqual(ceSpatials(spatials, walk(20100, { move: 'straight' })), [])
    assert.deepEqual(ceSpatials(spatials, walk(20100, { move: 'place' })), [])
})
