// tools/seqcheck.mjs (the combat sequence checker's CE reference) against fallout2-ce combat.cc
// _combat_sequence / _compare_faster / _combat_sequence_init and critter.cc _critter_set_who_hit_me.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceRound, ceInit } from '../tools/seqcheck.mjs'

const crit = (o) => ({
    per: 5,
    seq: 5,
    luk: 5,
    int: 5,
    team: 1,
    dead: false,
    ko: false,
    disengaging: false,
    prior: -2,
    ...o,
})

test('_combat_sequence: dead, knocked out and disengaging critters leave; Sequence, then Luck', () => {
    const c = {
        order: [0, -1, 1, 2, 3, 4],
        critters: [crit({}), crit({ dead: true }), crit({ ko: true }), crit({ disengaging: true }), crit({})],
    }
    const r = {
        dude: { seq: 6, luk: 1 },
        facts: [
            { seq: 6, luk: 5 },
            { seq: 9, luk: 9 },
            { seq: 9, luk: 9 },
            { seq: 9, luk: 9 },
            { seq: 2, luk: 9 },
        ],
    }
    assert.deepEqual(ceRound(c, r), {
        set: [-1, 0, 4],
        keys: [
            [6, 5],
            [6, 1],
            [2, 9],
        ],
        ticks: 50,
    })
})

test('_combat_sequence_init: attacker, defender, then the dude; who-hit-me to nobody without the other', () => {
    const r = { dude: { team: 0, int: 5 }, facts: [{ team: 1 }, { team: 2 }, { team: 1 }] }
    const critters = [crit({ prior: -1 }), crit({}), crit({})]
    // attacker 2, defender 0 (both team 1, INT 5): the dude comes third
    const both = ceInit({ seed: 1, order: [-1, 0, 1, 2], critters, attacker: 1, defender: 2 }, r)
    assert.deepEqual(both.order, [1, 2, -1, 0])
    assert.deepEqual([both.whoAttacker, both.whoDefender], [2, 1]) // teams 2 and 1 differ: no roll
    // only an attacker: its who-hit-me becomes nobody (the earlier one is gone)
    const alone = ceInit({ seed: 1, order: [0, -1, 1, 2], critters, attacker: 0, defender: -2 }, r)
    assert.deepEqual(alone.order, [0, -1, 1, 2])
    assert.equal(alone.whoAttacker, -2)
    // the dude attacks: he is not placed a second time
    assert.deepEqual(ceInit({ seed: 1, order: [0, 1, -1], critters, attacker: -1, defender: 1 }, r).order, [-1, 1, 0])
})
