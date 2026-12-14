// Fallout 1's skill rules (rules_skills=fo1, src/rules/ruleSet.ts), from fallout1-ce skill.cc,
// trait.cc and perk.cc. wiki/fallout1.md "Skills". Plain data and pure functions: the skill code
// (skills.ts, char.ts) picks them per rule set. Node-safe.

/** fallout1-ce skill.cc SKILL_LEVEL_MAX */
export const F1_SKILL_MAX_VALUE = 200

/** fallout1-ce skill.cc skill_data: default_value, stat_modifier, stat1, stat2 (by skill name). */
export const F1_SKILL_TABLE: { readonly [skill: string]: { start: number; mod: number; stats: readonly string[] } } = {
    'Small Guns': { start: 35, mod: 1, stats: ['AGI'] },
    'Big Guns': { start: 10, mod: 1, stats: ['AGI'] },
    'Energy Weapons': { start: 10, mod: 1, stats: ['AGI'] },
    Unarmed: { start: 65, mod: 1, stats: ['AGI', 'STR'] },
    'Melee Weapons': { start: 55, mod: 1, stats: ['AGI', 'STR'] },
    Throwing: { start: 40, mod: 1, stats: ['AGI'] },
    'First Aid': { start: 30, mod: 1, stats: ['PER', 'INT'] },
    Doctor: { start: 15, mod: 1, stats: ['PER', 'INT'] },
    Sneak: { start: 25, mod: 1, stats: ['AGI'] },
    Lockpick: { start: 20, mod: 1, stats: ['PER', 'AGI'] },
    Steal: { start: 20, mod: 1, stats: ['AGI'] },
    Traps: { start: 20, mod: 1, stats: ['PER', 'AGI'] },
    Science: { start: 25, mod: 2, stats: ['INT'] },
    Repair: { start: 20, mod: 1, stats: ['INT'] },
    Speech: { start: 25, mod: 2, stats: ['CHA'] },
    Barter: { start: 20, mod: 2, stats: ['CHA'] },
    Gambling: { start: 20, mod: 3, stats: ['LUK'] },
    Outdoorsman: { start: 5, mod: 1, stats: ['END', 'INT'] },
}

/** fallout1-ce skill.cc skill_level: (stat1 + stat2) · mod / 2 for two stats (one integer division of
 *  the sum), stat1 · mod for one. */
export function f1SkillStatBonus(skill: string, stat: (name: string) => number): number {
    const row = F1_SKILL_TABLE[skill]
    if (!row) {
        return 0
    }
    if (row.stats.length === 2) {
        return Math.trunc(((stat(row.stats[0]) + stat(row.stats[1])) * row.mod) / 2)
    }
    return stat(row.stats[0]) * row.mod
}

/** fallout1-ce skill.cc skill_inc_point / skill_dec_point: every point costs 1. */
export function f1SkillCost(): number {
    return 1
}

/** fallout1-ce trait.cc trait_adjust_skill: Gifted −10 and Skilled +10 on every skill, Good
 *  Natured −10 combat / +15 First Aid, Doctor, Speech, Barter. */
export function f1TraitSkillModifier(traits: readonly string[], skill: string): number {
    let mod = 0
    if (traits.includes('Gifted')) {
        mod -= 10
    }
    if (traits.includes('Skilled')) {
        mod += 10
    }
    if (traits.includes('Good Natured')) {
        if (['Small Guns', 'Big Guns', 'Energy Weapons', 'Unarmed', 'Melee Weapons', 'Throwing'].includes(skill)) {
            mod -= 10
        } else if (['First Aid', 'Doctor', 'Speech', 'Barter'].includes(skill)) {
            mod += 15
        }
    }
    return mod
}

/** fallout1-ce perk.cc perk_adjust_skill: Medic +20 First Aid / Doctor; Ghost +20 Sneak while the
 *  dude's light is ≤ 45875 (F2 tests >); Master Thief +10 Sneak / Lockpick / Steal / Traps; Mr. Fixit
 *  +20 Science / Repair; Speaker +20 Speech / Barter. A perk counts once (perk_level != 0). */
export function f1PerkSkillModifier(perks: readonly string[], skill: string, lightIntensity?: number): number {
    const has = (p: string) => perks.includes(p)
    let mod = 0
    switch (skill) {
        case 'First Aid':
        case 'Doctor':
            if (has('Medic')) {
                mod += 20
            }
            break
        case 'Sneak':
        case 'Lockpick':
        case 'Steal':
        case 'Traps':
            if (skill === 'Sneak' && has('Ghost') && (lightIntensity ?? 0) <= 45875) {
                mod += 20
            }
            if (has('Master Thief')) {
                mod += 10
            }
            break
        case 'Science':
        case 'Repair':
            if (has('Mr. Fixit')) {
                mod += 20
            }
            break
        case 'Speech':
        case 'Barter':
            if (has('Speaker')) {
                mod += 20
            }
            break
    }
    return mod
}
