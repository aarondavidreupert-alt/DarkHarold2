// Fallout 1's character rules (rules_character=fo1, src/rules/ruleSet.ts): levels, skill points and
// the perk rate, from fallout1-ce stat.cc and editor.cc. wiki/fallout1.md "Stats", "Perks". Node-safe.

/** fallout1-ce stat.h PC_LEVEL_MAX (Fallout 2: 99) */
export const F1_LEVEL_MAX = 21

/** fallout1-ce editor.cc UpdateLevel: a perk is offered while fewer than 7 perks are taken (PerkCount
 *  counts the perks with a rank, each once). Fallout 2: 37. */
export const F1_PERKS_MAX = 7

/** fallout1-ce editor.cc UpdateLevel: the unspent skill points after one level — + 5 + 2 × base INT
 *  + 2 per Educated rank, − 5 with Gifted (not below 0), at most 99. No Skilled bonus (Fallout 1's
 *  Skilled adds +10 to the skills, trait_adjust_skill). */
export function f1SkillPointsAfterLevel(
    unspent: number,
    baseInt: number,
    educatedRanks: number,
    gifted: boolean,
): number {
    let sp = unspent + 5 + baseInt * 2 + educatedRanks * 2
    if (gifted) {
        sp = Math.max(0, sp - 5)
    }
    return Math.min(99, sp)
}

/** fallout1-ce trait.cc trait_adjust_stat, Night Person on PE and IN: −1 while game_time_hour() − 600 <
 *  1200, else +1. game_time_hour is hhmm (scripts.cc), so the +1 holds from 18:00 to 23:59 only — the
 *  hours after midnight count as day too (the signed difference is below 1200). */
export function f1NightPersonModifier(hhmm: number): number {
    return hhmm - 600 < 1200 ? -1 : 1
}

/** fallout1-ce stat.cc stat_data: the limits that differ from Fallout 2's gStatDescriptions (INT_MAX where
 *  Fallout 2 caps at 999 / 500 / 60 / 30 / 99; AP from 0; radiation and poison resistance to 100; age
 *  16–35). stat_level clamps to them last. */
export const F1_STAT_LIMITS: { readonly [stat: string]: readonly [number, number] } = {
    'Max HP': [0, Number.MAX_SAFE_INTEGER],
    AP: [0, Number.MAX_SAFE_INTEGER],
    AC: [0, Number.MAX_SAFE_INTEGER],
    Melee: [0, Number.MAX_SAFE_INTEGER],
    Carry: [0, Number.MAX_SAFE_INTEGER],
    Sequence: [0, Number.MAX_SAFE_INTEGER],
    'Healing Rate': [0, Number.MAX_SAFE_INTEGER],
    'DR Radiation': [0, 100],
    'DR Poison': [0, 100],
    Age: [16, 35],
}
