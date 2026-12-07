// The combat sequence checker's in-page half (tools/seqcheck.mjs). A fake Combat holds the dude and a
// few proto critters (PER, LUK, teams and INT set per case) and runs:
//   - round: Combat.combatSequence (CE combat.cc _combat_sequence) with every critter a combatant —
//     some dead, knocked out or disengaging; reported: the order of those that still act (the dude, or
//     hostile and alive), the clock's advance, each critter's Sequence and Luck as DH2 has them;
//   - init: Combat.sequenceInit (CE _combat_sequence_init) for an attacker and a defender (a critter,
//     the dude or none) on a fresh RNG seed; reported: the list's order and both who-hit-me's (roles).
// Everything is put back (the clock, the dude's who-hit-me).
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { Combat } from './combat.js'
import { DAM_DEAD, DAM_KNOCKED_OUT } from './combat/results.js'
import { randomBetween, randomSeedExact } from './random.js'

export interface SeqCritter {
    per: number
    seq: number // the proto critter's Sequence (a critter's derived stats are its proto's, CE critterGetStat)
    luk: number
    int: number
    team: number // 0..3 (the dude's team is reported)
    dead: boolean
    ko: boolean
    disengaging: boolean
    prior: number // who hit it before: index, -1 the dude, -2 none
}

export interface SeqCase {
    kind: 'round' | 'init'
    seed: number
    critters: SeqCritter[]
    order: number[] // the combat list before (indexes, -1 the dude)
    attacker: number // init: index, -1 the dude, -2 none
    defender: number
}

export interface SeqResult {
    case: number
    error?: string
    order?: number[]
    ticks?: number
    facts?: { seq: number; luk: number; team: number }[]
    dude?: { seq: number; luk: number; team: number; int: number }
    whoAttacker?: number | null // the attacker's who-hit-me after (index, -1 dude, -2 none)
    whoDefender?: number | null
}

export function seqTry(cases: SeqCase[]): SeqResult[] {
    const p = world.player!
    const keep = { time: world.gameTickTime, who: p.whoHitMe ?? null, combat: world.combat, inCombat: world.inCombat }
    const out: SeqResult[] = []
    try {
        cases.forEach((c, i) => {
            try {
                const crit = c.critters.map((d) => {
                    const m = createObjectWithPID(0x1000000 | 1) as Critter
                    m.position = { ...p.position }
                    m.elevation = p.elevation
                    m.stats.setBase('PER', d.per)
                    m.stats.setBase('Sequence', d.seq)
                    m.stats.setBase('LUK', d.luk)
                    m.stats.setBase('INT', d.int)
                    m.teamNum = d.team === 0 ? p.teamNum : 100 + d.team
                    m.dead = d.dead
                    m.injuryFlags = ((d.dead ? DAM_DEAD : 0) | (d.ko ? DAM_KNOCKED_OUT : 0)) >>> 0
                    m.disengaging = d.disengaging
                    m.hostile = true
                    return m
                })
                const at = (k: number): Critter | null => (k === -1 ? p : k === -2 ? null : crit[k])
                c.critters.forEach((d, k) => {
                    crit[k].whoHitMe = at(d.prior)
                })
                p.whoHitMe = null
                const index = (m: Critter | null | undefined): number =>
                    m === p ? -1 : m === null || m === undefined ? -2 : crit.indexOf(m)
                const fake = Object.create(Combat.prototype) as Combat
                fake.player = p
                fake.combatants = c.order.map((k) => at(k)!)
                const facts = crit.map((m) => ({ seq: m.getStat('Sequence'), luk: m.getStat('LUK'), team: m.teamNum }))
                const dude = {
                    seq: p.getStat('Sequence'),
                    luk: p.getStat('LUK'),
                    team: p.teamNum,
                    int: p.getStat('INT'),
                }
                if (c.kind === 'round') {
                    world.combat = fake
                    world.inCombat = true
                    const t0 = world.gameTickTime
                    ;(fake as unknown as { combatSequence(): Critter[] }).combatSequence()
                    out.push({
                        case: i,
                        order: fake.combatants.filter((m) => m === p || (m.hostile && !m.dead)).map(index),
                        ticks: world.gameTickTime - t0,
                        facts,
                        dude,
                    })
                    world.combat = keep.combat
                    world.inCombat = keep.inCombat
                    world.gameTickTime = keep.time
                } else {
                    const attacker = at(c.attacker)
                    const defender = at(c.defender)
                    randomSeedExact(c.seed)
                    randomBetween(0, 100)
                    fake.sequenceInit(attacker, defender)
                    out.push({
                        case: i,
                        order: fake.combatants.map(index),
                        facts,
                        dude,
                        whoAttacker: attacker ? index(attacker.whoHitMe) : null,
                        whoDefender: defender ? index(defender.whoHitMe) : null,
                    })
                }
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            }
        })
    } finally {
        world.gameTickTime = keep.time
        world.combat = keep.combat
        world.inCombat = keep.inCombat
        p.whoHitMe = keep.who
    }
    return out
}
