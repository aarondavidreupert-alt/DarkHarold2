// tools/reactcheck.mjs (the dialogue reaction checker's CE reference) against fallout2-ce, worked out
// by hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceGiqShown, ceFidget, ceReact } from '../tools/reactcheck.mjs'

test('interpreter_extra.cc _op_giq_option: INT + Smooth Talker against the IQ test', () => {
    assert.equal(ceGiqShown(4, 0, 4), true) // 4 < 4 is false: shown
    assert.equal(ceGiqShown(3, 0, 4), false)
    assert.equal(ceGiqShown(3, 1, 4), true) // Smooth Talker counts
    // a negative test is for the dull: -intelligence < iq hides it — INT 4 with iq -4: -4 < -4 false, shown
    assert.equal(ceGiqShown(4, 0, -4), true)
    assert.equal(ceGiqShown(5, 0, -4), false)
    assert.equal(ceGiqShown(4, 1, -4), false) // Smooth Talker makes the dull option go away
    assert.equal(ceGiqShown(1, 0, 0), true)
})

test('reaction.cc reactionTranslateValue as the head fidget: > 10 good, > -10 neutral, else bad', () => {
    assert.equal(ceFidget(11), 1)
    assert.equal(ceFidget(10), 4)
    assert.equal(ceFidget(-9), 4)
    assert.equal(ceFidget(-10), 7)
})

test('game_dialog.cc _talk_to_critter_reacts: transitions by fidget', () => {
    assert.deepEqual(ceReact(7, -1), [6, 4]) // bad + good reaction: bad to neutral
    assert.deepEqual(ceReact(1, -1), [0, 1]) // good + good: very good
    assert.deepEqual(ceReact(1, 1), [2, 4]) // good + bad: good to neutral
    assert.deepEqual(ceReact(7, 1), [8, 7]) // bad + bad: very bad
    assert.equal(ceReact(4, 0), null) // neutral reaction: nothing
    assert.equal(ceReact(4, 2), null) // anything else: nothing
})
