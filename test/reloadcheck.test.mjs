// tools/reloadcheck.mjs (the reload checker's CE reference) against fallout2-ce item.cc weaponAttemptReload /
// weaponCanBeReloadedWith / weaponReload / weaponUnload / itemAdd / itemRemove / _item_identical,
// interface.cc _intface_use_item / _intface_item_reload and inventory.cc _drop_ammo_into_weapon and the
// UNLOAD action. Expected values worked out from that source by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceReload } from '../tools/reloadcheck.mjs'

// a pistol (12 rounds, caliber 1, sound 'P'), a fast-reload rifle (caliber 2), 10mm JHP / AP boxes of
// 24 (caliber 1), a caliber-2 box of 20, a stimpak
const protos = {
    8: { kind: 'weapon', extra: { maxAmmo: 12, caliber: 1, perk: -1, soundID: 80 } },
    9: { kind: 'weapon', extra: { maxAmmo: 10, caliber: 2, perk: 65, soundID: 82 } },
    29: { kind: 'ammo', extra: { quantity: 24, caliber: 1 } },
    30: { kind: 'ammo', extra: { quantity: 24, caliber: 1 } },
    31: { kind: 'ammo', extra: { quantity: 20, caliber: 2 } },
    40: { kind: 'other', extra: {} },
}
const base = { path: 'hud', where: 'hand', stack: -1, boxes: 0, combat: false, ap: 0 }

test('HUD reload: a box of the loaded type first, box after box until full, the READY sound', () => {
    // pistol 2 of JHP (29); list: AP box (30) full, JHP stack 2 boxes, top 5
    // weaponAttemptReload: JHP first — 5 rounds (box used up: the next one full), then 5 of 24
    const e = ceReload(
        {
            ...base,
            weapon: { pid: 8, n: 1, q: 2, t: 29 },
            items: [
                { pid: 30, n: 1, q: 24 },
                { pid: 29, n: 2, q: 5 },
            ],
        },
        protos,
    )
    assert.deepEqual(e.hand, { pid: 8, n: 1, q: 12, t: 29 })
    assert.deepEqual(e.items, [
        { pid: 30, n: 1, q: 24 },
        { pid: 29, n: 1, q: 19 },
    ])
    assert.deepEqual(e.sounds, ['weapon:P:reload'])
})

test('an empty weapon takes any ammo that fits when none of its type is there', () => {
    const e = ceReload(
        {
            ...base,
            weapon: { pid: 8, n: 1, q: 0, t: 29 },
            items: [
                { pid: 31, n: 1, q: 20 },
                { pid: 30, n: 1, q: 7 },
            ],
        },
        protos,
    )
    // the AP box (7) used up and gone; the caliber-2 box doesn't fit
    assert.deepEqual(e.hand, { pid: 8, n: 1, q: 7, t: 30 })
    assert.deepEqual(e.items, [{ pid: 31, n: 1, q: 20 }])
})

test('a loaded weapon refuses another ammo type: nothing, no sound', () => {
    const e = ceReload({ ...base, weapon: { pid: 8, n: 1, q: 3, t: 29 }, items: [{ pid: 30, n: 1, q: 24 }] }, protos)
    assert.deepEqual(e.hand, { pid: 8, n: 1, q: 3, t: 29 })
    assert.deepEqual(e.sounds, [])
})

test('in combat: 2 AP, 1 for a fast-reload weapon, none without enough or when nothing loads', () => {
    const items = [{ pid: 29, n: 1, q: 24 }]
    assert.equal(ceReload({ ...base, combat: true, ap: 3, weapon: { pid: 8, n: 1, q: 0, t: 29 }, items }, protos).ap, 1)
    const short = ceReload({ ...base, combat: true, ap: 1, weapon: { pid: 8, n: 1, q: 0, t: 29 }, items }, protos)
    assert.deepEqual([short.ap, short.hand.q], [1, 0])
    const full = ceReload({ ...base, combat: true, ap: 4, weapon: { pid: 8, n: 1, q: 12, t: 29 }, items }, protos)
    assert.equal(full.ap, 4)
    const rifle = ceReload(
        { ...base, combat: true, ap: 1, weapon: { pid: 9, n: 1, q: 0, t: 31 }, items: [{ pid: 31, n: 1, q: 20 }] },
        protos,
    )
    assert.deepEqual([rifle.ap, rifle.hand.q], [0, 10])
})

test('drag onto a weapon in the list: it leaves and comes back at the end; one of a stack splits off', () => {
    // list: pistol ×2 (0 of 29), stimpak, JHP 3 boxes (top 4); drop 2 boxes on the pistols
    const e = ceReload(
        {
            ...base,
            path: 'drag',
            weapon: { pid: 8, n: 2, q: 0, t: 29 },
            where: 0,
            items: [
                { pid: 40, n: 1 },
                { pid: 29, n: 3, q: 4 },
            ],
            stack: 1,
            boxes: 2,
        },
        protos,
    )
    // box 1: 4 rounds, used up (2 boxes left, top 24); box 2: 8 of 24 → 16 left, stop
    assert.deepEqual(e.items, [
        { pid: 8, n: 1, q: 0, t: 29 },
        { pid: 40, n: 1 },
        { pid: 29, n: 2, q: 16 },
        { pid: 8, n: 1, q: 12, t: 29 },
    ])
    assert.deepEqual(e.sounds, ['weapon:P:reload'])
})

test("unload from the list: boxes join the owner's stack, the weapon joins an identical empty one", () => {
    // pistol 12 of AP (30) at 0, AP stack 1 box top 20, an empty pistol of AP
    const e = ceReload(
        {
            ...base,
            path: 'unload',
            weapon: { pid: 8, n: 1, q: 12, t: 30 },
            where: 0,
            items: [
                { pid: 30, n: 1, q: 20 },
                { pid: 8, n: 1, q: 0, t: 30 },
            ],
        },
        protos,
    )
    // one box of 12: 20 + 12 = 32 > 24 → top 8, one box more; the pistol (0 of 30) stacks
    assert.deepEqual(e.items, [
        { pid: 30, n: 2, q: 8 },
        { pid: 8, n: 2, q: 0, t: 30 },
    ])
    assert.deepEqual(e.sounds, [])
})

test('unload from the hand: the weapon stays, a new box goes to the end', () => {
    const e = ceReload(
        { ...base, path: 'unload', weapon: { pid: 8, n: 1, q: 5, t: 29 }, items: [{ pid: 40, n: 2 }] },
        protos,
    )
    assert.deepEqual(e.hand, { pid: 8, n: 1, q: 0, t: 29 })
    assert.deepEqual(e.items, [
        { pid: 40, n: 2 },
        { pid: 29, n: 1, q: 5 },
    ])
})
