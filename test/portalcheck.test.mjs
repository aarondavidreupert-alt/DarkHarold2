// tools/portalcheck.mjs (the stairs / ladder checker's CE reference) against fallout2-ce
// proto_instance.cc useStairs / useLadderUp / useLadderDown, obj_types.h builtTileGet* and map.cc
// mapSetTransition / mapHandleTransition.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceUse, cePlan } from '../tools/portalcheck.mjs'

// elevation 1, rotation 3, tile 13678: (1 << 29) | (3 << 26) | 13678
const built = (1 << 29) | (3 << 26) | 13678

test('builtTile: tile, elevation and rotation; −1 fails', () => {
    assert.deepEqual(ceUse(true, built, 11), { kind: 'transition', map: 11, tile: 13678, elevation: 1, rotation: 3 })
    assert.deepEqual(ceUse(true, -1, 11), { kind: 'fail' })
    // elevation 2 sets the sign bit: still elevation 2
    assert.equal(ceUse(false, (2 << 29) | 500, 0).elevation, 2)
})

test('useStairs: another map only when destinationMap > 0; a ladder when != 0', () => {
    assert.deepEqual(ceUse(true, built, -1), { kind: 'move', tile: 13678, elevation: 1 })
    assert.deepEqual(ceUse(true, built, 0), { kind: 'move', tile: 13678, elevation: 1 })
    assert.equal(ceUse(false, built, -1).kind, 'transition')
    assert.equal(ceUse(false, built, 0).kind, 'move')
})

test('mapHandleTransition: -1 town map, 0 / -2 world map', () => {
    const t = { tile: 13678, elevation: 1, rotation: 3 }
    assert.deepEqual(cePlan({ ...t, map: -1 }, 5, 0), { action: 'townmap', place: false })
    assert.deepEqual(cePlan({ ...t, map: 0 }, 5, 0), { action: 'worldmap', place: false })
    assert.deepEqual(cePlan({ ...t, map: -2 }, 5, 0), { action: 'worldmap', place: false })
})

test('mapHandleTransition: this map at another elevation is not reloaded; at this one it is', () => {
    const t = { map: 5, tile: 13678, elevation: 1, rotation: 3 }
    assert.deepEqual(cePlan(t, 5, 0), { action: 'stay', place: true })
    assert.deepEqual(cePlan(t, 5, 1), { action: 'load', place: true })
    assert.deepEqual(cePlan(t, 6, 0), { action: 'load', place: true })
})

test('mapHandleTransition: no placement on tile 0 / −1, the Modoc B&B (19) or Squat A (37)', () => {
    const t = { tile: 13678, elevation: 1, rotation: 3 }
    assert.equal(cePlan({ ...t, map: 6, tile: 0 }, 5, 0).place, false)
    assert.equal(cePlan({ ...t, map: 6, tile: -1 }, 5, 0).place, false)
    assert.equal(cePlan({ ...t, map: 19 }, 5, 0).place, false)
    assert.equal(cePlan({ ...t, map: 37 }, 5, 0).place, false)
    assert.equal(cePlan({ ...t, map: 6, elevation: 3 }, 5, 0).place, false)
})
