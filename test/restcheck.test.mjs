// tools/restcheck.mjs (the rest checker's CE reference) against fallout2-ce, worked out by hand from
// the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CeRest } from '../tools/restcheck.mjs'

const T0 = 864000 + 8 * 36000 // day 1, 8:00 (midnight 16 hours away)
const ce = {
    perks: {
        table: {
            56: { stat: -1, statMod: 0, stats: [0, 0, 0, 0, -2, 0, 0] }, // a withdrawal: INT −2
            70: { stat: 8, statMod: -1, stats: [-1, -1, 0, 0, 0, 0, 0] }, // Jet's: AP −1, STR −1, PER −1
        },
        id: { PERK_JET_ADDICTION: 70 },
    },
}
const dude = (over = {}, hp0 = 20, maxHp0 = 40) =>
    new CeRest(
        {
            ticks: T0,
            mapUpdateIn: 600,
            special: [6, 5, 5, 5, 5, 8, 5],
            traits: [],
            flowerChild: false,
            poison: 0,
            radiation: 0,
            radiated: false,
            addiction: null,
            ...over,
        },
        { hp0, maxHp0 },
        ce,
    )
const kinds = (s) => s.queue.map((n) => [n.type, n.time - T0])

test('critter.cc critterAdjustPoison: resistance 5 × END off, the event at 10 × (505 − 5 × poison)', () => {
    // END 5: 25 % → 40 − 10 = 30, the event 10 × (505 − 150) = 3550 ticks on
    const s = dude({ poison: 40 })
    assert.equal(s.poison, 30)
    assert.deepEqual(
        kinds(s).find((k) => k[0] === 'poison'),
        ['poison', 3550],
    )
    // trait.cc: Fast Metabolism takes the resistance away
    assert.equal(dude({ poison: 40, traits: ['Fast Metabolism'] }).poison, 40)
})

test('pipboy.cc pipboyRest: each frame fires the queue only up to its head + 1, the rest at the end', () => {
    // 10 minutes: v4 = (10 / 1440 × 3.5 + 0.25) × 20 = 5.49 → frames at +0, +1093, +2187, +3281, +4374.
    // Poison 100 (no resistance): events at +50, then +201 (150 after +51), +452, +803 (350 after +453);
    // frame 4's head is the map update (+600). At the end (+6000) the poison event of +803 and the
    // map update of +1201 run once more: 4 events in all, not the 11 that were due by then.
    const s = dude({ poison: 100, traits: ['Fast Metabolism'] })
    assert.equal(s.option(0), false)
    assert.equal(s.time - T0, 6000)
    assert.equal(s.poison, 92)
    assert.equal(s.hp, 16)
    assert.deepEqual(kinds(s), [
        ['poison', 6450], // 10 × (505 − 460) after +6000
        ['map update', 6600],
        ['midnight', 16 * 36000],
    ])
})

test('pipboy.cc _Check4Health: the Healing Rate every 180 minutes rested, counted on across rests', () => {
    // 3 hours: v7 = (180 / 1440 × 3.5 + 0.25) × 20 = 13.75 → 13 frames of trunc(180 / 13.75) = 13
    // minutes: 169, no heal; the next rest's first frame reaches 182
    const s = dude({ special: [6, 5, 9, 5, 5, 8, 5] }) // END 9: Healing Rate 3
    s.option(4)
    assert.equal(s.hp, 20)
    s.option(4)
    assert.equal(s.hp, 23)
    // 6 hours: 22 frames of 16 minutes, one heal (at 192)
    const t = dude({ special: [6, 5, 9, 5, 5, 8, 5] })
    t.option(7)
    assert.equal(t.hp, 23)
    assert.equal(t.time - T0, 6 * 36000)
})

test('critter.cc radiationEventProcess / _process_rads: penalties by row level − 1, undone after 7 days', () => {
    const s = dude({ special: [6, 5, 9, 5, 5, 8, 5] })
    // level 3: row 2 — STR −1, AGI −1, Healing Rate −3; a recovery event a week on
    assert.equal(s.radiationEvent({ level: 3, healing: 0 }), 1)
    assert.deepEqual([s.stat(0), s.stat(5), s.stat(14)], [5, 7, 0])
    assert.deepEqual(
        kinds(s).find((k) => k[0] === 'radiation'),
        ['radiation', 7 * 864000],
    )
    // a new sickness first undoes the pending recovery (_clear_rad_damage), then level 4: row 3
    // STR −2, END −1, AGI −2, HP −5, Healing Rate −5
    s.radiationEvent({ level: 4, healing: 0 })
    assert.deepEqual([s.stat(0), s.stat(2), s.stat(5), s.hp], [4, 8, 6, 15])
    assert.equal(s.queue.filter((n) => n.type === 'radiation').length, 1)
    s.radiationEvent({ level: 4, healing: 1 }) // the recovery gives the 5 HP back
    assert.deepEqual([s.stat(0), s.hp], [6, 20])
})

test('stat.cc critterGetStat: Fast Metabolism’s +2 Healing Rate before the 0..30 limits', () => {
    const s = dude({ special: [6, 5, 7, 5, 5, 8, 5], traits: ['Fast Metabolism'] })
    s.bonus[14] = -3
    assert.equal(s.stat(14), 1) // max(7 / 3, 1) − 3 + 2
    s.bonus[14] = -10
    assert.equal(s.stat(14), 0)
})

test('item.cc withdrawalEventProcess: the perk for 10080 minutes (Chem Reliant, Flower Child ÷ 2 each); Jet’s never ends', () => {
    const s = dude({ traits: ['Chem Reliant'], flowerChild: true })
    s.gvar = 1
    assert.equal(s.withdrawalEvent({ start: 1, pid: 110, perk: 56 }), 1)
    assert.equal(s.stat(4), 3)
    assert.deepEqual(
        kinds(s).find((k) => k[0] === 'withdrawal'),
        ['withdrawal', 600 * 2520],
    )
    assert.equal(s.withdrawalEvent({ start: 0, pid: 110, perk: 56 }), 1)
    assert.deepEqual([s.stat(4), s.gvar], [5, 0])
    const j = dude()
    j.gvar = 1
    j.withdrawalEvent({ start: 1, pid: 259, perk: 70 })
    assert.equal(j.withdrawalEvent({ start: 0, pid: 259, perk: 70 }), 0)
    assert.deepEqual([j.stat(0), j.gvar], [5, 1])
})

test('pipboy.cc _ClacTime: hours and minutes to the hour, 24 hours at it', () => {
    const at = (h, m) => Object.assign(dude(), { time: 864000 + h * 36000 + m * 600 })
    assert.deepEqual(at(7, 30).clacTime(8), [0, 30])
    assert.deepEqual(at(8, 0).clacTime(8), [24, 0])
    assert.deepEqual(at(23, 15).clacTime(0), [0, 45])
    assert.deepEqual(at(13, 0).clacTime(12), [23, 0])
})
