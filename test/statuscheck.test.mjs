// tools/statuscheck.mjs (the status effects checker's CE reference) against fallout2-ce combat.cc and
// critter.cc, worked out by hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DAM, ceSetNewResults, ceWake, ceStandup, ceTurn, ceBadShot } from '../tools/statuscheck.mjs'

test('combat.cc _set_new_results: kept flags, the knockout event, DEAD clears the queue', () => {
    // KNOCKED_OUT at END 6: 10 × (35 − 18) = 170 ticks; DAM_HIT (0x100) is not kept
    const e = ceSetNewResults({ flags0: 0x10, flags: DAM.KNOCKED_OUT | 0x100, others: 2 }, 6, false)
    assert.deepEqual(e, { flags: 0x11, knockout: [170], others: 2 })
    const dead = ceSetNewResults({ flags0: 0, flags: DAM.DEAD | DAM.KNOCKED_OUT, others: 3 }, 6, false)
    assert.deepEqual(dead, { flags: DAM.DEAD | DAM.KNOCKED_OUT, knockout: [], others: 0 })
    assert.deepEqual(ceSetNewResults({ flags0: 4, flags: DAM.DEAD, others: 1 }, 5, true), {
        flags: 4,
        knockout: [],
        others: 1,
    })
    assert.equal(ceSetNewResults({ flags0: 0, flags: DAM.LOSE_TURN, others: 0 }, 5, false).flags, DAM.LOSE_TURN)
})

test('critter.cc knockoutEventProcess, combat.cc _combat_standup and _combat_turn', () => {
    assert.equal(ceWake(DAM.KNOCKED_OUT | DAM.BLIND, true), DAM.KNOCKED_DOWN | DAM.BLIND)
    assert.equal(ceWake(DAM.KNOCKED_OUT | DAM.BLIND, false), DAM.BLIND) // stands up at once
    assert.equal(ceWake(DAM.DEAD | DAM.KNOCKED_OUT, false), DAM.DEAD | DAM.KNOCKED_OUT)
    assert.deepEqual(ceStandup({ player: true, quickRecovery: true, ap: 4, flags0: 2 }), { ap: 3, flags: 0 })
    assert.deepEqual(ceStandup({ player: false, quickRecovery: true, ap: 4, flags0: 2 }), { ap: 1, flags: 0 })
    assert.deepEqual(ceStandup({ player: false, quickRecovery: false, ap: 2, flags0: 2 }), { ap: 0, flags: 0 })
    assert.deepEqual(ceTurn(DAM.LOSE_TURN | DAM.BLIND), { skipped: true, flags: DAM.BLIND })
    assert.deepEqual(ceTurn(DAM.KNOCKED_DOWN), { skipped: false, flags: DAM.KNOCKED_DOWN })
})

test('combat.cc _combat_check_bad_shot: the order of its answers', () => {
    const f = {
        real: true,
        twoHanded: true,
        cost: 5,
        range: 20,
        distance: 3,
        capacity: 10,
        rounds: 0,
        attackType: 'ranged',
        blocked: true,
    }
    const arms = DAM.CRIP_ARM_LEFT | DAM.CRIP_ARM_RIGHT
    assert.equal(ceBadShot({ dead: true, flags0: arms, ap: 0 }, f), 'dead')
    assert.equal(ceBadShot({ dead: false, flags0: arms, ap: 0 }, f), 'bothArmsCrippled')
    assert.equal(ceBadShot({ dead: false, flags0: DAM.CRIP_ARM_LEFT, ap: 0 }, f), 'armCrippled')
    assert.equal(ceBadShot({ dead: false, flags0: arms, ap: 0 }, { ...f, real: false }), 'notEnoughAp')
    assert.equal(ceBadShot({ dead: false, flags0: 0, ap: 5 }, { ...f, distance: 21 }), 'outOfRange')
    assert.equal(ceBadShot({ dead: false, flags0: 0, ap: 5 }, f), 'noAmmo')
    assert.equal(ceBadShot({ dead: false, flags0: 0, ap: 5 }, { ...f, rounds: 1 }), 'aimBlocked')
    // a melee weapon of reach 1 does not look at the line of fire
    assert.equal(
        ceBadShot({ dead: false, flags0: 0, ap: 5 }, { ...f, rounds: 1, attackType: 'melee', range: 1, distance: 1 }),
        'ok',
    )
})
