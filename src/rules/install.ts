// Puts the chosen rule sets' tables in place (src/rules/ruleSet.ts), once fallout.cfg is read: the systems
// whose rules are tables other code indexes (the perk table) rather than functions it calls.

import { fo1Rules } from './ruleSet.js'
import { useF1Perks } from '../perks/cePerks.js'
import { F1_PERKS, F1_PERK_REQS, F1_PERK_DESCRIPTION_BASE } from './fo1/perks.js'
import { useF1Traits } from '../uiCharacter/descriptions.js'
import { useUnpatchedCriticals } from '../criticalEffects/table.js'

let installed = false

export function installRuleTables(): void {
    if (installed) {
        return
    }
    installed = true
    if (fo1Rules('perks')) {
        useF1Perks(F1_PERKS, F1_PERK_REQS, F1_PERK_DESCRIPTION_BASE)
    }
    if (fo1Rules('character')) {
        useF1Traits()
    }
    if (fo1Rules('combat')) {
        useUnpatchedCriticals()
    }
}
