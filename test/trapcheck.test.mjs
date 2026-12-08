// tools/trapcheck.mjs (the explosive checker's CE reference) against fallout2-ce proto_instance.cc
// _obj_use_explosive / _obj_use_item, item.cc itemRemove / itemAdd / itemReplace / _item_identical /
// explosiveActivate, inventory.cc GAME_MOUSE_ACTION_MENU_ITEM_USE and queue.cc
// explosionFailureEventProcess. Expected values worked out from that source by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceTrap } from '../tools/trapcheck.mjs'

const msgs = { 'proto:589': 'set', 'proto:590': 'ticking', 'misc:4000': 'inept' }
const base = {
    pid: 51,
    armed: false,
    n: 1,
    where: 'hand',
    path: 'hand',
    seconds: 60,
    roll: 'S',
    demolition: false,
    helper: 0,
    spare: false,
    other: 0,
}
const page = { msgs, userTraps: 40, helperTraps: undefined, helperBest: undefined }

test('the bar: armed for 10 × seconds, put at the feet, the hand not refilled by an unarmed spare', () => {
    const e = ceTrap({ ...base, spare: true }, page)
    assert.deepEqual(e.log, ['set'])
    assert.deepEqual(e.rolls, [{ chance: 40, player: true }])
    // itemReplace runs after the use: 206 ≠ 51, and it is queued — no identical item
    assert.deepEqual(e.places, [
        { pid: 51, n: 1, at: 'list:0' },
        { pid: 206, n: 1, at: 'ground', event: { ticks: 600, failure: false } },
    ])
})

test('a failed roll: half the delay, a failure event; Demolition Expert rolls nothing', () => {
    const f = ceTrap({ ...base, roll: 'F', seconds: 50 }, page)
    assert.deepEqual(f.places, [{ pid: 206, n: 1, at: 'ground', event: { ticks: 250, failure: true } }])
    const d = ceTrap({ ...base, roll: 'X', demolition: true }, page)
    assert.deepEqual(d.rolls, [])
    assert.deepEqual(d.places, [{ pid: 206, n: 1, at: 'ground', event: { ticks: 600, failure: false } }])
})

test('a critical failure goes off at once, with the "inept handling" line', () => {
    const e = ceTrap({ ...base, pid: 85, roll: 'X', where: 'list', path: 'inventory', n: 2 }, page)
    assert.deepEqual(e.log, ['set', 'inept'])
    assert.deepEqual(e.exploded, [{ pid: 209, min: 40, max: 80 }])
    // the rest of the stack stays
    assert.deepEqual(e.places, [{ pid: 85, n: 1, at: 'list:0' }])
})

test('Cancel on the bar: still out of the hand and at the feet (rc 2); the spare takes the hand', () => {
    const e = ceTrap({ ...base, seconds: -1, spare: true }, page)
    assert.deepEqual(e.log, [])
    assert.deepEqual(e.places, [
        { pid: 51, n: 1, at: 'hand' },
        { pid: 51, n: 1, at: 'ground' },
    ])
    assert.deepEqual(e.list, [])
})

test('already ticking: "The timer is already ticking", the bar still drops it', () => {
    const e = ceTrap({ ...base, armed: true }, page)
    assert.deepEqual(e.log, ['ticking'])
    assert.deepEqual(e.rolls, [])
    assert.deepEqual(e.places, [{ pid: 206, n: 1, at: 'ground', event: { ticks: 1200, failure: false } }])
})

test('the inventory window: one off a stack, armed, back at the end of the list; a hand one stays', () => {
    // drug, dynamite ×3: one armed — the stack (2) stays at index 1, the armed one is added at the end
    const e = ceTrap({ ...base, where: 'list', path: 'inventory', n: 3, other: 40 }, page)
    assert.deepEqual(e.list, [
        { pid: 40, n: 1 },
        { pid: 51, n: 2 },
        { pid: 206, n: 1 },
    ])
    const h = ceTrap({ ...base, path: 'inventory' }, page)
    assert.deepEqual(h.places, [{ pid: 206, n: 1, at: 'hand', event: { ticks: 600, failure: false } }])
    // Cancel: the one taken off joins its stack again
    const c = ceTrap({ ...base, where: 'list', path: 'inventory', n: 3, seconds: -1 }, page)
    assert.deepEqual(c.list, [{ pid: 51, n: 3 }])
})

test('a party member best at Traps rolls for the dude', () => {
    const e = ceTrap({ ...base, helper: 40 }, { ...page, helperTraps: 80, helperBest: 'Traps' })
    assert.deepEqual(e.rolls, [{ chance: 80, player: false }])
    const f = ceTrap({ ...base, helper: 40 }, { ...page, helperTraps: 80, helperBest: 'Small Guns' })
    assert.deepEqual(f.rolls, [{ chance: 40, player: true }])
})
