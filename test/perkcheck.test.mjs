// tools/perkcheck.mjs (the perk checker's CE reference) against fallout2-ce, worked out by hand
// from the CE function named in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCePerks, expect, CE_SKILLS } from '../tools/perkcheck.mjs'

// A three-perk table in perk.cc's layout and the matching perk_defs.h enum:
// 0 AWARENESS: rank 1, level 3, PE 5; 1 LIFEGIVER: rank 2, level 12, EN 4;
// 2 GAIN_STRENGTH: rank 1, level 12, ST below 10 (−10); 3 SWIFT_LEARNER: rank 3, level 3, IN 4;
// 4 EDUCATED: rank 3, level 6, IN 6; 5 HERE_AND_NOW (unused); 6 DODGER: AC +5, rank 1, level 9, AG 6,
// Small Guns 40 (param1 0, mode first only)
const perkCc = `static PerkDescription gPerkDescriptions[PERK_COUNT] = {
    { nullptr, nullptr, 72, 1, 3, -1, 0, -1, 0, 0, -1, 0, 0, 5, 0, 0, 0, 0, 0 },
    { nullptr, nullptr, 100, 2, 12, -1, 0, -1, 0, 0, -1, 0, 0, 0, 4, 0, 0, 0, 0 },
    { nullptr, nullptr, 1, 1, 12, -1, 0, -1, 0, 0, -1, 0, -10, 0, 0, 0, 0, 0, 0 },
    { nullptr, nullptr, 2, 3, 3, -1, 0, -1, 0, 0, -1, 0, 0, 0, 0, 0, 4, 0, 0 },
    { nullptr, nullptr, 3, 3, 6, -1, 0, -1, 0, 0, -1, 0, 0, 0, 0, 0, 6, 0, 0 },
    { nullptr, nullptr, 4, 1, 3, -1, 0, -1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 0 },
    { nullptr, nullptr, 5, 1, 9, 9, 5, 0, 40, 0, -1, 0, 0, 0, 0, 0, 0, 6, 0 },
};`
const perkDefsH = `typedef enum Perk {
    PERK_AWARENESS,
    PERK_LIFEGIVER,
    PERK_GAIN_STRENGTH,
    PERK_SWIFT_LEARNER,
    PERK_EDUCATED,
    PERK_HERE_AND_NOW,
    PERK_DODGER,
    PERK_COUNT,
} Perk;`
const ce = readCePerks(perkCc, perkDefsH)
const special = { STR: 5, PER: 5, END: 6, CHA: 5, INT: 6, AGI: 6, LUK: 5 }
const skills = Object.fromEntries(CE_SKILLS.map((s) => [s, 0]))
const base = { special, traits: [], perks: [], level: 12, gain: 0 }
const page = { skills, gvars: {}, weight: 0 }

test('readCePerks: the table and the enum ids', () => {
    assert.equal(ce.table.length, 7)
    assert.deepEqual(ce.table[1], {
        maxRank: 2,
        minLevel: 12,
        stat: -1,
        statMod: 0,
        param1: -1,
        value1: 0,
        paramMode: 0,
        param2: -1,
        value2: 0,
        stats: [0, 0, 4, 0, 0, 0, 0],
    })
    assert.equal(ce.id.PERK_DODGER, 6)
})

test('derived stats (stat.cc critterUpdateDerivedStats, trait.cc traitGetStatModifier)', () => {
    const e = expect({ ...base, traits: ['Gifted', 'Kamikaze'] }, page, ce).stats
    // Gifted: every SPECIAL +1 → ST 6, PE 6, EN 7, AG 7, LK 6
    assert.equal(e['Max HP'], 6 + 2 * 7 + 15) // 35
    assert.equal(e.AP, Math.trunc(7 / 2) + 5) // 8
    assert.equal(e.AC, 0) // Kamikaze: −critterGetBaseStat(AC)
    assert.equal(e.Sequence, 2 * 6 + 5) // Kamikaze +5
    assert.equal(e.Carry, 25 * 6 + 25)
    assert.equal(e['DR Poison'], 5 * 7)
})

test('perk bonuses: Dodger keeps its +5 AC under Kamikaze; Gain Strength is live (critterGetStat)', () => {
    const skilled = { ...page, skills: { ...skills, 'Small Guns': 40 } }
    const e = expect({ ...base, traits: ['Kamikaze'], perks: [6, 2] }, skilled, ce).stats
    assert.equal(e.AC, 5)
    assert.equal(e.STR, 6)
    assert.equal(e.Melee, 1) // max(6 − 5, 1)
    assert.equal(e['Max HP'], 5 + 2 * 6 + 15) // the raw base: Gain Strength not in it
})

test('overloaded: AP − (excess / 40 + 1)', () => {
    // carry 25 × 5 + 25 = 150; weight 231 → excess 81 → −(2 + 1) = 8 − 3 = 5
    assert.equal(expect(base, { ...page, weight: 231 }, ce).stats.AP, 5)
})

test('perkCanAdd: rank, level, stats, skill (perk.cc perkCanAdd)', () => {
    const e = expect({ ...base, perks: [0] }, page, ce)
    // Awareness taken (rank 1 = max); Dodger needs Small Guns 40; Here and Now needs nothing
    assert.deepEqual(e.valid, [1, 2, 3, 4, 5])
    assert.deepEqual(expect({ ...base, level: 5 }, page, ce).valid, [0, 3, 5])
    assert.deepEqual(expect({ ...base, perks: [1, 1, 1] }, page, ce).refused, [1])
})

test('level-up (stat.cc pcAddExperienceWithOptions, character_editor.cc characterEditorUpdateLevel)', () => {
    // level 12 → XP 66000; +12000 → 78000 ≥ level 13 (78000): one level; EN 6 / 2 + 2 = 5 HP,
    // + 4 × Lifegiver 2 = 13; skill points 5 + 2 × 6 + 2 × Educated 1 = 19; 13 % 3 ≠ 0
    const e = expect({ ...base, perks: [1, 1, 4], gain: 12000 }, page, ce).after
    assert.deepEqual(e, { level: 13, maxHp: 13, hp: 13, skillPoints: 19, perk: false })
    // Swift Learner: 11429 + 11429 × 5 / 100 = 11429 + 571 = 12000 → the same level
    assert.equal(expect({ ...base, perks: [3], gain: 11429 }, page, ce).after.level, 13)
    // Skilled: a perk every 4th level, +5 points; Gifted −5
    const s = expect({ ...base, traits: ['Skilled', 'Gifted'], gain: 13000 + 14000 + 15000 + 16000 }, page, ce)
    assert.equal(s.after.level, 16)
    assert.equal(s.after.perk, true)
    assert.equal(s.after.skillPoints, 4 * (5 + 2 * 7 + 5 - 5))
})
