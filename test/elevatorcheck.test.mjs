// tools/elevatorcheck.mjs (the elevator checker's CE reference) against fallout2-ce elevator.cc
// elevatorSelectLevel / gElevatorDescriptions / gElevatorSoundEffects and scripts.cc
// scriptsRequestElevator / scriptsHandleRequests. The rows below are elevator.cc
// gElevatorDescriptions' (map, elevation, tile; unused { 0, 0, -1 }).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceStart, ceDescription, ceFindStub, ceElevator, STUB_PID, ROTATION_SE } from '../tools/elevatorcheck.mjs'

const d = (map, elevation, tile) => ({ map, elevation, tile })
const pad = d(0, 0, -1)
const table = []
table[4] = [d(49, 0, 14920), d(49, 1, 15120), d(50, 0, 12944), pad] // ELEVATOR_MILITARY_BASE_UPPER
table[5] = [d(50, 0, 24520), d(50, 1, 25316), pad, pad] // ELEVATOR_MILITARY_BASE_LOWER
table[7] = [d(42, 2, 14086), d(43, 0, 14086), d(43, 2, 14086), pad] // ELEVATOR_GLOW_LOWER
table[8] = [d(40, 0, 14104), d(40, 1, 22504), d(40, 2, 17312), pad] // ELEVATOR_VAULT_13
table[11] = [d(28, 2, 20118), d(29, 0, 21710), pad, pad] // ELEVATOR_SIERRA_2
table[12] = [d(28, 0, 20122), d(28, 1, 20124), d(28, 2, 20940), d(29, 0, 22540)] // ELEVATOR_SIERRA_SERVICE

test('the descriptions read flat: an index past the row is the next type’s', () => {
    assert.deepEqual(ceDescription(table, 11, 4), d(28, 0, 20122))
    assert.deepEqual(ceDescription(table, 11, 2), pad)
})

test('start floor: the map’s first floor shifts the level, then the per-type steps back', () => {
    // Vault 13 on 40 at level 1: index 0, desc[1] used → 1
    assert.equal(ceStart(table, 8, 40, 1), 1)
    // Sierra 2, stub level 3 on 29: index 1, desc[4] (Sierra service's first) used → 4, past 2 → 4 − 3
    assert.equal(ceStart(table, 11, 29, 3), 1)
    // Sierra 2, stub level 2 on 28: index 0, desc[2] unused → 2, ≤ 2 → 0
    assert.equal(ceStart(table, 11, 28, 2), 0)
    // Military Base upper, stub level 2 on 50: index 2, desc[4] (lower's first) used → 4 → 2
    assert.equal(ceStart(table, 4, 50, 2), 2)
    // Military Base lower, stub level 3 on 50: desc[3] unused → 3, ≥ 2 → 1
    assert.equal(ceStart(table, 5, 50, 3), 1)
    // the Glow's lower elevator asked on 42 / 2 (its floor 0): index 0, desc[2] (43 / 2) used → 2
    assert.equal(ceStart(table, 7, 42, 2), 2)
    // … and on 43 / 2: index 1, desc[3] unused → 2
    assert.equal(ceStart(table, 7, 43, 2), 2)
})

test('the stub search: rows then columns from (−5, −5), ten each way', () => {
    const at = (tile, type) => ({ pid: STUB_PID, tile, type, level: 0 })
    const objs = [at(20000 + 4, 1), at(20000 - 200 * 5 - 5, 2), at(20000 + 5, 3)]
    assert.equal(ceFindStub(objs, 20000).type, 2)
    assert.equal(ceFindStub([objs[2]], 20000), null) // x + 5 is outside
    assert.equal(ceFindStub([objs[0]], 20000).type, 1)
})

test('same map and elevation: placed facing SE, no door; else the door near the dude shut', () => {
    const levels = []
    levels[8] = 3
    const r = { mapID: 40, doorsBefore: [{ tile: 22106 + 2, open: true, frame: 1 }] }
    const objs = [{ pid: STUB_PID, tile: 22106, type: 8, level: 1 }]
    const same = ceElevator(table, levels, { elevation: 1, stubTile: 22106, dudeTile: 22107, button: 1, type: -1 }, r, objs)
    assert.equal(same.start, 1)
    assert.equal(same.sound, null)
    assert.deepEqual([same.tile, same.elevation, same.rotation, same.doorShut], [22504, 1, ROTATION_SE, null])
    const down = ceElevator(table, levels, { elevation: 1, stubTile: 22106, dudeTile: 22107, button: 0, type: -1 }, r, objs)
    // three floors, one travelled: gElevatorSoundEffects[1][1]
    assert.equal(down.sound, 'ELV1_2')
    assert.equal(down.doorShut, 22108)
})
