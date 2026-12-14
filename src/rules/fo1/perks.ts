// Fallout 1's perk table (rules_perks=fo1, src/rules/ruleSet.ts): fallout1-ce perk.cc perk_data, by the
// perk_defs.h Perk enum 0..63 that Fallout 1's scripts use, in the shape of cePerks.ts CE_PERKS /
// CE_PERK_REQS (src/rules/install.ts puts them in place). Names and descriptions are perk.msg 101 + id
// and 201 + id (perk_init); the skilldex picture is FRM 72 + id (editor.cc). Fallout 1 has one
// requirement, a skill level (perk_can_add): param mode 0, no second one, no GVAR. Generated from the
// vendored source (raw/fallout1-ce) 2026-12-14. Node-safe.

import type { CePerk } from '../../perks/cePerks.js'

export const F1_PERK_COUNT = 64

export const F1_PERKS: CePerk[] = [
    { id: 0, maxRank: 1, stat: -1, statMod: 0, stats: [0, 5, 0, 0, 0, 0, 0] }, // PERK_AWARENESS
    { id: 1, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 6, 0] }, // PERK_BONUS_HTH_ATTACKS
    { id: 2, maxRank: 3, stat: 11, statMod: 2, stats: [6, 0, 0, 0, 0, 6, 0] }, // PERK_BONUS_HTH_DAMAGE
    { id: 3, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 5, 0] }, // PERK_BONUS_MOVE
    { id: 4, maxRank: 2, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 6, 6] }, // PERK_BONUS_RANGED_DAMAGE
    { id: 5, maxRank: 1, stat: -1, statMod: 0, stats: [0, 6, 0, 0, 6, 7, 0] }, // PERK_BONUS_RATE_OF_FIRE
    { id: 6, maxRank: 3, stat: 13, statMod: 2, stats: [0, 6, 0, 0, 0, 0, 0] }, // PERK_EARLIER_SEQUENCE
    { id: 7, maxRank: 3, stat: 14, statMod: 1, stats: [0, 0, 6, 0, 0, 0, 0] }, // PERK_FASTER_HEALING
    { id: 8, maxRank: 3, stat: 15, statMod: 5, stats: [0, 0, 0, 0, 0, 0, 6] }, // PERK_MORE_CRITICALS
    { id: 9, maxRank: 3, stat: -1, statMod: 0, stats: [0, 6, 0, 0, 0, 0, 0] }, // PERK_NIGHT_VISION
    { id: 10, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 0, 6, 0, 0, 0] }, // PERK_PRESENCE
    { id: 11, maxRank: 3, stat: 31, statMod: 15, stats: [0, 0, 6, 0, 4, 0, 0] }, // PERK_RAD_RESISTANCE
    { id: 12, maxRank: 3, stat: 24, statMod: 10, stats: [0, 0, 6, 0, 0, 0, 6] }, // PERK_TOUGHNESS
    { id: 13, maxRank: 3, stat: 12, statMod: 50, stats: [6, 0, 6, 0, 0, 0, 0] }, // PERK_STRONG_BACK
    { id: 14, maxRank: 2, stat: -1, statMod: 0, stats: [0, 7, 0, 0, 6, 0, 0] }, // PERK_SHARPSHOOTER
    { id: 15, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 6, 0] }, // PERK_SILENT_RUNNING
    { id: 16, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 6, 0, 6, 0, 0] }, // PERK_SURVIVALIST
    { id: 17, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 7, 0, 0, 0] }, // PERK_MASTER_TRADER
    { id: 18, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 6, 0, 0] }, // PERK_EDUCATED
    { id: 19, maxRank: 3, stat: -1, statMod: 0, stats: [0, 7, 0, 0, 5, 6, 0] }, // PERK_HEALER
    { id: 20, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 8] }, // PERK_FORTUNE_FINDER
    { id: 21, maxRank: 1, stat: 16, statMod: 20, stats: [0, 6, 0, 0, 0, 4, 6] }, // PERK_BETTER_CRITICALS
    { id: 22, maxRank: 1, stat: -1, statMod: 0, stats: [0, 7, 0, 0, 5, 0, 0] }, // PERK_EMPATHY
    { id: 23, maxRank: 1, stat: -1, statMod: 0, stats: [8, 0, 0, 0, 0, 8, 0] }, // PERK_SLAYER
    { id: 24, maxRank: 1, stat: -1, statMod: 0, stats: [0, 8, 0, 0, 0, 8, 0] }, // PERK_SNIPER
    { id: 25, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 10, 0] }, // PERK_SILENT_DEATH
    { id: 26, maxRank: 3, stat: 8, statMod: 1, stats: [0, 0, 0, 0, 0, 5, 0] }, // PERK_ACTION_BOY
    { id: 27, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_MENTAL_BLOCK
    { id: 28, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 4, 0, 0, 0, 0] }, // PERK_LIFEGIVER
    { id: 29, maxRank: 2, stat: 9, statMod: 5, stats: [0, 0, 0, 0, 0, 4, 0] }, // PERK_DODGER
    { id: 30, maxRank: 1, stat: 32, statMod: 25, stats: [0, 0, 3, 0, 0, 0, 0] }, // PERK_SNAKEATER
    { id: 31, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_MR_FIXIT
    { id: 32, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_MEDIC
    { id: 33, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_MASTER_THIEF
    { id: 34, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_SPEAKER
    { id: 35, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_HEAVE_HO
    { id: 36, maxRank: 1, stat: -1, statMod: 0, stats: [0, 4, 0, 0, 0, 0, 0] }, // PERK_FRIENDLY_FOE
    { id: 37, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 8, 0] }, // PERK_PICKPOCKET
    { id: 38, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_GHOST
    { id: 39, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 10, 0, 0, 0] }, // PERK_CULT_OF_PERSONALITY
    { id: 40, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 8] }, // PERK_SCROUNGER
    { id: 41, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_EXPLORER
    { id: 42, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 5, 0, 0, 0, 0] }, // PERK_FLOWER_CHILD
    { id: 43, maxRank: 2, stat: -1, statMod: 0, stats: [0, 0, 6, 0, 0, 0, 0] }, // PERK_PATHFINDER
    { id: 44, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 5, 0, 0] }, // PERK_ANIMAL_FRIEND
    { id: 45, maxRank: 1, stat: -1, statMod: 0, stats: [0, 8, 0, 0, 0, 0, 0] }, // PERK_SCOUT
    { id: 46, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 7] }, // PERK_MYSTERIOUS_STRANGER
    { id: 47, maxRank: 3, stat: -1, statMod: 0, stats: [0, 6, 0, 0, 0, 0, 0] }, // PERK_RANGER
    { id: 48, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 5, 0] }, // PERK_QUICK_POCKETS
    { id: 49, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 4, 0, 0] }, // PERK_SMOOTH_TALKER
    { id: 50, maxRank: 3, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 4, 0, 0] }, // PERK_SWIFT_LEARNER
    { id: 51, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_TAG
    { id: 52, maxRank: 1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_MUTATE
    { id: 53, maxRank: -1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_NUKA_COLA_ADDICTION
    { id: 54, maxRank: -1, stat: -1, statMod: 0, stats: [-2, 0, -2, 0, 0, -3, 0] }, // PERK_BUFFOUT_ADDICTION
    { id: 55, maxRank: -1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, -3, -2, 0] }, // PERK_MENTATS_ADDICTION
    { id: 56, maxRank: -1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, -2, 0, 0] }, // PERK_PSYCHO_ADDICTION
    { id: 57, maxRank: -1, stat: 31, statMod: -20, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_RADAWAY_ADDICTION
    { id: 58, maxRank: -1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_WEAPON_LONG_RANGE
    { id: 59, maxRank: -1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_WEAPON_ACCURATE
    { id: 60, maxRank: -1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_WEAPON_PENETRATE
    { id: 61, maxRank: -1, stat: -1, statMod: 0, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_WEAPON_KNOCKBACK
    { id: 62, maxRank: -1, stat: 31, statMod: 30, stats: [3, 0, 0, 0, 0, 0, 0] }, // PERK_POWERED_ARMOR
    { id: 63, maxRank: -1, stat: 31, statMod: 20, stats: [0, 0, 0, 0, 0, 0, 0] }, // PERK_COMBAT_ARMOR
]

/** [minLevel, skill, skill level, paramMode, param2, value2, frmId] as CE_PERK_REQS */
export const F1_PERK_REQS: number[][] = [
    [3, -1, 0, 0, -1, 0, 72], // 0 PERK_AWARENESS
    [6, -1, 0, 0, -1, 0, 73], // 1 PERK_BONUS_HTH_ATTACKS
    [3, -1, 0, 0, -1, 0, 74], // 2 PERK_BONUS_HTH_DAMAGE
    [6, -1, 0, 0, -1, 0, 75], // 3 PERK_BONUS_MOVE
    [6, -1, 0, 0, -1, 0, 76], // 4 PERK_BONUS_RANGED_DAMAGE
    [9, -1, 0, 0, -1, 0, 77], // 5 PERK_BONUS_RATE_OF_FIRE
    [3, -1, 0, 0, -1, 0, 78], // 6 PERK_EARLIER_SEQUENCE
    [3, -1, 0, 0, -1, 0, 79], // 7 PERK_FASTER_HEALING
    [6, -1, 0, 0, -1, 0, 80], // 8 PERK_MORE_CRITICALS
    [3, -1, 0, 0, -1, 0, 81], // 9 PERK_NIGHT_VISION
    [3, -1, 0, 0, -1, 0, 82], // 10 PERK_PRESENCE
    [6, -1, 0, 0, -1, 0, 83], // 11 PERK_RAD_RESISTANCE
    [3, -1, 0, 0, -1, 0, 84], // 12 PERK_TOUGHNESS
    [3, -1, 0, 0, -1, 0, 85], // 13 PERK_STRONG_BACK
    [6, -1, 0, 0, -1, 0, 86], // 14 PERK_SHARPSHOOTER
    [6, 8, 50, 0, -1, 0, 87], // 15 PERK_SILENT_RUNNING
    [3, 17, 40, 0, -1, 0, 88], // 16 PERK_SURVIVALIST
    [9, 15, 60, 0, -1, 0, 89], // 17 PERK_MASTER_TRADER
    [6, -1, 0, 0, -1, 0, 90], // 18 PERK_EDUCATED
    [3, 6, 40, 0, -1, 0, 91], // 19 PERK_HEALER
    [6, -1, 0, 0, -1, 0, 92], // 20 PERK_FORTUNE_FINDER
    [9, -1, 0, 0, -1, 0, 93], // 21 PERK_BETTER_CRITICALS
    [6, -1, 0, 0, -1, 0, 94], // 22 PERK_EMPATHY
    [18, 3, 80, 0, -1, 0, 95], // 23 PERK_SLAYER
    [18, 0, 80, 0, -1, 0, 96], // 24 PERK_SNIPER
    [18, 8, 80, 0, -1, 0, 97], // 25 PERK_SILENT_DEATH
    [12, -1, 0, 0, -1, 0, 98], // 26 PERK_ACTION_BOY
    [15, -1, 0, 0, -1, 0, 99], // 27 PERK_MENTAL_BLOCK
    [12, -1, 0, 0, -1, 0, 100], // 28 PERK_LIFEGIVER
    [9, -1, 0, 0, -1, 0, 101], // 29 PERK_DODGER
    [6, -1, 0, 0, -1, 0, 102], // 30 PERK_SNAKEATER
    [12, -1, 0, 0, -1, 0, 103], // 31 PERK_MR_FIXIT
    [12, -1, 0, 0, -1, 0, 104], // 32 PERK_MEDIC
    [12, -1, 0, 0, -1, 0, 105], // 33 PERK_MASTER_THIEF
    [12, -1, 0, 0, -1, 0, 106], // 34 PERK_SPEAKER
    [6, -1, 0, 0, -1, 0, 107], // 35 PERK_HEAVE_HO
    [6, -1, 0, 0, -1, 0, 108], // 36 PERK_FRIENDLY_FOE
    [9, 8, 80, 0, -1, 0, 109], // 37 PERK_PICKPOCKET
    [6, 8, 60, 0, -1, 0, 110], // 38 PERK_GHOST
    [12, -1, 0, 0, -1, 0, 111], // 39 PERK_CULT_OF_PERSONALITY
    [9, -1, 0, 0, -1, 0, 112], // 40 PERK_SCROUNGER
    [9, -1, 0, 0, -1, 0, 113], // 41 PERK_EXPLORER
    [9, -1, 0, 0, -1, 0, 114], // 42 PERK_FLOWER_CHILD
    [6, 17, 40, 0, -1, 0, 115], // 43 PERK_PATHFINDER
    [9, 17, 25, 0, -1, 0, 116], // 44 PERK_ANIMAL_FRIEND
    [3, -1, 0, 0, -1, 0, 117], // 45 PERK_SCOUT
    [6, -1, 0, 0, -1, 0, 118], // 46 PERK_MYSTERIOUS_STRANGER
    [6, -1, 0, 0, -1, 0, 119], // 47 PERK_RANGER
    [3, -1, 0, 0, -1, 0, 120], // 48 PERK_QUICK_POCKETS
    [3, -1, 0, 0, -1, 0, 121], // 49 PERK_SMOOTH_TALKER
    [3, -1, 0, 0, -1, 0, 122], // 50 PERK_SWIFT_LEARNER
    [12, -1, 0, 0, -1, 0, 123], // 51 PERK_TAG
    [9, -1, 0, 0, -1, 0, 124], // 52 PERK_MUTATE
    [1, -1, 0, 0, -1, 0, 125], // 53 PERK_NUKA_COLA_ADDICTION
    [1, -1, 0, 0, -1, 0, 126], // 54 PERK_BUFFOUT_ADDICTION
    [1, -1, 0, 0, -1, 0, 127], // 55 PERK_MENTATS_ADDICTION
    [1, -1, 0, 0, -1, 0, 128], // 56 PERK_PSYCHO_ADDICTION
    [1, -1, 0, 0, -1, 0, 129], // 57 PERK_RADAWAY_ADDICTION
    [1, -1, 0, 0, -1, 0, 130], // 58 PERK_WEAPON_LONG_RANGE
    [1, -1, 0, 0, -1, 0, 131], // 59 PERK_WEAPON_ACCURATE
    [1, -1, 0, 0, -1, 0, 132], // 60 PERK_WEAPON_PENETRATE
    [1, -1, 0, 0, -1, 0, 133], // 61 PERK_WEAPON_KNOCKBACK
    [1, -1, 0, 0, -1, 0, 134], // 62 PERK_POWERED_ARMOR
    [1, -1, 0, 0, -1, 0, 135], // 63 PERK_COMBAT_ARMOR
]

/** fallout1-ce perk.cc perk_init: the description's message number in perk.msg (Fallout 2: 1101 + id). */
export const F1_PERK_DESCRIPTION_BASE = 201
