// tools/invopcheck.mjs (the inventory operation checker's CE reference) against fallout2-ce item.cc
// itemAdd / itemRemove / _item_identical and interpreter_extra.cc opAddMultipleObjectsToInventory /
// opRemoveMultipleObjectsFromInventory.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceAdd, ceIdentical, ceRemove, PROTO_ID_MONEY } from '../tools/invopcheck.mjs'

const ammo = (rounds) => ({ pid: 29, kind: 'ammo', rounds, ammoType: -1, charges: 0 })
const misc = (charges, scripted = false) => ({ pid: 52, kind: 'misc', rounds: 0, ammoType: -1, charges, scripted })
const money = (charges) => ({ pid: PROTO_ID_MONEY, kind: 'misc', rounds: 0, ammoType: -1, charges })

test('_item_identical: an ammo box and money leave their own quantity out; misc charges count', () => {
    assert.equal(ceIdentical(ammo(3), ammo(24)), true)
    // money's pile amount sits in the union's first field, which a misc item's charges share
    assert.equal(ceIdentical(money(0), money(3)), true)
    assert.equal(ceIdentical(misc(1), misc(2)), false)
    assert.equal(ceIdentical(misc(2), misc(2)), true)
    // a weapon: its rounds and ammo type
    const w = (rounds, ammoType) => ({ pid: 8, kind: 'weapon', rounds, ammoType, charges: 0 })
    assert.equal(ceIdentical(w(12, 29), w(12, 29)), true)
    assert.equal(ceIdentical(w(12, 29), w(11, 29)), false)
    assert.equal(ceIdentical(w(12, 29), w(12, 30)), false)
})

test('_item_identical: objects of a scripted proto each have their own sid (_obj_new_sid)', () => {
    assert.equal(ceIdentical(misc(0, true), misc(0, true)), false)
    assert.equal(ceIdentical(misc(0), misc(0, true)), false)
})

test('itemAdd: ammo top boxes add up, over capacity one box more and the rest on top', () => {
    // stack of 2 boxes, top box 20 of 24; add 3 boxes with a top box of 10:
    // 20 + 10 = 30 > 24 → top box 6, quantity 2 + 1, then + (3 − 1) = 5
    const inv = [{ item: ammo(20), quantity: 2 }]
    ceAdd(inv, ammo(10), 3, 24)
    assert.deepEqual(
        inv.map((e) => [e.quantity, e.item.rounds]),
        [[5, 6]],
    )
    // under capacity: 6 + 10 = 16, quantity + (1 − 1)
    ceAdd(inv, ammo(10), 1, 24)
    assert.deepEqual(
        inv.map((e) => [e.quantity, e.item.rounds]),
        [[5, 16]],
    )
})

test('opAddMultipleObjectsToInventory: a negative count is 1, 0 adds nothing; a new stack goes last', () => {
    const inv = []
    ceAdd(inv, misc(1), -4, 0)
    ceAdd(inv, misc(1), 0, 0)
    ceAdd(inv, misc(2), 2, 0)
    ceAdd(inv, misc(1), 3, 0)
    assert.deepEqual(
        inv.map((e) => [e.quantity, e.item.charges]),
        [
            [4, 1],
            [2, 2],
        ],
    )
})

test('itemAdd: money joins a pile whatever its charges, the new object taking the stack', () => {
    const inv = [{ item: money(0), quantity: 5 }]
    ceAdd(inv, money(3), 2, 0)
    assert.deepEqual(
        inv.map((e) => [e.quantity, e.item.charges]),
        [[7, 3]],
    )
})

test('opRemoveMultipleObjectsFromInventory: at most what the stack holds; ammo left in full boxes', () => {
    const inv = [
        { item: ammo(7), quantity: 4 },
        { item: misc(1), quantity: 2 },
    ]
    // 2 of 4 boxes: the 2 left are full (item.cc itemRemove: ammoSetQuantity(item, capacity))
    assert.equal(ceRemove(inv, 0, 2, 24), 2)
    assert.deepEqual([inv[0].quantity, inv[0].item.rounds], [2, 24])
    // more than held: the whole stack, the quantity held returned
    assert.equal(ceRemove(inv, 1, 6, 0), 2)
    assert.equal(inv.length, 1)
    assert.equal(ceRemove(inv, 0, 0, 24), 0)
    assert.equal(ceRemove(inv, 3, 1, 0), -1) // no such stack (the checker's)
})
