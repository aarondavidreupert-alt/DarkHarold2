// The combat turn checker's in-page half (tools/turncheck.mjs). Per case a fake combat (as seqcheck's):
// the dude and up to three proto critters with seeded AP spent, injury flags, the dude's perks
// (HtH Evade, Bonus Move) and hands; whose turn it is. Reported, for CE combat.cc / stat.cc to check:
//   - every critter's AC bonus from its unused AP (Combat.unusedApAC; stat.cc critterGetStat
//     STAT_ARMOR_CLASS);
//   - whether its turn is skipped and its flags after (Combat.turnSkipped; combat.cc _combat_turn);
//   - the AP and the dude's free move after a round's start (Combat.setMoveAll;
//     _combat_set_move_all, _combat_turn: 2 × Bonus Move);
//   - the facts the CE formulas need: max AP, the dude's Unarmed skill.
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat.js'
import { invenWield } from './inventoryWield.js'
import { ActionPoints } from './combat/actionPoints.js'

export interface TurnCritter {
    pid: number // critter pid; -1 the dude
    spent: number // AP spent this round
    results: number // injury flags
    hostile: boolean
}

export interface TurnCase {
    critters: TurnCritter[] // [0] the dude
    perks: string[] // the dude's
    hands: [number, number] // the dude's left / right hand item pids (-1 none)
    whoseTurn: number // index into critters
}

export interface TurnResult {
    case: number
    error?: string
    ac?: number[]
    skipped?: boolean[]
    resultsAfter?: number[]
    apAfterRound?: number[]
    freeMove?: number
    maxAP?: number[]
    unarmed?: number
}

interface CombatPrivates {
    setMoveAll(): void
    turnSkipped(c: Critter): boolean
}

export function turnTry(cases: TurnCase[]): TurnResult[] {
    const p = world.player!
    const keep = {
        combat: world.combat,
        inCombat: world.inCombat,
        perks: p.perks.slice(),
        left: p.leftHand,
        right: p.rightHand,
        inventory: p.inventory.slice(),
        results: p.injuryFlags,
        ap: p.AP,
    }
    const out: TurnResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                p.perks = c.perks.slice()
                p.inventory = []
                p.leftHand = undefined as unknown as typeof p.leftHand
                p.rightHand = undefined as unknown as typeof p.rightHand
                c.hands.forEach((pid, h) => {
                    if (pid >= 0) {
                        const item = createObjectWithPID(pid)
                        p.inventory.push(item)
                        invenWield(p, item, h === 0 ? 'leftHand' : 'rightHand')
                    }
                })
                const crit = c.critters.map((d) => (d.pid === -1 ? p : (createObjectWithPID(d.pid) as Critter)))
                const fake = Object.create(Combat.prototype) as Combat
                fake.player = p
                fake.combatants = crit
                crit.forEach((m, k) => {
                    const d = c.critters[k]
                    // (Combat's constructor gives each combatant its AP, Combat.ts)
                    m.AP = new ActionPoints(m)
                    m.AP.combat = 0
                    m.AP.move = 0
                    if (m !== p) {
                        m.hostile = d.hostile
                    }
                    m.injuryFlags = d.results >>> 0
                })
                world.combat = fake
                world.inCombat = true
                const priv = fake as unknown as CombatPrivates
                // the round's start, then the spending, then the AC asked while it is someone's turn
                priv.setMoveAll()
                const apAfterRound = crit.map((m) => m.AP?.getAvailableCombatAP() ?? 0)
                const freeMove = p.AP ? p.AP.getAvailableMoveAP() - p.AP.getAvailableCombatAP() : 0
                crit.forEach((m, k) => {
                    if (m.AP) {
                        m.AP.combat = Math.max(0, m.AP.combat - c.critters[k].spent)
                    }
                })
                fake.whoseTurn = c.whoseTurn
                const ac = crit.map((m) => fake.unusedApAC(m))
                const skipped = crit.map((m) => priv.turnSkipped(m))
                out.push({
                    case: i,
                    ac,
                    skipped,
                    resultsAfter: crit.map((m) => m.injuryFlags >>> 0),
                    apAfterRound,
                    freeMove,
                    maxAP: crit.map((m) => m.getStat('AP')),
                    unarmed: p.getSkill('Unarmed'),
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        world.combat = keep.combat
        world.inCombat = keep.inCombat
        p.perks = keep.perks
        p.inventory = keep.inventory
        p.leftHand = keep.left
        p.rightHand = keep.right
        p.injuryFlags = keep.results
        p.AP = keep.ap
    }
    return out
}
