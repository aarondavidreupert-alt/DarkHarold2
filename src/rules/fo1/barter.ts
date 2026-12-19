// Fallout 1's barter rules (rules_barter=fo1, src/rules/ruleSet.ts), from fallout1-ce inventry.cc and
// reaction.cc. wiki/fallout1.md "Items" → Barter. Pure functions: uiBarter/quote.ts picks them. Node-safe.

/** fallout1-ce inventry.cc barter_compute_value: mod = 100 (+25 with the dude's Master Trader) + buyer's
 *  Barter − seller's Barter + barter_mod, clamped 10–300; the table costs 100 · (cost − caps) / mod + caps
 *  (integer division). */
export function f1BarterValue(
    cost: number,
    caps: number,
    buyerBarter: number,
    sellerBarter: number,
    barterMod: number,
    masterTrader: boolean,
): number {
    let mod = 100 + (masterTrader ? 25 : 0)
    mod += buyerBarter - sellerBarter + barterMod
    mod = Math.min(300, Math.max(10, mod))
    return Math.trunc((100 * (cost - caps)) / mod) + caps
}

/** fallout1-ce reaction.cc reaction_to_level: > 75 good (2), > 25 neutral (1), else bad (0). */
export function f1ReactionLevel(reaction: number): number {
    return reaction > 75 ? 2 : reaction > 25 ? 1 : 0
}

/** fallout1-ce inventry.cc barter_inventory: the reaction's part of barter_mod — bad −25, neutral 0,
 *  good +50. */
export function f1BarterReactionModifier(reaction: number): number {
    return [-25, 0, 50][f1ReactionLevel(reaction)]
}

/** fallout1-ce game_vars.h: the GVARs reaction_get reads. */
export const F1_GVAR_PLAYER_REPUTATION = 155
export const F1_GVAR_BERSERKER_REPUTATION = 156
export const F1_GVAR_CHAMPION_REPUTATION = 157
export const F1_GVAR_CHILDKILLER_REPUTATION = 158
export const F1_GVAR_GOOD_MONSTER = 159
export const F1_GVAR_BAD_MONSTER = 160

/** fallout1-ce reaction.cc reaction_get: the critter's LVAR 0 once its LVAR 2 is set. The first call
 *  works it out and stores it: 50 + 5 · CH − 25, + 10 per Presence rank; the karma (GVAR 155) added —
 *  subtracted when LVAR 3 is 1 and the dude has no Cult of Personality, which adds |karma|; −30 for a
 *  childkiller (GVAR 158 > 2); +20 when bad deeds outweigh good three to one or for a Champion, −20 when
 *  good outweigh bad two to one or for a Berserker; then LVAR 1 = level + 1 (reaction_to_level_internal)
 *  and LVAR 2 = 1. −1 without a script. `lvars` is changed in place. */
export function f1ReactionGet(
    lvars: number[] | null,
    dude: { charisma: number; presenceRanks: number; cultOfPersonality: boolean },
    gvar: (n: number) => number,
): number {
    if (!lvars) {
        return -1
    }
    if ((lvars[2] ?? 0) !== 0) {
        return lvars[0] ?? 0
    }
    let v = 50
    lvars[1] = 2
    lvars[2] = 1
    v += 5 * dude.charisma - 25
    v += 10 * dude.presenceRanks
    const karma = gvar(F1_GVAR_PLAYER_REPUTATION)
    if (dude.cultOfPersonality) {
        v = karma > 0 ? v + karma : v - karma
    } else {
        v = (lvars[3] ?? 0) !== 1 ? v + karma : v - karma
    }
    if (gvar(F1_GVAR_CHILDKILLER_REPUTATION) > 2) {
        v -= 30
    }
    if (gvar(F1_GVAR_BAD_MONSTER) > 3 * gvar(F1_GVAR_GOOD_MONSTER) || gvar(F1_GVAR_CHAMPION_REPUTATION) === 1) {
        v += 20
    }
    if (gvar(F1_GVAR_GOOD_MONSTER) > 2 * gvar(F1_GVAR_BAD_MONSTER) || gvar(F1_GVAR_BERSERKER_REPUTATION) === 1) {
        v -= 20
    }
    lvars[0] = v
    lvars[1] = f1ReactionLevel(v) + 1
    return v
}
