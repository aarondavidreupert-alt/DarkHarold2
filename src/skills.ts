// Copyright 2022 darkf
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { Config } from './config.js'
import { fo1Rules } from './rules/ruleSet.js'
import {
    F1_SKILL_MAX_VALUE,
    F1_SKILL_TABLE,
    f1PerkSkillModifier,
    f1SkillCost,
    f1SkillStatBonus,
    f1TraitSkillModifier,
} from './rules/fo1/skills.js'

export enum Skills {
    None = 0,
    SmallGuns,
    BigGuns,
    EnergyWeapons,
    Unarmed,
    MeleeWeapons,
    Throwing,
    FirstAid,
    Doctor,
    Sneak,
    Lockpick,
    Steal,
    Traps,
    Science,
    Repair,
    Speech,
    Barter,
    Gambling,
    Outdoorsman,
}

// FO2-CE ref: skill_defs.h — NUM_TAGGED_SKILLS / DEFAULT_TAGGED_SKILLS / SKILL_COUNT
export const SKILL_COUNT = 18
export const DEFAULT_TAGGED_SKILLS = 3
export const MAX_TAGGED_SKILLS = 4 // 4th via Tag! perk
const F2_SKILL_MAX_VALUE = 300
/** The skill cap: CE skill.cc 300; rules_skills=fo1: fallout1-ce SKILL_LEVEL_MAX 200. */
export function skillMaxValue(): number {
    return fo1Rules('skills') ? F1_SKILL_MAX_VALUE : F2_SKILL_MAX_VALUE
}

// Ordered skill names matching the Skills enum (index 0 = SmallGuns = Skills.SmallGuns - 1)
export const SKILL_NAMES: string[] = [
    'Small Guns',
    'Big Guns',
    'Energy Weapons',
    'Unarmed',
    'Melee Weapons',
    'Throwing',
    'First Aid',
    'Doctor',
    'Sneak',
    'Lockpick',
    'Steal',
    'Traps',
    'Science',
    'Repair',
    'Speech',
    'Barter',
    'Gambling',
    'Outdoorsman',
]

// Skill Dependencies system

export enum StatType {
    STR,
    PER,
    END,
    CHR,
    INT,
    AGI,
    LCK,
    One,
}

class Skill {
    constructor(
        public startValue: number,
        public dependencies: Dependency[],
    ) {}
}

class Dependency {
    // baseOnly: read the stat's base (traits included, no bonus layer) — CE
    // critterGetBaseStatWithTraitModifier, which only Max HP uses.
    constructor(
        public statType: string,
        public multiplier: number,
        public baseOnly = false,
    ) {}
}

class Stat {
    constructor(
        public min: number,
        public max: number,
        public defaultValue: number,
        public dependencies: Dependency[],
        // CE critterUpdateDerivedStats floors the derived part alone (max(ST − 5, 1),
        // max(EN / 3, 1)); the bonus (perks, radiation) is added after
        public derivedMin?: number,
    ) {}
}

// Skills
// FO2-CE ref: skill.cc gSkillDescriptions[] — defaultValue, stat1, stat2, statModifier
// Fallout 2 specific, FO1 uses its own, possibly extracting this to an outside file that is loaded in would thus make sense
const F2_SKILLS: { [name: string]: Skill } = {
    'Small Guns': new Skill(5, [new Dependency('AGI', 4)]),
    'Big Guns': new Skill(0, [new Dependency('AGI', 2)]),
    'Energy Weapons': new Skill(0, [new Dependency('AGI', 2)]),
    Unarmed: new Skill(30, [new Dependency('AGI', 2), new Dependency('STR', 2)]),
    'Melee Weapons': new Skill(20, [new Dependency('AGI', 2), new Dependency('STR', 2)]),
    Throwing: new Skill(0, [new Dependency('AGI', 4)]),
    'First Aid': new Skill(0, [new Dependency('PER', 2), new Dependency('INT', 2)]),
    Doctor: new Skill(5, [new Dependency('PER', 1), new Dependency('INT', 1)]),
    Sneak: new Skill(5, [new Dependency('AGI', 3)]),
    Lockpick: new Skill(10, [new Dependency('PER', 1), new Dependency('AGI', 1)]),
    Steal: new Skill(0, [new Dependency('AGI', 3)]),
    Traps: new Skill(10, [new Dependency('PER', 1), new Dependency('AGI', 1)]),
    Science: new Skill(0, [new Dependency('INT', 4)]),
    Repair: new Skill(0, [new Dependency('INT', 3)]),
    Speech: new Skill(0, [new Dependency('CHA', 5)]),
    Barter: new Skill(0, [new Dependency('CHA', 4)]),
    // FO2-CE ref: skill.cc — Gambling defaultValue is 0, not 5
    Gambling: new Skill(0, [new Dependency('LUK', 5)]),
    Outdoorsman: new Skill(0, [new Dependency('END', 2), new Dependency('INT', 2)]),
}

