// tools/bartercheck.mjs (the barter checker's CE reference) against fallout2-ce, worked out by hand
// from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { itemGetCost, entryCost, itemGetTotalCaps, reactionModifier, expect } from '../tools/bartercheck.mjs'

// subType: 1 container, 3 weapon, 4 ammo, 5 misc (pid 41 is money)
const items = new Map(
    [
        { pid: 41, extra: { subType: 5, cost: 1 } },
        { pid: 8, extra: { subType: 3, cost: 250 } }, // a pistol
        { pid: 29, extra: { subType: 4, cost: 100, quantity: 24 } }, // a box of 24 rounds
        { pid: 46, extra: { subType: 1, cost: 25 } }, // a bag
        { pid: 40, extra: { subType: 2, cost: 175 } }, // a drug
    ].map((p) => [p.pid, p]),
)

test('item.cc itemGetCost: a weapon adds its rounds’ share of a box, ammo its rounds left', () => {
    // 250 + 10 × 100 / 24 = 250 + 41 (integer division)
    assert.equal(itemGetCost({ pid: 8, amount: 1, rounds: 10, ammoPid: 29 }, items), 291)
    // unloaded (or no ammo type): the proto cost
    assert.equal(itemGetCost({ pid: 8, amount: 1, rounds: 0, ammoPid: -1 }, items), 250)
    // 100 × 7 / 24 = 29
    assert.equal(itemGetCost({ pid: 29, amount: 1, rounds: 7 }, items), 29)
})

test('item.cc objectGetCost: an ammo stack is its full boxes plus the top box; a container its contents', () => {
    // 3 boxes, the top one with 7 rounds: 100 × 2 + 29
    assert.equal(entryCost({ pid: 29, amount: 3, rounds: 7 }, items), 229)
    // a bag with 2 drugs and 50 caps: 25 + 350 + 50
    const bag = {
        pid: 46,
        amount: 1,
        contents: [
            { pid: 40, amount: 2 },
            { pid: 41, amount: 50 },
        ],
    }
    assert.equal(entryCost(bag, items), 425)
    // item.cc itemGetTotalCaps: the caps in the bag count
    assert.equal(itemGetTotalCaps([bag, { pid: 41, amount: 10 }], items), 60)
})

test('reaction.cc reactionTranslateValue: > 10 good (−15), > −10 neutral, else bad (+25)', () => {
    assert.deepEqual([11, 10, -9, -10, null].map(reactionModifier), [-15, 0, 0, 25, 0])
})

test('inventory.cc _barter_compute_value', () => {
    const table = [
        { pid: 40, amount: 2 },
        { pid: 41, amount: 30 },
    ] // 350 + 30 caps
    const c = { items: table, scriptMod: 0, reaction: null, masterTrader: false }
    // (160 + 40) / (160 + 90) × 350 × 2 = 0.8 × 700 = 560, × 1.0 + 30 caps
    assert.equal(expect(c, { npcBarter: 40, partyBarter: 90 }, items).quote, 590)
    // Master Trader and a good reaction: (0 − 15 + 100 − 25) / 100 = 0.6 → 336 + 30
    assert.equal(
        expect({ ...c, masterTrader: true, reaction: 50 }, { npcBarter: 40, partyBarter: 90 }, items).quote,
        366,
    )
    // a multiplier of exactly 0 stays 0 (only below 0 becomes 0.0099999998): the caps alone
    const zero = { ...c, scriptMod: -75, masterTrader: true }
    assert.equal(expect(zero, { npcBarter: 40, partyBarter: 90 }, items).quote, 30)
    // below 0: 0.0099999998 × 560 = 5.59… → 5, + 30
    assert.equal(expect({ ...zero, scriptMod: -100 }, { npcBarter: 40, partyBarter: 90 }, items).quote, 35)
})
