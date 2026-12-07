// tools/mapfilecheck.mjs (the map file checker's CE reference) against fallout2-ce object.cc objectRead,
// proto.cc objectDataRead and object.cc objectLoadAll (the script comes from the sid alone).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isExitGridPid, objectFields } from '../tools/mapfilecheck.mjs'

test('isExitGridPid: misc pids 0x5000010-0x5000017', () => {
    assert.equal(isExitGridPid(0x5000010), true)
    assert.equal(isExitGridPid(0x5000017), true)
    assert.equal(isExitGridPid(0x5000018), false)
    assert.equal(isExitGridPid(0x500000c), false)
})

const chest = {
    pid: 245,
    fid: 131,
    flags: 0xa0001008,
    tile: 91 * 200 + 114,
    rotation: 0,
    lightDistance: 0,
    lightIntensity: 0,
    sid: -1,
    data: { flags: 0 },
    inventory: [{ quantity: 1, obj: { pid: 4 } }],
}
const json = {
    pid: 245,
    frmPID: 131,
    flags: 2684358664,
    position: { x: 114, y: 91 },
    orientation: 0,
    lightRadius: 0,
    lightIntensity: 0,
    inventory: [{ pid: 4, amount: 1 }],
    extra: {},
}

test('objectFields: a matching object gives nothing', () => {
    assert.deepEqual(objectFields(chest, json, null), [])
})

test('objectFields: sid −1 runs no script, whatever scriptIndex names (objectLoadAll)', () => {
    assert.deepEqual(objectFields(chest, { ...json, script: 'AIChest' }, null), [['script', null, 'aichest']])
})

test('objectFields: the inventory by pid and quantity; an exit grid by its four fields', () => {
    const more = { ...json, inventory: [{ pid: 4, amount: 2 }] }
    assert.deepEqual(objectFields(chest, more, null), [['inventory', '[[4,1]]', '[[4,2]]']])
    const grid = {
        pid: 0x5000017,
        fid: 0x5000018,
        flags: 0,
        tile: 8094,
        rotation: 0,
        lightDistance: 0,
        lightIntensity: 0,
        sid: -1,
        data: { map: 3, tile: 14128, elevation: 2, rotation: 0 },
        inventory: [],
    }
    const gj = {
        pid: 0x5000017,
        frmPID: 0x5000018,
        flags: 0,
        position: { x: 94, y: 40 },
        orientation: 0,
        lightRadius: 0,
        lightIntensity: 0,
        inventory: [],
        extra: { exitMapID: 3, startingPosition: 14128, startingElevation: 1, startingOrientation: 0 },
    }
    assert.deepEqual(objectFields(grid, gj, null), [['exitGrid.elevation', 2, 1]])
})
