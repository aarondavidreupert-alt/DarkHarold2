// CE inventory.cc _barter_compute_value: what the merchant's table costs the player — the
// minimum offer the merchant takes. Split out of the barter screen (screen.ts) so that
// tools/bartercheck.mjs can check it against CE without opening the screen.
import { world } from '../state/world.js'
import { Critter, Obj } from '../object.js'
import * as Scripting from '../scripting.js'
import { getGlobalVar } from '../globalVars.js'
import { fo1Rules } from '../rules/ruleSet.js'
import { f1BarterReactionModifier, f1BarterValue, f1ReactionGet } from '../rules/fo1/barter.js'

/** reactionTranslateValue (reaction.cc) → inventoryOpenTrade's modifier: good −15, neutral 0, bad +25.
 *  reactionGetValue is the merchant's LVAR 0 (-1 without a script: neutral). */
export function barterReactionModifier(merchant: Critter): number {
    const reaction = Number((merchant as unknown as { _script?: { lvars?: number[] } })._script?.lvars?.[0] ?? -1)
    return reaction > 10 ? -15 : reaction > -10 ? 0 : 25
}

/** CE _barter_compute_value(gDude, npc) for the merchant's table `table` (a non-companion trade). */
export function barterQuote(merchant: Critter, table: Obj[]): number {
    const player = world.player
    let totalCost = 0
    for (const item of table) {
        totalCost += item.stackCost() // CE item.cc objectGetCost / itemGetCost
    }
    const caps = Scripting.itemGetTotalCaps({ inventory: table } as unknown as Obj) // itemGetTotalCaps(_btable)
    const costWithoutCaps = totalCost - caps

    // rules_barter=fo1: fallout1-ce inventry.cc barter_compute_value — the dude's own Barter, the
    // reaction (reaction_get, which sets the merchant's LVARs 0–2 the first time) good +50 / bad −25
    if (fo1Rules('barter') && player) {
        const lvars = (merchant as unknown as { _script?: { lvars?: number[] } })._script?.lvars ?? null
        const reaction = f1ReactionGet(
            lvars,
            {
                charisma: player.getStat('CHA'),
                presenceRanks: player.perks.filter((p) => p === 'Presence').length,
                cultOfPersonality: player.hasPerk('Cult of Personality'),
            },
            (n) => Number(getGlobalVar(n)),
        )
        return f1BarterValue(
            totalCost,
            caps,
            player.getSkill('Barter'),
            merchant.getSkill?.('Barter') ?? 0,
            Scripting.getDialogueBarterMod() + f1BarterReactionModifier(reaction),
            player.hasPerk('Master Trader'),
        )
    }

    // CE partyGetBestSkillValue(SKILL_BARTER): the best Barter in the party (the dude
    // included, hidden members not); skillGetValue already holds the difficulty bonus.
    let partyBarter = 0
    for (const c of world.gParty?.getPartyMembersAndPlayer() ?? [player]) {
        if (!c || c.visible === false) {
            continue
        }
        partyBarter = Math.max(partyBarter, c.getSkill?.('Barter') ?? 0)
    }
    const npcBarter = merchant.getSkill?.('Barter') ?? 0

    // _barter_mod = gdialog_set_barter_mod + the reaction modifier (inventoryOpenTrade)
    const barterMod = Scripting.getDialogueBarterMod() + barterReactionModifier(merchant)
    const perkBonus = player?.hasPerk?.('Master Trader') ? 25 : 0
    let barterModMult = (barterMod + 100 - perkBonus) * 0.01
    if (barterModMult < 0) {
        barterModMult = 0.0099999998 // CE: only below 0 (0 stays 0: the table costs its caps)
    }
    const balancedCost = ((160 + npcBarter) / (160 + partyBarter)) * (costWithoutCaps * 2)
    return Math.trunc(barterModMult * balancedCost + caps)
}
