// DH1's Fallout 1 rules (src/rules/, wiki/dh1_plan.md Phase 3, wiki/fallout1.md). Expected values come
// from fallout1-ce (the vendored raw/fallout1-ce/src/game/), each test names the file and function.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setGame } from '../js/gameProfile.js'
import { applyDh1Rules, rulesFor } from '../js/rules/ruleSet.js'
import {
    F1_SKILL_MAX_VALUE,
    F1_SKILL_TABLE,
    f1PerkSkillModifier,
    f1SkillCost,
    f1SkillStatBonus,
    f1TraitSkillModifier,
} from '../js/rules/fo1/skills.js'
import {
    F1_LEVEL_MAX,
    F1_PERKS_MAX,
    F1_STAT_LIMITS,
    f1NightPersonModifier,
    f1SkillPointsAfterLevel,
} from '../js/rules/fo1/character.js'
import { F1_PERKS, F1_PERK_REQS, F1_PERK_COUNT, F1_PERK_DESCRIPTION_BASE } from '../js/rules/fo1/perks.js'
import { F1_INVULNERABLE_PID, f1DamageThresholds, f1HitRangeModifier } from '../js/rules/fo1/combat.js'
import {
    f1BarterReactionModifier,
    f1BarterValue,
    f1ReactionGet,
    f1ReactionLevel,
} from '../js/rules/fo1/barter.js'

const stats = (o) => (name) => o[name] ?? 5

test('rule sets: DH2 always plays fo2; DH1 fo1 by default, [dh1] rules= and rules_<system>= switch', () => {
    setGame('dh2')
    applyDh1Rules({ rules: 'fo1' })
    assert.equal(rulesFor('skills'), 'fo2')
    setGame('dh1')
    applyDh1Rules({})
    assert.equal(rulesFor('skills'), 'fo1')
    assert.equal(rulesFor('combat'), 'fo1')
    applyDh1Rules({ rules: 'fo2', rules_skills: 'fo1', rules_combat: 'bogus' })
    assert.equal(rulesFor('skills'), 'fo1')
    assert.equal(rulesFor('combat'), 'fo2') // an unknown value: rules= stands
    assert.equal(rulesFor('perks'), 'fo2')
    applyDh1Rules({})
    setGame('dh2')
})

test('skill.cc skill_data / skill_level: defaults, (s1 + s2) · mod / 2, s1 · mod', () => {
    assert.equal(Object.keys(F1_SKILL_TABLE).length, 18)
    assert.equal(F1_SKILL_TABLE['Small Guns'].start, 35)
    assert.equal(F1_SKILL_TABLE.Unarmed.start, 65)
    assert.equal(F1_SKILL_TABLE.Outdoorsman.start, 5)
    // Unarmed: (AG 6 + ST 5) · 1 / 2 = 5 (one integer division of the sum)
    assert.equal(f1SkillStatBonus('Unarmed', stats({ AGI: 6, STR: 5 })), 5)
    // Science: IN 7 · 2; Gambling: LK 5 · 3; Small Guns: AG 8 · 1
    assert.equal(f1SkillStatBonus('Science', stats({ INT: 7 })), 14)
    assert.equal(f1SkillStatBonus('Gambling', stats({ LUK: 5 })), 15)
    assert.equal(f1SkillStatBonus('Small Guns', stats({ AGI: 8 })), 8)
    // Outdoorsman: (EN 3 + IN 4) / 2 = 3
    assert.equal(f1SkillStatBonus('Outdoorsman', stats({ END: 3, INT: 4 })), 3)
})

test('skill.cc SKILL_LEVEL_MAX 200, skill_inc_point costs 1', () => {
    assert.equal(F1_SKILL_MAX_VALUE, 200)
    assert.equal(f1SkillCost(), 1)
})

test('trait.cc trait_adjust_skill: Gifted −10, Skilled +10, Good Natured −10 combat / +15 talk', () => {
    assert.equal(f1TraitSkillModifier(['Skilled'], 'Lockpick'), 10)
    assert.equal(f1TraitSkillModifier(['Gifted', 'Skilled'], 'Science'), 0)
    assert.equal(f1TraitSkillModifier(['Good Natured'], 'Speech'), 15)
    assert.equal(f1TraitSkillModifier(['Good Natured'], 'Throwing'), -10)
    assert.equal(f1TraitSkillModifier(['Good Natured'], 'Sneak'), 0)
})

