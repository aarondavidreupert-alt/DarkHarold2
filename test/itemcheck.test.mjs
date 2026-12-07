// tools/itemcheck.mjs (the item checker's CE reference) against fallout2-ce, worked out by hand
// from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCeItems, expectDrug } from '../tools/itemcheck.mjs'

const ce = readCeItems({
    protoTypes: 'PROTO_ID_BUFF_OUT = 87,\n PROTO_ID_BIG_BOOK_OF_SCIENCE = 73,\n PROTO_ID_RADAWAY = 48,',
    itemCc: `static DrugDescription gDrugDescriptions[ADDICTION_COUNT] = {
    { PROTO_ID_RADAWAY, GVAR_RADAWAY_ADDICT, 0 },
    { PROTO_ID_BUFF_OUT, GVAR_BUFF_OUT_ADDICT, 4 },
};
    booksAdd(PROTO_ID_BIG_BOOK_OF_SCIENCE, 802, SKILL_SCIENCE);`,
    skillDefs: 'SKILL_SMALL_GUNS,\n SKILL_BIG_GUNS,\n SKILL_ENERGY_WEAPONS,\n SKILL_UNARMED,\n SKILL_MELEE_WEAPONS,\n' +
        ' SKILL_THROWING,\n SKILL_FIRST_AID,\n SKILL_DOCTOR,\n SKILL_SNEAK,\n SKILL_LOCKPICK,\n SKILL_STEAL,\n' +
        ' SKILL_TRAPS,\n SKILL_SCIENCE,\n',
    vault13: 'GVAR_BUFF_OUT_ADDICT :=0; // (22)\nGVAR_RADAWAY_ADDICT :=0; // (25)\n',
})
const page = { statsBefore: { 7: 40, 31: 20, 32: 30 } }
const drug = (extra) => ({ extra: { stat0: -1, stat1: -1, stat2: -1, amount0: 0, amount1: 0, amount2: 0, ...extra } })

test('readCeItems: drugs, books, GVARs from the CE source', () => {
    assert.deepEqual(ce.drugs, [
        { pid: 48, gvar: 25, maxDoses: 0 },
        { pid: 87, gvar: 22, maxDoses: 4 },
    ])
    assert.deepEqual(ce.books, [{ pid: 73, messageId: 802, skill: 'Science' }])
})

test('stacking: field_8 counts queued effect events (item.cc _drug_effect_allowed)', () => {
    // Buff Out-like: STR +2 now, two delayed effects → two events a dose; the limit 4 is
    // reached after two doses, so a third dose does nothing
    const buff = drug({
        stat0: 0,
        amount0: 2,
        firstDelayed: { duration: 1, amount0: -1, amount1: 0, amount2: 0 },
        secondDelayed: { duration: 2, amount0: -1, amount1: 0, amount2: 0 },
    })
    const c = { pid: 87, seed: 1, doses: 3, hp: 20, poison: 0, rads: 0 }
    const e = expectDrug(c, { statsBefore: { ...page.statsBefore, 0: 5 } }, buff, ce)
    assert.deepEqual(e.events, [600, 600, 1200, 1200])
    assert.deepEqual(e.stats, { 0: { change: 4 } })
    // Chem Resistant: 600 × minutes / 2
    assert.deepEqual(expectDrug({ ...c, doses: 1, traits: ['Chem Resistant'] }, page, buff, ce).events, [300, 600])
})

test('poison and radiation (critter.cc critterAdjustPoison / critterAdjustRadiation)', () => {
    // +25 poison against resistance 30: 25 − 25 × 30 / 100 = 25 − 7 = 18
    assert.equal(expectDrug({ pid: 1, seed: 1, doses: 1, hp: 20, poison: 0, rads: 0 }, page, drug({ stat0: 36, amount0: 25 }), ce).poison, 18)
    // −25 while not poisoned: nothing
    assert.equal(expectDrug({ pid: 1, seed: 1, doses: 1, hp: 20, poison: 0, rads: 0 }, page, drug({ stat0: 36, amount0: -25 }), ce).poison, 0)
    // +100 rads against resistance 20: 100 − 20 = 80; −25 from 10: floor 0
    assert.equal(expectDrug({ pid: 1, seed: 1, doses: 1, hp: 20, poison: 0, rads: 0 }, page, drug({ stat0: 37, amount0: 100 }), ce).rads, 80)
    assert.equal(expectDrug({ pid: 48, seed: 1, doses: 1, hp: 20, poison: 0, rads: 10 }, page, drug({ stat0: 37, amount0: -25 }), ce).rads, 0)
})

test('healing never above the maximum (critter.cc critterAdjustHitPoints)', () => {
    const stim = drug({ stat0: 35, amount0: 75 })
    assert.equal(expectDrug({ pid: 1, seed: 1, doses: 1, hp: 20, poison: 0, rads: 0 }, page, stim, ce).hp, 40)
})

test('addiction: Chem Reliant doubles, the GVAR of the description (item.cc _item_d_take_drug)', () => {
    // chance 60 × 2 = 120: every roll of 1..100 addicts; a second dose rolls no more
    const d = drug({ addictionRate: 60 })
    const e = expectDrug({ pid: 87, seed: 5, doses: 2, hp: 20, poison: 0, rads: 0, traits: ['Chem Reliant'] }, page, d, ce)
    assert.equal(e.withdrawals, 1)
    assert.deepEqual(e.gvars, { 22: 1 })
    // Chem Resistant and Flower Child halve twice: 3 → 1 → 0, never
    const r = expectDrug(
        { pid: 87, seed: 5, doses: 4, hp: 20, poison: 0, rads: 0, traits: ['Chem Resistant'], perks: ['Flower Child'] },
        page,
        drug({ addictionRate: 3 }),
        ce,
    )
    assert.equal(r.withdrawals, 0)
})
