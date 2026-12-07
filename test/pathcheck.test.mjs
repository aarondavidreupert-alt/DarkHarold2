// tools/pathcheck.mjs (the path finding checker's CE reference) against fallout2-ce, worked out by
// hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { step, tileToScreen, idist, ceCanUseDoor, cePath, pathCost } from '../tools/pathcheck.mjs'

test('tile.cc tileToScreenXY: the centre column made even, C division', () => {
    // centre 0: _tile_x = 199 - 0 → odd → 198. Tile 1: v3 = 198, all terms 0 → (0, 0).
    assert.deepEqual(tileToScreen(1, 0), [0, 0])
    // tile 0: v3 = 199, (199 - 198) / 2 = 0 (C), v3 odd and > _tile_x → x + 32
    assert.deepEqual(tileToScreen(0, 0), [32, 0])
    // tile 201 (x 1, y 1): v3 198 → 0, then 16 / 12 per row
    assert.deepEqual(tileToScreen(201, 0), [16, 12])
})

test('animation.cc _idist and tile.cc tileGetTileInDirection', () => {
    assert.equal(idist(0, 0, 30, 12), 36) // 30 + 12 - 12 / 2
    assert.equal(step(150, 2), 150) // top row: tileIsEdge, no move
    assert.equal(step(20100, 0), 20099) // even column, rotation 0: -1
    assert.equal(step(20101, 4), 20101 + 1 - 200) // odd column, rotation 4: 1 - W
})

test('animation.cc canUseDoor: the dude only through a walk-through portal', () => {
    const door = { type: 'scenery', door: true, locked: false, walkThru: 0 }
    const npc = { isPlayer: false, critter: true, bodyType: 0, killType: 0 }
    assert.equal(ceCanUseDoor(npc, door), true)
    assert.equal(ceCanUseDoor({ ...npc, isPlayer: true }, door), false)
    assert.equal(ceCanUseDoor({ ...npc, isPlayer: true }, { ...door, walkThru: 4 }), true)
    assert.equal(ceCanUseDoor({ ...npc, bodyType: 1 }, door), false) // quadruped
    assert.equal(ceCanUseDoor({ ...npc, killType: 15 }, door), false) // gecko
    assert.equal(ceCanUseDoor(npc, { ...door, locked: true }), false)
})

test('animation.cc pathfinderFindPath: one step, the turn cost, a blocked goal', () => {
    const m = { player: 20100, objects: [], movers: [{ isPlayer: true, critter: true, bodyType: 0, killType: 0 }] }
    const c = { mover: 0, from: 20100, to: 20101, goalFree: true, combat: false }
    // the neighbour on rotation 4 (even column: +1); the start node's rotation is 0, so a turn: 50 + 10
    assert.deepEqual(cePath(m, c), [4])
    assert.equal(pathCost(m, c, [4]).cost, 60)
    assert.equal(pathCost(m, { ...c, combat: true }, [4]).cost, 50) // no turn cost in combat
    // a wall on the goal: with a5 no path; without, the goal is entered
    const walled = { ...m, objects: [{ tile: 20101, type: 'wall', flags: 0, hidden: false, mover: -1, pid: 0 }] }
    assert.deepEqual(cePath(walled, c), [])
    assert.deepEqual(cePath(walled, { ...c, goalFree: false }), [4])
})