test('perk.cc perk_adjust_skill: Medic, Mr. Fixit, Speaker +20; Master Thief +10; Ghost at light ≤ 45875', () => {
    assert.equal(f1PerkSkillModifier(['Medic'], 'Doctor'), 20)
    assert.equal(f1PerkSkillModifier(['Mr. Fixit'], 'Repair'), 20)
    assert.equal(f1PerkSkillModifier(['Speaker'], 'Barter'), 20)
    assert.equal(f1PerkSkillModifier(['Master Thief'], 'Traps'), 10)
    assert.equal(f1PerkSkillModifier(['Ghost', 'Master Thief'], 'Sneak', 45875), 30)
    assert.equal(f1PerkSkillModifier(['Ghost'], 'Sneak', 45876), 0)
    assert.equal(f1PerkSkillModifier(['Ranger'], 'Outdoorsman'), 0)
})

test('stat.h PC_LEVEL_MAX 21, editor.cc UpdateLevel: 7 perks, 5 + 2·IN + 2·Educated − 5 Gifted', () => {
    assert.equal(F1_LEVEL_MAX, 21)
    assert.equal(F1_PERKS_MAX, 7)
    assert.equal(f1SkillPointsAfterLevel(0, 6, 1, false), 19)
    assert.equal(f1SkillPointsAfterLevel(0, 1, 0, true), 2)
    assert.equal(f1SkillPointsAfterLevel(0, 0, 0, true), 0) // not below 0
    assert.equal(f1SkillPointsAfterLevel(95, 10, 0, false), 99) // at most 99
})

test('trait.cc trait_adjust_stat Night Person: game_time_hour − 600 < 1200 is day (−1), else +1', () => {
    assert.equal(f1NightPersonModifier(1200), -1)
    assert.equal(f1NightPersonModifier(1759), -1)
    assert.equal(f1NightPersonModifier(1800), 1)
    assert.equal(f1NightPersonModifier(2359), 1)
    assert.equal(f1NightPersonModifier(300), -1) // after midnight: the signed difference is below 1200
})

test('stat.cc stat_data: the limits that differ from Fallout 2', () => {
    assert.deepEqual(F1_STAT_LIMITS.Age, [16, 35])
    assert.deepEqual(F1_STAT_LIMITS['DR Radiation'], [0, 100])
    assert.equal(F1_STAT_LIMITS.AP[0], 0)
    assert.ok(F1_STAT_LIMITS.Sequence[1] > 60)
})

test('perk.cc perk_data: 64 perks, F1 ranks and requirements; perk_init descriptions at 201', () => {
    assert.equal(F1_PERK_COUNT, 64)
    assert.equal(F1_PERKS.length, 64)
    assert.equal(F1_PERK_REQS.length, 64)
    assert.equal(F1_PERK_DESCRIPTION_BASE, 201)
    // PERK_SHARPSHOOTER (14): rank 2, level 6, PE 7, IN 6
    assert.equal(F1_PERKS[14].maxRank, 2)
    assert.equal(F1_PERK_REQS[14][0], 6)
    assert.deepEqual(F1_PERKS[14].stats, [0, 7, 0, 0, 6, 0, 0])
    // PERK_MASTER_TRADER (17): level 9, Barter (15) 60, CH 7
    assert.deepEqual(F1_PERK_REQS[17].slice(0, 3), [9, 15, 60])
    // PERK_FASTER_HEALING (7): +1 healing rate (stat 14) per rank
    assert.equal(F1_PERKS[7].stat, 14)
    assert.equal(F1_PERKS[7].statMod, 1)
    // PERK_BONUS_HTH_ATTACKS (1): level 6; PERK_SLAYER (23): level 18, Unarmed (3) 80
    assert.equal(F1_PERK_REQS[1][0], 6)
    assert.deepEqual(F1_PERK_REQS[23].slice(0, 3), [18, 3, 80])
    // the addictions cannot be picked
    assert.equal(F1_PERKS[53].maxRank, -1)
})

