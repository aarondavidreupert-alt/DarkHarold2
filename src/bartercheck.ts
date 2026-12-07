// The barter checker's in-page half (tools/bartercheck.mjs): a merchant's table of items (ammo
// stacks with a partial top box, loaded weapons, containers with contents, caps) priced by
// barterQuote (CE inventory.cc _barter_compute_value, item.cc objectGetCost / itemGetCost /
// itemGetTotalCaps), with the merchant's and the dude's Barter, Master Trader, the script's
// gdialog_set_barter_mod and the merchant's reaction set first. Each item's stackCost is reported
// too. The CE reference is in tools/bartercheck.mjs; the dude, the party and the barter mod are
// put back.
import { world } from './state/world.js'
import { Critter, Obj } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { scriptingState } from './scripting.js'
import { barterQuote } from './uiBarter/quote.js'

export interface BarterItem {
    pid: number
    amount: number
    rounds?: number // ammo: the top box's rounds; weapon: rounds loaded
    ammoPid?: number // weapon: the loaded ammo
    contents?: BarterItem[] // container
}

export interface BarterCase {
    merchant: number // critter pid
    items: BarterItem[]
    npcBarter: number // the skill's base points
    playerBarter: number
    masterTrader: boolean
    scriptMod: number // gdialog_set_barter_mod
    reaction: number | null // the merchant's LVAR 0 (null: no script)
}

export interface BarterResult {
    case: number
    error?: string
    quote?: number
    costs?: number[] // stackCost per table entry
    npcBarter?: number // getSkill
    partyBarter?: number
}

function make(it: BarterItem): Obj {
    const o = createObjectWithPID(it.pid) as Obj & { ammoQuantity?: number; ammoTypePid?: number }
    o.amount = it.amount
    if (it.rounds !== undefined) {
        o.ammoQuantity = it.rounds
    }
    if (it.ammoPid !== undefined) {
        o.ammoTypePid = it.ammoPid
    }
    if (it.contents) {
        o.inventory = it.contents.map(make)
    }
    return o
}

export function barterTry(cases: BarterCase[]): BarterResult[] {
    const p = world.player!
    const keep = {
        skills: { ...p.skills.baseSkills },
        perks: p.perks.slice(),
        party: world.gParty,
        mod: scriptingState.dialogueBarterMod,
    }
    const out: BarterResult[] = []
    try {
        world.gParty = null as unknown as typeof world.gParty // the dude alone: partyGetBestSkillValue is his
        cases.forEach((c, i) => {
            try {
                p.skills.baseSkills = { ...keep.skills, Barter: c.playerBarter }
                p.perks = c.masterTrader ? ['Master Trader'] : []
                scriptingState.dialogueBarterMod = c.scriptMod
                const merchant = createObjectWithPID(c.merchant) as Critter
                merchant.skills.baseSkills['Barter'] = c.npcBarter
                ;(merchant as unknown as { _script?: { lvars: number[] } })._script =
                    c.reaction === null ? undefined : { lvars: [c.reaction] }
                const table = c.items.map(make)
                out.push({
                    case: i,
                    quote: barterQuote(merchant, table),
                    costs: table.map((o) => o.stackCost()),
                    npcBarter: merchant.getSkill('Barter'),
                    partyBarter: p.getSkill('Barter'),
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        p.skills.baseSkills = keep.skills
        p.perks = keep.perks
        world.gParty = keep.party
        scriptingState.dialogueBarterMod = keep.mod
    }
    return out
}