// rules_skills=fo1: fallout1-ce skill.cc skill_data (src/rules/fo1/skills.ts). The dependencies list
// the stats for display; the value is skillStatBonus's (F1 halves the two stats' sum once).
const F1_SKILLS: { [name: string]: Skill } = Object.fromEntries(
    Object.entries(F1_SKILL_TABLE).map(([name, row]) => [
        name,
        new Skill(
            row.start,
            row.stats.map((st) => new Dependency(st, row.stats.length === 2 ? row.mod / 2 : row.mod)),
        ),
    ]),
)

/** The skills' default values and stats, by the rule set (rulesFor('skills')), read at each access. */
export const skillDependencies: { readonly [name: string]: Skill } = {}
for (const name of Object.keys(F2_SKILLS)) {
    Object.defineProperty(skillDependencies, name, {
        enumerable: true,
        get: () => (fo1Rules('skills') ? F1_SKILLS : F2_SKILLS)[name],
    })
}

/** The stats' part of a skill: CE skill.cc skillGetValue statModifier · (stat1 [+ stat2]); fallout1-ce
 *  skill_level (stat1 + stat2) · mod / 2. */
export function skillStatBonus(skill: string, stat: (name: string) => number): number {
    if (fo1Rules('skills')) {
        return f1SkillStatBonus(skill, stat)
    }
    let bonus = 0
    for (const dep of F2_SKILLS[skill]?.dependencies ?? []) {
        if (dep.statType) {
            bonus += Math.floor(stat(dep.statType) * dep.multiplier)
        }
    }
    return bonus
}

// Stats

