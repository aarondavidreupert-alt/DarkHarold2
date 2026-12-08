// tools/drugcheck.mjs (the drug checker's CE reference) against fallout2-ce item.cc
// _item_d_take_drug / _perform_drug_effect / _insert_drug_effect / _drug_effect_allowed /
// _item_wd_clear_all / withdrawalEventProcess / performWithdrawalStart / performWithdrawalEnd and
// perk.cc perkAddEffect (gPerkDescriptions). Expected values worked out from that source by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ceDrug, cePerks } from '../tools/drugcheck.mjs'
import { randomSeedExact } from '../js/random.js'

const msgs = {
    item1: 'gained %d %s',
    item2: 'lost %d %s',
    item3: 'better',
    item10: 'nothing',
    item50: 'not much',
    item600: '%s succumbs',
    stat4: 'IN',
    stat1: 'PE',
    stat3: 'CH',
    stat35: 'HP',
    perk55: 'mentats withdrawal',
    perk70: 'jet withdrawal',
}
// Mentats (pid 53): IN +2, PE +2, CH +1; after 1440 min −4/−4/−3, after 5760 min +2/+2/+2;
// rate 15, onset 10080, PERK_MENTATS_ADDICTION 55
const mentats = {
    stats: [4, 1, 3],
    amount: [2, 2, 1],
    d1: { duration: 1440, mods: [-4, -4, -3] },
    d2: { duration: 5760, mods: [2, 2, 2] },
    rate: 15,
    onset: 10080,
    effect: 55,
}
const page = (extra = {}) => ({
    msgs,
    proto: mentats,
    before: { 4: 5, 1: 5, 3: 5 },
    raw: { 4: 5, 1: 5, 3: 5 },
    hpBefore: 30,
    maxHp: 30,
    wdPerk: 55,
    name: 'Rat',
    ...extra,
})
const base = {
    pid: 53,
    user: 'dude',
    action: 'take',
    doses: 0,
    addicted: true, // no addiction roll
    wd: 'none',
    wdPid: 53,
    reliant: false,
    resistant: false,
    flower: false,
    hp: 0,
    seed: 1,
}

test('perk.cc gPerkDescriptions: the withdrawal perks read from the CE source', () => {
    const p = cePerks()
    // PERK_MENTATS_ADDICTION 55: IN −3, AG −2 (maxRank −1: the primary stats apply)
    assert.deepEqual([p[55].maxRank, p[55].stats], [-1, [0, 0, 0, 0, -3, -2, 0]])
    // PERK_RADAWAY_ADDICTION 57: DR Radiation (31) −20; PERK_JET_ADDICTION 70: AP (8) −1, ST −1, PE −1
    assert.deepEqual([p[57].stat, p[57].mod], [31, -20])
    assert.deepEqual([p[70].stat, p[70].mod, p[70].stats], [8, -1, [-1, -1, 0, 0, 0, 0, 0]])
})

test('_item_d_take_drug: the immediate effect, the gained messages and two delayed doses', () => {
    const e = ceDrug(base, page())
    assert.deepEqual(e.log, ['gained 2 IN', 'gained 2 PE', 'gained 1 CH'])
    assert.deepEqual(e.bonus, { 1: 2, 3: 1, 4: 2 })
    // _insert_drug_effect: 600 × duration
    assert.deepEqual(
        e.events.map((x) => [x.kind, x.ticks]),
        [
            ['dose', 864000],
            ['dose', 3456000],
        ],
    )
})

test('_insert_drug_effect: a Chem Resistant dude waits half as long', () => {
    const e = ceDrug({ ...base, resistant: true }, page())
    assert.deepEqual(
        e.events.map((x) => x.ticks),
        [432000, 1728000],
    )
})

test('_drug_effect_allowed: four Mentats doses queued — "That didn\'t seem to do that much.", nothing queued', () => {
    const e = ceDrug({ ...base, doses: 4 }, page())
    assert.deepEqual([e.log, e.bonus, e.events.length], [['not much'], {}, 4])
})

