// tools/burstcheck.mjs (the burst checker's CE reference) against fallout2-ce tile.cc and combat.cc
// _compute_spray, worked out by hand from the CE function named in each test. The rolls are pushed
// past the bands (accuracy 200 or −500, day 0: no critical draws) so no seed decides them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { step } from '../tools/pathcheck.mjs'
import { tileToScreenXY, tileFromScreenXY, tileIsEdge, tileNumBeyond, ceSpray } from '../tools/burstcheck.mjs'

test('tile.cc tileToScreenXY / tileFromScreenXY / tileIsEdge', () => {
    // _tile_x = 98, _tile_y = 100: tile 20101 (v3 = 199 − 101 = 98) is the origin, its hex centre
    // top-left + (16, 8); 20100 is the odd column right of it (v3 > _tile_x: x + 32)
    assert.deepEqual(tileToScreenXY(20101), [0, 0])
    assert.equal(tileFromScreenXY(16, 8), 20101)
    assert.deepEqual(tileToScreenXY(20100), [32, 0])
    // one row down: +16, +12 (tileToScreenXY v6)
    assert.deepEqual(tileToScreenXY(20301), [16, 12])
    assert.equal(tileIsEdge(0), true)
    assert.equal(tileIsEdge(399), true) // x = 199
    assert.equal(tileIsEdge(20100), false)
})

test('tile.cc _tile_num_beyond: distance 0, the same tile, a neighbour at distance 1', () => {
    assert.equal(tileNumBeyond(20100, 20500, 0), 20100)
    assert.equal(tileNumBeyond(20100, 20100, 7), 20100)
    // the line from a hex centre to a neighbour's centre enters that neighbour first
    for (let r = 0; r < 6; r++) {
        assert.equal(tileNumBeyond(20100, step(20100, r), 1), step(20100, r))
    }
})

const base = {
    seed: 11,
    crit: 0,
    continuous: false,
    from: 20100,
    to: 20104,
    range: 10,
    day: 0,
    miss: false,
    hits: [5, 0, 0],
    extra: [false, false, false],
}

test('combat.cc _compute_spray: the split, the main target rolls, the final roll', () => {
    // 10 rounds: centre 3, left 3, right 4; main target 3 / 2 = 1, hit (accuracy 200);
    // the centre line takes 3 − 1 = 2 more and gives them all to the main target
    const s = ceSpray({ ...base, accuracy: 200, rounds: 10 })
    assert.equal(s.roll, 'Success')
    assert.equal(s.missAsked, false)
    assert.deepEqual(
        s.lines.map((l) => l.rounds),
        [2, 3, 4],
    )
    assert.equal(s.mainHits, 3)
    // 1 round: centre 0 → 1, main 1 / 2 = 0 → 1 taken from the centre: 0, 0, 0 on the lines;
    // accuracy −500 misses, _check_ranged_miss is asked; nothing hit → the failure stays
    const m = ceSpray({ ...base, accuracy: -500, rounds: 1 })
    assert.equal(m.roll, 'Failure')
    assert.equal(m.missAsked, true)
    assert.deepEqual(
        m.lines.map((l) => l.rounds),
        [0, 0, 0],
    )
    assert.equal(m.mainHits, 0)
    // a failure that hits someone on a side line becomes a success
    assert.equal(ceSpray({ ...base, accuracy: -500, rounds: 1, extra: [false, true, false] }).roll, 'Success')
    // continuous fire: one round a line, none counted for the main target
    const c = ceSpray({ ...base, accuracy: 200, rounds: 9, continuous: true })
    assert.deepEqual(
        c.lines.map((l) => l.rounds),
        [0, 1, 1],
    )
})