test('combat.cc determine_to_hit_func: range − mult·PE, ≥ −2·PE, Sharpshooter −2 after the clamp', () => {
    // 10 hexes, PE 6: 10 − 12 = −2 → +8
    assert.equal(f1HitRangeModifier(10, 6, false, 0, false), 8)
    // Sharpshooter rank 1: −4 → +16
    assert.equal(f1HitRangeModifier(10, 6, false, 1, false), 16)
    // 1 hex, PE 8: 1 − 16 = −15 (above the −16 floor) → +60
    assert.equal(f1HitRangeModifier(1, 8, false, 0, false), 60)
    // Long Range, 1 hex, PE 8: 1 − 32 → clamped to −16 → +64
    assert.equal(f1HitRangeModifier(1, 8, true, 0, false), 64)
    // blind, 20 hexes, PE 5: 10 → −120
    assert.equal(f1HitRangeModifier(20, 5, false, 0, true), -120)
    // determine_to_hit_no_range
    assert.equal(f1HitRangeModifier(20, 5, false, 0, false, false), 0)
})

test('combat.cc compute_damage: bypass drops DT and DR, Penetrate DT, Finesse +30 DR', () => {
    assert.deepEqual(f1DamageThresholds(4, 30, true, false, false, true), { dt: 0, dr: 0 })
    assert.deepEqual(f1DamageThresholds(4, 30, true, true, false, false), { dt: 4, dr: 30 }) // EMP
    assert.deepEqual(f1DamageThresholds(4, 30, false, false, true, false), { dt: 0, dr: 30 })
    assert.deepEqual(f1DamageThresholds(4, 30, false, false, false, true), { dt: 4, dr: 60 })
    assert.equal(F1_INVULNERABLE_PID, 16777224)
})

test('inventry.cc barter_compute_value: 100·(cost − caps) / mod + caps, mod 10..300', () => {
    // mod 100 + 50 − 30 = 120: 100000 / 120 = 833
    assert.equal(f1BarterValue(1000, 0, 50, 30, 0, false), 833)
    // Master Trader +25: 145 → 689
    assert.equal(f1BarterValue(1000, 0, 50, 30, 0, true), 689)
    // clamped to 10: ×10
    assert.equal(f1BarterValue(1000, 100, 0, 300, 0, false), 9100)
    // clamped to 300; caps pass through
    assert.equal(f1BarterValue(1000, 100, 400, 0, 0, false), 400)
})

test('reaction.cc reaction_get / reaction_to_level; barter_inventory −25 / 0 / +50', () => {
    assert.equal(f1ReactionLevel(76), 2)
    assert.equal(f1ReactionLevel(75), 1)
    assert.equal(f1ReactionLevel(25), 0)
    assert.equal(f1BarterReactionModifier(-1), -25) // no script: bad
    assert.equal(f1BarterReactionModifier(50), 0)
    assert.equal(f1BarterReactionModifier(80), 50)
    const dude = { charisma: 5, presenceRanks: 0, cultOfPersonality: false }
    const lvars = [0, 0, 0, 0]
    assert.equal(
        f1ReactionGet(lvars, dude, () => 0),
        50,
    )
    assert.deepEqual(lvars.slice(0, 3), [50, 2, 1])
    // set once: a second call reads LVAR 0
    assert.equal(
        f1ReactionGet(lvars, { charisma: 10, presenceRanks: 3, cultOfPersonality: false }, () => 0),
        50,
    )
    // CH 8, Presence 1, karma 20, a childkiller: 50 + 15 + 10 + 20 − 30 = 65
    const gv = { 155: 20, 158: 3 }
    assert.equal(
        f1ReactionGet([0, 0, 0, 0], { charisma: 8, presenceRanks: 1, cultOfPersonality: false }, (n) => gv[n] ?? 0),
        65,
    )
    // LVAR 3 = 1 (the critter dislikes good karma): 50 − 20 = 30; Cult of Personality: |karma|
    assert.equal(f1ReactionGet([0, 0, 0, 1], dude, (n) => (n === 155 ? 20 : 0)), 30)
    assert.equal(
        f1ReactionGet([0, 0, 0, 1], { ...dude, cultOfPersonality: true }, (n) => (n === 155 ? -20 : 0)),
        70,
    )
    assert.equal(f1ReactionGet(null, dude, () => 0), -1)
})
