/*
Copyright 2014 darkf, Stratege
Copyright 2017 darkf

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

import {
    skillDependencies,
    skillImprovementCost,
    statDependencies,
    skillMaxValue,
    skillStatBonus,
    DEFAULT_TAGGED_SKILLS,
    MAX_TAGGED_SKILLS,
    perkGetSkillModifier,
    traitGetSkillModifier,
    skillGetGameDifficultyModifier,
} from './skills.js'
import { clamp } from './util.js'
import { fo1Rules } from './rules/ruleSet.js'
import { F1_STAT_LIMITS } from './rules/fo1/character.js'

// Character Stats and Skills

// TODO: "Melee Weapons" skill is called "Melee" in the PRO

// FO2-CE ref: skill.cc skillGetValue() — player-only modifiers are passed via options
export interface SkillCalcOptions {
    isPlayer?: boolean
    perks?: string[]
    traits?: string[]
    hasTagPerk?: boolean // Tag! perk: allows 4th tagged skill (no +20 bonus on that slot)
    lightIntensity?: number // objectGetLightIntensity(gDude), for Ghost's Sneak bonus
}

export class SkillSet {
    baseSkills: { [name: string]: number } = {}
    tagged: string[] = []
    skillPoints: number = 0
    hasTagPerk: boolean = false // Tag! perk acquired
    // baseSkills of a proto critter include CE's defaultValue (fromPro); saves from
    // before 2026-10-24 stored the raw proto points (Critter.fromMapObject migrates them).
    protoDefaults: boolean = false

    constructor(baseSkills?: { [name: string]: number }, tagged?: string[], skillPoints?: number) {
        // Copy construct a SkillSet
        if (baseSkills) {
            this.baseSkills = baseSkills
        }
        if (tagged) {
            this.tagged = tagged
        }
        if (skillPoints) {
            this.skillPoints = skillPoints
        }
    }

    clone(): SkillSet {
        // FO2-CE ref: deep copy so character screen edits don't mutate the original
        const c = new SkillSet(Object.assign({}, this.baseSkills), this.tagged.slice(), this.skillPoints)
        c.hasTagPerk = this.hasTagPerk
        return c
    }

    static fromPro(skills: any): SkillSet {
        // proto.py serializes "Melee Weapons" as "Melee" — remap before constructing.
        if (skills && 'Melee' in skills && !('Melee Weapons' in skills)) {
            skills = { ...skills, 'Melee Weapons': skills['Melee'] }
            delete skills['Melee']
        }
        const s = new SkillSet(SkillSet.withProtoDefaults(skills ?? {}))
        s.protoDefaults = true
        return s
    }

    // FO2-CE ref: skill.cc skillGetValue — defaultValue + the proto's raw points. DH2
    // stores the sum in baseSkills, as it does for the dude, so get() treats both alike.
    static withProtoDefaults(raw: { [name: string]: number }): { [name: string]: number } {
        const out: { [name: string]: number } = {}
        for (const skill in skillDependencies) {
            out[skill] = skillDependencies[skill].startValue + (raw[skill] ?? 0)
        }
        return out
    }

    // FO2-CE ref: skill.cc skillGetBaseValue() — raw invested points from proto
    // In DarkHarold2, baseSkills stores startValue + invested (startValue is baked in on first inc).
    // getBase returns the raw stored value, falling back to startValue if nothing invested yet.
    getBase(skill: string): number {
        const skillDep = skillDependencies[skill]

        if (!skillDep) {
            throw Error(`No dependencies for skill '${skill}'`)
        }

        return this.baseSkills[skill] !== undefined ? this.baseSkills[skill] : skillDep.startValue
    }

    // FO2-CE ref: skill.cc skillGetValue()
    // Formula: value = defaultValue + statModifier * (stat1 [+ stat2]) + investedPoints
    //   if player & tagged:  value += investedPoints + 20  (doubles invested; Tag! 4th slot: no +20)
    //   if player:           value += traitMod + perkMod + difficultyMod
    //   cap at SKILL_MAX_VALUE (300)
    //
    // In DarkHarold2, baseSkills[skill] stores (startValue + invested) as a unit.
    // So: investedPoints = base - startValue, defaultValue = startValue.
    // Effective = base + statBonus  (for non-tagged)
    // Effective = startValue + 2*invested + 20 + statBonus  (for tagged)
    // `stats`: anything with get(name) — Critter.getSkill passes its getStat (CE skillGetValue reads
    // critterGetStat, so blindness lowers PER for the skills too)
    get(skill: string, stats: Pick<StatSet, 'get'>, options?: SkillCalcOptions): number {
        const base = this.getBase(skill)
        const skillDep = skillDependencies[skill]

        if (!skillDep) {
            throw Error(`No dependencies for skill '${skill}'`)
        }

        const isPlayer = options?.isPlayer ?? false

        // Stat bonus (CE skillGetValue; rules_skills=fo1: fallout1-ce skill_level)
        const statBonus = skillStatBonus(skill, (name) => stats.get(name))

        // investedPoints = raw base minus the startValue default
        const invested = base - skillDep.startValue
        let value = skillDep.startValue + statBonus + invested

        // FO2-CE ref: skill.cc — tagged bonus only for player (critter == gDude)
        if (isPlayer && this.isTagged(skill)) {
            // Double the invested points
            value += invested
            // +20 bonus, unless this is the Tag! perk's 4th slot (fallout1-ce skill_level: +20 on all four)
            const isTagPerk4thSlot =
                !fo1Rules('skills') &&
                (options?.hasTagPerk || this.hasTagPerk) &&
                this.tagged.length >= 4 &&
                this.tagged[3] === skill
            if (!isTagPerk4thSlot) {
                value += 20
            }
        }

        // Player-only modifiers: traits, perks, game difficulty
        if (isPlayer) {
            if (options?.traits && options.traits.length > 0) {
                value += traitGetSkillModifier(options.traits, skill)
            }
            if (options?.perks && options.perks.length > 0) {
                value += perkGetSkillModifier(options.perks, skill, options.lightIntensity)
            }
            value += skillGetGameDifficultyModifier(skill)
        }

        // FO2-CE ref: skill.cc — cap at 300
        if (value > skillMaxValue()) {
            value = skillMaxValue()
        }

        return value
    }

    setBase(skill: string, skillValue: number) {
        this.baseSkills[skill] = skillValue
    }

    // FO2-CE ref: skill.cc skillAdd() — cost based on *effective* skill value
    incBase(skill: string, stats: StatSet, options?: SkillCalcOptions, useSkillPoints: boolean = true): boolean {
        const effectiveValue = this.get(skill, stats, options)

        // FO2-CE ref: skill.cc — cannot increment past SKILL_MAX_VALUE
        if (effectiveValue >= skillMaxValue()) {
            return false
        }

        if (useSkillPoints) {
            const cost = skillImprovementCost(effectiveValue)

            if (this.skillPoints < cost) {
                return false
            }

            this.skillPoints -= cost
        }

        const base = this.getBase(skill)
        this.setBase(skill, base + 1)
        return true
    }

    // FO2-CE ref: skill.cc skillSub() — refund based on effective value *after* decrement
    decBase(skill: string, stats: StatSet, options?: SkillCalcOptions, useSkillPoints: boolean = true) {
        const base = this.getBase(skill)
        const skillDep = skillDependencies[skill]

        // Cannot decrement below startValue (no invested points left)
        if (base <= skillDep.startValue) {
            return
        }

        this.setBase(skill, base - 1)

        if (useSkillPoints) {
            // Refund: cost of the new (lower) effective value
            const newEffective = this.get(skill, stats, options)
            const cost = skillImprovementCost(newEffective)
            this.skillPoints += cost
        }
    }

    serialize() {
        return {
            baseSkills: Object.assign({}, this.baseSkills),
            tagged: this.tagged.slice(),
            skillPoints: this.skillPoints,
            hasTagPerk: this.hasTagPerk,
        }
    }

    static deserialize(data: ReturnType<SkillSet['serialize']>): SkillSet {
        const s = new SkillSet(data.baseSkills, data.tagged, data.skillPoints)
        s.hasTagPerk = data.hasTagPerk
        return s
    }

    isTagged(skill: string): boolean {
        return this.tagged.indexOf(skill) !== -1
    }

    // FO2-CE ref: skill_defs.h — DEFAULT_TAGGED_SKILLS = 3, MAX_TAGGED_SKILLS = 4 (via Tag! perk)
    getMaxTaggedSkills(): number {
        return this.hasTagPerk ? MAX_TAGGED_SKILLS : DEFAULT_TAGGED_SKILLS
    }

    tag(skill: string): boolean {
        if (this.isTagged(skill)) {
            return false
        }
        if (this.tagged.length >= this.getMaxTaggedSkills()) {
            return false
        }
        this.tagged.push(skill)
        return true
    }

    untag(skill: string) {
        if (this.isTagged(skill)) {
            this.tagged.splice(this.tagged.indexOf(skill), 1)
        }
    }
}

export class StatSet {
    baseStats: { [name: string]: number } = {}
    // CE critter proto d.stat_bonus (critterSetBonusStat): added to the stat. Drugs,
    // radiation and perk effects land here, as do sfall's set_critter_extra_stat /
    // set_pc_extra_stat (0x815B, 0x815F). A proto's own bonus is already in baseStats
    // (fromPro). Saves from before 2026-10-24 have drug / perk deltas in the base.
    bonusStats: { [name: string]: number } = {}
    useBonuses: boolean

    constructor(baseStats?: { [name: string]: number }, useBonuses: boolean = true) {
        // Copy construct a StatSet
        if (baseStats) {
            this.baseStats = baseStats
        }
        // proto/pro.json (proto.py) names charisma CHR; DH2's stat is CHA (CE STAT_CHARISMA). Critters
        // built from a proto, and saves made before 2026-12-06, had their CHR ignored: CHA read the
        // default 5 (AG24, npm run partycheck).
        if (this.baseStats.CHR !== undefined) {
            this.baseStats.CHA ??= this.baseStats.CHR
            delete this.baseStats.CHR
        }
        this.useBonuses = useBonuses
    }

    clone(): StatSet {
        const c = new StatSet(Object.assign({}, this.baseStats), this.useBonuses)
        c.bonusStats = Object.assign({}, this.bonusStats)
        return c
    }

    static fromPro(pro: any): StatSet {
        const { baseStats, bonusStats } = pro.extra

        const stats = Object.assign({}, baseStats)

        for (const stat in stats) {
            if (bonusStats[stat] !== undefined) {
                stats[stat] += bonusStats[stat]
            }
        }

        // STAT_AGE (33) and STAT_GENDER (34) are base stats in CE (proto.h ProtoCritterData baseStats,
        // stat.cc critterGetStat: base + bonus), but tools/proto.py stores them as their own fields:
        // without them every critter was male, and scripts that find a speaker by gender stalled
        // (fcjuavki's sermon, CA206).
        if (stats.Age === undefined && pro.extra.age !== undefined) {
            stats.Age = pro.extra.age + (pro.extra.bonusAge ?? 0)
        }
        if (stats.Gender === undefined && pro.extra.gender !== undefined) {
            stats.Gender = pro.extra.gender + (pro.extra.bonusGender ?? 0)
        }

        // TODO: armor, appears to be hardwired into the proto?

        // Define Max HP = HP if it does not exist
        if (stats['Max HP'] === undefined && stats['HP'] !== undefined) {
            stats['Max HP'] = stats['HP']
        }

        // Define HP = Max HP if it does not exist
        if (stats['HP'] === undefined && stats['Max HP'] !== undefined) {
            stats['HP'] = stats['Max HP']
        }

        return new StatSet(stats, false)
    }

    getBase(stat: string): number {
        const statDep = statDependencies[stat]

        if (!statDep) {
            throw Error(`No dependencies for stat '${stat}'`)
        }

        // `??`, not `||`: a stored 0 is a value (HP 0 = dead), not "unset".
        return this.baseStats[stat] ?? statDep.defaultValue
    }

    get(stat: string): number {
        return this.clampStat(stat, this.getUnclamped(stat))
    }

    /** CE stat.cc gStatDescriptions: the stat's limits (critterGetStat clamps last, after the
     *  dude's trait modifiers — Player.getStat). */
    clampStat(stat: string, value: number): number {
        const statDep = statDependencies[stat]
        if (!statDep) {
            throw Error(`No dependencies for stat '${stat}'`)
        }
        // rules_character=fo1: fallout1-ce stat.cc stat_data's limits
        const f1 = fo1Rules('character') ? F1_STAT_LIMITS[stat] : undefined
        if (f1) {
            return clamp(f1[0], f1[1], value)
        }
        return clamp(statDep.min, statDep.max, value)
    }

    /** base + bonus + the derived part, before the limits */
    getUnclamped(stat: string): number {
        const base = this.getBase(stat)

        const statDep = statDependencies[stat]

        if (!statDep) {
            throw Error(`No dependencies for stat '${stat}'`)
        }

        let statValue = base + (this.bonusStats[stat] ?? 0)
        if (this.useBonuses) {
            let derived = 0
            for (const dep of statDep.dependencies) {
                if (dep.statType) {
                    derived += Math.floor(
                        (dep.baseOnly ? this.getBase(dep.statType) : this.get(dep.statType)) * dep.multiplier,
                    )
                }
            }
            if (statDep.derivedMin !== undefined) {
                derived = Math.max(statDep.derivedMin, derived)
            }
            statValue += derived
        }

        return statValue
    }

    setBase(stat: string, statValue: number) {
        this.baseStats[stat] = statValue
    }

    modifyBase(stat: string, change: number) {
        this.setBase(stat, this.getBase(stat) + change)
    }

    getBonus(stat: string): number {
        return this.bonusStats[stat] ?? 0
    }

    // CE critterSetBonusStat(critter, stat, critterGetBonusStat + delta)
    modifyBonus(stat: string, change: number) {
        this.setBonus(stat, this.getBonus(stat) + change)
    }

    setBonus(stat: string, value: number) {
        if (value === 0) {
            delete this.bonusStats[stat]
        } else {
            this.bonusStats[stat] = value
        }
    }

    serialize() {
        return {
            baseStats: Object.assign({}, this.baseStats),
            bonusStats: Object.assign({}, this.bonusStats),
            useBonuses: this.useBonuses,
        }
    }

    static deserialize(data: ReturnType<StatSet['serialize']>): StatSet {
        const s = new StatSet(data.baseStats, data.useBonuses)
        s.bonusStats = Object.assign({}, data.bonusStats ?? {}) // saves before 2026-10-22 have none
        return s
    }
}
