// tools/invcheck.mjs (the inventory checker's CE reference) against fallout2-ce item.cc and stat.cc,
// worked out by hand from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { itemGetWeight, inventoryWeight, carryWeight, overloadedAp, attemptAdd } from '../tools/invcheck.mjs'

const items = new Map(
    [
        { pid: 3, extra: { subType: 0, weight: 85, size: 20 } }, // PROTO_ID_POWER_ARMOR
        { pid: 4, extra: { subType: 0, weight: 85, size: 20 } },
        { pid: 10, extra: { subType: 3, weight: 5, size: 3, itemFlags: 0x08 } }, // hidden weapon
        { pid: 11, extra: { subType: 3, weight: 5, size: 3 } },
        { pid: 20, extra: { subType: 4, weight: 1, size: 0, quantity: 2 } },
        { pid: 30, extra: { subType: 1, weight: 2, size: 1, maxSize: 10 } },
        { pid: 40, extra: { subType: 2, weight: 7, size: 4 } },
    ].map((p) => [p.pid, p]),
)
const critters = new Map([
    [0x1000001, { extra: { bodyType: 0, flags: 0, baseStats: { Carry: 150 }, bonusStats: { Carry: 25 } } }],
    [0x1000002, { extra: { bodyType: 1, flags: 0, baseStats: { Carry: 300 } } }],
    [0x1000003, { extra: { bodyType: 1, flags: 0x02, baseStats: { Carry: 300 } } }],
])

test('item.cc itemGetWeight: power armor halved, hidden 0, rounds by the box, a bag with its contents', () => {
    assert.equal(itemGetWeight({ pid: 3, amount: 1 }, items), 42) // 85 / 2
    assert.equal(itemGetWeight({ pid: 4, amount: 1 }, items), 85)
    // hidden: 0, then + 1 × ((3 − 1) / 2 + 1) = 2
    assert.equal(itemGetWeight({ pid: 10, amount: 1, rounds: 3, ammoPid: 20 }, items), 2)
    assert.equal(itemGetWeight({ pid: 11, amount: 1, rounds: 4, ammoPid: 20 }, items), 7) // 5 + 1 × (3 / 2 + 1)
    assert.equal(itemGetWeight({ pid: 11, amount: 1, rounds: 0, ammoPid: 20 }, items), 5)
    const bag = { pid: 30, amount: 1, contents: [{ pid: 40, amount: 2 }] }
    assert.equal(itemGetWeight(bag, items), 16) // 2 + 7 × 2
    // objectGetInventoryWeight: weight × quantity, a wielded stack whole
    const c = {
        items: [{ pid: 40, amount: 3 }],
        left: { pid: 40, amount: 2 },
        right: null,
        armor: { pid: 3, amount: 1 },
    }
    assert.equal(inventoryWeight(c, items), 21 + 14 + 42)
})

test('stat.cc critterGetStat: carry weight (Small Frame, bonus, 0–999) and the overload AP penalty', () => {
    const dude = (str, smallFrame, carryBonus) =>
        carryWeight({ carrier: null, smallFrame, carryBonus }, { strength: str, strengthBase: str }, critters)
    assert.equal(dude(4, true, 50), 135) // 25 × 4 + 25 + 50 − 10 × 4
    assert.equal(dude(1, true, 0), 40)
    assert.equal(dude(10, false, 2000), 999)
    assert.equal(carryWeight({ carrier: 0x1000001 }, {}, critters), 175) // the proto's, not 25 × ST + 25
    assert.equal(overloadedAp(9, 135, 135), 9)
    assert.equal(overloadedAp(9, 135, 136), 8) // −(1 / 40 + 1)
    assert.equal(overloadedAp(9, 135, 200), 7) // −(65 / 40 + 1)
    assert.equal(overloadedAp(9, 135, 1000), 1) // −22, the stat's minimum 1
})

test('item.cc itemAttemptAdd: non-biped without CRITTER_BARTER, too heavy, a full bag, the bag carrier', () => {
    const add = (over) => ({
        carrier: null,
        items: [],
        left: null,
        right: null,
        armor: null,
        addCount: 1,
        toBag: -1,
        ...over,
    })
    assert.equal(attemptAdd(add({ carrier: 0x1000002, add: { pid: 40, amount: 1 } }), 300, items, critters), false) // -5
    assert.equal(attemptAdd(add({ carrier: 0x1000003, add: { pid: 40, amount: 1 } }), 300, items, critters), true)
    assert.equal(
        attemptAdd(add({ items: [{ pid: 40, amount: 2 }], add: { pid: 40, amount: 1 } }), 21, items, critters),
        true,
    ) // 14 + 7 = 21
    assert.equal(
        attemptAdd(
            add({ items: [{ pid: 40, amount: 2 }], add: { pid: 40, amount: 1 }, addCount: 2 }),
            27,
            items,
            critters,
        ),
        false,
    )
    // a bag: 4 × 2 = 8 held, + 4 → 12 >= 10
    const bag = { pid: 30, amount: 1, contents: [{ pid: 40, amount: 2 }] }
    assert.equal(attemptAdd(add({ items: [bag], add: { pid: 40, amount: 1 }, toBag: 0 }), 999, items, critters), false)
    // + a 0-size round fits the bag, but not the dude carrying it (16 + 1 > 16)
    assert.equal(attemptAdd(add({ items: [bag], add: { pid: 20, amount: 1 }, toBag: 0 }), 16, items, critters), false)
    assert.equal(attemptAdd(add({ items: [bag], add: { pid: 20, amount: 1 }, toBag: 0 }), 17, items, critters), true)
})
