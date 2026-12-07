// tools/travelcheck.mjs (the world map travel checker's CE reference) against fallout2-ce, worked out
// by hand from the CE function named in each test (worldmap.cc).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    expect,
    worldPosInvalid,
    GVAR_CAR_BLOWER,
    GVAR_CAR_UPGRADE_FUEL_CELL_REGULATOR,
    GVAR_NEW_RENO_CAR_UPGRADE,
    GVAR_NEW_RENO_SUPER_CAR,
} from '../tools/travelcheck.mjs'

// two tiles side by side (num_horizontal_tiles=2), 7 × 6 subtiles each; terrain 0 difficulty 1, 1 difficulty 2
function world({ terrain = 0, fill = 0, mask = null } = {}) {
    const tile = () => ({
        subtiles: Array.from({ length: 6 }, () => Array.from({ length: 7 }, () => ({ terrain, fill }))),
    })
    return {
        horiz: 2,
        terrains: [{ difficulty: 1 }, { difficulty: 2 }],
        tiles: [tile(), tile()],
        masks: [mask, null],
    }
}

const walk = (over) => ({
    x: 10,
    y: 10,
    tx: 14,
    ty: 12,
    frames: 100,
    car: false,
    fuel: 0,
    gvars: {},
    pathfinder: 0,
    scout: false,
    counter: 1,
    remainder: 0,
    ...over,
})

test('wmPartyInitWalking / wmPartyWalkingStep: the Bresenham line, one step a frame on foot', () => {
    // dx 4, dy 2: distance 4, lineDelta 2·2 − 4 = 0, cross step 2·(2 − 4) = −4, main step 4
    // 0 ≥ 0 cross (11,11) → −4 main (12,11) → 0 cross (13,12) → −4 main (14,12)
    const e = expect(walk(), world())
    assert.deepEqual(e.path, [
        [11, 11],
        [12, 11],
        [13, 12],
        [14, 12],
    ])
    assert.equal(e.frames, 4)
    assert.equal(e.g.isWalking, false)
    assert.equal(e.g.counter, 1) // 2, 3, 4, 1
    assert.equal(e.g.ticks, 4 * 18000) // wmGameTimeIncrement(18000) a frame
})

test('wmPartyWalkingStep: terrain difficulty 2 steps only when _terrainCounter / 2 ≥ 1', () => {
    // counter 4 → 1 (no step), 2, 3, 4 (steps), 1 (none), 2 (step)
    const e = expect(walk({ tx: 14, ty: 10, counter: 4 }), world({ terrain: 1 }))
    assert.deepEqual(
        e.path.map((p) => p[0]),
        [10, 11, 12, 13, 13, 14],
    )
    assert.equal(e.g.counter, 2)
})

test('wmWorldPosInvalid: the walk mask ends the walk, with CE’s bit quirk', () => {
    const mask = new Uint8Array(13200)
    // x 16..23, y 10: byte (10 % 300) · 44 + 16 / 8 = 442, bit 1 << (2 & 3) = 4
    mask[442] = 4
    const ce = world({ mask })
    assert.equal(worldPosInvalid(ce, 16, 10), true)
    assert.equal(worldPosInvalid(ce, 15, 10), false)
    // x 40: byte 440 + 5, bit 1 << (5 & 3) = 2 (not 1 << 5)
    mask[445] = 2
    assert.equal(worldPosInvalid(ce, 40, 10), true)
    // steps to 15, the step into 16 stops the walk where the party stands (6 frames)
    const e = expect(walk({ tx: 20, ty: 10 }), ce)
    assert.equal(e.frames, 6)
    assert.deepEqual([e.g.x, e.g.y, e.g.isWalking, e.g.distance], [15, 10, false, 0])
})

test('wmWorldMapFunc in the car: 4 steps (+1 blower, +3 super car), wmCarUseGas, out of gas', () => {
    // 100 fuel, no upgrades: one frame of 4 steps uses 100, the party leaves the car; CE keeps
    // walkDistance (10 − 4)
    const e = expect(walk({ tx: 20, ty: 10, car: true, fuel: 100 }), world())
    assert.deepEqual(
        [e.frames, e.g.x, e.g.fuel, e.g.inCar, e.g.isWalking, e.g.outOfGas, e.g.distance],
        [1, 14, 0, false, false, true, 6],
    )
    // blower + super car: 1 + 3 + 1 + 3 = 8 steps; super car 100 − 90 = 10, regulator / 2 = 5
    const gvars = { [GVAR_CAR_BLOWER]: 1, [GVAR_NEW_RENO_SUPER_CAR]: 1, [GVAR_CAR_UPGRADE_FUEL_CELL_REGULATOR]: 1 }
    const f = expect(walk({ tx: 40, ty: 10, car: true, fuel: 1000, gvars, frames: 1 }), world())
    assert.deepEqual([f.g.x, f.g.fuel], [18, 995])
    // New Reno upgrade: 5 steps, 100 − 10 = 90
    const g = expect(
        walk({ tx: 40, ty: 10, car: true, fuel: 1000, gvars: { [GVAR_NEW_RENO_CAR_UPGRADE]: 1 }, frames: 1 }),
        world(),
    )
    assert.deepEqual([g.g.x, g.g.fuel], [15, 910])
    // an empty tank: the car's steps, then out of gas at once
    const h = expect(walk({ tx: 40, ty: 10, car: true, fuel: 0 }), world())
    assert.deepEqual([h.frames, h.g.x, h.g.inCar], [1, 14, false])
})

test('wmGameTimeIncrement: Pathfinder takes 25 % a rank off, the fraction carried (sfall fix)', () => {
    // rank 1: 18000 · 0.25 = 4500 off → 13500 a frame
    assert.equal(expect(walk({ pathfinder: 1, frames: 1 }), world()).g.ticks, 13500)
    // rank 2 and 0.75 left over: 9000.75 → 9000 off, 0.75 kept
    const e = expect(walk({ pathfinder: 2, remainder: 0.75, frames: 1 }), world())
    assert.deepEqual([e.g.ticks, e.g.remainder], [9000, 0.75])
})

test('wmSubTileMarkRadiusVisited: radius 1 known, the subtile visited, fill_w the row to the left', () => {
    // (351, 100): tile 1, subtile (0, 2) — in DH2's grid of 14 × 6 column 7, row 2
    const ce = world()
    ce.tiles[1].subtiles[2][0].fill = 4 // fill_w
    const e = expect(walk({ x: 350, y: 100, tx: 351, ty: 100, frames: 1 }), ce)
    const at = (gx, gy) => e.subtiles.find(([k]) => k === gy * 14 + gx)?.[1] ?? 0
    // the subtile, the one left of it (subtileX − 1 = −1 → tile 0's column 6) and tile 0's row
    for (let gx = 0; gx <= 7; gx++) assert.equal(at(gx, 2), 2, `column ${gx}`)
    // known around it (wmMarkSubTileOffsetVisitedFunc wraps into tile 0)
    for (const [gx, gy] of [
        [6, 1],
        [7, 1],
        [8, 1],
        [8, 2],
        [6, 3],
        [7, 3],
        [8, 3],
    ])
        assert.equal(at(gx, gy), 1)
    assert.equal(at(9, 2), 0)
    // Scout: radius 2
    assert.equal(at(9, 0), 0)
    const s = expect(walk({ x: 350, y: 100, tx: 351, ty: 100, frames: 1, scout: true }), ce)
    assert.equal(s.subtiles.find(([k]) => k === 0 * 14 + 9)?.[1], 1)
})
