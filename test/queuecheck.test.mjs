// tools/queuecheck.mjs (the event queue checker's CE reference) against fallout2-ce queue.cc
// queueAddEvent / queueProcessEvents / queueRemoveEvents and interpreter_extra.cc opGameTimeAdvance.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceQueue, TICKS_PER_DAY } from '../tools/queuecheck.mjs'

const ev = (id, delay, owner = 0) => ({ id, owner, delay })

test('queueAddEvent: by time, an event after those of the same time', () => {
    const r = ceQueue({ mode: 'rest', start: 100, events: [ev(0, 5), ev(1, 5), ev(2, 3)], actions: {}, steps: [10] })
    assert.deepEqual(r.ran, [
        { id: 2, time: 110 },
        { id: 0, time: 110 },
        { id: 1, time: 110 },
    ])
    assert.deepEqual(r.left, [])
})

test('queueProcessEvents: an event added while it runs and due runs too', () => {
    const r = ceQueue({ mode: 'jump', start: 100, events: [ev(0, 5)], actions: { 0: { add: [ev(1, 0)] } }, steps: [10] })
    assert.deepEqual(r.ran, [
        { id: 0, time: 110 },
        { id: 1, time: 110 },
    ])
})

test('a handler returning 1 stops the processing; the next one goes on', () => {
    const r = ceQueue({
        mode: 'rest',
        start: 100,
        events: [ev(0, 1), ev(1, 2)],
        actions: { 0: { bail: true } },
        steps: [10, 1],
    })
    assert.deepEqual(r.ran, [
        { id: 0, time: 110 },
        { id: 1, time: 111 },
    ])
    const one = ceQueue({ mode: 'rest', start: 100, events: [ev(0, 1), ev(1, 2)], actions: { 0: { bail: true } }, steps: [10] })
    assert.deepEqual(one.left, [{ id: 1, time: 102 }])
})

test('queueRemoveEvents: all the owner’s events go', () => {
    const r = ceQueue({
        mode: 'rest',
        start: 100,
        events: [ev(0, 1, 0), ev(1, 2, 1), ev(2, 50, 1)],
        actions: { 0: { removeOwner: 1 } },
        steps: [10],
    })
    assert.deepEqual(r.ran, [{ id: 0, time: 110 }])
    assert.deepEqual(r.left, [])
})

test('opGameTimeAdvance: a day at a time, then the rest', () => {
    const c = { start: 0, events: [ev(0, 10)], actions: { 0: { add: [ev(1, 100)] } }, steps: [TICKS_PER_DAY + 50] }
    // the first day: event 0 runs at 864000 and queues event 1 at 864100, after the advance's end (864050)
    const day = ceQueue({ ...c, mode: 'advance' })
    assert.deepEqual(day.ran, [{ id: 0, time: 864000 }])
    assert.deepEqual(day.left, [{ id: 1, time: 864100 }])
    // another jump: event 0 runs at the end, 864050, event 1 at 864150
    const jump = ceQueue({ ...c, mode: 'jump' })
    assert.deepEqual(jump.ran, [{ id: 0, time: 864050 }])
    assert.deepEqual(jump.left, [{ id: 1, time: 864150 }])
})
