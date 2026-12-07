// The perk checker's in-page half (tools/perkcheck.mjs): builds a character per case — raw
// SPECIAL, traits (Player.setTraits), perks taken one by one (applyPerk, as the perk dialog
// does), level, skill points — and reports what DH2 makes of it: the stats (getStat), the
// perks the level-up dialog would offer (getValidPerks, CE perk.cc perkCanAdd) and a level-up
// from an XP gain (Player.addExperience, CE stat.cc pcAddExperienceWithOptions, then
// editorUpdateLevel, CE character_editor.cc characterEditorUpdateLevel). The CE reference is
// in tools/perkcheck.mjs, built from the CE source's own perk table.
import { world } from './state/world.js'
import { Player } from './player.js'
import { applyPerk, getValidPerks, perkDefById } from './perks/perks.js'
import { perkIdByName } from './perks/cePerks.js'
import { SKILL_NAMES, skillDependencies } from './skills.js'
import { getGlobalVar } from './globalVars.js'

export interface PerkCase {
    special: Record<string, number> // raw SPECIAL, before traits
    traits: string[]
    perks: number[] // CE perk ids, taken in this order
    level: number
    points: Record<string, number> // skill points spent per skill
    tagged: string[]
    gain: number // XP added afterwards
    gvars: number[] // GVARs the perk table asks about
}

export interface PerkResult {
    case: number
    error?: string
    taken?: number[] // perks applyPerk took (ids)
    refused?: { id: number; error: string }[]
    stats?: Record<string, number>
    skills?: Record<string, number>
    valid?: number[] // the perks getValidPerks offers (ids)
    gvars?: Record<number, number>
    weight?: number // the inventory weight (overloaded: fewer AP)
    after?: { level: number; maxHp: number; hp: number; skillPoints: number; perk: boolean }
}

export const PERK_STATS = [
    'STR',
    'PER',
    'END',
    'CHA',
    'INT',
    'AGI',
    'LUK',
    'Max HP',
    'AP',
    'AC',
    'Melee',
    'Carry',
    'Sequence',
    'Healing Rate',
    'Critical Chance',
    'Better Criticals',
    'DR Normal',
    'DR Radiation',
    'DR Poison',
]

export function perkTry(cases: PerkCase[]): PerkResult[] {
    const p = world.player!
    const keep = {
        base: { ...p.stats.baseStats },
        bonus: { ...p.stats.bonusStats },
        skills: { ...p.skills.baseSkills },
        tagged: p.skills.tagged.slice(),
        tagPerk: p.skills.hasTagPerk,
        points: p.skills.skillPoints,
        traits: (p.traits ?? []).slice(),
        perks: p.perks.slice(),
        lastLevel: p.editorLastLevel,
        pending: p.pendingPerkPick,
        levelUp: p.levelUpAvailable,
    }
    const party = world.gParty
    const out: PerkResult[] = []
    try {
        world.gParty = null as unknown as typeof world.gParty // no companion level-ups
        cases.forEach((c, i) => {
            try {
                p.stats.baseStats = { ...keep.base }
                p.stats.bonusStats = {}
                p.traits = []
                p.perks = []
                p.skills.hasTagPerk = false
                for (const [s, v] of Object.entries(c.special)) {
                    p.stats.setBase(s, v)
                }
                p.setTraits(c.traits)
                p.stats.setBase('Level', c.level)
                p.stats.setBase('Experience', Player.xpForLevel(c.level))
                p.editorLastLevel = c.level
                p.pendingPerkPick = false
                p.skills.skillPoints = 0
                for (const skill of SKILL_NAMES) {
                    p.skills.baseSkills[skill] = skillDependencies[skill]!.startValue + (c.points[skill] ?? 0)
                }
                p.skills.tagged = c.tagged.slice()
                const taken: number[] = []
                const refused: { id: number; error: string }[] = []
                for (const id of c.perks) {
                    const name = perkDefById(id)?.name
                    try {
                        if (!name) {
                            throw new Error('no perk.msg name')
                        }
                        applyPerk(p, name)
                        taken.push(id)
                    } catch (e) {
                        refused.push({ id, error: String((e as Error).message ?? e) })
                    }
                }
                p.skills.skillPoints = 0 // Educated's 2 points are not part of the level-up check
                p.stats.setBase('HP', p.getStat('Max HP'))
                const stats: Record<string, number> = {}
                for (const s of PERK_STATS) {
                    stats[s] = p.getStat(s)
                }
                const skills: Record<string, number> = {}
                for (const s of SKILL_NAMES) {
                    skills[s] = p.getSkill(s)
                }
                const valid = getValidPerks(p).map((d) => perkIdByName(d.name))
                const gvars: Record<number, number> = {}
                for (const g of c.gvars) {
                    gvars[g] = Number(getGlobalVar(g)) || 0
                }
                const maxHp = p.getStat('Max HP')
                p.addExperience(c.gain)
                p.editorUpdateLevel()
                out.push({
                    case: i,
                    taken,
                    refused,
                    stats,
                    skills,
                    valid,
                    gvars,
                    weight: p.getInventoryWeight(),
                    after: {
                        level: p.getStat('Level'),
                        maxHp: p.getStat('Max HP') - maxHp,
                        hp: p.getStat('HP') - maxHp,
                        skillPoints: p.skills.skillPoints,
                        perk: p.pendingPerkPick,
                    },
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        world.gParty = party
        p.stats.baseStats = keep.base
        p.stats.bonusStats = keep.bonus
        p.skills.baseSkills = keep.skills
        p.skills.tagged = keep.tagged
        p.skills.hasTagPerk = keep.tagPerk
        p.skills.skillPoints = keep.points
        p.traits = keep.traits
        p.perks = keep.perks
        p.editorLastLevel = keep.lastLevel
        p.pendingPerkPick = keep.pending
        p.levelUpAvailable = keep.levelUp
    }
    return out
}
