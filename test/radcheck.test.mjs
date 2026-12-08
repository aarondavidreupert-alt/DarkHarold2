// tools/radcheck.mjs (the radiation and poison checker's CE reference) against fallout2-ce critter.cc
// critterAdjustRadiation / critterAdjustPoison / poisonEventProcess / _critter_check_rads /
// radiationEventProcess / _process_rads and stat.cc statRoll. Expected values worked out from that
// source by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceRad } from '../tools/radcheck.mjs'
import { randomSeedExact } from '../js/random.js'

const msgs = {
    1000: 'r1',
    1001: 'r2',
    1002: 'r3',
    1003: 'r4',
    1004: 'r5',
    1005: 'r6',
    1007: 'large dose',
    1008: 'clicking',
    1009: 'wildly',
    3000: 'poisoned',
    3001: 'poison damage',
    3002: 'little better',
    3003: 'better',
}
const page = (extra = {}) => ({ msgs, maxHp: 100, drRadStat: 0, drPoisonStat: 0, endStat: 5, ...extra })
const base = {
    action: 'rad',
    amount: 0,
    special: [5, 5, 5, 5, 5, 5, 5],
    bonus: [0, 0, 0, 0, 0, 0, 0],
    hp: 50,
    rads: 0,
    poison: 0,
    drRad: 0,
    drPoison: 0,
    radiated: false,
    left: 'none',
    right: 'none',
    events: [],
    seed: 1,
}

test('critterAdjustRadiation: resistance takes its percentage off; 10 or more is a large dose', () => {
    // 40 − 25 % of 40 = 30
    const e = ceRad({ ...base, amount: 40 }, page({ drRadStat: 25 }))
    assert.deepEqual([e.rads, e.radiated, e.log], [30, true, ['large dose']])
    // a decrease: never below 0, not radiated
    const d = ceRad({ ...base, amount: -50, rads: 20 }, page())
    assert.deepEqual([d.rads, d.radiated], [0, false])
})

test('critterAdjustRadiation: the Geiger counter in the right hand (critterGetItem2) wins over the left (AG77)', () => {
    const e = ceRad({ ...base, amount: 3, left: 'off', right: 'on' }, page())
    assert.deepEqual(e.log, ['clicking'])
    const off = ceRad({ ...base, amount: 6, left: 'on', right: 'off' }, page())
    assert.deepEqual(off.log, [])
    assert.deepEqual(ceRad({ ...base, amount: 6, left: 'on' }, page()).log, ['wildly'])
})

test('critterAdjustPoison: 3000 and the event at 10 × (505 − 5 × poison); lowering at 0 does nothing', () => {
    const e = ceRad({ ...base, action: 'poison', amount: 10 }, page({ drPoisonStat: 20 }))
    // 10 − 20 % = 8 → 10 × (505 − 40) = 4650
    assert.deepEqual([e.poison, e.poisonEvents, e.log], [8, [4650], ['poisoned']])
    assert.deepEqual(ceRad({ ...base, action: 'poison', amount: -5 }, page()).log, [])
    const cure = ceRad({ ...base, action: 'poison', amount: -5, poison: 3 }, page())
    // (the cure clears nothing: the queued event stays and fires once more, poison 0)
    assert.deepEqual([cure.poison, cure.poisonEvents, cure.log], [0, [4900], ['better']])
})

test('poisonEventProcess: −2 poison, −1 HP, 3001; killed at 0 HP', () => {
    const e = ceRad({ ...base, action: 'poisonTick', poison: 5, hp: 1 }, page())
    assert.deepEqual([e.poison, e.log, e.dead], [3, ['little better', 'poison damage'], true])
})

test('_critter_check_rads: the old level is the last queued event in time order (AG76)', () => {
    // 650 rads: DEADLY (4); seed 1 — whatever the EN roll, 4 or 5 is above a sickness 1 queued
    // last but due first, and not above the recovery 6 due last
    randomSeedExact(1)
    const events = [
        { level: 6, healing: true, ticks: 200000 },
        { level: 1, healing: false, ticks: 50000 },
    ]
    const e = ceRad({ ...base, action: 'check', radiated: true, rads: 650, events }, page())
    assert.deepEqual([e.radEvents.length, e.radiated], [2, false])
})

test('_critter_check_rads: not radiated — nothing', () => {
    const e = ceRad({ ...base, action: 'check', rads: 1500 }, page())
    assert.deepEqual([e.radEvents, e.radiated], [[], false])
})

test('radiationEventProcess: a sickness undoes the queued recoveries, queues its own in 7 days', () => {
    const events = [
        { level: 2, healing: false, ticks: 1000 },
        { level: 3, healing: true, ticks: 5000 },
    ]
    const e = ceRad({ ...base, action: 'radEvent', events, bonus: [-2, 0, -1, 0, 0, -2, -5] }, page())
    // recovery 3 (row 2: ST −1, AG −1, Healing −3 undone), then sickness 2 (row 1: ST −1)
    assert.deepEqual(e.log, ['better', 'r2'])
    assert.deepEqual(e.bonus, [1 - 1, 0, 0, 0, 0, 1, 3])
    assert.deepEqual(e.radEvents, [{ level: 2, healing: true, ticks: 7 * 864000 }])
})

test('_process_rads: level 1 uses the zero row; a primary stat below 1 (base + bonus) kills (AG75)', () => {
    const one = ceRad({ ...base, action: 'radEvent', events: [{ level: 1, healing: false, ticks: 1 }] }, page())
    assert.deepEqual([one.log, one.bonus, one.dead], [['r1'], [0, 0, 0, 0, 0, 0, 0], false])
    // DEADLY (5, row 4): ST −4 on a base 3 → −1
    const c = {
        ...base,
        action: 'radEvent',
        special: [3, 5, 5, 5, 5, 5, 5],
        events: [{ level: 5, healing: false, ticks: 1 }],
    }
    const e = ceRad(c, page())
    assert.deepEqual([e.log, e.dead, e.hp], [['r5'], true, 35])
})

test('_process_rads: a recovery gives the HP back (capped at the maximum) and never kills', () => {
    const c = {
        ...base,
        action: 'radEvent',
        hp: 95,
        special: [1, 1, 1, 1, 1, 1, 1],
        events: [{ level: 6, healing: true, ticks: 1 }],
    }
    const e = ceRad(c, page())
    assert.deepEqual([e.log, e.hp, e.dead, e.bonus], [['better'], 100, false, [6, 5, 5, 5, 3, 6, 10]])
})
