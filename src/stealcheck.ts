// The steal checker's in-page half (tools/stealcheck.mjs). Per case a thief (the dude or a proto
// critter) steals or plants one proto item from / on a proto critter through skillUse.ts performSteal,
// with the case's steal count, rotations, knocked-down / out flags, Pickpocket, party membership, the
// game day (criticals) and a seeded d100 stream. Reported, for CE skill.cc skillsPerformStealing to
// check: caught or not, and the facts its formula needs (both Steal skills, the thief's Critical
// Chance, the item's size, the d100 values the seed gives).
import { world } from './state/world.js'
import type { Critter } from './object.js'
import { createObjectWithPID } from './object/factories.js'
import { performSteal } from './skillUse.js'
import { randomBetween, randomSeedExact } from './random.js'

export interface StealCase {
    thief: number // critter pid; -1 the dude
    target: number // critter pid
    item: number // item pid
    count: number // _gStealCount, the attempt included
    thiefRot: number
    targetRot: number
    results: number // the target's injury flags
    pickpocket: boolean // the dude's perk
    party: boolean // the target is a party member
    day: boolean // the clock past the first day: criticals allowed
    planting: boolean
    seed: number
}

export interface StealResult {
    case: number
    error?: string
    caught?: boolean
    thiefSteal?: number
    targetSteal?: number
    crit?: number
    size?: number
    dice?: number[]
}

export function stealTry(cases: StealCase[]): StealResult[] {
    const p = world.player!
    const keep = { perks: p.perks.slice(), rot: p.orientation, time: world.gameTickTime }
    const out: StealResult[] = []
    try {
        cases.forEach((c, i) => {
            let target: Critter | null = null
            try {
                p.perks = c.pickpocket ? ['Pickpocket'] : []
                const thief = c.thief === -1 ? p : (createObjectWithPID(c.thief) as Critter)
                target = createObjectWithPID(c.target) as Critter
                const item = createObjectWithPID(c.item)
                thief.orientation = c.thiefRot
                target.orientation = c.targetRot
                target.injuryFlags = c.results >>> 0
                world.gameTickTime = c.day ? 864000 * 3 : 600
                if (c.party) {
                    world.gParty.party.push(target)
                }
                // the d100 stream: every draw performSteal makes is a randomBetween(1, 100). The first
                // draw after a seed is always small: discarded (tools/combatcheck.mjs seeded)
                randomSeedExact(c.seed)
                randomBetween(0, 100)
                const dice = [1, 2, 3, 4].map(() => randomBetween(1, 100))
                randomSeedExact(c.seed)
                randomBetween(0, 100)
                const r = performSteal(thief, target, item, c.count, c.planting)
                out.push({
                    case: i,
                    caught: r.caught,
                    thiefSteal: thief.getSkill('Steal'),
                    targetSteal: target.getSkill('Steal'),
                    crit: thief.getStat('Critical Chance'),
                    size: item.pro?.extra?.size ?? 0,
                    dice,
                })
            } catch (e) {
                out.push({ case: i, error: String((e as Error)?.stack ?? e) })
            } finally {
                if (target) {
                    const k = world.gParty.party.indexOf(target)
                    if (k >= 0) {
                        world.gParty.party.splice(k, 1)
                    }
                }
            }
        })
    } finally {
        p.perks = keep.perks
        p.orientation = keep.rot
        world.gameTickTime = keep.time
    }
    return out
}
