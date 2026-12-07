// tools/stealcheck.mjs (the steal checker's CE reference) against fallout2-ce skill.cc
// skillsPerformStealing, actions.cc _is_hit_from_front and random.cc randomRoll / randomTranslateRoll.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceFromFront, ceSteal, DAM_KNOCKED_DOWN } from '../tools/stealcheck.mjs'

const base = {
    isDude: true,
    pickpocket: false,
    size: 2,
    thiefRot: 0,
    targetRot: 3,
    results: 0,
    count: 1,
    thiefSteal: 60,
    targetSteal: 30,
    crit: 0,
    party: false,
    criticals: false,
}

test('_is_hit_from_front: rotations 0, 1 or 5 apart are behind', () => {
    assert.equal(ceFromFront(0, 0), false)
    assert.equal(ceFromFront(0, 1), false)
    assert.equal(ceFromFront(0, 5), false)
    assert.equal(ceFromFront(5, 0), false)
    assert.equal(ceFromFront(0, 3), true)
    assert.equal(ceFromFront(2, 0), true)
})

test('the modifier: −4 × size and −25 face to face; Pickpocket skips both for the dude only', () => {
    // modifier 0 − 8 − 25 = −33: steal 60 − 33 = 27 against 50 fails; catch 30 + 33 = 63 against 40 succeeds
    assert.equal(ceSteal({ ...base, dice: [50, 40] }), true)
    // Pickpocket: modifier 0, steal 60 against 50 succeeds; catch 30 against 40 fails
    assert.equal(ceSteal({ ...base, pickpocket: true, dice: [50, 40] }), false)
    // a critter thief ignores the perk: as the first case
    assert.equal(ceSteal({ ...base, isDude: false, pickpocket: true, dice: [50, 40] }), true)
})

test('steal count and a knocked-down target', () => {
    // count 4: modifier −3 − 8 − 25 = −36; catch 30 + 36 = 66 against 64 succeeds
    assert.equal(ceSteal({ ...base, count: 4, dice: [90, 64] }), true)
    // knocked down: +20, modifier −13; catch 30 + 13 = 43 against 64 fails
    assert.equal(ceSteal({ ...base, results: DAM_KNOCKED_DOWN, dice: [90, 64] }), false)
})

test('a party member: the dude critically succeeds, never caught', () => {
    assert.equal(ceSteal({ ...base, party: true, dice: [] }), false)
    // a critter thief rolls: as the first case
    assert.equal(ceSteal({ ...base, isDude: false, party: true, dice: [50, 40] }), true)
})

test('criticals: a critical failure is caught at once; the chance stops at 95', () => {
    // steal 27 against 90: delta −63, 3 ≤ 6 a critical failure
    assert.equal(ceSteal({ ...base, criticals: true, dice: [90, 3] }), true)
    // no criticals before the second day: a plain failure, then the catch roll 63 against 3 succeeds as well
    assert.equal(ceSteal({ ...base, criticals: false, dice: [90, 3] }), true)
    // Steal 200 with Pickpocket: 95 against 96 fails (delta −1, no critical: 5 > 0); catch 100 against 50
    assert.equal(ceSteal({ ...base, pickpocket: true, thiefSteal: 200, targetSteal: 100, criticals: true, dice: [96, 5, 50] }), true)
    // a critical success (delta 10 / 10 + crit 5 = 6 ≥ 4): never caught
    assert.equal(ceSteal({ ...base, pickpocket: true, crit: 5, criticals: true, dice: [50, 4] }), false)
})