export const statDependencies: { [name: string]: Stat } = {
    STR: new Stat(1, 10, 5, []),
    PER: new Stat(1, 10, 5, []),
    END: new Stat(1, 10, 5, []),
    CHA: new Stat(1, 10, 5, []),
    INT: new Stat(1, 10, 5, []),
    AGI: new Stat(1, 10, 5, []),
    LUK: new Stat(1, 10, 5, []),

    // FO2-CE ref: stat.cc critterUpdateDerivedStats — Max HP = 15 + 2 × END + STR, from the
    // base values with traits (drugs, radiation, armor and Gain-SPECIAL perks don't count).
    'Max HP': new Stat(0, 999, 0, [
        new Dependency('One', 15),
        new Dependency('END', 2, true),
        new Dependency('STR', 1, true),
    ]),
    AP: new Stat(1, 99, 0, [new Dependency('One', 5), new Dependency('AGI', 0.5)]),
    AC: new Stat(0, 999, 0, [new Dependency('AGI', 1)]),
    // CE stat.cc: Melee Damage 0..500, base max(ST − 5, 1)
    Melee: new Stat(0, 500, 0, [new Dependency('One', -5), new Dependency('STR', 1)], 1),
    Carry: new Stat(0, 999, 0, [new Dependency('One', 25), new Dependency('STR', 25)]),
    Sequence: new Stat(0, 60, 0, [new Dependency('PER', 2)]),
    // CE stat.cc: Healing Rate 0..30, base max(EN / 3, 1)
    'Healing Rate': new Stat(0, 30, 0, [new Dependency('END', 1 / 3)], 1),
    'Critical Chance': new Stat(0, 100, 0, [new Dependency('LUK', 1)]),
    'Better Criticals': new Stat(-60, 100, 0, []),
    'DT EMP': new Stat(0, 100, 0, []),
    'DT Electrical': new Stat(0, 100, 0, []),
    'DT Explosive': new Stat(0, 100, 0, []),
    'DT Fire': new Stat(0, 100, 0, []),
    'DT Laser': new Stat(0, 100, 0, []),
    'DT Normal': new Stat(0, 100, 0, []),
    'DT Plasma': new Stat(0, 100, 0, []),
    'DR EMP': new Stat(0, 100, 0, []),
    'DR Electrical': new Stat(0, 90, 0, []),
    'DR Explosive': new Stat(0, 90, 0, []),
    'DR Fire': new Stat(0, 90, 0, []),
    'DR Laser': new Stat(0, 90, 0, []),
    'DR Normal': new Stat(0, 90, 0, []),
    'DR Plasma': new Stat(0, 90, 0, []),
    'DR Radiation': new Stat(0, 95, 0, [new Dependency('END', 2)]),
    'DR Poison': new Stat(0, 95, 0, [new Dependency('END', 5)]),
    Age: new Stat(16, 101, 25, []),
    Gender: new Stat(0, 1, 0, []),
    //todo: figure out HP.,
    HP: new Stat(0, 999, 1, []),
    'Poison Level': new Stat(0, 2000, 0, []),
    'Radiation Level': new Stat(0, 2000, 0, []),
    'Skill Points': new Stat(0, 999999, 0, []),
    Level: new Stat(1, 99, 1, []),
    Experience: new Stat(0, 99999999, 0, []),
    Reputation: new Stat(-20, 20, 0, []),
    Karma: new Stat(-99999999, 99999999, 0, []),

    // Per-town reputation — CE ref: game_vars.h GVAR_TOWN_REP_*, plain signed
    // GVARs with no engine-enforced clamp. Registered so StatSet.getBase() doesn't
    // throw when the karma panel reads back a value written by
    // Script.set_global_var()'s TOWN_REP_GVARS sync. Names must match TOWN_NAMES in
    // uiCharacter/viewer.ts and TOWN_REP_GVARS in scripting.ts exactly.
    // (Restored 2026-10-06 — lost in the 2026-07-07 revert commit b282cca.)
    Rep_Arroyo: new Stat(-99999999, 99999999, 0, []),
    Rep_Klamath: new Stat(-99999999, 99999999, 0, []),
    'Rep_The Den': new Stat(-99999999, 99999999, 0, []),
    'Rep_Vault City': new Stat(-99999999, 99999999, 0, []),
    Rep_Gecko: new Stat(-99999999, 99999999, 0, []),
    Rep_Modoc: new Stat(-99999999, 99999999, 0, []),
    'Rep_Sierra Base': new Stat(-99999999, 99999999, 0, []),
    'Rep_Broken Hills': new Stat(-99999999, 99999999, 0, []),
    'Rep_New Reno': new Stat(-99999999, 99999999, 0, []),
    Rep_Redding: new Stat(-99999999, 99999999, 0, []),
    Rep_NCR: new Stat(-99999999, 99999999, 0, []),
    'Rep_Vault 13': new Stat(-99999999, 99999999, 0, []),
    'Rep_San Francisco': new Stat(-99999999, 99999999, 0, []),
    Rep_Abbey: new Stat(-99999999, 99999999, 0, []),
    Rep_EPA: new Stat(-99999999, 99999999, 0, []),
    'Rep_Primitive Tribe': new Stat(-99999999, 99999999, 0, []),
    Rep_Raiders: new Stat(-99999999, 99999999, 0, []),
    'Rep_Vault 15': new Stat(-99999999, 99999999, 0, []),
    'Rep_Ghost Farm': new Stat(-99999999, 99999999, 0, []),
}

// TODO: figure out what is going on with Skill
// all the weird pseudo stats
//statDependencies['Party Limit'] = new Stat(0, 5, 0, [new Dependency('CHA', 0.5)])
//statDependencies['Skill Rate'] = new Skill(0, Math.pow(2, 31-1), 0, [new Dependency('IN', 2), new Dependency('One', 5)])
//statDependencies['Perk Rate'] = new Skill(1, Math.pow(2, 31-1), 0, [new Dependency('One', 3)])

//helper
statDependencies['One'] = new Stat(1, 1, 1, [])

// FO2-CE ref: skill.cc skillsGetCost() — cost based on *effective* (computed) skill value
export function skillImprovementCost(effectiveSkillValue: number): number {
    if (fo1Rules('skills')) {
        return f1SkillCost() // fallout1-ce skill_inc_point: always 1
    }
    if (effectiveSkillValue >= 201) {
        return 6
    }
    if (effectiveSkillValue >= 176) {
        return 5
    }
    if (effectiveSkillValue >= 151) {
        return 4
    }
    if (effectiveSkillValue >= 126) {
        return 3
    }
    if (effectiveSkillValue >= 101) {
        return 2
    }
    return 1
}