test('_item_wd_clear_all: taking it again ends a running withdrawal and starts it over after the onset', () => {
    const e = ceDrug({ ...base, wd: 'active' }, page())
    // perkRemoveEffect(55): IN +3, AG +2 back, "You feel better.", then the drug: IN +2, PE +2, CH +1
    assert.deepEqual(e.log.slice(0, 1), ['better'])
    assert.deepEqual(e.bonus, { 1: 2, 3: 1, 4: 5, 5: 2 })
    assert.ok(e.events.some((x) => x.kind === 'wdStart' && x.ticks === 600 * 10080 && x.perk === 55))
    assert.ok(!e.events.some((x) => x.kind === 'wdEnd'))
})

test('the addiction roll: Chem Reliant doubles the rate (100 → 200: always); Chem Resistant halves it', () => {
    randomSeedExact(1)
    const e = ceDrug({ ...base, addicted: false, reliant: true }, page({ proto: { ...mentats, rate: 100 } }))
    assert.deepEqual(
        [e.events.some((x) => x.kind === 'wdStart' && x.perk === 55), e.gvars[23], e.addicted],
        [true, 1, true],
    )
    // rate 1, halved: 0 — never
    randomSeedExact(1)
    const r = ceDrug({ ...base, addicted: false, resistant: true }, page({ proto: { ...mentats, rate: 1 } }))
    assert.deepEqual([r.events.some((x) => x.kind === 'wdStart'), r.gvars[23]], [false, 0])
})

test('performWithdrawalStart: the perk, its description, a week (halved by Chem Reliant and Flower Child)', () => {
    const e = ceDrug({ ...base, action: 'wdStart', wd: 'pending', reliant: true, flower: true }, page())
    assert.deepEqual([e.log, e.bonus], [['mentats withdrawal'], { 4: -3, 5: -2 }])
    assert.deepEqual(
        e.events.map((x) => [x.kind, x.ticks]),
        [['wdEnd', 600 * 2520]],
    )
})

test('withdrawalEventProcess: the end clears the addiction; dudeIsAddicted(-1) reads the Nuka-Cola GVAR only', () => {
    const e = ceDrug({ ...base, action: 'wdEnd', wd: 'active' }, page())
    assert.deepEqual([e.log, e.bonus, e.gvars[23], e.addicted], [['better'], { 4: 3, 5: 2 }, 0, false])
})

test("withdrawalEventProcess: Jet's withdrawal never ends", () => {
    const jet = { ...base, pid: 259, wdPid: 259, action: 'wdEnd', wd: 'active' }
    const e = ceDrug(jet, page({ wdPerk: 70 }))
    assert.deepEqual([e.log, e.bonus, e.events, e.gvars[296]], [[], {}, [], 1]) // the addiction stays
})

test('_item_d_take_drug: the Jet antidote ends the withdrawal and leaves its events queued (AG74)', () => {
    const c = { ...base, pid: 260, addicted: false, jet: true, wd: 'pending', wdPid: 259 }
    const e = ceDrug(c, page({ wdPerk: 70, proto: { ...mentats, stats: [0, -1, -1], amount: [0, 0, 0] } }))
    // perkRemoveEffect(70) even before the withdrawal ran: AP +1, ST +1, PE +1
    assert.deepEqual([e.log, e.bonus, e.gvars[296], e.addicted], [['better'], { 0: 1, 1: 1, 8: 1 }, 0, false])
    assert.deepEqual(
        e.events.map((x) => [x.kind, x.pid, x.perk]),
        [['wdStart', 259, 70]],
    )
})

test('_perform_drug_effect: an NPC brought to 0 HP succumbs (600)', () => {
    const c = { ...base, pid: 144, user: 'npc', action: 'dose', doses: 1 }
    const stim = { ...mentats, stats: [35, -1, -1], amount: [75, 0, 0], d1: { duration: 1, mods: [-3, 0, 0] } }
    const e = ceDrug(c, page({ proto: stim, hpBefore: 2, before: { 35: 2 }, raw: {} }))
    assert.deepEqual([e.log, e.dead], [['Rat succumbs'], true])
})
