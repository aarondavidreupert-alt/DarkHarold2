// tools/perccheck.mjs (the perception checker's CE reference) against fallout2-ce combat_ai.cc
// isWithinPerception, actions.cc _can_see, object.cc objectGetDistanceBetween and interpreter_extra.cc
// opObjectCanHearObject.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { objectDistance, canSee, ceWithin, ceHear } from '../tools/perccheck.mjs'
import { tileGetRotationTo } from '../tools/burstcheck.mjs'

// tiles along one row: 20100 + k is k hexes from 20100
const base = {
    observerTile: 20100,
    targetTile: 20110,
    observerMultihex: false,
    targetMultihex: false,
    otherElevation: false,
    stealth: false,
    sneaking: false,
    sneakWorking: false,
    inCombat: false,
    target: 'dude',
}
const facing = (o) => ({ ...o, rotation: tileGetRotationTo(o.observerTile, o.targetTile) })
const away = (o) => ({ ...o, rotation: (tileGetRotationTo(o.observerTile, o.targetTile) + 3) % 6 })

test('objectGetDistanceBetween: one less for each multihex object, not below 0', () => {
    assert.equal(objectDistance(base), 10)
    assert.equal(objectDistance({ ...base, observerMultihex: true, targetMultihex: true }), 8)
    assert.equal(objectDistance({ ...base, targetTile: 20101, observerMultihex: true, targetMultihex: true }), 0)
})

test('_can_see: the facing or a neighbour of it', () => {
    const r = tileGetRotationTo(20100, 20110)
    assert.equal(canSee(r, 20100, 20110), true)
    assert.equal(canSee((r + 1) % 6, 20100, 20110), true)
    assert.equal(canSee((r + 2) % 6, 20100, 20110), false)
})

test('in sight PER × 5; out of sight PER, PER × 2 in combat', () => {
    assert.equal(ceWithin(facing(base), { per: 2, sneak: 0 }), true) // 10 ≤ 10
    assert.equal(ceWithin(facing({ ...base, targetTile: 20111 }), { per: 2, sneak: 0 }), false)
    assert.equal(ceWithin(away(base), { per: 9, sneak: 0 }), false) // hearing 9
    assert.equal(ceWithin(away(base), { per: 5, sneak: 0 }), false)
    assert.equal(ceWithin(away({ ...base, inCombat: true }), { per: 5, sneak: 0 }), true) // 10
})

test('a Stealth Boy halves sight (25 → 12), not hearing', () => {
    const c = facing({ ...base, targetTile: 20112, stealth: true })
    assert.equal(ceWithin(c, { per: 5, sneak: 0 }), true) // 12 ≤ 12
    assert.equal(ceWithin({ ...c, targetTile: 20113 }, { per: 5, sneak: 0 }), false)
})

test('the dude sneaking: a quarter (one less above 120 Sneak) when it works, else two thirds', () => {
    // sight 40 → 10, 9 with Sneak 121
    const c = facing({ ...base, sneaking: true, sneakWorking: true })
    assert.equal(ceWithin(c, { per: 8, sneak: 120 }), true)
    assert.equal(ceWithin(c, { per: 8, sneak: 121 }), false)
    // 15 × 2 / 3 = 10
    const f = facing({ ...base, sneaking: true, sneakWorking: false })
    assert.equal(ceWithin(f, { per: 3, sneak: 0 }), true)
    // a critter target is never cut
    assert.equal(ceWithin({ ...c, target: 0x1000001 }, { per: 2, sneak: 200 }), true)
})

test('obj_can_hear_obj: another elevation never', () => {
    assert.equal(ceHear(facing(base), { per: 2, sneak: 0 }), 1)
    assert.equal(ceHear(facing({ ...base, otherElevation: true }), { per: 2, sneak: 0 }), 0)
})
