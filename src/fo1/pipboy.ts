// Fallout 1's Pip-Boy STATUS tables and the Vault 13 water clock (DH1, gameProfile.ts). Fallout 1
// has no quests.txt / holodisk.txt: fallout1-ce pipboy.cc compiles them in (sthreads, holodisks), the
// texts are pipboy.msg — a location's name 700 + 10 × location, its quests the ids after it, a
// holodisk's title 400 + index and its text from 1000 × (index + 1). GVAR numbers: game_vars.h
// (the line order of vault13.gam). Node-safe: no imports.

/** fallout1-ce game_vars.h GVAR_VAULT_WATER (days of water left, vault13.gam: 150). */
export const F1_GVAR_VAULT_WATER = 10
/** fallout1-ce game_vars.h GVAR_FIND_WATER_CHIP (2 = the chip brought home). */
export const F1_GVAR_FIND_WATER_CHIP = 101

/** fallout1-ce pipboy.cc sthreads: the quest GVARs of each of the 12 locations (empty: none). */
export const F1_QUEST_GVARS: readonly (readonly number[])[] = [
    [238, 309, 308, 101, 188], // Vault 13: CALM_REBELS, DESTROY_MASTER_5, _4, FIND_WATER_CHIP, WATER_THIEF
    [], // Buried Vault
    [239, 240, 103, 43], // Shady Sands: CURE_JARVIS, MAKE_ANTIDOTE, RESCUE_TANDI, RADSCORPION_SEED
    [144, 105, 143, 145, 104, 555], // Junktown: SAUL_QUEST, KILL_KILLIAN, SAVE_SINTHIA, TRISH, GIZMO, SKULZ
    [], // Raiders
    [29, 31], // Necropolis: NECROP_MUTANTS_KILLED, NECROP_WATER_PUMP_FIXED
    [100, 112, 111, 106, 107], // Hub: KILL_DEATHCLAW, KILL_JAIN, KILL_MERCHANT, MISSING_CARAVAN, STEAL_NECKLACE
    [108, 109], // Brotherhood: BECOME_AN_INITIATE, FIND_LOST_INITIATE
    [], // Military Base
    [140, 139], // Glow: WEAPONS_ARMED, START_POWER
    [135, 127, 129, 133, 138, 130, 128], // Boneyard: BECOME_BLADE … GANG_WAR
    [], // Cathedral
]

/** fallout1-ce pipboy.cc holodisks: the GVAR of each of the 18 holodisks (FEV_DISK … DESTROY_MASTER_7). */
export const F1_HOLODISK_GVARS: readonly number[] = [
    162, 163, 161, 164, 165, 166, 167, 209, 210, 211, 212, 234, 235, 258, 259, 260, 237, 311,
]

export interface F1QuestRow {
    locationId: number
    nameMsgId: number // pipboy.msg
    descMsgId: number // pipboy.msg
    gvarIndex: number
    displayThreshold: number
    completedThreshold: number
}

/** The quest rows in sthreads order. pipboy.cc PipStatus / ListStatLines: a quest shows once its
 *  GVAR is above 0 and is struck through from 2 on (any value but 1); GVAR_FIND_WATER_CHIP always
 *  shows (read as 1, or 2 from 2 on). */
export function f1QuestRows(): F1QuestRow[] {
    const rows: F1QuestRow[] = []
    F1_QUEST_GVARS.forEach((gvars, location) =>
        gvars.forEach((gvarIndex, quest) =>
            rows.push({
                locationId: location,
                nameMsgId: 700 + 10 * location,
                descMsgId: 701 + 10 * location + quest,
                gvarIndex,
                displayThreshold: gvarIndex === F1_GVAR_FIND_WATER_CHIP ? -Infinity : 1,
                completedThreshold: 2,
            }),
        ),
    )
    return rows
}

/** The holodisk rows as holodisk.txt would give them: GVAR, title id, first text id (pipboy.msg). */
export function f1HolodiskRows(): { gvar: number; name: number; description: number }[] {
    return F1_HOLODISK_GVARS.map((gvar, index) => ({ gvar, name: 400 + index, description: 1000 * index + 1000 }))
}

/** fallout1-ce scripts.cc gtime_q_process, the water part: until the chip is home, a day of water
 *  less each midnight; outside dialogue BOIL1 at 100 days or less, then BOIL2 at 50 or less (each
 *  once: water_movie_play_flag, here whether it was seen), BOIL3 — the end — at 0. `movie` is
 *  'boil1' / 'boil2' / 'boil3' or null. */
export function f1WaterMidnight(
    water: number,
    chip: number,
    inDialogue: boolean,
    seenBoil1: boolean,
    seenBoil2: boolean,
): { water: number; movie: 'boil1' | 'boil2' | 'boil3' | null } {
    if (chip === 2 || water <= 0) {
        return { water, movie: null }
    }
    water -= 1
    if (inDialogue) {
        return { water, movie: null }
    }
    if (water <= 100 && !seenBoil1) {
        return { water, movie: 'boil1' }
    }
    if (water <= 50 && !seenBoil2) {
        return { water, movie: 'boil2' }
    }
    return { water, movie: water === 0 ? 'boil3' : null }
}
