// tools/turncheck.mjs (the combat turn checker's CE reference) against fallout2-ce stat.cc
// critterGetStat(STAT_ARMOR_CLASS) and combat.cc _combat_turn.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceApAC, ceTurnSkip, DAM_KNOCKED_OUT, DAM_KNOCKED_DOWN, DAM_LOSE_TURN, DAM_DEAD } from '../tools/turncheck.mjs'

// pid 4 a knife (animation code 1), 21 brass knuckles (WEAPON_ANIMATION_NONE)
const animCode = (pid) => ({ 4: 1, 21: 0 })[pid] ?? null
const base = { isDude: true, ap: 5, whoseTurn: false, hthEvade: false, hands: [-1, -1], unarmed: 62 }

test('STAT_ARMOR_CLASS in combat: the unused AP, none on the own turn', () => {
    assert.equal(ceApAC(base, animCode), 5)
    assert.equal(ceApAC({ ...base, whoseTurn: true }, animCode), 0)
    assert.equal(ceApAC({ ...base, isDude: false, hthEvade: true }, animCode), 5)
})

test('HtH Evade: twice the AP plus Unarmed / 12 with no weapon in either hand', () => {
    // 5 × 2 + trunc(62 / 12) = 10 + 5
    assert.equal(ceApAC({ ...base, hthEvade: true }, animCode), 15)
    // brass knuckles have no weapon animation: still unarmed
    assert.equal(ceApAC({ ...base, hthEvade: true, hands: [21, -1] }, animCode), 15)
    // a knife in either hand: the plain AP
    assert.equal(ceApAC({ ...base, hthEvade: true, hands: [-1, 4] }, animCode), 5)
    assert.equal(ceApAC({ ...base, hthEvade: true, hands: [4, -1] }, animCode), 5)
})

test('_combat_turn: knocked out, dead or losing the turn skip it; only DAM_LOSE_TURN is cleared', () => {
    assert.deepEqual(ceTurnSkip(0), [false, 0])
    assert.deepEqual(ceTurnSkip(DAM_KNOCKED_DOWN), [false, DAM_KNOCKED_DOWN])
    assert.deepEqual(ceTurnSkip(DAM_KNOCKED_OUT), [true, DAM_KNOCKED_OUT])
    assert.deepEqual(ceTurnSkip(DAM_DEAD), [true, DAM_DEAD])
    assert.deepEqual(ceTurnSkip(DAM_LOSE_TURN | DAM_KNOCKED_DOWN), [true, DAM_KNOCKED_DOWN])
})
