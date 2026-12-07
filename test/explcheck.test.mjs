// tools/explcheck.mjs (the explosion checker's CE reference) against fallout2-ce combat.cc
// _compute_explosion_on_extras and actions.cc actionExplode / _compute_explosion_damage, by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ringTiles, ceCombat, ceScript } from '../tools/explcheck.mjs'

test('_compute_explosion_on_extras ring walk: first ring from the NE neighbour, turning from SE', () => {
    // tile 20100 (column 100, even): _dir_tile[0] = -1, W-1, W, W+1, 1, -W. The walk starts at
    // NE (20099, column 99, odd: _dir_tile[1] = -W-1, -1, W, 1, 1-W, -W), goes SE to 20299, then
    // 20300, 20301, 20101, 19900 and back to 20099, where ring 2 would start (radius 1: stop)
    assert.deepEqual([...ringTiles(20100, 1, () => false)], [20099, 20299, 20300, 20301, 20101, 19900])
    // ring 2 has 12 tiles; the stop test comes before each tile
    assert.equal([...ringTiles(20100, 2, () => false)].length, 18)
    let n = 0
    assert.deepEqual([...ringTiles(20100, 3, () => n++ >= 2)], [20099, 20299])
})

const critter = (tile, extra = {}) => ({
    tile,
    dead: false,
    noBlock: false,
    shootThru: false,
    hidden: false,
    blocked: false,
    dt: 0,
    dr: 0,
    ...extra,
})

test('_compute_explosion_on_extras: backwash sets DAM_HIT, a full attack walks no ring, extras not twice', () => {
    const placed = [critter(20099), critter(20299), critter(20300, { dead: true }), critter(20301, { blocked: true })]
    // a miss on a tile (no DAM_HIT): the attacker on the first tile takes the round, DAM_HIT | DAM_BACKWASH
    const miss = { from: 'tile', attacker: 0, hit: false, before: [], grenade: true }
    assert.deepEqual(ceCombat(miss, { center: 20100, placed }), {
        extras: [1],
        attackerFlags: 0x100 | 0x400000,
        calls: [
            { who: -2, rounds: 1, multiplier: 2 },
            { who: 1, rounds: 1, multiplier: 2 },
        ],
    })
    // six extras already: the while condition fails at once, not even the attacker is hit
    const full = { from: 'defender', attacker: 0, hit: false, before: [-1, -1, -1, -1, -1, -1], grenade: false }
    assert.deepEqual(ceCombat(full, { center: 20100, placed }).calls, [])
    // five, one of them critter 1: the walk passes it and goes on (CE has no "found" count)
    const five = { from: 'defender', attacker: -1, hit: false, before: [1, -1, -1, -1, -1], grenade: false }
    const placed2 = [...placed, critter(19900)]
    assert.deepEqual(ceCombat(five, { center: 20100, placed: placed2 }).extras, [1, -1, -1, -1, -1, 0])
})

test('actionExplode: the critter on the tile first, then the rings; DT, then DR%, not below 0', () => {
    // centre critter DT 5; one at 20099 DR 50; the rolls come from seeded(1) on both sides, so only the
    // arithmetic is checked here: a roll r gives max(0, r − 5) and r − trunc(r × 50 / 100)
    const placed = [critter(20100, { dt: 5 }), critter(20099, { dr: 50 }), critter(20299, { dead: true })]
    const r = ceScript({ seed: 1, min: 10, max: 10 }, { center: 20100, placed })
    assert.deepEqual(r.lost, [5, 5, 0])
    const none = ceScript({ seed: 1, min: 3, max: 3 }, { center: 20100, placed: [critter(20100, { dt: 5 })] })
    assert.deepEqual(none.lost, [0])
})