// FO2-CE ref: skill.cc skillGetGameDifficultyModifier()
// CE ref: skill.cc skillGetGameDifficultyModifier() — 12 non-combat skills affected.
// Speech, Barter, Gambling were previously omitted from this list; CE includes them.
const DIFFICULTY_AFFECTED_SKILLS: Set<string> = new Set([
    'First Aid',
    'Doctor',
    'Sneak',
    'Lockpick',
    'Steal',
    'Traps',
    'Science',
    'Repair',
    'Outdoorsman',
    'Speech',
    'Barter',
    'Gambling',
])

export function skillGetGameDifficultyModifier(skill: string): number {
    if (!DIFFICULTY_AFFECTED_SKILLS.has(skill)) {
        return 0
    }
    const diff = Config.combat.gameDifficultyModifier
    // FO2-CE: Easy = +20, Normal = 0, Hard = -10
    if (diff === 75) {
        return 20
    }
    if (diff === 125) {
        return -10
    }
    return 0
}

// FO2-CE ref: perk.cc:628 perkGetSkillModifier — perkHasRank checks (a perk counts
// once, regardless of rank).
const PERK_SKILL_MODIFIERS: { [perk: string]: { [skill: string]: number } } = {
    Medic: { 'First Aid': 10, Doctor: 10 },
    'Vault City Training': { 'First Aid': 5, Doctor: 5 },
    'Living Anatomy': { Doctor: 10 },
    Thief: { Sneak: 10, Lockpick: 10, Steal: 10, Traps: 10 },
    'Master Thief': { Lockpick: 15, Steal: 15 },
    Harmless: { Steal: 20 },
    'Mr. Fixit': { Science: 10, Repair: 10 },
    Speaker: { Speech: 20 },
    'Expert Excrement Expeditor': { Speech: 5 },
    Negotiator: { Speech: 10, Barter: 10 },
    Salesman: { Barter: 20 },
    Gambler: { Gambling: 20 },
    Ranger: { Outdoorsman: 15 },
    Survivalist: { Outdoorsman: 25 },
}

export function perkGetSkillModifier(perks: string[], skill: string, lightIntensity?: number): number {
    if (fo1Rules('skills')) {
        return f1PerkSkillModifier(perks, skill, lightIntensity) // fallout1-ce perk_adjust_skill
    }
    let mod = 0
    for (const perk of new Set(perks)) {
        const entry = PERK_SKILL_MODIFIERS[perk]
        if (entry && entry[skill] !== undefined) {
            mod += entry[skill]
        }
    }
    // CE: Ghost +20 Sneak only while objectGetLightIntensity(gDude) > 45875 (literal CE test).
    if (skill === 'Sneak' && perks.includes('Ghost') && (lightIntensity ?? 0) > 45875) {
        mod += 20
    }
    return mod
}

// FO2-CE ref: skill.cc skillGetValue() → traitGetSkillModifier()
// Trait modifiers applied to skill values.
const TRAIT_SKILL_MODIFIERS: { [trait: string]: { [skill: string]: number } } = {
    Gifted: {
        'Small Guns': -10,
        'Big Guns': -10,
        'Energy Weapons': -10,
        Unarmed: -10,
        'Melee Weapons': -10,
        Throwing: -10,
        'First Aid': -10,
        Doctor: -10,
        Sneak: -10,
        Lockpick: -10,
        Steal: -10,
        Traps: -10,
        Science: -10,
        Repair: -10,
        Speech: -10,
        Barter: -10,
        Gambling: -10,
        Outdoorsman: -10,
    },
    'Good Natured': {
        'First Aid': 15,
        Doctor: 15,
        Speech: 15,
        Barter: 15,
        'Small Guns': -10,
        'Big Guns': -10,
        'Energy Weapons': -10,
        Unarmed: -10,
        'Melee Weapons': -10,
        Throwing: -10,
    },
}

export function traitGetSkillModifier(traits: string[], skill: string): number {
    if (fo1Rules('skills')) {
        return f1TraitSkillModifier(traits, skill) // fallout1-ce trait_adjust_skill
    }
    let mod = 0
    for (const trait of traits) {
        const entry = TRAIT_SKILL_MODIFIERS[trait]
        if (entry && entry[skill] !== undefined) {
            mod += entry[skill]
        }
    }
    return mod
}
